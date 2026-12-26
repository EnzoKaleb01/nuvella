// =====================================================================
// pagamento-webhook — avisos automáticos do Banco Inter (Pix e boleto).
//
// O aviso do Inter não vem assinado. Por isso:
//   1. o endereço cadastrado leva um segredo (?t=INTER_WEBHOOK_SECRET), e
//   2. NÃO confiamos no corpo do aviso: para cada Pix ou boleto avisado,
//      consultamos a cobrança direto na API do Inter antes de marcar pago.
//
// Cadastrar os avisos no Inter (uma vez, depois de configurar os segredos):
//   abra no navegador
//   https://<projeto>.supabase.co/functions/v1/pagamento-webhook?t=<INTER_WEBHOOK_SECRET>&acao=registrar
// Publicar:  supabase functions deploy pagamento-webhook --no-verify-jwt
// =====================================================================
import { iguais, SUPABASE_URL } from "../_shared/comum.ts";
import { inter, PIX_KEY, conferirPix, conferirBoleto } from "../_shared/inter.ts";

const SEGREDO = Deno.env.get("INTER_WEBHOOK_SECRET") ?? "";
const resp = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });

async function registrar() {
  const base = `${SUPABASE_URL}/functions/v1/pagamento-webhook?t=${encodeURIComponent(SEGREDO)}`;
  const out: Record<string, unknown> = {};
  if (PIX_KEY) {
    await inter("PUT", `/pix/v2/webhook/${encodeURIComponent(PIX_KEY)}`, { webhookUrl: base + "&tipo=pix" });
    out.pix = "cadastrado";
  } else out.pix = "faltou INTER_PIX_KEY";
  await inter("PUT", "/cobranca/v3/cobrancas/webhook", { webhookUrl: base + "&tipo=boleto" });
  out.boleto = "cadastrado";
  return out;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  // segredo da URL: sem ele, nada acontece
  if (!SEGREDO || SEGREDO.length < 16 || !iguais(url.searchParams.get("t") ?? "", SEGREDO)) return resp({ erro: "não autorizado" }, 401);
  try {
    if (req.method === "GET") {
      if (url.searchParams.get("acao") === "registrar") return resp({ ok: true, ...(await registrar()) });
      return resp({ ok: true });
    }
    if (req.method !== "POST") return resp({ ok: true });
    const corpo = await req.json().catch(() => null);
    let n = 0;
    // Pix: { pix: [ { txid, endToEndId, valor, ... } ] }
    for (const x of (corpo && Array.isArray(corpo.pix) ? corpo.pix : []).slice(0, 50)) {
      const txid = String(x?.txid ?? "");
      if (/^[A-Za-z0-9]{26,35}$/.test(txid)) { await conferirPix(txid); n++; }
    }
    // Boleto (Cobrança v3): [ { codigoSolicitacao, situacao, ... } ]
    for (const x of (Array.isArray(corpo) ? corpo : []).slice(0, 50)) {
      const cod = String(x?.codigoSolicitacao ?? "");
      if (/^[0-9a-zA-Z-]{8,64}$/.test(cod)) { await conferirBoleto(cod); n++; }
    }
    return resp({ ok: true, conferidos: n });
  } catch (e) {
    console.error(e);
    return resp({ erro: "falhou" }, 500); // 500 faz o Inter tentar de novo mais tarde
  }
});
