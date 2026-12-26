// =====================================================================
// Mercado Pago: funções usadas pelas Edge Functions "pagamento" e
// "pagamento-webhook". Roda só no SERVIDOR. O Access Token fica no
// segredo MP_ACCESS_TOKEN e nunca vai para o navegador.
// =====================================================================
import { admin, ErroHttp } from "./comum.ts";

export const MP_TOKEN = Deno.env.get("MP_ACCESS_TOKEN") ?? "";
const API = "https://api.mercadopago.com";

export async function mp(caminho: string, init: RequestInit & { idem?: string } = {}) {
  if (!MP_TOKEN) throw new ErroHttp(503, "Pagamento online ainda não configurado. Fale com a gente no WhatsApp.");
  const headers: Record<string, string> = {
    "Authorization": `Bearer ${MP_TOKEN}`,
    "Content-Type": "application/json",
  };
  if (init.idem) headers["X-Idempotency-Key"] = init.idem;
  const r = await fetch(API + caminho, { ...init, headers });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error("Mercado Pago", r.status, caminho, JSON.stringify(corpo).slice(0, 500));
    const causa = Array.isArray(corpo?.cause) && corpo.cause[0]?.description ? String(corpo.cause[0].description) : "";
    throw new ErroHttp(r.status >= 500 ? 502 : 400,
      "O Mercado Pago recusou: " + (causa || corpo?.message || "tente de novo em instantes."));
  }
  return corpo;
}

// Status do Mercado Pago -> status do pedido
export function statusDoPedido(s: string): "aprovado" | "pendente" | "recusado" | "expirado" | "estornado" {
  if (s === "approved") return "aprovado";
  if (s === "refunded" || s === "charged_back") return "estornado";
  if (s === "cancelled") return "expirado";
  if (s === "rejected") return "recusado";
  return "pendente"; // pending, in_process, authorized
}

// Grava no pedido o que o Mercado Pago diz sobre o pagamento.
// Confere sempre: o pagamento é DESTE pedido e o valor pago cobre o total do banco.
export async function aplicarPagamento(pay: Record<string, any>) {
  const pedidoId = String(pay.external_reference ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(pedidoId)) return null;
  const { data: p } = await admin.from("pedidos")
    .select("id, numero, status, total, pagamento_status, pagamento_id").eq("id", pedidoId).maybeSingle();
  if (!p) return null;

  let novo = statusDoPedido(String(pay.status));
  const valorOk = Number(pay.transaction_amount) + 0.009 >= Number(p.total);
  if (novo === "aprovado" && !valorOk) {
    console.error("Valor pago menor que o total", p.numero, pay.transaction_amount, p.total);
    novo = "pendente";
  }
  // recusado só vale para o pagamento atual; outra tentativa pode estar aprovada
  if (p.pagamento_status === "aprovado" && novo !== "estornado") return p;
  if (novo === "recusado") novo = "pendente";

  const tipo = String(pay.payment_type_id ?? "");
  const detalhe = [
    tipo === "credit_card" ? "Crédito" : tipo === "debit_card" ? "Débito" : tipo === "bank_transfer" ? "Pix" : tipo === "ticket" ? "Boleto" : tipo,
    pay.payment_method_id, tipo === "credit_card" && pay.installments ? pay.installments + "x" : "",
  ].filter(Boolean).join(" · ").slice(0, 120);

  const mudanca: Record<string, unknown> = {
    pagamento_status: novo, pagamento_id: String(pay.id).slice(0, 40), pagamento_detalhe: detalhe,
  };
  if (novo === "aprovado") {
    mudanca.pago_em = pay.date_approved ?? new Date().toISOString();
    // pago depois de expirar: reabre o pedido (o banco baixa o estoque de novo)
    if (p.status === "cancelado") mudanca.status = "novo";
  }
  const { error } = await admin.from("pedidos").update(mudanca).eq("id", p.id);
  if (error) {
    // sem estoque para reabrir: registra para a loja devolver o dinheiro
    console.error("Falha ao gravar pagamento", p.numero, error.message);
    await admin.from("pedidos").update({
      pagamento_status: novo, pagamento_id: String(pay.id).slice(0, 40),
      pagamento_detalhe: ("PAGO APÓS EXPIRAR, sem estoque: devolver. " + detalhe).slice(0, 120),
      pago_em: mudanca.pago_em ?? null,
    }).eq("id", p.id);
  }
  return { ...p, ...mudanca };
}

// CPF: confere os dois dígitos verificadores
export function cpfValido(v: string): boolean {
  const c = v.replace(/\D/g, "");
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const dig = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dig(9) === Number(c[9]) && dig(10) === Number(c[10]);
}
