// =====================================================================
// Avisos do pedido no celular da cliente (Web Push, padrão dos navegadores).
// - O par de chaves VAPID é criado aqui na 1ª vez e fica na tabela
//   push_config (sem acesso pela API). A chave privada nunca sai do servidor.
// - O aviso não leva nome, endereço nem valor: só o nº do pedido e a etapa.
// =====================================================================
import webpush from "npm:web-push@3.6.7";
import { admin, PAINEL_URL } from "./comum.ts";

// só serviços de notificação conhecidos (evita usar o servidor para chamar endereços quaisquer)
const HOSTS_OK = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/i;

export function endpointValido(u: unknown): boolean {
  try {
    const x = new URL(String(u));
    return x.protocol === "https:" && HOSTS_OK.test(x.hostname) && String(u).length <= 800;
  } catch { return false; }
}

let chaves: { publica: string; privada: string } | null = null;
export async function chavesVapid() {
  if (chaves) return chaves;
  let { data } = await admin.from("push_config").select("publica, privada").eq("id", 1).maybeSingle();
  if (!data) {
    const k = webpush.generateVAPIDKeys();
    await admin.from("push_config").insert({ id: 1, publica: k.publicKey, privada: k.privateKey });
    // se duas chamadas criaram ao mesmo tempo, vale a que ficou gravada
    ({ data } = await admin.from("push_config").select("publica, privada").eq("id", 1).maybeSingle());
  }
  if (!data) throw new Error("Não consegui criar as chaves de aviso.");
  chaves = data as { publica: string; privada: string };
  return chaves;
}

const SITE = (() => {
  try { return PAINEL_URL ? new URL(PAINEL_URL).origin : "https://enzokaleb01.github.io"; } catch { return "https://enzokaleb01.github.io"; }
})();

type Assinatura = { id?: number; endpoint: string; p256dh: string; auth: string };

// manda um aviso para uma assinatura; devolve false se ela não vale mais (apagar)
export async function enviarPush(s: Assinatura, aviso: { titulo: string; texto: string; url?: string; tag?: string }): Promise<boolean> {
  const k = await chavesVapid();
  const det = webpush.generateRequestDetails(
    { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
    JSON.stringify(aviso),
    { vapidDetails: { subject: SITE, publicKey: k.publica, privateKey: k.privada }, TTL: 24 * 3600, urgency: "high" },
  );
  if (!endpointValido(det.endpoint)) return false;
  const r = await fetch(det.endpoint, { method: "POST", headers: det.headers as Record<string, string>, body: det.body });
  if (r.status === 404 || r.status === 410) return false;
  if (r.status >= 400) console.error("push", r.status, (await r.text()).slice(0, 200));
  return true;
}

const ETAPA: Record<string, (n: number) => { titulo: string; texto: string }> = {
  novo: (n) => ({ titulo: "Pagamento confirmado", texto: `Seu pedido nº ${n} entrou na fila de produção.` }),
  em_andamento: (n) => ({ titulo: "Em produção", texto: `Seu pedido nº ${n} está sendo costurado.` }),
  pronto: (n) => ({ titulo: "Pedido pronto", texto: `Seu pedido nº ${n} foi conferido e embalado.` }),
  enviado: (n) => ({ titulo: "Saiu para entrega", texto: `Seu pedido nº ${n} está a caminho.` }),
  concluido: (n) => ({ titulo: "Pedido entregue", texto: `Pedido nº ${n} entregue. Aproveite!` }),
  cancelado: (n) => ({ titulo: "Pedido cancelado", texto: `O pedido nº ${n} foi cancelado. Fale com a gente no WhatsApp se tiver dúvida.` }),
};

// etapa que a cliente vê: enquanto o pagamento não cai, é "aguardando"
const etapaDo = (p: { status: string; pagamento_status: string | null; origem?: string | null }) =>
  p.status === "cancelado" ? "cancelado" : (p.origem === "site" && p.pagamento_status !== "aprovado") ? "aguardando" : p.status;

// Confere o pedido e avisa a cliente SE a etapa mudou desde o último aviso.
// Pode ser chamada quantas vezes quiser: sem mudança, não manda nada.
export async function avisarCliente(pedidoId: string, linkAcompanhar?: string) {
  const { data: p } = await admin.from("pedidos").select("id, numero, status, pagamento_status, origem").eq("id", pedidoId).maybeSingle();
  if (!p) return { enviados: 0 };
  const { data: subs } = await admin.from("push_assinaturas").select("id, endpoint, p256dh, auth").eq("pedido_id", p.id);
  if (!subs || !subs.length) return { enviados: 0 };
  const etapa = etapaDo(p);
  const { data: est } = await admin.from("push_estado").select("ultimo").eq("pedido_id", p.id).maybeSingle();
  if (!ETAPA[etapa] || est?.ultimo === etapa) return { enviados: 0 };
  await admin.from("push_estado").upsert({ pedido_id: p.id, ultimo: etapa, avisado_em: new Date().toISOString() });
  const aviso = { ...ETAPA[etapa](p.numero), url: linkAcompanhar ?? "./#acompanhar", tag: "pedido-" + p.numero };
  let enviados = 0;
  for (const s of subs) {
    try {
      if (await enviarPush(s, aviso)) enviados++;
      else await admin.from("push_assinaturas").delete().eq("id", s.id);
    } catch (e) { console.error("push falhou", e); }
  }
  return { enviados };
}

export { etapaDo };
