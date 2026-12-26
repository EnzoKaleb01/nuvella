// =====================================================================
// pagamento — cobra um pedido do site pelo Mercado Pago.
//
// O site chama com POST {acao, numero, chave, ...}. "chave" é o código
// secreto que o banco devolveu ao criar o pedido: sem ela ninguém paga
// nem consulta pedido de outra pessoa.
//
// Ações:
//   pagar .... cria a cobrança: metodo = pix | boleto | cartao
//              pix     -> devolve QR Code e o código copia e cola
//              boleto  -> devolve o link do boleto e a linha digitável
//              cartao  -> recebe SÓ o token do cartão (o número, a
//                         validade e o CVV ficam no Mercado Pago)
//   conferir . pergunta ao Mercado Pago se o pagamento já entrou
//              (reserva caso o aviso automático demore)
//
// O valor cobrado é SEMPRE o total que o banco calculou, nunca um valor
// vindo do navegador.
//
// Segredos: MP_ACCESS_TOKEN (Mercado Pago > Suas integrações > Credenciais)
// Publicar:  supabase functions deploy pagamento --no-verify-jwt
// =====================================================================
import { admin, cors, json, ErroHttp, SUPABASE_URL } from "../_shared/comum.ts";
import { mp, aplicarPagamento, cpfValido, statusDoPedido } from "../_shared/mp.ts";

const BOLETO_ID = Deno.env.get("MP_BOLETO_ID") ?? "bolbradesco";
const AVISO_URL = `${SUPABASE_URL}/functions/v1/pagamento-webhook`;
const METODO_DO_PEDIDO: Record<string, string> = { pix: "Pix", cartao: "Cartão", boleto: "Boleto" };

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function carregarPedido(numero: unknown, chave: unknown) {
  const n = Number(numero);
  const k = texto(chave, 40);
  if (!Number.isInteger(n) || n <= 0 || !/^[0-9a-f-]{36}$/i.test(k)) throw new ErroHttp(400, "Pedido inválido.");
  await admin.rpc("expirar_pedidos_pendentes");
  const { data: p } = await admin.from("pedidos")
    .select("id, numero, status, total, pagamento, pagamento_status, pagamento_id, clientes(nome, email, cep, logradouro, numero, bairro, cidade, uf)")
    .eq("numero", n).eq("chave", k).eq("origem", "site").maybeSingle();
  if (!p) throw new ErroHttp(404, "Pedido não encontrado.");
  return p as Record<string, any>;
}

function separarNome(nome: string) {
  const partes = nome.trim().split(/\s+/);
  return { first_name: partes[0] ?? "Cliente", last_name: partes.slice(1).join(" ") || partes[0] || "Cliente" };
}

// resposta para o site: só o necessário para a tela de pagamento
function resposta(pay: Record<string, any>) {
  const st = statusDoPedido(String(pay.status));
  const r: Record<string, unknown> = { status: st, status_mp: pay.status, detalhe: pay.status_detail ?? null };
  const td = pay.point_of_interaction?.transaction_data;
  if (td?.qr_code) {
    r.pix = { codigo: td.qr_code, qr_base64: td.qr_code_base64 ?? null, expira: pay.date_of_expiration ?? null };
  }
  if (pay.payment_type_id === "ticket") {
    r.boleto = {
      url: pay.transaction_details?.external_resource_url ?? null,
      linha: pay.barcode?.content ?? pay.transaction_details?.digitable_line ?? null,
      vence: pay.date_of_expiration ?? null,
    };
  }
  return r;
}

async function pagar(b: Record<string, any>) {
  const p = await carregarPedido(b.numero, b.chave);
  if (p.pagamento_status === "aprovado") return { status: "aprovado" };
  if (p.status === "cancelado") throw new ErroHttp(409, "Esse pedido expirou sem pagamento. Monte o carrinho de novo, por favor.");

  const metodo = texto(b.metodo, 10);
  if (!METODO_DO_PEDIDO[metodo]) throw new ErroHttp(400, "Forma de pagamento inválida.");
  const total = Math.round(Number(p.total) * 100) / 100;
  if (!(total > 0)) throw new ErroHttp(400, "Pedido sem valor.");

  // Pix ou boleto já gerados para este pedido: devolve o mesmo, sem cobrança duplicada
  if (p.pagamento_id && p.pagamento === METODO_DO_PEDIDO[metodo] && metodo !== "cartao") {
    try {
      const antigo = await mp(`/v1/payments/${encodeURIComponent(p.pagamento_id)}`);
      if (["pending", "in_process"].includes(String(antigo.status))) return resposta(antigo);
    } catch { /* gera outro */ }
  }

  const cli = p.clientes ?? {};
  const email = texto(cli.email, 120);
  if (!email) throw new ErroHttp(400, "O pedido está sem e-mail.");
  const nome = separarNome(texto(cli.nome, 80));
  const base: Record<string, unknown> = {
    transaction_amount: total,
    description: `Pedido Nuvella nº ${p.numero}`,
    external_reference: p.id,
    notification_url: AVISO_URL,
    statement_descriptor: "NUVELLA",
    metadata: { numero: p.numero },
  };
  let corpo: Record<string, unknown>;
  let idem: string;

  if (metodo === "pix") {
    const expira = new Date(Date.now() + 60 * 60 * 1000).toISOString().replace("Z", "-00:00");
    corpo = { ...base, payment_method_id: "pix", date_of_expiration: expira, payer: { email, ...nome } };
    idem = `${p.id}-pix`;
  } else if (metodo === "boleto") {
    const cpf = texto(b.cpf, 20).replace(/\D/g, "");
    if (!cpfValido(cpf)) throw new ErroHttp(400, "CPF inválido. Confira os números.");
    const cep = String(cli.cep ?? "").replace(/\D/g, "");
    if (cep.length !== 8) throw new ErroHttp(400, "Para o boleto, o endereço precisa ter CEP.");
    const vence = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().replace("Z", "-00:00");
    corpo = {
      ...base, payment_method_id: BOLETO_ID, date_of_expiration: vence,
      payer: {
        email, ...nome, identification: { type: "CPF", number: cpf },
        address: {
          zip_code: cep, street_name: texto(cli.logradouro, 120), street_number: texto(cli.numero, 20) || "s/n",
          neighborhood: texto(cli.bairro, 80), city: texto(cli.cidade, 80), federal_unit: texto(cli.uf, 2) || "CE",
        },
      },
    };
    idem = `${p.id}-boleto-${cpf.slice(-4)}`;
  } else {
    // cartão: só o token. Número, validade e CVV nunca chegam aqui.
    const c = b.cartao ?? {};
    const token = texto(c.token, 100);
    const metodoCartao = texto(c.payment_method_id, 40);
    const parcelas = Math.min(12, Math.max(1, Math.floor(Number(c.installments) || 1)));
    if (!token || !metodoCartao) throw new ErroHttp(400, "Dados do cartão incompletos.");
    const doc = c.payer?.identification ?? {};
    const docNum = texto(doc.number, 20).replace(/\D/g, "");
    corpo = {
      ...base, token, payment_method_id: metodoCartao, installments: parcelas,
      issuer_id: c.issuer_id ? String(c.issuer_id).slice(0, 20) : undefined,
      payer: {
        email: texto(c.payer?.email, 120) || email,
        identification: docNum ? { type: texto(doc.type, 10) || "CPF", number: docNum } : undefined,
      },
    };
    idem = `${p.id}-cartao-${token.slice(-24)}`;
  }

  // registra a forma escolhida (a cliente pode trocar de Pix para cartão, por exemplo)
  if (p.pagamento !== METODO_DO_PEDIDO[metodo]) {
    await admin.from("pedidos").update({ pagamento: METODO_DO_PEDIDO[metodo] }).eq("id", p.id);
  }
  const pay = await mp("/v1/payments", { method: "POST", body: JSON.stringify(corpo), idem });
  await aplicarPagamento(pay);
  return resposta(pay);
}

async function conferir(b: Record<string, any>) {
  const p = await carregarPedido(b.numero, b.chave);
  if (p.pagamento_status === "aprovado") return { status: "aprovado" };
  if (p.status === "cancelado") return { status: "expirado" };
  if (!p.pagamento_id) return { status: "pendente" };
  const pay = await mp(`/v1/payments/${encodeURIComponent(p.pagamento_id)}`);
  const atual = await aplicarPagamento(pay);
  return { status: (atual as any)?.pagamento_status ?? statusDoPedido(String(pay.status)) };
}

// limite simples por IP contra abuso (memória da instância)
const tentativas = new Map<string, number[]>();
function limitar(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "?";
  const agora = Date.now();
  const lista = (tentativas.get(ip) ?? []).filter((t) => agora - t < 60_000);
  lista.push(agora);
  tentativas.set(ip, lista);
  if (lista.length > 30) throw new ErroHttp(429, "Muitas tentativas. Espere um minuto.");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (req.method !== "POST") throw new ErroHttp(405, "Use POST.");
    limitar(req);
    const b = await req.json().catch(() => ({}));
    if (b.acao === "pagar") return json(await pagar(b));
    if (b.acao === "conferir") return json(await conferir(b));
    throw new ErroHttp(400, "Ação desconhecida.");
  } catch (e) {
    const st = e instanceof ErroHttp ? e.status : 500;
    if (st === 500) console.error(e);
    return json({ erro: e instanceof ErroHttp ? e.message : "Erro no pagamento. Tente de novo." }, st);
  }
});
