// =====================================================================
// Banco Inter (Inter Empresas): Pix e boleto (Cobrança v3).
// Roda só no SERVIDOR. Todas as chamadas usam o certificado da sua
// integração (mTLS) e um token OAuth que vale 1 hora.
//
// Segredos (Supabase > Edge Functions > Secrets):
//   INTER_CLIENT_ID, INTER_CLIENT_SECRET  ... da integração no Internet Banking
//   INTER_CERT, INTER_KEY ................... conteúdo dos arquivos .crt e .key
//                                             (texto PEM ou o arquivo em base64)
//   INTER_PIX_KEY ........................... uma chave Pix da conta Inter
//   INTER_CONTA (opcional) .................. nº da conta, se tiver mais de uma
//   INTER_AMBIENTE (opcional) ............... "sandbox" para testes
// =====================================================================
import { admin, ErroHttp, avisarCelular, SUPABASE_URL } from "./comum.ts";

const AMBIENTE = (Deno.env.get("INTER_AMBIENTE") ?? "producao").toLowerCase();
const BASE = AMBIENTE === "sandbox" ? "https://cdpj-sandbox.partners.uatinter.co" : "https://cdpj.partners.bancointer.com.br";
const CLIENT_ID = Deno.env.get("INTER_CLIENT_ID") ?? "";
const CLIENT_SECRET = Deno.env.get("INTER_CLIENT_SECRET") ?? "";
export const PIX_KEY = Deno.env.get("INTER_PIX_KEY") ?? "";
const CONTA = (Deno.env.get("INTER_CONTA") ?? "").replace(/\D/g, "");
const ESCOPOS = "cob.write cob.read pix.read webhook.write webhook.read boleto-cobranca.write boleto-cobranca.read";

// aceita o PEM colado direto ou o arquivo inteiro em base64
function pem(v: string): string {
  const t = v.trim();
  if (!t) return "";
  if (t.includes("-----BEGIN")) return t.replace(/\\n/g, "\n");
  try { return atob(t); } catch { return t; }
}

let cliente: Deno.HttpClient | null = null;
function clienteTls(): Deno.HttpClient {
  if (cliente) return cliente;
  const cert = pem(Deno.env.get("INTER_CERT") ?? ""), key = pem(Deno.env.get("INTER_KEY") ?? "");
  if (!CLIENT_ID || !CLIENT_SECRET || !cert || !key) {
    throw new ErroHttp(503, "Pagamento ainda não configurado. Fale com a gente no WhatsApp.");
  }
  // Deno 2 usa cert/key; versões antigas usavam certChain/privateKey
  cliente = Deno.createHttpClient({ cert, key, certChain: cert, privateKey: key } as unknown as Deno.CreateHttpClientOptions);
  return cliente;
}

let token: { valor: string; expira: number } | null = null;
let pedindo: Promise<string> | null = null;
async function autenticar(): Promise<string> {
  if (token && token.expira > Date.now() + 60_000) return token.valor;
  // o Inter aceita só 5 tokens por minuto: um pedido por vez, reaproveitado por 1 hora
  pedindo ??= (async () => {
    const r = await fetch(`${BASE}/oauth/v2/token`, {
      method: "POST", client: clienteTls(),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: "client_credentials", scope: ESCOPOS }),
    } as RequestInit);
    const txt = await r.text();
    if (r.status !== 200) {
      console.error("Inter token", r.status, txt.slice(0, 300));
      throw new ErroHttp(502, "Não deu para falar com o banco agora. Tente de novo em instantes.");
    }
    const j = JSON.parse(txt);
    token = { valor: j.access_token, expira: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
    return token.valor;
  })().finally(() => { pedindo = null; });
  return pedindo;
}

export async function inter(metodo: string, caminho: string, corpo?: unknown, repetiu = false): Promise<any> {
  const headers: Record<string, string> = { Authorization: `Bearer ${await autenticar()}`, Accept: "application/json" };
  if (corpo !== undefined) headers["Content-Type"] = "application/json";
  if (CONTA) headers["x-conta-corrente"] = CONTA;
  const r = await fetch(BASE + caminho, {
    method: metodo, headers, client: clienteTls(), body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  } as RequestInit);
  const txt = await r.text();
  if (r.status === 401 && !repetiu) { token = null; return inter(metodo, caminho, corpo, true); }
  if (r.status >= 400) {
    let det = txt;
    try {
      const j = JSON.parse(txt);
      const v = (j.violacoes ?? []).map((x: any) => [x.propriedade, x.razao].filter(Boolean).join(": "));
      det = [j.detail ?? j.title ?? j.message, ...v].filter(Boolean).join("; ") || txt;
    } catch { /* corpo vazio */ }
    console.error("Inter", metodo, caminho, r.status, det.slice(0, 400));
    throw new ErroHttp(r.status === 400 || r.status === 422 ? 400 : 502,
      r.status === 400 || r.status === 422 ? "O banco recusou: " + det.slice(0, 200) : "O banco não respondeu. Tente de novo em instantes.");
  }
  return txt ? JSON.parse(txt) : {};
}

// txid do Pix: 35 letras/números, tirado do id do pedido (assim o aviso do banco aponta o pedido)
export const txidDoPedido = (id: string) => ("nuv" + id.replace(/-/g, "")).slice(0, 35);
export const idDoTxid = (txid: string) => {
  const h = txid.replace(/^nuv/, "");
  return /^[0-9a-f]{32}$/.test(h) ? `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` : "";
};

type Pedido = { id: string; numero: number; status: string; total: number; pagamento_status: string | null; pagamento_id: string | null };
async function pedidoPorId(id: string): Promise<Pedido | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await admin.from("pedidos").select("id, numero, status, total, pagamento_status, pagamento_id").eq("id", id).maybeSingle();
  return data as Pedido | null;
}
async function pedidoPorPagamento(pid: string): Promise<Pedido | null> {
  const { data } = await admin.from("pedidos").select("id, numero, status, total, pagamento_status, pagamento_id").eq("pagamento_id", pid).maybeSingle();
  return data as Pedido | null;
}

// Marca o pedido como pago SÓ se o banco confirmou e o valor cobre o total do banco de dados.
async function marcarPago(p: Pedido, valorPago: number, detalhe: string, quando?: string) {
  if (p.pagamento_status === "aprovado") return p;
  if (!(valorPago + 0.009 >= Number(p.total))) {
    console.error("Valor pago menor que o total", p.numero, valorPago, p.total);
    return p;
  }
  const mudanca: Record<string, unknown> = { pagamento_status: "aprovado", pago_em: quando ?? new Date().toISOString(), pagamento_detalhe: detalhe.slice(0, 120) };
  if (p.status === "cancelado") mudanca.status = "novo"; // pago depois de expirar: reabre (o banco baixa o estoque de novo)
  const { error } = await admin.from("pedidos").update(mudanca).eq("id", p.id);
  if (error) {
    console.error("Falha ao reabrir pedido pago", p.numero, error.message);
    await admin.from("pedidos").update({ pagamento_status: "aprovado", pago_em: mudanca.pago_em,
      pagamento_detalhe: ("PAGO APÓS EXPIRAR, sem estoque: devolver. " + detalhe).slice(0, 120) }).eq("id", p.id);
  }
  const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(p.total));
  await avisarCelular("Pedido #" + p.numero + " pago", brl + " · " + detalhe + ". Já pode produzir.", "moneybag");
  // aviso no celular da cliente, se ela ligou (pela função aviso-pedido; se falhar, o pagamento segue normal)
  const segredo = Deno.env.get("WEBHOOK_SECRET") ?? "";
  if (segredo) {
    await fetch(`${SUPABASE_URL}/functions/v1/aviso-pedido`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-webhook-secret": segredo },
      body: JSON.stringify({ table: "pedidos", record: { id: p.id } }),
    }).catch((e) => console.error("aviso da cliente", e));
  }
  return { ...p, ...mudanca } as Pedido;
}

// Pix: consulta a cobrança no Inter e aplica no pedido
export async function conferirPix(txid: string) {
  const p = await pedidoPorId(idDoTxid(txid));
  if (!p) return null;
  const c = await inter("GET", `/pix/v2/cob/${encodeURIComponent(txid)}`);
  if (c.status !== "CONCLUIDA") return p;
  const pago = (c.pix ?? []).reduce((s: number, x: any) => s + Number(x.valor || 0), 0) || Number(c.valor?.original || 0);
  return marcarPago(p, pago, "Pix · Inter", (c.pix ?? [])[0]?.horario);
}

// Boleto: consulta a cobrança no Inter e aplica no pedido
export async function conferirBoleto(codigo: string) {
  const p = await pedidoPorPagamento("bol:" + codigo);
  if (!p) return null;
  const r = await inter("GET", `/cobranca/v3/cobrancas/${encodeURIComponent(codigo)}`);
  const sit = String(r.cobranca?.situacao ?? "");
  if (sit !== "RECEBIDO" && sit !== "MARCADO_RECEBIDO") return p;
  const pago = Number(r.cobranca?.valorTotalRecebido ?? r.cobranca?.valorNominal ?? 0);
  return marcarPago(p, pago, "Boleto · Inter", r.cobranca?.dataSituacao);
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
