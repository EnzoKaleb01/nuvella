// =====================================================================
// instagram — Instagram da Nuvella dentro do painel.
//
// 1) Painel (POST com o login da administradora no cabeçalho):
//      { acao: "status" }  conta conectada? (@, foto, seguidores)
//      { acao: "posts" }   últimas postagens com curtidas e comentários
// 2) Webhook da Meta (respostas automáticas, estilo ManyChat):
//      GET  ?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...  (verificação)
//      POST comentário ou mensagem no direct -> procura uma automação ativa
//           em public.ig_automacoes e responde sozinho.
//    Todo aviso da Meta vem assinado (X-Hub-Signature-256) e é conferido
//    com META_APP_SECRET antes de qualquer coisa.
//
// Segredos (Edge Functions > Secrets):
//   IG_TOKEN          token de acesso da conta (nunca vai para o navegador)
//   IG_USER_ID        id da conta profissional do Instagram
//   META_APP_SECRET   chave secreta do app da Meta (confere a assinatura)
//   META_VERIFY_TOKEN uma senha qualquer, a mesma digitada no painel da Meta
//
// Publicar:  supabase functions deploy instagram --no-verify-jwt
// (o webhook da Meta não manda login; o painel é conferido aqui dentro)
// =====================================================================
import { admin, json, ErroHttp, usuarioDaRequisicao, exigirAdmin, iguais, cors } from "../_shared/comum.ts";

const TOKEN = Deno.env.get("IG_TOKEN") ?? "";
const IG_ID = Deno.env.get("IG_USER_ID") ?? "";
const APP_SECRET = Deno.env.get("META_APP_SECRET") ?? "";
const VERIFY = Deno.env.get("META_VERIFY_TOKEN") ?? "";
const GRAPH = "https://graph.facebook.com/v21.0";

async function graph(caminho: string, init: RequestInit = {}) {
  const url = new URL(GRAPH + caminho);
  url.searchParams.set("access_token", TOKEN);
  const r = await fetch(url, init);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error("Graph", r.status, JSON.stringify(d).slice(0, 400));
    throw new ErroHttp(502, d?.error?.code === 190 ? "O token do Instagram expirou. Gere outro e troque o segredo IG_TOKEN." : "O Instagram recusou o pedido. Tente de novo.");
  }
  return d;
}
const configurado = () => !!(TOKEN && /^[0-9]{5,30}$/.test(IG_ID));

// ---------- assinatura da Meta (HMAC-SHA256 do corpo bruto) ----------
async function assinaturaOk(bruto: string, cabecalho: string | null) {
  if (!APP_SECRET || !cabecalho?.startsWith("sha256=")) return false;
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(APP_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(bruto)));
  const hex = [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
  return iguais(hex, cabecalho.slice(7));
}

// ---------- automações ----------
const normal = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
type Auto = { id: string; palavras: string[]; onde: string; resposta_comentario: string | null; resposta_direct: string | null; usos: number };
async function acharAutomacao(tipo: "comentario" | "direct", texto: string): Promise<Auto | null> {
  const { data } = await admin.from("ig_automacoes").select("id, palavras, onde, resposta_comentario, resposta_direct, usos")
    .eq("ativo", true).in("onde", [tipo, "ambos"]).order("criado_em");
  const t = normal(texto);
  const lista = (data ?? []) as Auto[];
  // primeiro as que têm palavra-chave; as sem palavra (respondem tudo) ficam por último
  return lista.find((a) => a.palavras.length && a.palavras.some((p) => p && t.includes(normal(p))))
    ?? lista.find((a) => !a.palavras.length) ?? null;
}
// grava o evento; se já existe (a Meta reenviou), devolve null e não responde de novo
async function registrar(tipo: string, igId: string, de: string, texto: string, autoId: string | null) {
  const { data, error } = await admin.from("ig_eventos")
    .insert({ tipo, ig_id: igId.slice(0, 120), de_usuario: de.slice(0, 60), texto: texto.slice(0, 1000), automacao_id: autoId })
    .select("id").single();
  if (error) return null;
  return data.id as number;
}

async function tratarComentario(v: any) {
  const id = String(v?.id ?? ""), texto = String(v?.text ?? ""), de = String(v?.from?.username ?? ""), deId = String(v?.from?.id ?? "");
  if (!id || !texto || deId === IG_ID) return; // ignora os comentários da própria loja
  const a = await acharAutomacao("comentario", texto);
  const ev = await registrar("comentario", id, de, texto, a?.id ?? null);
  if (!ev || !a) return;
  try {
    if (a.resposta_comentario) await graph(`/${id}/replies`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: a.resposta_comentario }) });
    if (a.resposta_direct) await graph(`/${IG_ID}/messages`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { comment_id: id }, message: { text: a.resposta_direct } }) });
    await admin.from("ig_eventos").update({ respondido: true }).eq("id", ev);
    await admin.from("ig_automacoes").update({ usos: a.usos + 1 }).eq("id", a.id);
  } catch (e) {
    await admin.from("ig_eventos").update({ erro: String((e as Error).message).slice(0, 300) }).eq("id", ev);
  }
}

async function tratarDirect(m: any) {
  if (m?.message?.is_echo) return; // mensagem enviada pela própria loja
  const mid = String(m?.message?.mid ?? ""), texto = String(m?.message?.text ?? ""), de = String(m?.sender?.id ?? "");
  if (!mid || !texto || !de || de === IG_ID) return;
  const a = await acharAutomacao("direct", texto);
  const ev = await registrar("direct", mid, de, texto, a?.id ?? null);
  if (!ev || !a || !a.resposta_direct) return;
  try {
    await graph(`/${IG_ID}/messages`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { id: de }, message: { text: a.resposta_direct } }) });
    await admin.from("ig_eventos").update({ respondido: true }).eq("id", ev);
    await admin.from("ig_automacoes").update({ usos: a.usos + 1 }).eq("id", a.id);
  } catch (e) {
    await admin.from("ig_eventos").update({ erro: String((e as Error).message).slice(0, 300) }).eq("id", ev);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  try {
    // verificação do webhook pela Meta
    if (req.method === "GET") {
      if (url.searchParams.get("hub.mode") === "subscribe" && VERIFY.length >= 12 && iguais(url.searchParams.get("hub.verify_token") ?? "", VERIFY)) {
        return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
      }
      return new Response("não autorizado", { status: 403 });
    }
    if (req.method !== "POST") return json({ erro: "Método não aceito." }, 405);

    const bruto = await req.text();
    if (bruto.length > 200_000) throw new ErroHttp(413, "Corpo grande demais.");

    // aviso da Meta (assinado)
    if (req.headers.get("x-hub-signature-256")) {
      if (!(await assinaturaOk(bruto, req.headers.get("x-hub-signature-256")))) return json({ erro: "assinatura inválida" }, 401);
      if (!configurado()) return json({ ok: true, ignorado: "instagram não configurado" });
      const corpo = JSON.parse(bruto);
      for (const e of (corpo?.entry ?? []).slice(0, 20)) {
        for (const c of (e?.changes ?? []).slice(0, 20)) if (c?.field === "comments") await tratarComentario(c.value);
        for (const m of (e?.messaging ?? []).slice(0, 20)) await tratarDirect(m);
      }
      return json({ ok: true });
    }

    // chamadas do painel: só a administradora
    const usuario = await usuarioDaRequisicao(req);
    exigirAdmin(usuario);
    const corpo = JSON.parse(bruto || "{}");
    if (!configurado()) return json({ conectado: false });
    switch (String(corpo.acao ?? "")) {
      case "status": {
        const d = await graph(`/${IG_ID}?fields=username,name,profile_picture_url,followers_count,media_count`);
        return json({ conectado: true, usuario: d.username, nome: d.name, foto: d.profile_picture_url, seguidores: d.followers_count, posts: d.media_count });
      }
      case "posts": {
        const d = await graph(`/${IG_ID}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count&limit=24`);
        return json({ posts: (d.data ?? []).map((p: any) => ({
          id: p.id, legenda: String(p.caption ?? "").slice(0, 500), tipo: p.media_type,
          imagem: p.media_type === "VIDEO" ? p.thumbnail_url : p.media_url, link: p.permalink,
          data: p.timestamp, curtidas: p.like_count ?? 0, comentarios: p.comments_count ?? 0,
        })) });
      }
      default:
        throw new ErroHttp(400, "Ação desconhecida.");
    }
  } catch (e) {
    const status = e instanceof ErroHttp ? e.status : 500;
    if (status === 500) console.error(e);
    return json({ erro: e instanceof ErroHttp ? e.message : "Erro inesperado no servidor." }, status);
  }
});
