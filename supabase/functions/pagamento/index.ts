// =====================================================================
// pagamento — cobra um pedido do site pelo Banco Inter (Pix e boleto).
//
// O site chama com POST {acao, numero, chave, ...}. "chave" é o código
// secreto que o banco de dados devolveu ao criar o pedido: sem ela
// ninguém paga nem consulta pedido de outra pessoa.
//
// Ações:
//   pagar .... metodo = pix    -> QR Code + Pix copia e cola (vale 1 hora)
//              metodo = boleto -> boleto com Pix (vence em 3 dias)
//   pdf ...... devolve o PDF do boleto do pedido (base64)
//   conferir . pergunta ao Inter se o pagamento já entrou
//              (reserva caso o aviso automático demore)
//
// O valor cobrado é SEMPRE o total calculado pelo banco de dados.
// Publicar:  supabase functions deploy pagamento --no-verify-jwt
// =====================================================================
import QRCode from "npm:qrcode@1.5.4";
import { admin, cors, json, servir, ErroHttp } from "../_shared/comum.ts";
import { inter, PIX_KEY, txidDoPedido, conferirPix, conferirBoleto, cpfValido } from "../_shared/inter.ts";

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const METODO_DO_PEDIDO: Record<string, string> = { pix: "Pix", boleto: "Boleto" };

async function carregarPedido(numero: unknown, chave: unknown) {
  const n = Number(numero);
  const k = texto(chave, 40);
  if (!Number.isInteger(n) || n <= 0 || !/^[0-9a-f-]{36}$/i.test(k)) throw new ErroHttp(400, "Pedido inválido.");
  await admin.rpc("expirar_pedidos_pendentes");
  const { data: p } = await admin.from("pedidos")
    .select("id, numero, status, total, pagamento, pagamento_status, pagamento_id, clientes(nome, email, whatsapp, cep, logradouro, numero, complemento, bairro, cidade, uf)")
    .eq("numero", n).eq("chave", k).eq("origem", "site").maybeSingle();
  if (!p) throw new ErroHttp(404, "Pedido não encontrado.");
  return p as Record<string, any>;
}

// data de hoje + n dias no fuso de Fortaleza (AAAA-MM-DD)
function diaMais(n: number) {
  const d = new Date(Date.now() + n * 864e5);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(d);
}

async function pix(p: Record<string, any>) {
  if (!PIX_KEY) throw new ErroHttp(503, "Pix ainda não configurado. Fale com a gente no WhatsApp.");
  const txid = txidDoPedido(p.id);
  let c: any = null;
  // já existe para este pedido? devolve a mesma cobrança (sem Pix duplicado)
  try { c = await inter("GET", `/pix/v2/cob/${txid}`); } catch { c = null; }
  if (!c || c.status !== "ATIVA" || !c.pixCopiaECola) {
    if (c && c.status === "CONCLUIDA") { await conferirPix(txid); return { status: "aprovado" }; }
    c = await inter("PUT", `/pix/v2/cob/${txid}`, {
      calendario: { expiracao: 3600 },
      valor: { original: Number(p.total).toFixed(2) },
      chave: PIX_KEY,
      solicitacaoPagador: `Pedido Nuvella nº ${p.numero}`,
    });
  }
  if (!c.pixCopiaECola) throw new ErroHttp(502, "O banco não devolveu o código Pix. Tente de novo.");
  await admin.from("pedidos").update({ pagamento: "Pix", pagamento_id: "pix:" + txid }).eq("id", p.id);
  const png = await QRCode.toDataURL(c.pixCopiaECola, { margin: 1, width: 440, errorCorrectionLevel: "M" });
  return { status: "pendente", pix: { codigo: c.pixCopiaECola, qr_base64: String(png).split(",")[1] ?? null } };
}

async function boleto(p: Record<string, any>, b: Record<string, any>) {
  const cpf = texto(b.cpf, 20).replace(/\D/g, "");
  if (!cpfValido(cpf)) throw new ErroHttp(400, "CPF inválido. Confira os números.");
  const cli = p.clientes ?? {};
  const cep = String(cli.cep ?? "").replace(/\D/g, "");
  if (cep.length !== 8 || !cli.logradouro || !cli.cidade) throw new ErroHttp(400, "Para o boleto, o endereço precisa ter CEP, rua e cidade.");
  if (Number(p.total) < 2.5) throw new ErroHttp(400, "O boleto precisa ser de pelo menos R$ 2,50. Use o Pix.");

  let codigo = String(p.pagamento_id ?? "").startsWith("bol:") ? String(p.pagamento_id).slice(4) : "";
  if (!codigo) {
    const zap = String(cli.whatsapp ?? "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
    const criado = await inter("POST", "/cobranca/v3/cobrancas", {
      seuNumero: String(p.numero).slice(-15),
      valorNominal: Number(Number(p.total).toFixed(2)),
      dataVencimento: diaMais(3),
      numDiasAgenda: 1,
      pagador: {
        cpfCnpj: cpf, tipoPessoa: "FISICA",
        nome: texto(cli.nome, 100), endereco: texto(cli.logradouro, 100),
        numero: texto(cli.numero, 10) || "s/n",
        ...(cli.complemento ? { complemento: texto(cli.complemento, 30) } : {}),
        ...(cli.bairro ? { bairro: texto(cli.bairro, 60) } : {}),
        cidade: texto(cli.cidade, 60), uf: (texto(cli.uf, 2) || "CE").toUpperCase(), cep,
        ...(cli.email ? { email: texto(cli.email, 50) } : {}),
        ...(zap.length >= 10 ? { ddd: zap.slice(0, 2), telefone: zap.slice(2, 11) } : {}),
      },
      mensagem: { linha1: `Pedido Nuvella nº ${p.numero}` },
      formasRecebimento: ["BOLETO", "PIX"],
    });
    codigo = String(criado.codigoSolicitacao ?? "");
    if (!codigo) throw new ErroHttp(502, "O banco não confirmou o boleto. Tente de novo.");
    await admin.from("pedidos").update({ pagamento: "Boleto", pagamento_id: "bol:" + codigo }).eq("id", p.id);
  }
  // a emissão é assíncrona: consulta algumas vezes até a linha digitável aparecer
  let r: any = {};
  for (const espera of [0, 800, 1600, 3000]) {
    if (espera) await new Promise((ok) => setTimeout(ok, espera));
    r = await inter("GET", `/cobranca/v3/cobrancas/${encodeURIComponent(codigo)}`).catch(() => r);
    if (r.cobranca?.situacao === "FALHA_EMISSAO") {
      await admin.from("pedidos").update({ pagamento_id: null }).eq("id", p.id);
      throw new ErroHttp(400, "O banco não conseguiu emitir o boleto. Confira o CPF e o endereço.");
    }
    if (r.boleto?.linhaDigitavel) break;
  }
  if (["RECEBIDO", "MARCADO_RECEBIDO"].includes(String(r.cobranca?.situacao))) { await conferirBoleto(codigo); return { status: "aprovado" }; }
  return {
    status: "pendente",
    boleto: {
      linha: r.boleto?.linhaDigitavel ?? null,
      pix: r.pix?.pixCopiaECola ?? null,
      vence: r.cobranca?.dataVencimento ?? diaMais(3),
      pronto: !!r.boleto?.linhaDigitavel,
    },
  };
}

async function pagar(b: Record<string, any>) {
  const p = await carregarPedido(b.numero, b.chave);
  if (p.pagamento_status === "aprovado") return { status: "aprovado" };
  if (p.status === "cancelado") throw new ErroHttp(409, "Esse pedido expirou sem pagamento. Monte o carrinho de novo, por favor.");
  const metodo = texto(b.metodo, 10);
  if (!METODO_DO_PEDIDO[metodo]) throw new ErroHttp(400, "Escolha Pix ou boleto.");
  if (!(Number(p.total) > 0)) throw new ErroHttp(400, "Pedido sem valor.");
  return metodo === "pix" ? pix(p) : boleto(p, b);
}

async function pdf(b: Record<string, any>) {
  const p = await carregarPedido(b.numero, b.chave);
  const id = String(p.pagamento_id ?? "");
  if (!id.startsWith("bol:")) throw new ErroHttp(404, "Este pedido não tem boleto.");
  const r = await inter("GET", `/cobranca/v3/cobrancas/${encodeURIComponent(id.slice(4))}/pdf`);
  if (!r.pdf) throw new ErroHttp(409, "O boleto ainda está sendo emitido. Tente de novo em alguns segundos.");
  return { pdf: String(r.pdf), nome: `boleto-nuvella-${p.numero}.pdf` };
}

async function conferir(b: Record<string, any>) {
  const p = await carregarPedido(b.numero, b.chave);
  if (p.pagamento_status === "aprovado") return { status: "aprovado" };
  if (p.status === "cancelado") return { status: "expirado" };
  const id = String(p.pagamento_id ?? "");
  const atual = id.startsWith("pix:") ? await conferirPix(id.slice(4)) : id.startsWith("bol:") ? await conferirBoleto(id.slice(4)) : null;
  return { status: atual?.pagamento_status ?? "pendente" };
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

servir(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (req.method !== "POST") throw new ErroHttp(405, "Use POST.");
    limitar(req);
    const b = await req.json().catch(() => ({}));
    if (b.acao === "pagar") return json(await pagar(b));
    if (b.acao === "pdf") return json(await pdf(b));
    if (b.acao === "conferir") return json(await conferir(b));
    throw new ErroHttp(400, "Ação desconhecida.");
  } catch (e) {
    const st = e instanceof ErroHttp ? e.status : 500;
    if (st === 500) console.error(e);
    return json({ erro: e instanceof ErroHttp ? e.message : "Erro no pagamento. Tente de novo." }, st);
  }
});
