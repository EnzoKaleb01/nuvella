// =====================================================================
// aviso-pedido: avisos do pedido no celular da cliente (fora do site).
//   acao "chave"   -> chave pública para o navegador assinar (sem login)
//   acao "assinar" -> guarda a assinatura; confere nº do pedido + WhatsApp
//   acao "enviar"  -> avisa se a etapa mudou (equipe logada ou webhook)
// =====================================================================
import { admin, cors, json, servir, ErroHttp, usuarioDaRequisicao, iguais } from "../_shared/comum.ts";
import { chavesVapid, endpointValido, avisarCliente, enviarPush, etapaDo } from "../_shared/push.ts";

const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET") ?? "";
const MAX_POR_PEDIDO = 5;

const zapNormal = (v: unknown) => {
  let z = String(v ?? "").replace(/\D/g, "");
  if (z.length === 10 || z.length === 11) z = "55" + z;
  return /^55\d{10,11}$/.test(z) ? z : "";
};

servir(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (req.method !== "POST") throw new ErroHttp(405, "Método não permitido.");
    if (Number(req.headers.get("content-length") ?? 0) > 8000) throw new ErroHttp(413, "Pedido grande demais.");
    const b = await req.json().catch(() => ({}));

    // aviso disparado por Database Webhook (opcional): só com a senha
    const segredo = req.headers.get("x-webhook-secret");
    if (segredo !== null) {
      if (!iguais(segredo, WEBHOOK_SECRET)) throw new ErroHttp(401, "Não autorizado.");
      if (b?.table !== "pedidos" || !b?.record?.id) return json({ ignorado: true });
      return json(await avisarCliente(String(b.record.id)));
    }

    if (b.acao === "chave") return json({ chave: (await chavesVapid()).publica });

    if (b.acao === "assinar") {
      const numero = Number(b.numero), zap = zapNormal(b.whatsapp);
      const s = b.assinatura ?? {};
      const p256dh = String(s?.keys?.p256dh ?? ""), auth = String(s?.keys?.auth ?? "");
      if (!Number.isInteger(numero) || numero <= 0 || !zap) throw new ErroHttp(400, "Confira o número do pedido e o WhatsApp.");
      if (!endpointValido(s.endpoint) || !/^[A-Za-z0-9_-]{40,200}$/.test(p256dh) || !/^[A-Za-z0-9_-]{10,100}$/.test(auth)) {
        throw new ErroHttp(400, "Este navegador não aceitou os avisos. Tente pelo Chrome ou Safari.");
      }
      const { data: p } = await admin.from("pedidos").select("id, numero, status, pagamento_status, origem, clientes!inner(whatsapp)")
        .eq("numero", numero).eq("clientes.whatsapp", zap).maybeSingle();
      if (!p) throw new ErroHttp(404, "Não encontramos esse pedido com esse WhatsApp.");
      const { count } = await admin.from("push_assinaturas").select("id", { count: "exact", head: true }).eq("pedido_id", p.id);
      if ((count ?? 0) >= MAX_POR_PEDIDO) {
        // mantém só as mais novas
        const { data: velhas } = await admin.from("push_assinaturas").select("id").eq("pedido_id", p.id).order("criado_em").limit(1);
        if (velhas?.length) await admin.from("push_assinaturas").delete().eq("id", velhas[0].id);
      }
      const { error } = await admin.from("push_assinaturas").upsert(
        { pedido_id: p.id, endpoint: String(s.endpoint), p256dh, auth }, { onConflict: "pedido_id,endpoint" });
      if (error) throw new ErroHttp(500, "Não consegui ligar os avisos agora.");
      // a etapa atual já foi vista na tela: o próximo aviso é a próxima mudança
      const { data: est } = await admin.from("push_estado").select("ultimo").eq("pedido_id", p.id).maybeSingle();
      if (!est) await admin.from("push_estado").insert({ pedido_id: p.id, ultimo: etapaDo(p) });
      const ok = await enviarPush({ endpoint: String(s.endpoint), p256dh, auth },
        { titulo: "Avisos ligados", texto: `Vamos te avisar aqui a cada etapa do pedido nº ${p.numero}.`, url: "./#acompanhar", tag: "pedido-" + p.numero })
        .catch(() => true);
      return json({ ok: true, teste: ok });
    }

    if (b.acao === "enviar") {
      await usuarioDaRequisicao(req); // equipe logada no painel
      const id = String(b.pedido_id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ErroHttp(400, "Pedido inválido.");
      return json(await avisarCliente(id));
    }

    throw new ErroHttp(400, "Ação desconhecida.");
  } catch (e) {
    const status = e instanceof ErroHttp ? e.status : 500;
    if (status === 500) console.error(e);
    return json({ erro: e instanceof ErroHttp ? e.message : "Erro inesperado no servidor." }, status);
  }
});
