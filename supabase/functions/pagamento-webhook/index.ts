// =====================================================================
// pagamento-webhook — aviso automático do Mercado Pago.
//
// O Mercado Pago chama este endereço quando um pagamento muda (Pix pago,
// boleto compensado, cartão aprovado ou estornado). Aqui:
//   1. conferimos a assinatura (segredo MP_WEBHOOK_SECRET), e
//   2. NÃO confiamos no corpo do aviso: buscamos o pagamento direto na
//      API do Mercado Pago e só então marcamos o pedido como pago.
//
// Endereço para cadastrar no Mercado Pago (Suas integrações > Webhooks,
// evento "Pagamentos"):
//   https://<projeto>.supabase.co/functions/v1/pagamento-webhook
// Publicar:  supabase functions deploy pagamento-webhook --no-verify-jwt
// =====================================================================
import { iguais } from "../_shared/comum.ts";
import { mp, aplicarPagamento } from "../_shared/mp.ts";

const SEGREDO = Deno.env.get("MP_WEBHOOK_SECRET") ?? "";

async function hmacHex(chave: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// x-signature: "ts=...,v1=..."  manifesto: id:<data.id>;request-id:<x-request-id>;ts:<ts>;
export async function assinaturaOk(req: Request, dataId: string) {
  if (!SEGREDO) return false;
  const partes = Object.fromEntries((req.headers.get("x-signature") ?? "").split(",").map((p) => {
    const [k, ...v] = p.split("="); return [k.trim(), v.join("=").trim()];
  }));
  const ts = partes.ts ?? "", v1 = partes.v1 ?? "";
  if (!ts || !v1) return false;
  const reqId = req.headers.get("x-request-id") ?? "";
  let manifesto = `id:${dataId};`;
  if (reqId) manifesto += `request-id:${reqId};`;
  manifesto += `ts:${ts};`;
  return iguais(await hmacHex(SEGREDO, manifesto), v1);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  try {
    const url = new URL(req.url);
    const corpo = await req.json().catch(() => ({}));
    const tipo = url.searchParams.get("type") ?? corpo?.type ?? url.searchParams.get("topic") ?? "";
    let dataId = url.searchParams.get("data.id") ?? String(corpo?.data?.id ?? "");
    if (/^[a-z0-9]+$/i.test(dataId)) dataId = dataId.toLowerCase();
    if (tipo !== "payment" || !/^[0-9a-z]{1,40}$/.test(dataId)) return new Response("ignorado", { status: 200 });
    if (!(await assinaturaOk(req, dataId))) {
      console.error("Aviso com assinatura inválida", dataId);
      return new Response("assinatura inválida", { status: 401 });
    }
    const pay = await mp(`/v1/payments/${encodeURIComponent(dataId)}`);
    await aplicarPagamento(pay);
    return new Response("ok", { status: 200 });
  } catch (e) {
    console.error(e);
    // 500 faz o Mercado Pago tentar de novo mais tarde
    return new Response("erro", { status: 500 });
  }
});
