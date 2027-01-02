// =====================================================================
// google — Google Agenda e Google Drive do painel Nuvella.
//
// O painel chama com POST {acao, ...} e o token de login no cabeçalho.
// Ações:
//   status ............. a conta Google está conectada?
//   agendar ............ cria/atualiza o evento de entrega de um pedido
//   sincronizar ........ agenda os pedidos abertos que ainda não têm evento
//   remover_evento ..... tira a entrega de um pedido da agenda
//   listar_eventos ..... próximos eventos da agenda (entregas e compromissos)
//   criar_compromisso .. novo compromisso na agenda
//   enviar_boleto ...... guarda o PDF do boleto no Drive e registra no banco
//   remover_compromisso  apaga um compromisso (não de pedido) da agenda
//   planilha ........... cria/atualiza a planilha "Nuvella — Pedidos" no Google Planilhas
//   desconectar ........ revoga o acesso ao Google
//
// Também aceita o "Database Webhook" do Supabase (INSERT em pedidos),
// com o cabeçalho x-webhook-secret = segredo WEBHOOK_SECRET. Assim todo
// pedido novo do site entra na agenda sozinho.
//
// Publicar:  supabase functions deploy google --no-verify-jwt
// (o login é conferido aqui dentro, para o webhook também funcionar)
// =====================================================================
import {
  admin, cors, json, servir, ErroHttp, usuarioDaRequisicao, exigirAdmin, iguais,
  conexaoGoogle, tokenGoogle, google, Conexao, Usuario,
} from "../_shared/comum.ts";

const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET") ?? "";
const CAL = "https://www.googleapis.com/calendar/v3";
const FUSO = "America/Fortaleza";
const PASTA_BOLETOS = "Nuvella — Boletos";
const MAX_PDF = 5 * 1024 * 1024; // 5 MB

const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function precisaConexao(): Promise<{ con: Conexao; token: string }> {
  const con = await conexaoGoogle();
  if (!con) throw new ErroHttp(409, "Conecte a conta Google na aba Agenda primeiro.");
  return { con, token: await tokenGoogle(con) };
}

// ---------------------------------------------------------------------
// Pedido -> evento da agenda
// ---------------------------------------------------------------------
async function carregarPedido(id: string, usuario: Usuario | null) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ErroHttp(400, "Pedido inválido.");
  const { data: p } = await admin
    .from("pedidos")
    .select("*, clientes(nome, whatsapp), itens_pedido(produto_nome, cor, cor2, qtd, subtotal)")
    .eq("id", id)
    .maybeSingle();
  if (!p) throw new ErroHttp(404, "Pedido não encontrado.");
  // vendedor só mexe nos próprios pedidos (o service_role ignora RLS, então conferimos aqui)
  if (usuario && usuario.papel !== "admin" && p.vendedor_id !== usuario.id) {
    throw new ErroHttp(403, "Esse pedido não é seu.");
  }
  return p;
}

const TIPO_ENTREGA: Record<string, string> = {
  retirada: "Retirada no ateliê", entrega_local: "Entrega em Fortaleza", envio: "Envio pelos Correios",
};
function textoEntrega(p: any): string {
  if (p.entrega_tipo) {
    return `Entrega: ${TIPO_ENTREGA[p.entrega_tipo] ?? p.entrega_tipo}${p.endereco_entrega ? " · " + p.endereco_entrega : ""}`;
  }
  return p.local_entrega === "fora" ? `Entrega: ${p.cidade ?? "fora de Fortaleza"} (frete à parte)` : "Entrega: Fortaleza-CE";
}

function montarEvento(p: any) {
  const itens = (p.itens_pedido ?? []) as any[];
  const qtdTotal = itens.reduce((s, i) => s + i.qtd, 0);
  const linhas = itens.map((i) =>
    `• ${i.qtd}x ${i.produto_nome}${i.cor ? " — " + [i.cor, i.cor2].filter(Boolean).join(" / ") : ""}${i.modelo ? " · " + i.modelo : ""} (${brl(Number(i.subtotal))})`
  );
  const cliente = p.clientes?.nome ?? "Cliente";
  const zap = p.clientes?.whatsapp ? `https://wa.me/${p.clientes.whatsapp}` : "";
  const descricao = [
    `Pedido #${p.numero} — ${cliente}`,
    "",
    ...linhas,
    "",
    `Total: ${brl(Number(p.total))}`,
    p.pagamento ? `Pagamento: ${p.pagamento}` : "",
    textoEntrega(p),
    p.codigo_rastreio ? `Rastreio: ${p.codigo_rastreio}` : "",
    p.observacoes ? `Obs: ${p.observacoes}` : "",
    zap ? `WhatsApp da cliente: ${zap}` : "",
  ].filter((l) => l !== "").join("\n");

  const evento: Record<string, unknown> = {
    summary: `${p.prioridade ? "⚡ " : ""}Entrega #${p.numero} · ${cliente} · ${qtdTotal} ${qtdTotal === 1 ? "peça" : "peças"}`,
    description: descricao,
    colorId: p.prioridade ? "11" : "4", // 11 = vermelho, 4 = rosa (flamingo)
    reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 24 * 60 }] },
    extendedProperties: { private: { toque_pedido: String(p.id) } },
  };

  if (p.entrega_em) {
    const ini = new Date(p.entrega_em);
    const fim = new Date(ini.getTime() + 60 * 60 * 1000);
    evento.start = { dateTime: ini.toISOString(), timeZone: FUSO };
    evento.end = { dateTime: fim.toISOString(), timeZone: FUSO };
  } else if (p.prazo_entrega) {
    const fim = new Date(p.prazo_entrega + "T00:00:00Z");
    fim.setUTCDate(fim.getUTCDate() + 1);
    evento.start = { date: p.prazo_entrega };
    evento.end = { date: fim.toISOString().slice(0, 10) };
  } else {
    return null; // pedido "sem pressa" e sem horário: não vai para a agenda
  }
  return evento;
}

async function agendarPedido(id: string, usuario: Usuario | null, sessao?: { con: Conexao; token: string }) {
  const p = await carregarPedido(id, usuario);
  const { con, token } = sessao ?? (await precisaConexao());
  const cal = `${CAL}/calendars/${encodeURIComponent(con.calendar_id)}/events`;

  // pedido cancelado: remove da agenda
  if (p.status === "cancelado") {
    if (p.google_evento_id) await removerEvento(token, cal, p.google_evento_id);
    await admin.from("pedidos").update({ google_evento_id: null }).eq("id", p.id);
    return { agendado: false, motivo: "cancelado" };
  }

  const evento = montarEvento(p);
  if (!evento) return { agendado: false, motivo: "sem_data" };

  let ev: any = null;
  if (p.google_evento_id) {
    try {
      ev = await google(token, `${cal}/${encodeURIComponent(p.google_evento_id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(evento),
      });
    } catch { ev = null; } // evento apagado na mão: cria outro
  }
  if (!ev) {
    ev = await google(token, cal, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(evento),
    });
  }
  await admin.from("pedidos").update({ google_evento_id: ev.id }).eq("id", p.id);
  return { agendado: true, evento_id: ev.id, link: ev.htmlLink };
}

async function removerEvento(token: string, cal: string, eventoId: string) {
  try {
    await google(token, `${cal}/${encodeURIComponent(eventoId)}`, { method: "DELETE" });
  } catch { /* já não existia */ }
}

// ---------------------------------------------------------------------
// Drive: pasta dos boletos + upload
// ---------------------------------------------------------------------
async function pastaBoletos(con: Conexao, token: string): Promise<string> {
  if (con.drive_pasta_id) {
    try {
      const f = await google(token, `https://www.googleapis.com/drive/v3/files/${con.drive_pasta_id}?fields=id,trashed`);
      if (f && !f.trashed) return con.drive_pasta_id;
    } catch { /* recria */ }
  }
  const pasta = await google(token, "https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: PASTA_BOLETOS, mimeType: "application/vnd.google-apps.folder" }),
  });
  await admin.from("google_conexao").update({ drive_pasta_id: pasta.id }).eq("id", 1);
  return pasta.id;
}

function base64ParaBytes(b64: string): Uint8Array {
  const limpo = b64.replace(/^data:[^,]+,/, "");
  const bin = atob(limpo);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function enviarBoleto(corpo: any, usuario: Usuario) {
  exigirAdmin(usuario);
  const valor = Number(corpo.valor);
  const venc = texto(corpo.vencimento, 10);
  if (!Number.isFinite(valor) || valor < 0 || valor > 1_000_000) throw new ErroHttp(400, "Valor inválido.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(venc)) throw new ErroHttp(400, "Data de vencimento inválida.");
  if (typeof corpo.arquivo_base64 !== "string" || corpo.arquivo_base64.length > MAX_PDF * 1.4) {
    throw new ErroHttp(400, "Envie um PDF de até 5 MB.");
  }
  const bytes = base64ParaBytes(corpo.arquivo_base64);
  // confere a assinatura do arquivo: todo PDF começa com "%PDF"
  if (bytes.length > MAX_PDF || String.fromCharCode(...bytes.slice(0, 4)) !== "%PDF") {
    throw new ErroHttp(400, "O arquivo precisa ser um PDF de até 5 MB.");
  }

  let pedido: any = null;
  let clienteId: string | null = null;
  if (corpo.pedido_id) {
    pedido = await carregarPedido(String(corpo.pedido_id), usuario);
    clienteId = pedido.cliente_id;
  } else if (corpo.cliente_id && /^[0-9a-f-]{36}$/i.test(corpo.cliente_id)) {
    clienteId = corpo.cliente_id;
  }

  const nomeBase = texto(corpo.nome_arquivo, 80).replace(/[^\p{L}\p{N} ._-]/gu, "") ||
    `Boleto ${pedido ? "#" + pedido.numero : ""} ${venc}`.trim();
  const nomeArquivo = nomeBase.toLowerCase().endsWith(".pdf") ? nomeBase : nomeBase + ".pdf";

  const { con, token } = await precisaConexao();
  const pasta = await pastaBoletos(con, token);

  // upload multipart: metadados + conteúdo
  const fronteira = "toque" + crypto.randomUUID();
  const meta = JSON.stringify({ name: nomeArquivo, parents: [pasta], mimeType: "application/pdf" });
  const enc = new TextEncoder();
  const partes = [
    enc.encode(`--${fronteira}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`),
    enc.encode(`--${fronteira}\r\nContent-Type: application/pdf\r\n\r\n`),
    bytes,
    enc.encode(`\r\n--${fronteira}--`),
  ];
  const corpoUpload = new Blob(partes as BlobPart[]);
  const arq = await google(
    token,
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink",
    { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${fronteira}` }, body: corpoUpload },
  );

  const { data: boleto, error } = await admin.from("boletos").insert({
    pedido_id: pedido?.id ?? null,
    cliente_id: clienteId,
    valor,
    vencimento: venc,
    nome_arquivo: nomeArquivo,
    drive_file_id: arq.id,
    drive_link: arq.webViewLink,
    criado_por: usuario.id,
  }).select().single();
  if (error) throw new ErroHttp(500, "Boleto enviado ao Drive, mas não consegui registrar no banco.");

  // lembrete do vencimento na agenda (dia inteiro)
  if (corpo.lembrete !== false) {
    const fim = new Date(venc + "T00:00:00Z");
    fim.setUTCDate(fim.getUTCDate() + 1);
    try {
      await google(token, `${CAL}/calendars/${encodeURIComponent(con.calendar_id)}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: `Vence boleto${pedido ? " #" + pedido.numero : ""} · ${brl(valor)}`,
          description: `Arquivo no Drive: ${arq.webViewLink}`,
          start: { date: venc },
          end: { date: fim.toISOString().slice(0, 10) },
          colorId: "5",
        }),
      });
    } catch { /* o boleto já foi salvo; lembrete é extra */ }
  }
  return { boleto };
}

// ---------------------------------------------------------------------
// Roteador
// ---------------------------------------------------------------------

// ---------------------------------------------------------------------
// Google Planilhas: "Nuvella — Pedidos" (aba Pedidos + aba Itens).
// Escopo drive.file: o painel só enxerga a planilha que ele mesmo criou.
// ---------------------------------------------------------------------
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
const STATUS_TXT: Record<string, string> = { novo: "Novo pedido", em_andamento: "Em produção", pronto: "Pronto", enviado: "Enviado", concluido: "Concluído", cancelado: "Cancelado" };
const PAG_TXT: Record<string, string> = { pendente: "Aguardando pagamento", aprovado: "Pago", expirado: "Expirou", estornado: "Estornado", recusado: "Recusado" };
// impede que um texto vire fórmula na planilha
const cel = (v: unknown) => { const s = v == null ? "" : String(v); return /^[=+\-@]/.test(s) ? "'" + s : s; };
const dataBR = (iso: string | null) => iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: FUSO }) : "";

async function sincronizarPlanilha() {
  const { con, token } = await precisaConexao();
  let id = (con as Conexao & { planilha_id?: string | null }).planilha_id ?? null;
  if (id) {
    // a planilha pode ter sido apagada no Drive: confere antes de usar
    const r = await fetch(`${SHEETS}/${id}?fields=spreadsheetId`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) id = null;
  }
  if (!id) {
    const nova = await google(token, SHEETS, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ properties: { title: "Nuvella — Pedidos", locale: "pt_BR", timeZone: FUSO },
        sheets: [{ properties: { title: "Pedidos", gridProperties: { frozenRowCount: 1 } } }, { properties: { title: "Itens", gridProperties: { frozenRowCount: 1 } } }] }),
    });
    id = nova.spreadsheetId as string;
    await admin.from("google_conexao").update({ planilha_id: id }).eq("id", 1);
  }
  const { data: pedidos } = await admin.from("pedidos")
    .select("numero, criado_em, status, pagamento, pagamento_status, pago_em, total, prazo_entrega, entrega_em, entrega_tipo, endereco_entrega, observacoes, origem, clientes(nome, whatsapp), itens_pedido(produto_nome, cor, cor2, modelo, qtd, preco_unit, subtotal)")
    .order("numero", { ascending: false }).limit(5000);
  const lp: unknown[][] = [["Nº", "Data", "Cliente", "WhatsApp", "Situação", "Pagamento", "Pago em", "Total (R$)", "Entrega marcada", "Prazo", "Endereço", "Origem", "Observações"]];
  const li: unknown[][] = [["Nº", "Data", "Cliente", "Produto", "Cor", "Cor 2", "Modelo", "Qtd", "Unitário (R$)", "Subtotal (R$)", "Situação"]];
  for (const p of (pedidos ?? []) as any[]) {
    const cli = p.clientes ?? {};
    lp.push([p.numero, dataBR(p.criado_em), cel(cli.nome), cel(cli.whatsapp), STATUS_TXT[p.status] ?? p.status,
      [p.pagamento, PAG_TXT[p.pagamento_status] ?? ""].filter(Boolean).join(" · "), dataBR(p.pago_em), Number(p.total),
      dataBR(p.entrega_em), p.prazo_entrega ?? "", cel(p.endereco_entrega), p.origem === "site" ? "Site" : "Painel", cel(p.observacoes)]);
    for (const i of p.itens_pedido ?? []) {
      li.push([p.numero, dataBR(p.criado_em), cel(cli.nome), cel(i.produto_nome), cel(i.cor), cel(i.cor2), cel(i.modelo), i.qtd, Number(i.preco_unit), Number(i.subtotal), STATUS_TXT[p.status] ?? p.status]);
    }
  }
  for (const [aba, linhas] of [["Pedidos", lp], ["Itens", li]] as const) {
    await google(token, `${SHEETS}/${id}/values/${encodeURIComponent(aba)}:clear`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    await google(token, `${SHEETS}/${id}/values/${encodeURIComponent(aba + "!A1")}?valueInputOption=RAW`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ values: linhas }),
    });
  }
  return { planilha: `https://docs.google.com/spreadsheets/d/${id}/edit`, pedidos: lp.length - 1, itens: li.length - 1 };
}

servir(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    if (req.method !== "POST") throw new ErroHttp(405, "Método não permitido.");
    const tamanho = Number(req.headers.get("content-length") ?? 0);
    if (tamanho > MAX_PDF * 1.5) throw new ErroHttp(413, "Arquivo grande demais.");
    const corpo = await req.json().catch(() => ({}));

    // ----- Webhook do banco: pedido novo -> agenda -----
    const segredo = req.headers.get("x-webhook-secret");
    if (segredo !== null) {
      if (!iguais(segredo, WEBHOOK_SECRET)) throw new ErroHttp(401, "Webhook não autorizado.");
      if (corpo?.table !== "pedidos" || !corpo?.record?.id) return json({ ignorado: true });
      if (!(await conexaoGoogle())) return json({ ignorado: true, motivo: "google_desconectado" });
      return json(await agendarPedido(String(corpo.record.id), null));
    }

    // ----- Chamadas do painel (precisa estar logado) -----
    const usuario = await usuarioDaRequisicao(req);
    const acao = texto(corpo.acao, 30);

    switch (acao) {
      case "status": {
        const con = await conexaoGoogle();
        return json({ conectado: !!con, email: con?.email ?? null, calendario: con?.calendar_id ?? null });
      }

      case "agendar":
        return json(await agendarPedido(String(corpo.pedido_id ?? ""), usuario));

      case "sincronizar": {
        const sessao = await precisaConexao();
        let q = admin.from("pedidos").select("id")
          .is("google_evento_id", null)
          .in("status", ["novo", "em_andamento", "pronto", "enviado"])
          .or("prazo_entrega.not.is.null,entrega_em.not.is.null")
          .order("criado_em", { ascending: true })
          .limit(25);
        if (usuario.papel !== "admin") q = q.eq("vendedor_id", usuario.id);
        const { data } = await q;
        let agendados = 0;
        for (const p of data ?? []) {
          const r = await agendarPedido(p.id, usuario, sessao);
          if (r.agendado) agendados++;
        }
        return json({ agendados });
      }

      case "remover_evento": {
        const p = await carregarPedido(String(corpo.pedido_id ?? ""), usuario);
        if (p.google_evento_id) {
          const { con, token } = await precisaConexao();
          await removerEvento(token, `${CAL}/calendars/${encodeURIComponent(con.calendar_id)}/events`, p.google_evento_id);
          await admin.from("pedidos").update({ google_evento_id: null }).eq("id", p.id);
        }
        return json({ removido: true });
      }

      case "listar_eventos": {
        const { con, token } = await precisaConexao();
        const de = new Date(texto(corpo.de, 30) || Date.now());
        const ate = new Date(texto(corpo.ate, 30) || Date.now() + 30 * 864e5);
        if (isNaN(+de) || isNaN(+ate) || +ate - +de > 400 * 864e5) throw new ErroHttp(400, "Período inválido.");
        const params = new URLSearchParams({
          timeMin: de.toISOString(), timeMax: ate.toISOString(),
          singleEvents: "true", orderBy: "startTime", maxResults: "250", timeZone: FUSO,
        });
        const d = await google(token, `${CAL}/calendars/${encodeURIComponent(con.calendar_id)}/events?${params}`);
        const eventos = (d.items ?? []).map((e: any) => ({
          id: e.id,
          titulo: e.summary ?? "(sem título)",
          inicio: e.start?.dateTime ?? e.start?.date,
          fim: e.end?.dateTime ?? e.end?.date,
          dia_inteiro: !!e.start?.date,
          link: e.htmlLink,
          pedido_id: e.extendedProperties?.private?.toque_pedido ?? null,
        }));
        return json({ eventos });
      }

      case "criar_compromisso": {
        const titulo = texto(corpo.titulo, 120);
        const ini = new Date(texto(corpo.inicio, 40));
        const fim = new Date(texto(corpo.fim, 40) || +ini + 3600_000);
        if (!titulo) throw new ErroHttp(400, "Dê um título ao compromisso.");
        if (isNaN(+ini) || isNaN(+fim) || +fim <= +ini) throw new ErroHttp(400, "Confira o horário de início e fim.");
        const { con, token } = await precisaConexao();
        const ev = await google(token, `${CAL}/calendars/${encodeURIComponent(con.calendar_id)}/events`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            summary: titulo,
            description: texto(corpo.descricao, 1000),
            start: { dateTime: ini.toISOString(), timeZone: FUSO },
            end: { dateTime: fim.toISOString(), timeZone: FUSO },
          }),
        });
        return json({ id: ev.id, link: ev.htmlLink });
      }

      case "remover_compromisso": {
        // apaga um compromisso criado pelo painel (as entregas dos pedidos saem pelo próprio pedido)
        exigirAdmin(usuario);
        const id = texto(corpo.evento_id, 200);
        if (!/^[a-zA-Z0-9_-]{5,200}$/.test(id)) throw new ErroHttp(400, "Evento inválido.");
        const { con, token } = await precisaConexao();
        const url = `${CAL}/calendars/${encodeURIComponent(con.calendar_id)}/events/${encodeURIComponent(id)}`;
        const ev = await google(token, url);
        if (ev.extendedProperties?.private?.toque_pedido) throw new ErroHttp(400, "Esse evento é de um pedido: mude o dia da entrega no próprio pedido.");
        await removerEvento(token, `${CAL}/calendars/${encodeURIComponent(con.calendar_id)}/events`, id);
        return json({ removido: true });
      }

      case "planilha":
        exigirAdmin(usuario);
        return json(await sincronizarPlanilha());

      case "enviar_boleto":
        return json(await enviarBoleto(corpo, usuario));

      case "desconectar": {
        exigirAdmin(usuario);
        const con = await conexaoGoogle();
        if (con) {
          await fetch("https://oauth2.googleapis.com/revoke", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ token: con.refresh_token }),
          }).catch(() => {});
          await admin.from("google_conexao").delete().eq("id", 1);
        }
        return json({ conectado: false });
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
