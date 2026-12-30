/* =========================================================
   PAINEL NUVELLA — lógica
   - Dados no Supabase (só a anon key + login; o RLS decide o que
     cada pessoa vê). Totais e preços são calculados no banco.
   - Google Agenda, Planilhas e Drive passam pela Edge Function
     "google". Os tokens ficam
     só no servidor (segredos do Supabase), nunca aqui.
   - Só a administradora muda a situação do pedido (o banco também
     confere, no gatilho proteger_status).
   - Todo texto vindo do banco entra na tela com textContent
     (função h), nunca com innerHTML.
   - Abra com ?demo para ver com dados de exemplo, sem banco.
   ========================================================= */
(() => {
"use strict";

const CFG = window.CONFIG_PAINEL || {};
const DEMO = CFG.DEMO === true || new URLSearchParams(location.search).has("demo");

/* ---------------------------------------------------------
   Utilidades
   --------------------------------------------------------- */
const $ = (s, r = document) => r.querySelector(s);

// Cria elementos com segurança: strings viram textContent.
function h(tag, props, ...filhos) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "value") el.value = v;
      else if (k === "checked" || k === "selected" || k === "disabled") el[k] = !!v;
      else if (k === "style") el.setAttribute("style", v);
      else el.setAttribute(k, v === true ? "" : v);
    }
  }
  for (const f of filhos.flat(Infinity)) {
    if (f === null || f === undefined || f === false) continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return el;
}

// Ícones Lucide (SVG fixo, sem dados do usuário)
const ICONES = {
  visao: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  pedidos: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  planilha: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  clientes: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  produtos: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5"/>',
  agenda: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  boletos: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M10 9H8M16 13H8M16 17H8"/>',
  sair: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  relogio: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  alerta: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  busca: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
  imprimir: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  conversa: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/>',
  raio: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  link: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  sync: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
  lixo: '<path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  lapis: '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>',
  caminhao: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
  foto: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  estrela: '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
  funil: '<path d="M3 4h18l-7 8.5V19l-4 2v-8.5z"/>',
  sino: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  instalar: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 6v8M9 11l3 3 3-3M10 18h4"/>',
  usuario: '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
  coracao: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  ordenar: '<path d="m21 16-4 4-4-4M17 20V4M3 8l4-4 4 4M7 4v16"/>'
};
function ic(nome, extra) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", "ic" + (extra ? " " + extra : ""));
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = ICONES[nome] || "";
  return s;
}

const fmtBRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const brl = (v) => fmtBRL.format(Number(v) || 0);
const fmtInt = new Intl.NumberFormat("pt-BR");
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

// Data "YYYY-MM-DD" sem pular dia por causa do fuso
function dataLocal(iso) {
  if (!iso) return null;
  const [a, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(a, m - 1, d);
}
function fmtData(iso) {
  const d = dataLocal(iso);
  return d ? d.toLocaleDateString("pt-BR") : "—";
}
function fmtDataHora(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}
function hojeISO() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function mesChave(isoOuDate) {
  const d = isoOuDate instanceof Date ? isoOuDate : new Date(isoOuDate);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}
function diasAte(iso) {
  const d = dataLocal(iso); if (!d) return null;
  const hoje = dataLocal(hojeISO());
  return Math.round((d - hoje) / 864e5);
}
function soDigitos(s) { return String(s || "").replace(/\D/g, ""); }
function normalizaZap(s) {
  let d = soDigitos(s);
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return /^55\d{10,11}$/.test(d) ? d : null;
}
function fmtZap(d) {
  if (!d) return "—";
  const m = String(d).match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : d;
}
function linkZap(numero, texto) {
  return "https://wa.me/" + soDigitos(numero) + (texto ? "?text=" + encodeURIComponent(texto) : "");
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function mensagemErro(e) {
  const m = (e && (e.message || e.erro || e.error_description)) || String(e || "");
  if (/Failed to fetch|NetworkError/i.test(m)) return "Sem conexão com o servidor. Confira a internet.";
  if (/Invalid login credentials/i.test(m)) return "E-mail ou senha incorretos.";
  if (/JWT|expired/i.test(m)) return "Sua sessão expirou. Entre de novo.";
  if (/row-level security|permission denied/i.test(m)) return "Você não tem permissão para isso.";
  if (/administradora pode mudar/i.test(m)) return "Só a administradora pode mudar a situação do pedido.";
  if (/rate limit|too many/i.test(m)) return "Muitas tentativas. Espere um pouco e tente de novo.";
  return m || "Algo deu errado. Tente de novo.";
}

const STATUS = {
  novo:         { rot: "Novo pedido",  ic: "pedidos", cor: "#8A3A5C" },
  em_andamento: { rot: "Em produção",  ic: "relogio", cor: "#0E6B72" },
  pronto:       { rot: "Pronto",       ic: "check",   cor: "#5B4BA8" },
  enviado:      { rot: "Enviado",      ic: "caminhao",    cor: "#B7791F" },
  concluido:    { rot: "Concluído",    ic: "check",   cor: "#2F7D5B" },
  cancelado:    { rot: "Cancelado",    ic: "x",       cor: "#6B6168" }
};
const ABERTOS = ["novo", "em_andamento", "pronto", "enviado"];
/* "Atrasado" não é mais um status: é um aviso calculado
   (prazo vencido e pedido ainda em aberto). */
function estaAtrasado(p) {
  return ["novo", "em_andamento", "pronto"].includes(p.status) && !!p.prazo_entrega && diasAte(p.prazo_entrega) < 0;
}
function etiqueta(status) {
  const s = STATUS[status] || { rot: status, ic: "relogio" };
  return h("span", { class: "etq " + status }, ic(s.ic), s.rot);
}
function seloAtraso(p) {
  return estaAtrasado(p) ? h("span", { class: "etq atrasado", title: "Prazo vencido" }, ic("alerta"), "Atrasado") : null;
}
// A Nuvella entrega em todo o Ceará (30/12) e o pedido só vale com o pagamento confirmado.
const ENTREGA = { entrega_local: "Entrega no Ceará" };
const PAG_SITE = { pendente: "aguardando pagamento", aprovado: "pago", expirado: "expirou sem pagamento", estornado: "estornado", recusado: "recusado" };
const textoPagamento = (p) => !p.pagamento ? "—" : p.pagamento_status
  ? [p.pagamento, PAG_SITE[p.pagamento_status], p.pagamento_detalhe, p.pago_em ? "em " + fmtDataHora(p.pago_em) : ""].filter(Boolean).join(" · ")
  : p.pagamento;
// pedido que ainda espera o Pix/boleto cair (não produzir)
const aguardandoPagamento = (p) => p.pagamento_status === "pendente" && p.status !== "cancelado";
// pedido que vale: pago pelo site ou lançado no painel
const confirmado = (p) => p.status !== "cancelado" && (!p.pagamento_status || p.pagamento_status === "aprovado");
// etapas que a cliente vê no acompanhamento
const ETAPAS = ["novo", "em_andamento", "pronto", "enviado", "concluido"];
function trilha(p) {
  const i = ETAPAS.indexOf(p.status);
  return h("div", { class: "trilha", role: "img", "aria-label": "Etapa " + (i + 1) + " de " + ETAPAS.length },
    ETAPAS.map((_, k) => h("i", { class: p.status === "cancelado" ? "cancel" : k <= i ? "on" : "" })));
}
// selo do pagamento online (pedidos do site): só produza o que está pago
function seloPagamento(p) {
  if (p.pagamento_status === "aprovado") return h("span", { class: "etq pago", title: p.pagamento_detalhe || "Pago pelo site" }, "Pago");
  if (p.pagamento_status === "pendente" && p.status !== "cancelado") return h("span", { class: "etq pag-pend", title: "Não comece a produção ainda" }, "Aguardando pagamento");
  if (p.pagamento_status === "estornado") return h("span", { class: "etq atrasado" }, "Estornado");
  return null;
}
function textoEntrega(p) {
  return "Entrega no Ceará" + (p.endereco_entrega ? " · " + p.endereco_entrega : "");
}

/* ---------------------------------------------------------
   Avisos (toast)
   --------------------------------------------------------- */
function avisar(texto, tipo) {
  const el = h("div", { class: "aviso" + (tipo ? " " + tipo : ""), role: tipo === "erro" ? "alert" : "status" },
    ic(tipo === "erro" ? "alerta" : tipo === "novo" ? "pedidos" : "check"), h("span", { text: texto }));
  $("#avisos").append(el);
  setTimeout(() => el.remove(), tipo === "erro" ? 7000 : 4500);
}

/* ---------------------------------------------------------
   Camada de dados: Supabase de verdade
   --------------------------------------------------------- */
function criarApiSupabase() {
  if (!window.supabase || !window.supabase.createClient) throw new Error("A biblioteca do Supabase não carregou.");
  const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true }
  });
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  const SELECT_PEDIDO = "*, clientes(id, nome, whatsapp, cidade, email), itens_pedido(*)";

  return {
    async sessao() { return ok(await sb.auth.getSession()).session; },
    async entrar(email, senha) { return ok(await sb.auth.signInWithPassword({ email, password: senha })); },
    // link de troca de senha chega no e-mail e volta para este painel
    async esqueciSenha(email) { ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname + "#conta" })); },
    async trocarSenha(senha) { ok(await sb.auth.updateUser({ password: senha })); },
    async sair() { await sb.auth.signOut(); },
    aoMudarSessao(cb) { sb.auth.onAuthStateChange((ev, sessao) => cb(ev, sessao)); },
    async perfil(id) { return ok(await sb.from("perfis").select("id, nome, papel").eq("id", id).single()); },

    async pedidos() {
      return ok(await sb.from("pedidos").select(SELECT_PEDIDO).order("criado_em", { ascending: false }).limit(3000));
    },
    async pedido(id) { return ok(await sb.from("pedidos").select(SELECT_PEDIDO).eq("id", id).single()); },
    async atualizarPedido(id, campos) {
      ok(await sb.from("pedidos").update(campos).eq("id", id));
      return this.pedido(id);
    },
    async criarPedido(d, usuarioId) {
      let clienteId = d.cliente_id;
      if (!clienteId) {
        const c = ok(await sb.from("clientes").insert({ nome: d.novo_cliente.nome, whatsapp: d.novo_cliente.whatsapp, cidade: d.cidade || null }).select("id").single());
        clienteId = c.id;
      }
      const p = ok(await sb.from("pedidos").insert({
        cliente_id: clienteId, vendedor_id: usuarioId, origem: "painel",
        prazo_tipo: d.prazo_entrega ? "data" : "flexivel", prazo_entrega: d.prazo_entrega || null,
        entrega_em: d.entrega_em || null, prioridade: d.prioridade, pagamento: d.pagamento || null,
        entrega_tipo: "entrega_local", endereco_entrega: d.endereco_entrega || null,
        local_entrega: "fortaleza", cidade: d.cidade || null, observacoes: d.observacoes || null
      }).select("id").single());
      const itens = d.itens.map((i) => ({
        pedido_id: p.id, produto_id: i.produto_id, produto_nome: i.produto_nome,
        cor: i.cor || null, cor2: i.cor2 || null, modelo: i.modelo || null, qtd: i.qtd, atacado: i.atacado, preco_unit: i.preco_unit || 0
      }));
      ok(await sb.from("itens_pedido").insert(itens));
      return this.pedido(p.id);
    },
    async clientes() { return ok(await sb.from("clientes").select("*").order("nome")); },
    async salvarCliente(c) {
      const dados = { nome: c.nome, whatsapp: c.whatsapp, cidade: c.cidade || null, observacoes: c.observacoes || null,
        email: c.email || null, cep: c.cep || null, logradouro: c.logradouro || null, numero: c.numero || null,
        complemento: c.complemento || null, bairro: c.bairro || null, uf: c.uf || null };
      if (c.id) return ok(await sb.from("clientes").update(dados).eq("id", c.id).select().single());
      return ok(await sb.from("clientes").insert(dados).select().single());
    },
    async produtos() { return ok(await sb.from("produtos").select("*").order("ordem").order("nome")); },
    async salvarProduto(p) {
      const dados = { codigo: p.codigo, nome: p.nome, preco: p.preco, preco_atacado: p.preco_atacado, atacado_min: p.atacado_min, ativo: p.ativo,
        descricao: p.descricao || null, categoria: p.categoria, estoque: p.estoque, foto_url: p.foto_url || null,
        cores: p.cores || [], modelos: p.modelos || [], duas_cores: !!p.duas_cores, destaque: !!p.destaque, ordem: p.ordem };
      if (p.id) return ok(await sb.from("produtos").update(dados).eq("id", p.id).select().single());
      return ok(await sb.from("produtos").insert(dados).select().single());
    },
    async excluirProduto(id) { ok(await sb.from("produtos").delete().eq("id", id)); },
    async opinioes() { return ok(await sb.from("avaliacoes_loja").select("*").order("criado_em", { ascending: false }).limit(500)); },
    async mudarOpiniao(id, campos) { return ok(await sb.from("avaliacoes_loja").update(campos).eq("id", id).select().single()); },
    async excluirOpiniao(id) {
      // apaga também as fotos/vídeo da opinião
      const { data } = await sb.storage.from("opinioes").list(id);
      if (data && data.length) await sb.storage.from("opinioes").remove(data.map((f) => id + "/" + f.name));
      ok(await sb.from("avaliacoes_loja").delete().eq("id", id));
    },
    async midiasOpiniao(id) {
      const { data } = await sb.storage.from("opinioes").list(id);
      if (!data || !data.length) return [];
      const caminhos = data.map((f) => id + "/" + f.name);
      const { data: links } = await sb.storage.from("opinioes").createSignedUrls(caminhos, 3600);
      return data.map((f, i) => ({ url: links && links[i] && links[i].signedUrl, tipo: (f.metadata && f.metadata.mimetype) || "" })).filter((m) => m.url);
    },
    async avisarCliente(pedidoId) { return this.funcao("aviso-pedido", { acao: "enviar", pedido_id: pedidoId }); },
    /* foto vai para o bucket público "produtos" (só admin envia, pelas políticas do Storage) */
    async enviarFoto(arquivo, codigo) {
      const ext = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" }[arquivo.type];
      if (!ext) throw new Error("Use foto WebP, JPG ou PNG.");
      if (arquivo.size > 2 * 1024 * 1024) throw new Error("A foto passa de 2 MB. Diminua antes de enviar.");
      const caminho = String(codigo).replace(/[^a-z0-9-]/gi, "") + "-" + Date.now() + "." + ext;
      ok(await sb.storage.from("produtos").upload(caminho, arquivo, { contentType: arquivo.type, upsert: false }));
      return sb.storage.from("produtos").getPublicUrl(caminho).data.publicUrl;
    },
    async resumoMensal(meses) { return ok(await sb.rpc("resumo_mensal", { meses })); },
    // linha do tempo do pedido (gravada pelo banco a cada mudança)
    async historico(pedidoId) {
      return ok(await sb.from("pedidos_historico").select("status, pagamento_status, entrega_em, criado_em, perfis(nome)").eq("pedido_id", pedidoId).order("criado_em"));
    },
    async funcao(nome, corpo) {
      const { data, error } = await sb.functions.invoke(nome, { body: corpo });
      if (error) {
        let msg = error.message;
        try { const c = await error.context.json(); if (c && c.erro) msg = c.erro; } catch (_) {}
        throw new Error(msg);
      }
      return data;
    },
    async google(acao, dados) { return this.funcao("google", Object.assign({ acao }, dados || {})); },
    async funil(de, ate) { return ok(await sb.rpc("funil_trafego", { p_de: de, p_ate: ate })); },
    async googleConectar() {
      const { data, error } = await sb.functions.invoke("google-oauth", { body: { acao: "iniciar" } });
      if (error) {
        let msg = error.message;
        try { const corpo = await error.context.json(); if (corpo && corpo.erro) msg = corpo.erro; } catch (_) {}
        throw new Error(msg);
      }
      return data.url;
    },
    aoNovoPedido(cb) {
      sb.channel("pedidos-painel")
        .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" }, (p) => cb(p))
        .subscribe();
    }
  };
}

/* ---------------------------------------------------------
   Camada de dados: DEMONSTRAÇÃO (?demo) — tudo em memória
   --------------------------------------------------------- */
function criarApiDemo() {
  let semente = 7;
  const rnd = () => { semente = (semente * 16807) % 2147483647; return (semente - 1) / 2147483646; };
  const escolhe = (a) => a[Math.floor(rnd() * a.length)];
  const uuid = () => "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(rnd() * 16).toString(16));

  // mesmo catálogo da loja (catalogo-base.js), quando disponível
  const base = (window.CATALOGO_BASE && window.CATALOGO_BASE.length) ? window.CATALOGO_BASE : [
    { codigo: "simples", nome: "Touca Simples", preco: 10, preco_atacado: 12, atacado_min: 10, categoria: "simples", estoque: 20, cores: ["Rosa bebê", "Lilás"], modelos: ["Padrão"], ativo: true }
  ];
  const produtos = base.map((p) => Object.assign({ id: uuid(), descricao: "", cores: [], modelos: [], duas_cores: false, destaque: false, ordem: 100, ativo: true }, JSON.parse(JSON.stringify(p))));
  const nomes = ["Ana (exemplo)", "Bia (exemplo)", "Carla (exemplo)", "Dani (exemplo)", "Eva (exemplo)", "Fran (exemplo)", "Gabi (exemplo)", "Helô (exemplo)", "Iara (exemplo)", "Júlia (exemplo)", "Lara (exemplo)", "Mila (exemplo)", "Nina (exemplo)", "Olga (exemplo)"];
  const clientes = nomes.map((n, i) => ({ id: uuid(), nome: n, whatsapp: "55859900000" + String(i).padStart(2, "0"), cidade: "Fortaleza - CE", criado_em: new Date(Date.now() - 200 * 864e5).toISOString() }));
  const cores = ["Rosa bebê", "Lilás", "Vinho", "Nude", "Petróleo", "Preto", "Dourado", "Rosa antigo"];
  const pedidos = [];
  let numero = 1001;
  const agora = new Date();
  for (let k = 0; k < 74; k++) {
    const diasAtras = Math.floor(Math.pow(rnd(), 1.4) * 175);
    const criado = new Date(agora.getTime() - diasAtras * 864e5 - rnd() * 864e5 * 0.9);
    const cli = escolhe(clientes);
    const itens = [];
    const nItens = rnd() < 0.7 ? 1 : 2;
    for (let j = 0; j < nItens; j++) {
      const p = escolhe(produtos);
      const atacado = rnd() < 0.12;
      const qtd = atacado ? 10 + Math.floor(rnd() * 15) : 1 + Math.floor(rnd() * 3);
      const preco = atacado && p.preco_atacado ? Math.min(p.preco, p.preco_atacado) : p.preco;
      itens.push({ id: uuid(), produto_id: p.id, produto_nome: p.nome, cor: p.cores.length ? escolhe(cores) : null, cor2: p.duas_cores ? escolhe(cores) : null, modelo: p.modelos[0] || null, qtd, atacado, preco_unit: preco, subtotal: qtd * preco });
    }
    const temData = rnd() < 0.65;
    const prazo = temData ? new Date(criado.getTime() + (3 + Math.floor(rnd() * 12)) * 864e5) : null;
    const prazoISO = prazo ? mesChave(prazo) + "-" + String(prazo.getDate()).padStart(2, "0") : null;
    let status = "concluido";
    if (diasAtras < 3) status = "novo";
    else if (diasAtras < 6) status = "em_andamento";
    else if (diasAtras < 9) status = "pronto";
    else if (diasAtras < 14) status = "enviado";
    if (rnd() < 0.06) status = "cancelado";
    pedidos.push({
      id: uuid(), numero: numero++, cliente_id: cli.id, vendedor_id: null, origem: rnd() < 0.8 ? "site" : "painel",
      status, prazo_tipo: temData ? "data" : "flexivel", prazo_entrega: prazoISO,
      prioridade: rnd() < 0.15, local_entrega: cli.cidade.startsWith("Fortaleza") ? "fortaleza" : "fora",
      entrega_tipo: "entrega_local",
      endereco_entrega: "Rua Exemplo, " + (100 + k) + ", Aldeota, Fortaleza - CE",
      codigo_rastreio: null,
      cidade: cli.cidade, pagamento: escolhe(["Pix", "Pix", "Pix", "Boleto"]), entrega_em: diasAtras < 9 && rnd() < 0.5 ? new Date(agora.getTime() + (1 + Math.floor(rnd() * 5)) * 864e5 + 14 * 3600e3).toISOString() : null, observacoes: rnd() < 0.3 ? "Tamanho G, cabelo cacheado (exemplo)" : null,
      total: itens.reduce((s, i) => s + i.subtotal, 0), google_evento_id: null, criado_em: criado.toISOString(),
      clientes: cli, itens_pedido: itens
    });
  }
  // numera na ordem em que os pedidos chegaram
  pedidos.sort((a, b) => a.criado_em.localeCompare(b.criado_em)).forEach((p, i) => { p.numero = 1001 + i; });
  pedidos.reverse();
  // pagamento online dos pedidos do site (exemplo)
  pedidos.forEach((p) => {
    if (p.origem !== "site") return;
    p.pagamento_status = p.status === "cancelado" ? "expirado" : p.status === "novo" && rnd() < 0.4 ? "pendente" : "aprovado";
    if (p.pagamento_status === "aprovado") { p.pagamento_detalhe = p.pagamento + " · Inter"; p.pago_em = p.criado_em; }
  });
  // linha do tempo de exemplo: cada pedido passou pelas etapas até a atual
  const historicos = new Map();
  pedidos.forEach((p) => {
    const t0 = new Date(p.criado_em).getTime();
    const linhas = [{ status: "novo", pagamento_status: p.origem === "site" ? "pendente" : null, criado_em: p.criado_em }];
    if (p.pagamento_status === "aprovado") linhas.push({ status: "novo", pagamento_status: "aprovado", criado_em: new Date(t0 + 9 * 60e3).toISOString() });
    const ate = p.status === "cancelado" ? 0 : ETAPAS.indexOf(p.status);
    for (let k = 1; k <= ate; k++) linhas.push({ status: ETAPAS[k], pagamento_status: p.pagamento_status || null, criado_em: new Date(t0 + k * 1.6 * 864e5).toISOString(), perfis: { nome: "Demonstração" } });
    if (p.status === "cancelado") linhas.push({ status: "cancelado", pagamento_status: p.pagamento_status || null, criado_em: new Date(t0 + 864e5).toISOString() });
    historicos.set(p.id, linhas);
  });
  // compromissos de exemplo na "Google Agenda" (fora dos pedidos)
  const emDias = (n, h, m) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, m || 0, 0, 0); return d.toISOString(); };
  const eventos = [
    { id: "ex1", titulo: "Comprar cetim no centro (exemplo)", inicio: emDias(1, 9), fim: emDias(1, 11), dia_inteiro: false },
    { id: "ex2", titulo: "Gravar Reels das toucas novas (exemplo)", inicio: emDias(3, 15), fim: emDias(3, 16), dia_inteiro: false },
    { id: "ex3", titulo: "Pagar fornecedor (exemplo)", inicio: emDias(-4, 10), fim: emDias(-4, 10, 30), dia_inteiro: false }
  ];
  const opinioes = [
    { id: uuid(), nome: "Cliente (exemplo)", cidade: "Fortaleza", nota: 5, comentario: "Exemplo de opinião enviada pelo site. As reais aparecem aqui.", produto: "Touca Simples", publicado: true, criado_em: new Date(Date.now() - 2 * 864e5).toISOString() },
    { id: uuid(), nome: "Cliente com fotos (exemplo)", cidade: "Fortaleza", nota: 5, comentario: "Exemplo de opinião com fotos, esperando a sua aprovação.", produto: "Kit Touca + 2 Xuxinhas", publicado: false, tem_midia: true, criado_em: new Date(Date.now() - 3 * 3600e3).toISOString() },
    { id: uuid(), nome: "Outra cliente (exemplo)", cidade: null, nota: 4, comentario: "Outro exemplo, este escondido do site.", produto: null, publicado: false, criado_em: new Date(Date.now() - 5 * 864e5).toISOString() }
  ];
  const espera = (v) => new Promise((r) => setTimeout(() => r(JSON.parse(JSON.stringify(v))), 120));
  const usuario = { id: "demo", email: "demo@exemplo.test" };

  return {
    async sessao() { return { user: usuario }; },
    async entrar() { return { user: usuario }; },
    async sair() { location.href = location.pathname; },
    aoMudarSessao() {},
    async perfil() { return { id: "demo", nome: "Demonstração", papel: "admin" }; },
    async pedidos() { return espera(pedidos); },
    async esqueciSenha() {},
    async trocarSenha() {},
    async historico(id) { return espera(historicos.get(id) || []); },
    async atualizarPedido(id, campos) {
      const p = pedidos.find((x) => x.id === id);
      const antes = { status: p.status, entrega_em: p.entrega_em };
      Object.assign(p, campos);
      if (antes.status !== p.status || antes.entrega_em !== p.entrega_em) {
        if (!historicos.has(id)) historicos.set(id, []);
        historicos.get(id).push({ status: p.status, pagamento_status: p.pagamento_status || null, entrega_em: p.entrega_em || null, criado_em: new Date().toISOString(), perfis: { nome: "Demonstração" } });
      }
      if (campos.status === "concluido") p.concluido_em = new Date().toISOString();
      if (campos.status === "enviado" && !p.enviado_em) p.enviado_em = new Date().toISOString();
      return espera(p);
    },
    async criarPedido(d) {
      let cli = clientes.find((c) => c.id === d.cliente_id);
      if (!cli) { cli = { id: uuid(), nome: d.novo_cliente.nome, whatsapp: d.novo_cliente.whatsapp, cidade: d.cidade || null }; clientes.push(cli); }
      const itens = d.itens.map((i) => {
        const p = produtos.find((x) => x.id === i.produto_id);
        const preco = i.atacado && p.preco_atacado && i.qtd >= p.atacado_min ? Math.min(p.preco, p.preco_atacado) : p.preco;
        return { id: uuid(), produto_id: p.id, produto_nome: p.nome, cor: i.cor, cor2: i.cor2, modelo: i.modelo, qtd: i.qtd, atacado: i.atacado, preco_unit: preco, subtotal: preco * i.qtd };
      });
      const novo = { id: uuid(), numero: Math.max(...pedidos.map((x) => x.numero)) + 1, cliente_id: cli.id, origem: "painel", status: "novo",
        prazo_tipo: d.prazo_entrega ? "data" : "flexivel", prazo_entrega: d.prazo_entrega || null, entrega_em: d.entrega_em || null,
        prioridade: d.prioridade, pagamento: d.pagamento, entrega_tipo: "entrega_local", endereco_entrega: d.endereco_entrega, cidade: d.cidade, observacoes: d.observacoes,
        total: itens.reduce((s, i) => s + i.subtotal, 0), criado_em: new Date().toISOString(), clientes: cli, itens_pedido: itens };
      pedidos.unshift(novo);
      historicos.set(novo.id, [{ status: "novo", criado_em: novo.criado_em, perfis: { nome: "Demonstração" } }]);
      return espera(novo);
    },
    async clientes() { return espera(clientes); },
    async salvarCliente(c) {
      if (c.id) { const x = clientes.find((y) => y.id === c.id); Object.assign(x, c); return espera(x); }
      const novo = Object.assign({ id: uuid(), criado_em: new Date().toISOString() }, c); clientes.push(novo); return espera(novo);
    },
    async produtos() { return espera(produtos); },
    async salvarProduto(p) {
      if (p.id) { const x = produtos.find((y) => y.id === p.id); Object.assign(x, p); return espera(x); }
      const novo = Object.assign({ id: uuid() }, p); produtos.push(novo); return espera(novo);
    },
    async excluirProduto(id) { const i = produtos.findIndex((x) => x.id === id); if (i >= 0) produtos.splice(i, 1); },
    async opinioes() { return espera(opinioes); },
    async mudarOpiniao(id, campos) { const o = opinioes.find((x) => x.id === id); Object.assign(o, campos); return espera(o); },
    async midiasOpiniao(id) { const o = opinioes.find((x) => x.id === id); return espera(o && o.tem_midia ? [{ url: fotoSrc("img/cena-mesinha.webp"), tipo: "image/webp" }, { url: fotoSrc("img/cena-duo.webp"), tipo: "image/webp" }] : []); },
    async avisarCliente() { return espera({ enviados: 0 }); },
    async excluirOpiniao(id) { const i = opinioes.findIndex((x) => x.id === id); if (i >= 0) opinioes.splice(i, 1); },
    async enviarFoto(arquivo) {
      if (!/^image\/(webp|jpeg|png)$/.test(arquivo.type)) throw new Error("Use foto WebP, JPG ou PNG.");
      return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(arquivo); });
    },
    async resumoMensal(meses) {
      const out = [];
      const base = new Date(agora.getFullYear(), agora.getMonth(), 1);
      for (let i = meses - 1; i >= 0; i--) {
        const d = new Date(base.getFullYear(), base.getMonth() - i, 1);
        const chave = mesChave(d);
        const doMes = pedidos.filter((p) => mesChave(p.criado_em) === chave && confirmado(p));
        out.push({ mes: chave + "-01",
          faturamento: doMes.reduce((s, p) => s + p.total, 0),
          concluido: doMes.filter((p) => p.status === "concluido").reduce((s, p) => s + p.total, 0),
          em_aberto: doMes.filter((p) => p.status !== "concluido").reduce((s, p) => s + p.total, 0),
          pedidos: doMes.length });
      }
      return espera(out);
    },
    async funil(de, ate) {
      const dias = Math.max(1, Math.round((new Date(ate) - new Date(de)) / 864e5));
      const linha = (origem, campanha, v, taxas, ticket) => {
        const n = [Math.round(v * dias / 30)]; taxas.forEach((t) => n.push(Math.round(n[n.length - 1] * t)));
        return { origem, campanha, visitas: n[0], produto: n[1], carrinho: n[2], checkout: n[3], pedidos: n[4], pagos: n[5], faturamento: n[5] * ticket };
      };
      return espera([
        linha("instagram", "", 820, [0.62, 0.21, 0.55, 0.62, 0.8], 38),
        linha("instagram", "natal", 410, [0.7, 0.26, 0.6, 0.66, 0.82], 45),
        linha("direto", "", 300, [0.55, 0.18, 0.5, 0.6, 0.78], 41),
        linha("whatsapp", "", 190, [0.74, 0.33, 0.66, 0.7, 0.86], 52),
        linha("google", "", 120, [0.5, 0.15, 0.45, 0.55, 0.75], 36),
        linha("facebook", "anuncio-dez", 260, [0.45, 0.12, 0.4, 0.5, 0.7], 33)
      ]);
    },
    async google(acao, dados) {
      if (acao === "planilha") return { planilha: "https://docs.google.com/spreadsheets/", pedidos: pedidos.length, itens: pedidos.reduce((s, p) => s + p.itens_pedido.length, 0) };
      if (acao === "status") return { conectado: true, email: "agenda@exemplo.test" };
      if (acao === "sincronizar") return { agendados: 0 };
      if (acao === "agendar") {
        const p = pedidos.find((x) => x.id === dados.pedido_id);
        p.google_evento_id = "demo";
        return { agendado: true };
      }
      if (acao === "remover_compromisso") { const i = eventos.findIndex((e) => e.id === dados.evento_id); if (i >= 0) eventos.splice(i, 1); return { removido: true }; }
      if (acao === "listar_eventos") {
        const lista = pedidos.filter((p) => p.google_evento_id && p.prazo_entrega)
          .map((p) => ({ id: p.id, titulo: `Entrega #${p.numero} · ${p.clientes.nome}`, inicio: p.prazo_entrega, dia_inteiro: true, pedido_id: p.id }));
        return { eventos: lista.concat(eventos).sort((a, b) => String(a.inicio).localeCompare(String(b.inicio))) };
      }
      if (acao === "criar_compromisso") { eventos.push({ id: uuid(), titulo: dados.titulo, inicio: dados.inicio, fim: dados.fim, dia_inteiro: false }); return { id: "demo" }; }
      return {};
    },
    async googleConectar() { throw new Error("No modo demonstração a conexão com o Google é simulada."); },
    aoNovoPedido() {}
  };
}

/* ---------------------------------------------------------
   Estado da tela
   --------------------------------------------------------- */
const S = {
  usuario: null, perfil: null,
  pedidos: [], clientes: [], produtos: [], resumo: [], opinioes: null,
  carregando: true, erro: null,
  google: { conectado: false, verificado: false, erro: null },
  tela: "visao",
  // padrão: só pedidos que valem (pagos ou do painel); os que esperam pagamento ficam no chip próprio
  filtro: { status: "validos", busca: "", periodo: "todos", pagina: 1, campo: "numero", dir: -1 },
  planilhaMes: mesChave(new Date()),
  grafico: null
};
const POR_PAGINA = 20;
const ehAdmin = () => S.perfil && S.perfil.papel === "admin";

let API;
try { API = DEMO ? criarApiDemo() : criarApiSupabase(); }
catch (e) {
  document.body.prepend(h("div", { class: "erro-bloco", style: "margin:16px" }, ic("alerta"), mensagemErro(e)));
  return;
}

/* ---------------------------------------------------------
   Login, sessão e inatividade
   --------------------------------------------------------- */
async function iniciar() {
  $("#btnSair").append(ic("sair"));
  $("#btnMenu").append(ic("menu"));
  $("#btnNovoPedido").append(ic("mais"), h("span", { text: "Novo pedido" }));
  $("#btnAvisos").append(ic("sino"), h("span", { text: "Avisos no celular" }));
  $("#btnInstalar").append(ic("instalar"), h("span", { text: "Instalar o painel" }));
  if (DEMO) $("#faixaDemo").classList.remove("oculto");
  prepararInstalacao();

  let sessao = null;
  try { sessao = await API.sessao(); } catch (_) { sessao = null; }
  if (sessao) await entrarNoApp(sessao.user);
  else mostrarLogin();

  API.aoMudarSessao((ev, s) => {
    // veio pelo link "esqueci a senha" do e-mail: leva direto para trocar a senha
    if (ev === "PASSWORD_RECOVERY") { S.recuperandoSenha = true; if (s) entrarNoApp(s.user).then(() => { location.hash = "#conta"; }); }
    if (ev === "SIGNED_OUT") mostrarLogin();
    if (ev === "TOKEN_REFRESHED" && !s) mostrarLogin();
  });
}

function mostrarLogin() {
  $("#app").classList.add("oculto");
  $("#telaLogin").classList.remove("oculto");
  $("#loginEmail").focus();
}

// modo "esqueci a senha": o mesmo formulário só pede o e-mail
let modoRecuperar = false;
function trocarModoLogin(recuperar) {
  modoRecuperar = recuperar;
  $("#campoSenha").classList.toggle("oculto", recuperar);
  $("#btnEsqueci").classList.toggle("oculto", recuperar);
  $("#btnVoltarLogin").classList.toggle("oculto", !recuperar);
  $("#loginTitulo").textContent = recuperar ? "Criar senha nova" : "Entrar no painel";
  $("#loginSub").textContent = recuperar ? "Digite o seu e-mail. Mandamos um link para você criar uma senha nova." : "Use o e-mail e a senha cadastrados.";
  $("#btnEntrar").textContent = recuperar ? "Mandar link" : "Entrar";
  $("#loginErro").classList.add("oculto"); $("#loginOk").classList.add("oculto");
}
$("#btnEsqueci").addEventListener("click", () => trocarModoLogin(true));
$("#btnVoltarLogin").addEventListener("click", () => trocarModoLogin(false));

$("#formLogin").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("#loginEmail").value.trim();
  const senha = $("#loginSenha").value;
  const caixa = $("#loginErro");
  caixa.classList.add("oculto"); $("#loginOk").classList.add("oculto");
  if (modoRecuperar) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { caixa.textContent = "Escreva um e-mail válido."; caixa.classList.remove("oculto"); return; }
    const b = $("#btnEntrar"); b.disabled = true;
    try { await API.esqueciSenha(email); } catch (_) { /* não conta se o e-mail existe ou não */ }
    b.disabled = false;
    // mesma resposta sempre, para ninguém descobrir quais e-mails têm conta
    $("#loginOk").textContent = "Se esse e-mail tiver acesso ao painel, o link chega em alguns minutos. Confira também o spam.";
    $("#loginOk").classList.remove("oculto");
    return;
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || senha.length < 6) {
    caixa.textContent = "Preencha um e-mail válido e a senha (mínimo 6 caracteres).";
    caixa.classList.remove("oculto"); return;
  }
  const btn = $("#btnEntrar"); btn.disabled = true; btn.textContent = "Entrando…";
  try {
    const r = await API.entrar(email, senha);
    $("#loginSenha").value = "";
    await entrarNoApp(r.user);
  } catch (err) {
    caixa.textContent = mensagemErro(err); caixa.classList.remove("oculto");
  } finally { btn.disabled = false; btn.textContent = modoRecuperar ? "Mandar link" : "Entrar"; }
});

async function entrarNoApp(user) {
  if (S.usuario && S.usuario.id === user.id && !$("#app").classList.contains("oculto")) return; // já está dentro
  S.usuario = user;
  try { S.perfil = await API.perfil(user.id); }
  catch (_) { S.perfil = null; }
  if (!S.perfil || !["admin", "vendedor"].includes(S.perfil.papel)) {
    await API.sair();
    const caixa = $("#loginErro");
    caixa.textContent = "Seu usuário ainda não foi liberado. Peça para a administradora mudar seu papel para vendedor ou admin.";
    caixa.classList.remove("oculto");
    mostrarLogin(); return;
  }
  $("#telaLogin").classList.add("oculto");
  $("#app").classList.remove("oculto");
  $("#quemNome").textContent = S.perfil.nome || user.email;
  $("#quemPapel").textContent = S.perfil.papel === "admin" ? "administradora" : "vendedora";
  montarMenu();
  irPara(lerHash());
  vigiarInatividade();
  await carregarTudo();
  API.aoNovoPedido(aoMudarPedidoRemoto);
  verificarGoogle();
  avisarAtrasosDoDia();
}

$("#btnSair").addEventListener("click", () => API.sair());

function vigiarInatividade() {
  const limite = (Number(CFG.MINUTOS_INATIVIDADE) || 60) * 60 * 1000;
  let t;
  const reinicia = () => { clearTimeout(t); t = setTimeout(() => { avisar("Você saiu por inatividade.", "erro"); API.sair(); }, limite); };
  ["click", "keydown", "mousemove", "touchstart", "scroll"].forEach((ev) => document.addEventListener(ev, debounce(reinicia, 500), { passive: true }));
  reinicia();
}

/* ---------------------------------------------------------
   Carregamento de dados
   --------------------------------------------------------- */
async function carregarTudo() {
  S.carregando = true; S.erro = null; render();
  try {
    const [pedidos, clientes, produtos, resumo] = await Promise.all([
      API.pedidos(), API.clientes(), API.produtos(), API.resumoMensal(12)
    ]);
    Object.assign(S, { pedidos, clientes, produtos, resumo });
    API.opinioes().then((o) => { S.opinioes = o; if (S.tela === "opinioes") render(); }).catch(() => { S.opinioes = []; });
  } catch (e) {
    S.erro = mensagemErro(e);
  } finally {
    S.carregando = false; render();
  }
}

const recarregarPedidos = debounce(async () => {
  try {
    const [pedidos, resumo, clientes] = await Promise.all([API.pedidos(), API.resumoMensal(12), API.clientes()]);
    Object.assign(S, { pedidos, resumo, clientes });
    render();
  } catch (e) { avisar(mensagemErro(e), "erro"); }
}, 700);

/* Tempo real: o banco avisa toda mudança em "pedidos".
   O aviso forte (e a notificação do navegador/celular) é quando o
   dinheiro cai: é aí que o pedido do site passa a valer. */
function aoMudarPedidoRemoto(payload) {
  const novo = payload.new || {};
  const antes = S.pedidos.find((p) => p.id === novo.id);
  const pagouAgora = novo.pagamento_status === "aprovado" && (!antes || antes.pagamento_status !== "aprovado");
  if (pagouAgora) {
    const txt = "Pedido #" + novo.numero + " pago (" + brl(novo.total) + "). Já pode produzir!";
    avisar(txt, "novo");
    notificar("Pedido pago", txt, "pedido-" + novo.id);
  } else if (payload.eventType === "INSERT" && novo.origem === "site") {
    avisar("Pedido #" + novo.numero + " feito no site. Aguardando o pagamento cair.");
  }
  recarregarPedidos();
  if (abertoNaGaveta === novo.id) setTimeout(() => abrirPedido(novo.id), 900);
}

/* ---------- notificações do navegador (painel aberto ou instalado) ---------- */
async function notificar(titulo, corpo, tag) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    const op = { body: corpo, tag, icon: "../img/nuvella-icone-180.png", badge: "../img/nuvella-icone-64.png" };
    if (reg) reg.showNotification(titulo, op); else new Notification(titulo, op);
  } catch (_) {}
}
// uma vez por dia: avisa os pedidos atrasados e as entregas de hoje
function avisarAtrasosDoDia() {
  const chave = "nuvella-aviso-" + hojeISO();
  setTimeout(() => {
    if (!S.pedidos.length || localStorage.getItem(chave)) return;
    const atrasados = S.pedidos.filter(estaAtrasado).length;
    const hoje = S.pedidos.filter((p) => ABERTOS.includes(p.status) && entregaHoje(p)).length;
    if (!atrasados && !hoje) return;
    const partes = [atrasados ? atrasados + " pedido(s) atrasado(s)" : "", hoje ? hoje + " entrega(s) hoje" : ""].filter(Boolean).join(" e ");
    avisar("Atenção: " + partes + ".", atrasados ? "erro" : null);
    notificar("Nuvella · " + (atrasados ? "Pedidos atrasados" : "Entregas de hoje"), partes, "resumo-dia");
    localStorage.setItem(chave, "1");
  }, 2500);
}
const entregaHoje = (p) => (p.entrega_em && mesChave(p.entrega_em) + "-" + String(new Date(p.entrega_em).getDate()).padStart(2, "0") === hojeISO()) || p.prazo_entrega === hojeISO();

function abrirAvisos() {
  const suporta = "Notification" in window;
  const estado = !suporta ? "Este navegador não mostra notificações." : Notification.permission === "granted" ? "Ligados neste aparelho." : Notification.permission === "denied" ? "Bloqueados. Libere nas configurações do navegador." : "Ainda desligados neste aparelho.";
  const btn = h("button", { class: "btn btn-pri", type: "button", disabled: !suporta || Notification.permission !== "default", onclick: async () => {
    const r = await Notification.requestPermission();
    if (r === "granted") { avisar("Avisos ligados neste aparelho."); notificar("Nuvella", "Pronto! Você vai ver aqui quando um pedido for pago.", "teste"); }
    fechar("dlg");
  } }, ic("sino"), "Ligar avisos neste aparelho");
  $("#dlgConteudo").replaceChildren(
    h("header", null, h("h2", { text: "Avisos no celular" }), h("button", { class: "btn btn-fan", "aria-label": "Fechar", onclick: () => fechar("dlg") }, ic("x"))),
    h("div", { class: "corpo" },
      h("div", { class: "bloco-rosa" }, h("b", { text: "Com o painel aberto ou instalado" }),
        h("p", { class: "ajuda", text: "O navegador avisa quando um pedido é pago e, uma vez por dia, mostra os atrasados. Situação: " + estado })),
      h("div", { class: "bloco-rosa" }, h("b", { text: "Mesmo com o painel fechado (app ntfy)" }),
        h("ol", { class: "passos" },
          h("li", { text: "Instale o app ntfy no celular (Android ou iPhone)." }),
          h("li", null, "Toque em + e assine o mesmo tópico que você colocou no segredo ", h("code", { text: "NTFY_TOPICO" }), " do Supabase."),
          h("li", { text: "Pronto: cada pagamento confirmado e o resumo diário de atrasos chegam como notificação." })),
        h("p", { class: "ajuda", text: "O aviso leva só o número e o valor do pedido, nenhum dado da cliente." }))),
    h("footer", null, h("button", { class: "btn btn-sec", onclick: () => fechar("dlg") }, "Fechar"), btn));
  abrir("dlg");
}
$("#btnAvisos").addEventListener("click", abrirAvisos);

/* ---------- instalar o painel (PWA) ---------- */
let pedidoInstalar = null;
function prepararInstalacao() {
  if ("serviceWorker" in navigator && location.protocol === "https:" || location.hostname === "localhost") {
    navigator.serviceWorker && navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  const instalado = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (instalado) return;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); pedidoInstalar = e; $("#btnInstalar").classList.remove("oculto"); });
  // iPhone não tem o botão automático: mostra o passo a passo
  if (/iphone|ipad/i.test(navigator.userAgent)) $("#btnInstalar").classList.remove("oculto");
}
$("#btnInstalar").addEventListener("click", async () => {
  if (pedidoInstalar) {
    pedidoInstalar.prompt();
    const r = await pedidoInstalar.userChoice;
    if (r.outcome === "accepted") { $("#btnInstalar").classList.add("oculto"); avisar("Painel instalado! Abra pelo ícone da Nuvella."); }
    pedidoInstalar = null; return;
  }
  avisar("No iPhone: toque em Compartilhar e depois em “Adicionar à Tela de Início”.");
});

async function verificarGoogle() {
  try {
    const st = await API.google("status");
    S.google = { conectado: !!st.conectado, email: st.email, verificado: true, erro: null };
    if (st.conectado) {
      API.google("sincronizar").then((r) => {
        if (r && r.agendados) { avisar(r.agendados + " entrega(s) adicionada(s) na Google Agenda."); recarregarPedidos(); }
      }).catch(() => {});
    }
  } catch (e) {
    S.google = { conectado: false, verificado: true, erro: mensagemErro(e) };
  }
  if (S.tela === "agenda" || S.tela === "planilha") render();
}

/* ---------------------------------------------------------
   Navegação
   --------------------------------------------------------- */
const TELAS = [
  { id: "visao", rot: "Visão geral", ic: "visao" },
  { id: "pedidos", rot: "Pedidos", ic: "pedidos" },
  { id: "clientes", rot: "Clientes e acompanhamento", ic: "clientes" },
  { id: "planilha", rot: "Planilha", ic: "planilha" },
  { id: "agenda", rot: "Agenda de entregas", ic: "agenda" },
  { id: "produtos", rot: "Produtos", ic: "produtos" },
  { id: "funil", rot: "Funil de tráfego", ic: "funil", admin: true },
  { id: "opinioes", rot: "Opiniões", ic: "estrela" },
  { id: "conta", rot: "Minha conta", ic: "usuario" }
];
const telasVisiveis = () => TELAS.filter((t) => !t.admin || ehAdmin());
function lerHash() {
  const id = location.hash.replace(/^#/, "").split("?")[0];
  return telasVisiveis().some((t) => t.id === id) ? id : "visao";
}
function montarMenu() {
  const nav = $("#menu"); nav.replaceChildren();
  telasVisiveis().forEach((t) => {
    nav.append(h("a", { href: "#" + t.id, "data-id": t.id }, ic(t.ic), h("span", { text: t.rot }),
      t.id === "pedidos" ? h("span", { class: "cont oculto", id: "contAtrasados" }) : null,
      t.id === "visao" ? h("span", { class: "cont oculto", id: "contProduzir", style: "background:#D98299;color:#3A1626" }) : null));
  });
}
function irPara(id) {
  S.tela = id;
  document.querySelectorAll("#menu a").forEach((a) => a.setAttribute("aria-current", a.dataset.id === id ? "page" : "false"));
  document.querySelectorAll("main>section").forEach((s) => s.classList.toggle("oculto", s.dataset.tela !== id));
  $("#tituloTela").textContent = TELAS.find((t) => t.id === id).rot;
  fecharMenu();
  render();
  const q = location.hash.split("?")[1] || "";
  if (q.includes("google=ok")) { avisar("Conta Google conectada!"); history.replaceState(null, "", "#agenda"); verificarGoogle(); }
  if (q.includes("google=conta")) { avisar("Essa não é a conta Google da loja. Entre com a conta configurada e tente de novo.", "erro"); history.replaceState(null, "", "#agenda"); }
  if (q.includes("google=erro")) { avisar("Não foi possível conectar o Google. Tente de novo.", "erro"); history.replaceState(null, "", "#agenda"); }
}
window.addEventListener("hashchange", () => irPara(lerHash()));
function abrirMenu() { $("#lateral").classList.add("aberta"); $("#veu").classList.remove("oculto"); $("#btnMenu").setAttribute("aria-expanded", "true"); }
function fecharMenu() { $("#lateral").classList.remove("aberta"); $("#veu").classList.add("oculto"); $("#btnMenu").setAttribute("aria-expanded", "false"); }
$("#btnMenu").addEventListener("click", abrirMenu);
$("#veu").addEventListener("click", fecharMenu);
$("#btnNovoPedido").addEventListener("click", () => abrirNovoPedido());

/* ---------------------------------------------------------
   Render geral
   --------------------------------------------------------- */
function render() {
  const atrasados = S.pedidos.filter(estaAtrasado).length;
  const cont = $("#contAtrasados");
  if (cont) { cont.textContent = atrasados; cont.classList.toggle("oculto", !atrasados); cont.title = atrasados + " atrasado(s)"; }
  const produzir = S.pedidos.filter((p) => p.status === "novo" && confirmado(p)).length;
  const cp = $("#contProduzir");
  if (cp) { cp.textContent = produzir; cp.classList.toggle("oculto", !produzir); cp.title = produzir + " pedido(s) pago(s) para começar"; }

  const sec = document.querySelector(`main>section[data-tela="${S.tela}"]`);
  if (!sec) return;
  if (S.erro) {
    sec.replaceChildren(h("div", { class: "cartao" }, h("div", { class: "erro-bloco" }, ic("alerta"),
      h("div", null, h("b", { text: "Não consegui carregar os dados. " }), S.erro)),
      h("div", { style: "margin-top:16px" }, h("button", { class: "btn btn-sec", onclick: carregarTudo }, ic("sync"), "Tentar de novo"))));
    return;
  }
  const r = { visao: telaVisao, pedidos: telaPedidos, planilha: telaPlanilha, clientes: telaClientes, produtos: telaProdutos, opinioes: telaOpinioes, agenda: telaAgenda, funil: telaFunil, conta: telaConta }[S.tela];
  sec.replaceChildren(...[].concat(r()));
}

function esqueleto(linhas, altura) {
  return h("div", { style: "display:flex;flex-direction:column;gap:10px" },
    Array.from({ length: linhas }, () => h("div", { class: "esqueleto", style: `height:${altura || 18}px` })));
}
function vazio(icone, titulo, texto, acao) {
  return h("div", { class: "vazio" }, h("div", { class: "bola" }, ic(icone)), h("b", { text: titulo }), h("span", { text: texto }), acao || null);
}

/* ---------------------------------------------------------
   TELA: Visão geral
   --------------------------------------------------------- */
function telaVisao() {
  const mesAtual = mesChave(new Date());
  const r = S.resumo || [];
  const atual = r.find((m) => String(m.mes).slice(0, 7) === mesAtual) || { faturamento: 0, pedidos: 0 };
  const anterior = r.length > 1 ? r[r.length - 2] : { faturamento: 0, pedidos: 0 };
  const fat = Number(atual.faturamento), fatAnt = Number(anterior.faturamento);
  const nPed = Number(atual.pedidos), nPedAnt = Number(anterior.pedidos);
  const ticket = nPed ? fat / nPed : 0, ticketAnt = nPedAnt ? fatAnt / nPedAnt : 0;
  const atrasados = S.pedidos.filter(estaAtrasado);

  function comparacao(v, ant, ehDinheiro) {
    if (!ant) return h("span", { class: "comp", text: "sem dados do mês passado" });
    const pct = ((v - ant) / ant) * 100;
    const sobe = pct >= 0;
    return h("span", { class: "comp" }, h("b", { class: sobe ? "sobe" : "desce", text: (sobe ? "▲ " : "▼ ") + Math.abs(pct).toFixed(0) + "%" }),
      " vs mês passado (" + (ehDinheiro ? brl(ant) : fmtInt.format(ant)) + ")");
  }
  function kpi(rot, valor, comp, classe) {
    return h("div", { class: "cartao kpi" + (classe ? " " + classe : "") },
      h("div", { class: "rot" }, h("span", { class: "pino" }), rot),
      S.carregando ? h("div", { class: "esqueleto", style: "height:38px;margin:8px 0" }) : h("div", { class: "val", text: valor }),
      S.carregando ? null : comp);
  }

  const kpis = h("div", { class: "kpis" },
    kpi("Faturamento de " + MESES_LONGOS[new Date().getMonth()], brl(fat), comparacao(fat, fatAnt, true)),
    kpi("Pedidos no mês", fmtInt.format(nPed), comparacao(nPed, nPedAnt)),
    kpi("Ticket médio", brl(ticket), comparacao(ticket, ticketAnt, true)),
    kpi("Pedidos atrasados", fmtInt.format(atrasados.length),
      h("span", { class: "comp" }, atrasados.length ? h("a", { href: "#pedidos", onclick: () => { S.filtro.status = "atrasado"; S.filtro.pagina = 1; } , text: "Ver atrasados" }) : "Nenhum atraso. Tudo em dia."),
      atrasados.length ? "alerta" : null)
  );

  // Gráfico de faturamento mensal (barras empilhadas: concluído + em aberto)
  const canvas = h("canvas", { role: "img", "aria-label": "Faturamento mensal dos últimos 12 meses" });
  const tabelaFat = h("div", { class: "tabela-wrap oculto" }, h("table", null,
    h("thead", null, h("tr", null, h("th", { text: "Mês" }), h("th", { class: "num", text: "Concluído" }), h("th", { class: "num", text: "Em aberto" }), h("th", { class: "num", text: "Total" }), h("th", { class: "num", text: "Pedidos" }))),
    h("tbody", null, r.slice().reverse().map((m) => {
      const d = dataLocal(m.mes);
      return h("tr", null, h("td", { text: MESES_LONGOS[d.getMonth()] + " " + d.getFullYear() }), h("td", { class: "num", text: brl(m.concluido) }), h("td", { class: "num", text: brl(m.em_aberto) }), h("td", { class: "num forte", text: brl(m.faturamento) }), h("td", { class: "num", text: m.pedidos }));
    }))));
  const caixaGrafico = h("div", { class: "grafico" }, canvas);
  const btnTabela = h("button", { class: "btn btn-fan btn-mini", onclick: () => {
    const mostra = tabelaFat.classList.toggle("oculto");
    caixaGrafico.classList.toggle("oculto", !mostra);
    btnTabela.textContent = mostra ? "Ver como tabela" : "Ver gráfico";
  }, text: "Ver como tabela" });

  const cartaoFat = h("div", { class: "cartao" },
    h("header", null, h("h2", { text: "Faturamento mensal" }), btnTabela,
      h("p", { class: "sub", text: "Soma dos pedidos pagos de cada mês (sem os cancelados e sem os que ainda esperam pagamento). Calculado no banco." })),
    h("div", { class: "legenda" },
      h("span", null, h("i", { style: "background:var(--serie-1)" }), "Concluído"),
      h("span", null, h("i", { style: "background:var(--serie-2)" }), "Em aberto (novo, em produção, pronto, enviado)")),
    S.carregando ? esqueleto(1, 260) : (r.some((m) => Number(m.faturamento) > 0) ? [caixaGrafico, tabelaFat] : vazio("visao", "Ainda sem faturamento", "Quando os pedidos chegarem, o gráfico aparece aqui.")));

  // Status dos pedidos
  const contagem = Object.keys(STATUS).map((k) => ({ k, n: S.pedidos.filter((p) => p.status === k && (k === "cancelado" || confirmado(p))).length }));
  const maior = Math.max(1, ...contagem.map((c) => c.n));
  const cartaoStatus = h("div", { class: "cartao" },
    h("header", null, h("h2", { text: "Status dos pedidos" }), h("a", { href: "#pedidos", class: "btn btn-fan btn-mini", text: "Abrir pedidos" })),
    S.carregando ? esqueleto(4, 22) : h("div", { class: "lista-status" }, contagem.map((c) =>
      h("div", { class: "l" }, etiqueta(c.k), h("div", { class: "trilho" }, h("i", { style: `width:${(c.n / maior) * 100}%;background:${STATUS[c.k].cor}` })), h("span", { class: "n", text: c.n })))),
    h("div", { style: "height:24px" }),
    h("h3", { text: "Próximas entregas", style: "font-size:1.05rem;margin-bottom:4px" }),
    S.carregando ? esqueleto(3, 40) : listaEntregas(7));

  // Últimos pedidos
  const ultimos = S.pedidos.filter(confirmado).slice(0, 6);
  const cartaoUltimos = h("div", { class: "cartao" },
    h("header", null, h("h2", { text: "Últimos pedidos pagos" }), h("a", { href: "#pedidos", class: "btn btn-fan btn-mini", text: "Ver todos" })),
    S.carregando ? esqueleto(5, 34) : (ultimos.length ? tabelaPedidos(ultimos, true) : vazio("pedidos", "Nenhum pedido ainda", "Os pedidos feitos no site aparecem aqui na hora.")));

  // faixa de ação: pedidos pagos esperando a produção começar + os que esperam o Pix/boleto
  const produzir = S.pedidos.filter((p) => p.status === "novo" && confirmado(p));
  const esperando = S.pedidos.filter(aguardandoPagamento);
  const faixa = S.carregando || (!produzir.length && !esperando.length) ? null : h("div", { class: "cartao", style: "display:flex;gap:16px;align-items:center;flex-wrap:wrap;background:var(--rosa-forte-esc);color:#fff;border:0" },
    h("div", { style: "flex:1;min-width:220px" },
      h("b", { style: "font-family:Unbounded,sans-serif;font-weight:500;font-size:1.1rem;display:block", text: produzir.length ? produzir.length + " pedido(s) pago(s) para começar" : "Nenhum pedido pago esperando produção" }),
      h("span", { style: "color:#EBCFD7;font-size:.88rem", text: esperando.length ? esperando.length + " pedido(s) do site ainda aguardando o pagamento cair (não produza ainda)." : "Todos os pedidos do site já foram pagos." })),
    produzir.length ? h("a", { href: "#pedidos", class: "btn", style: "background:#fff;color:var(--rosa-forte-esc)", onclick: () => { S.filtro.status = "novo"; S.filtro.pagina = 1; } }, "Ver pedidos pagos") : null,
    esperando.length ? h("a", { href: "#pedidos", class: "btn", style: "border:1px solid rgba(255,255,255,.5);color:#fff", onclick: () => { S.filtro.status = "aguardando"; S.filtro.pagina = 1; } }, "Aguardando pagamento") : null);

  setTimeout(() => desenharGrafico(canvas), 0);
  return [faixa, kpis, h("div", { class: "duas" }, cartaoFat, cartaoStatus), cartaoUltimos];
}

function listaEntregas(dias) {
  const proximos = S.pedidos
    .filter((p) => ["novo", "em_andamento", "pronto", "enviado"].includes(p.status) && confirmado(p) && diaEntrega(p) && diasAte(diaEntrega(p)) <= dias)
    .sort((a, b) => diaEntrega(a).localeCompare(diaEntrega(b))).slice(0, 6);
  if (!proximos.length) return h("p", { class: "ajuda", text: "Nenhuma entrega marcada para os próximos " + dias + " dias." });
  return h("div", { class: "lista" }, proximos.map((p) => {
    const d = dataLocal(diaEntrega(p));
    const n = diasAte(diaEntrega(p));
    return h("div", { class: "item linha-click", onclick: () => abrirPedido(p.id), tabindex: "0", onkeydown: (e) => { if (e.key === "Enter") abrirPedido(p.id); } },
      h("div", { class: "data" }, h("b", { text: d.getDate() }), h("small", { text: MESES[d.getMonth()] })),
      h("div", { class: "meio" }, h("b", { text: "#" + p.numero + " · " + (p.clientes ? p.clientes.nome : "") }),
        h("span", { text: resumoItens(p) + " · " + (n < 0 ? Math.abs(n) + " dia(s) de atraso" : n === 0 ? "hoje" : "em " + n + " dia(s)") })),
      p.prioridade ? h("span", { class: "prio", title: "Prioridade" }, ic("raio")) : null);
  }));
}

// dia da entrega: o dia marcado (entrega_em) ou, se não tiver, o prazo
function diaEntrega(p) {
  if (p.entrega_em) { const d = new Date(p.entrega_em); return mesChave(d) + "-" + String(d.getDate()).padStart(2, "0"); }
  return p.prazo_entrega || null;
}

function desenharGrafico(canvas) {
  if (!window.Chart || !canvas.isConnected) return;
  if (S.grafico) { S.grafico.destroy(); S.grafico = null; }
  const r = S.resumo || [];
  const rotulos = r.map((m) => { const d = dataLocal(m.mes); return MESES[d.getMonth()] + "/" + String(d.getFullYear()).slice(2); });
  const css = getComputedStyle(document.documentElement);
  S.grafico = new Chart(canvas, {
    type: "bar",
    data: {
      labels: rotulos,
      datasets: [
        { label: "Concluído", data: r.map((m) => Number(m.concluido)), backgroundColor: css.getPropertyValue("--serie-1").trim(), borderRadius: 4, borderSkipped: "start", borderColor: "#fff", borderWidth: { top: 2 }, maxBarThickness: 34 },
        { label: "Em aberto", data: r.map((m) => Number(m.em_aberto)), backgroundColor: css.getPropertyValue("--serie-2").trim(), borderRadius: 4, borderSkipped: "start", borderColor: "#fff", borderWidth: { top: 2 }, maxBarThickness: 34 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      animation: matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { duration: 250 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#3A1626", padding: 12, cornerRadius: 8, titleFont: { family: "Manrope", weight: "600" }, bodyFont: { family: "Manrope" },
          callbacks: {
            label: (c) => " " + c.dataset.label + ": " + brl(c.parsed.y),
            footer: (itens) => "Total: " + brl(itens.reduce((s, i) => s + i.parsed.y, 0))
          }
        }
      },
      scales: {
        x: { stacked: true, grid: { display: false }, border: { color: "#EDE4E7" }, ticks: { color: "#5F5359", font: { family: "Manrope", size: 12 } } },
        y: { stacked: true, beginAtZero: true, grid: { color: "#F5ECEF" }, border: { display: false },
             ticks: { color: "#5F5359", font: { family: "Manrope", size: 12 }, maxTicksLimit: 5, callback: (v) => "R$ " + fmtInt.format(v) } }
      }
    }
  });
}

/* ---------------------------------------------------------
   TELA: Pedidos
   --------------------------------------------------------- */
function resumoItens(p) {
  const itens = p.itens_pedido || [];
  if (!itens.length) return "sem itens";
  const total = itens.reduce((s, i) => s + i.qtd, 0);
  const primeiro = itens[0].produto_nome;
  return itens.length === 1 ? `${total}x ${primeiro}` : `${total} peças · ${itens.length} produtos`;
}

function filtrarPedidos() {
  const f = S.filtro;
  const termo = f.busca.trim().toLowerCase();
  const hoje = new Date();
  let lista = S.pedidos.filter((p) => {
    if (f.status === "atrasado") { if (!estaAtrasado(p)) return false; }
    else if (f.status === "aguardando") { if (!aguardandoPagamento(p)) return false; }
    else if (f.status === "validos") { if (!confirmado(p)) return false; }
    else if (f.status !== "todos" && (p.status !== f.status || (f.status !== "cancelado" && !confirmado(p)))) return false;
    if (f.periodo === "mes" && mesChave(p.criado_em) !== mesChave(hoje)) return false;
    if (f.periodo === "mes_passado" && mesChave(p.criado_em) !== mesChave(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1))) return false;
    if (f.periodo === "30" && Date.now() - new Date(p.criado_em) > 30 * 864e5) return false;
    if (termo) {
      const alvo = [p.numero, p.clientes && p.clientes.nome, p.clientes && p.clientes.whatsapp, p.codigo_rastreio, ...(p.itens_pedido || []).map((i) => i.produto_nome + " " + (i.cor || "") + " " + (i.cor2 || ""))].join(" ").toLowerCase();
      if (!alvo.includes(termo)) return false;
    }
    return true;
  });
  const campo = f.campo, dir = f.dir;
  const valor = (p) => campo === "cliente" ? (p.clientes ? p.clientes.nome.toLowerCase() : "")
    : campo === "total" ? Number(p.total)
    : campo === "prazo" ? (p.prazo_entrega || "9999")
    : p.numero;
  lista.sort((a, b) => (valor(a) > valor(b) ? 1 : valor(a) < valor(b) ? -1 : 0) * dir);
  return lista;
}

function telaPedidos() {
  const f = S.filtro;
  const lista = filtrarPedidos();
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  if (f.pagina > paginas) f.pagina = paginas;
  const pagina = lista.slice((f.pagina - 1) * POR_PAGINA, f.pagina * POR_PAGINA);

  const chips = h("div", { class: "filtros", role: "group", "aria-label": "Filtrar por status" },
    [["validos", "Pagos e em dia"], ...Object.entries(STATUS).map(([k, v]) => [k, v.rot]), ["atrasado", "Atrasados"], ["aguardando", "Aguardando pagamento"], ["todos", "Todos"]].map(([k, rot]) => {
      const n = k === "todos" ? S.pedidos.length : k === "validos" ? S.pedidos.filter(confirmado).length : k === "atrasado" ? S.pedidos.filter(estaAtrasado).length
        : k === "aguardando" ? S.pedidos.filter(aguardandoPagamento).length : S.pedidos.filter((p) => p.status === k && (k === "cancelado" || confirmado(p))).length;
      return h("button", { class: "chip", "aria-pressed": String(f.status === k), onclick: () => { f.status = k; f.pagina = 1; render(); } }, rot, h("span", { class: "n", text: "(" + n + ")" }));
    }));

  const busca = h("input", { type: "search", placeholder: "Buscar nº, cliente, produto ou cor", value: f.busca, "aria-label": "Buscar pedidos" });
  busca.addEventListener("input", debounce(() => { f.busca = busca.value; f.pagina = 1; render(); const b = $("main input[type=search]"); if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } }, 250));
  const periodo = h("select", { "aria-label": "Período", onchange: (e) => { f.periodo = e.target.value; f.pagina = 1; render(); } },
    [["todos", "Todo o período"], ["mes", "Este mês"], ["mes_passado", "Mês passado"], ["30", "Últimos 30 dias"]].map(([v, t]) => h("option", { value: v, selected: f.periodo === v, text: t })));

  const barra = h("div", { class: "filtros" },
    h("div", { class: "busca" }, ic("busca"), busca), periodo,
    h("button", { class: "btn btn-sec btn-mini empurra", onclick: () => exportarCSVPedidos(lista) }, ic("download"), "Exportar CSV"));

  let corpo;
  if (S.carregando) corpo = esqueleto(8, 36);
  else if (!S.pedidos.length) corpo = vazio("pedidos", "Nenhum pedido ainda", "Assim que uma cliente pedir pelo site, o pedido aparece aqui sozinho.", h("button", { class: "btn btn-pri", onclick: () => abrirNovoPedido() }, ic("mais"), "Lançar pedido manual"));
  else if (!lista.length) corpo = vazio("busca", "Nada encontrado", "Tente outro filtro ou outra busca.", h("button", { class: "btn btn-sec", onclick: () => { Object.assign(f, { status: "validos", busca: "", periodo: "todos" }); render(); } }, "Limpar filtros"));
  else corpo = [tabelaPedidos(pagina, false),
    h("div", { class: "paginacao" },
      h("span", { text: `${lista.length} pedido(s) · ${brl(lista.filter(confirmado).reduce((s, p) => s + Number(p.total), 0))} pagos (sem cancelados)` }),
      h("span", null,
        h("button", { class: "btn btn-sec btn-mini", disabled: f.pagina <= 1, onclick: () => { f.pagina--; render(); } }, "Anterior"),
        h("span", { text: `  ${f.pagina} de ${paginas}  ` }),
        h("button", { class: "btn btn-sec btn-mini", disabled: f.pagina >= paginas, onclick: () => { f.pagina++; render(); } }, "Próxima")))];

  return h("div", { class: "cartao" }, h("div", { style: "display:flex;flex-direction:column;gap:12px;margin-bottom:16px" }, chips, barra), corpo);
}

function cabecalhoOrdenavel(rot, campo, classe) {
  const f = S.filtro;
  const ativo = f.campo === campo;
  return h("th", { class: classe || null, "aria-sort": ativo ? (f.dir > 0 ? "ascending" : "descending") : "none" },
    h("button", { onclick: () => { if (f.campo === campo) f.dir *= -1; else { f.campo = campo; f.dir = campo === "cliente" ? 1 : -1; } render(); } }, rot, ic("ordenar")));
}

function tabelaPedidos(lista, compacta) {
  const cab = compacta
    ? h("tr", null, h("th", { text: "Nº" }), h("th", { text: "Cliente" }), h("th", { text: "Itens" }), h("th", { class: "num", text: "Total" }), h("th", { text: "Status" }))
    : h("tr", null, cabecalhoOrdenavel("Nº", "numero"), cabecalhoOrdenavel("Cliente", "cliente"), h("th", { text: "Itens" }),
        cabecalhoOrdenavel("Total", "total", "num"), cabecalhoOrdenavel("Prazo", "prazo"), h("th", { text: "Status" }), h("th", { text: "Origem" }));
  return h("div", { class: "tabela-wrap" }, h("table", null, h("thead", null, cab), h("tbody", null, lista.map((p) => {
    const abrir = () => abrirPedido(p.id);
    const celCliente = h("td", null, h("div", { class: "forte", text: p.clientes ? p.clientes.nome : "—" }),
      compacta ? null : h("div", { class: "fraco", text: fmtDataHora(p.criado_em) }));
    const celNum = h("td", null, h("span", { class: "forte", text: "#" + p.numero }), p.prioridade ? h("span", { class: "prio", title: "Prioridade" }, " ", ic("raio")) : null);
    const tr = h("tr", { class: "linha-click" });
    tr.addEventListener("click", (e) => { if (!e.target.closest("select,button,a")) abrir(); });
    if (compacta) {
      tr.append(celNum, celCliente, h("td", { text: resumoItens(p) }), h("td", { class: "num forte", text: brl(p.total) }), h("td", null, h("div", { class: "etqs" }, etiqueta(p.status), seloPagamento(p), seloAtraso(p))));
    } else {
      const n = p.prazo_entrega ? diasAte(p.prazo_entrega) : null;
      tr.append(celNum, celCliente, h("td", { text: resumoItens(p) }), h("td", { class: "num forte", text: brl(p.total) }),
        h("td", null, h("div", { text: p.prazo_entrega ? fmtData(p.prazo_entrega) : "Sem pressa" }),
          n !== null && ["novo", "em_andamento"].includes(p.status) ? h("div", { class: "fraco" + (n < 0 ? " alerta-txt" : ""), text: n < 0 ? Math.abs(n) + " dia(s) atrasado" : n === 0 ? "entrega hoje" : "faltam " + n + " dia(s)" }) : null),
        h("td", null, h("div", { class: "etqs" }, seletorStatus(p), seloPagamento(p))),
        h("td", null, h("span", { class: "etq neutra", text: p.origem === "site" ? "Site" : "Painel" })));
    }
    return tr;
  }))));
}

// Só a administradora troca a situação. Para as outras pessoas aparece só a etiqueta
// (e o banco recusa a troca de qualquer jeito, pelo gatilho proteger_status).
function seletorStatus(p) {
  if (!ehAdmin()) return etiqueta(p.status);
  const sel = h("select", { class: "status-sel " + p.status, "aria-label": "Situação do pedido #" + p.numero },
    Object.entries(STATUS).map(([k, v]) => h("option", { value: k, selected: p.status === k, text: v.rot })));
  sel.addEventListener("change", async () => {
    const novo = sel.value;
    if (aguardandoPagamento(p) && novo !== "cancelado" && !confirm("O pagamento do pedido #" + p.numero + " ainda não caiu. Mudar a situação mesmo assim?")) { sel.value = p.status; return; }
    sel.disabled = true;
    try { await mudarPedido(p.id, { status: novo }); avisar("Pedido #" + p.numero + " agora está " + STATUS[novo].rot.toLowerCase() + "."); }
    catch (e) { sel.value = p.status; avisar(mensagemErro(e), "erro"); }
    finally { sel.disabled = false; }
  });
  return sel;
}

// Atualiza no banco, troca na memória e reflete na agenda do Google
async function mudarPedido(id, campos) {
  const atualizado = await API.atualizarPedido(id, campos);
  // aviso no celular da cliente (se ela ligou os avisos no site); sem mudança de etapa, nada é enviado
  if ("status" in campos || "pagamento_status" in campos) API.avisarCliente(id).catch(() => {});
  const i = S.pedidos.findIndex((x) => x.id === id);
  if (i >= 0) S.pedidos[i] = Object.assign({}, S.pedidos[i], atualizado);
  API.resumoMensal(12).then((r) => { S.resumo = r; if (S.tela === "visao") render(); }).catch(() => {});
  render();
  const mexeAgenda = "status" in campos || "prazo_entrega" in campos || "entrega_em" in campos || "prioridade" in campos;
  if (S.google.conectado && mexeAgenda) {
    API.google("agendar", { pedido_id: id }).then(() => recarregarPedidos()).catch((e) => avisar("Agenda: " + mensagemErro(e), "erro"));
  }
  return S.pedidos[i];
}

/* ---------- detalhe do pedido (gaveta) ---------- */
let abertoNaGaveta = null;
function linhaDoTempo(p) {
  const caixa = h("div", null, esqueleto(3, 18));
  const rot = (l, ant) => {
    if (!ant) return l.pagamento_status === "pendente" ? "Pedido feito no site (aguardando pagamento)" : "Pedido recebido";
    if (l.pagamento_status !== ant.pagamento_status) return l.pagamento_status === "aprovado" ? "Pagamento confirmado no Inter" : "Pagamento: " + (PAG_SITE[l.pagamento_status] || l.pagamento_status);
    if (l.status !== ant.status) return STATUS[l.status] ? STATUS[l.status].rot : l.status;
    if (l.entrega_em !== ant.entrega_em) return l.entrega_em ? "Entrega marcada para " + fmtDataHora(l.entrega_em) : "Dia da entrega desmarcado";
    return "Atualizado";
  };
  API.historico(p.id).then((lista) => {
    if (!lista.length) { caixa.replaceChildren(h("p", { class: "ajuda", text: "Sem histórico ainda." })); return; }
    caixa.replaceChildren(h("ol", { class: "tempo" }, lista.map((l, i) => h("li", { class: i === lista.length - 1 ? "atual" : null },
      h("b", { text: rot(l, lista[i - 1]) }),
      h("small", { text: fmtDataHora(l.criado_em) + (l.perfis && l.perfis.nome ? " · por " + l.perfis.nome : "") })))));
  }).catch((e) => caixa.replaceChildren(h("p", { class: "ajuda", text: "Histórico indisponível: " + mensagemErro(e) })));
  return caixa;
}

function abrirPedido(id) {
  const p = S.pedidos.find((x) => x.id === id);
  if (!p) return;
  abertoNaGaveta = id;
  const cli = p.clientes || {};
  const g = $("#gavetaConteudo");
  const site = CFG.SITE_URL ? " Acompanhe em " + CFG.SITE_URL + "#acompanhar" : "";
  const quando = p.entrega_em ? " A entrega está marcada para " + fmtDataHora(p.entrega_em) + "." : "";
  const textoZap = {
    em_andamento: `Olá, ${cli.nome || ""}! Seu pedido #${p.numero} da Nuvella já está em produção.${quando}${site}`,
    pronto: `Olá, ${cli.nome || ""}! Seu pedido #${p.numero} da Nuvella está pronto.${quando}${site}`,
    enviado: `Olá, ${cli.nome || ""}! Seu pedido #${p.numero} da Nuvella saiu para entrega.${site}`
  }[p.status] || `Olá, ${cli.nome || ""}! Aqui é da Nuvella. Recebemos seu pedido #${p.numero} (${brl(p.total)}).${site}`;

  const prazo = h("input", { type: "date", value: p.prazo_entrega || "" });
  const entrega = h("input", { type: "datetime-local", value: p.entrega_em ? toLocalInput(p.entrega_em) : "" });
  const prio = h("input", { type: "checkbox", checked: p.prioridade });
  const obs = h("textarea", { rows: "3", maxlength: "1000", value: p.observacoes || "" });

  const salvar = h("button", { class: "btn btn-pri", onclick: async () => {
    salvar.disabled = true;
    try {
      await mudarPedido(p.id, {
        prazo_entrega: prazo.value || null, prazo_tipo: prazo.value ? "data" : "flexivel",
        entrega_em: entrega.value ? new Date(entrega.value).toISOString() : null,
        prioridade: prio.checked, observacoes: obs.value.trim() || null
      });
      avisar("Pedido #" + p.numero + " atualizado." + (S.google.conectado && (entrega.value || prazo.value) ? " A Google Agenda foi atualizada." : ""));
      fechar("gaveta");
    } catch (e) { avisar(mensagemErro(e), "erro"); }
    finally { salvar.disabled = false; }
  } }, ic("check"), "Salvar");

  const agendar = h("button", { class: "btn btn-sec", onclick: async () => {
    if (!S.google.conectado) { avisar("Conecte a conta Google na aba Agenda de entregas primeiro.", "erro"); return; }
    agendar.disabled = true;
    try {
      const r = await API.google("agendar", { pedido_id: p.id });
      avisar(r.agendado ? "Entrega na Google Agenda!" : "Marque o dia da entrega (ou o prazo) e salve antes de agendar.", r.agendado ? null : "erro");
      recarregarPedidos();
    } catch (e) { avisar(mensagemErro(e), "erro"); }
    finally { agendar.disabled = false; }
  } }, ic("agenda"), p.google_evento_id ? "Atualizar na agenda" : "Pôr na Google Agenda");

  const relatorio = h("button", { class: "btn btn-sec", title: "Baixar o relatório deste pedido em PDF", onclick: () => baixarRelatorioPedido(p, relatorio) }, ic("imprimir"), "Relatório (PDF)");

  g.replaceChildren(
    h("header", null, h("h2", { text: "Pedido #" + p.numero }), etiqueta(p.status), seloPagamento(p), seloAtraso(p),
      h("button", { class: "btn btn-fan", "aria-label": "Fechar", onclick: () => fechar("gaveta") }, ic("x"))),
    h("div", { class: "corpo" },
      aguardandoPagamento(p) ? h("div", { class: "erro-bloco", style: "background:#FFF1DC;color:#8A5200" }, ic("relogio"),
        "O Pix/boleto deste pedido ainda não caiu. Ele entra sozinho como pago quando o Inter confirmar. Não produza antes disso.") : null,
      h("dl", { class: "det" },
        h("dt", { text: "Cliente" }), h("dd", { text: cli.nome || "—" }),
        h("dt", { text: "WhatsApp" }), h("dd", null, cli.whatsapp ? h("a", { href: linkZap(cli.whatsapp, textoZap), target: "_blank", rel: "noopener noreferrer" }, fmtZap(cli.whatsapp)) : "—"),
        h("dt", { text: "Feito em" }), h("dd", { text: fmtDataHora(p.criado_em) + " · " + (p.origem === "site" ? "pelo site" : "no painel") }),
        cli.email ? [h("dt", { text: "E-mail" }), h("dd", { text: cli.email })] : null,
        h("dt", { text: "Entrega" }), h("dd", { text: textoEntrega(p) }),
        p.enviado_em ? [h("dt", { text: "Saiu para entrega" }), h("dd", { text: fmtDataHora(p.enviado_em) })] : null,
        h("dt", { text: "Pagamento" }), h("dd", { text: textoPagamento(p) }),
        h("dt", { text: "Agenda" }), h("dd", { text: p.google_evento_id ? "Na Google Agenda" : "Ainda não agendado" })),
      h("div", { class: "bloco-rosa" }, h("table", { class: "mini-tabela" },
        h("thead", null, h("tr", null, h("th", { text: "Produto" }), h("th", { class: "num", text: "Qtd" }), h("th", { class: "num", text: "Unit." }), h("th", { class: "num", text: "Valor" }))),
        h("tbody", null, (p.itens_pedido || []).map((i) => h("tr", null,
          h("td", null, h("div", { class: "forte", text: i.produto_nome }), h("div", { class: "fraco", text: [[i.cor, i.cor2].filter(Boolean).join(" / "), i.modelo, i.atacado ? "atacado" : ""].filter(Boolean).join(" · ") })),
          h("td", { class: "num", text: i.qtd }), h("td", { class: "num", text: brl(i.preco_unit) }), h("td", { class: "num forte", text: brl(i.subtotal) })))),
        h("tfoot", null, h("tr", null, h("td", { colspan: "3", class: "forte", text: "Total" }), h("td", { class: "num forte", text: brl(p.total) }))))),
      h("div", { class: "campo" }, ehAdmin() ? "Situação do pedido" : "Situação do pedido (só a administradora muda)", seletorStatus(p)),
      h("div", { class: "grade-2" },
        h("label", { class: "campo" }, "Dia e hora da entrega", entrega, h("span", { class: "ajuda", text: "Vai para a Google Agenda e aparece no acompanhamento da cliente." })),
        h("label", { class: "campo" }, "Prazo máximo", prazo, h("span", { class: "ajuda", text: "Depois desse dia o pedido aparece como atrasado." }))),
      h("label", { class: "check" }, prio, "Pedido prioritário"),
      h("label", { class: "campo" }, "Observações", obs),
      h("h3", { text: "Acompanhamento", style: "font-size:1rem;margin-top:8px" }), trilha(p), linhaDoTempo(p)),
    h("footer", null,
      cli.whatsapp ? h("a", { class: "btn btn-sec", href: linkZap(cli.whatsapp, textoZap), target: "_blank", rel: "noopener noreferrer" }, ic("conversa"), "Avisar no WhatsApp") : null,
      relatorio, agendar, salvar));
  abrir("gaveta");
}
function toLocalInput(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/* ---------- novo pedido manual ---------- */
function abrirNovoPedido() {
  const ativos = S.produtos.filter((p) => p.ativo);
  if (!ativos.length) { avisar("Cadastre um produto antes de lançar pedidos.", "erro"); location.hash = "#produtos"; return; }
  const d = $("#dlgConteudo");
  const selCliente = h("select", null, h("option", { value: "", text: "+ Cliente nova" }),
    S.clientes.map((c) => h("option", { value: c.id, text: c.nome + (c.whatsapp ? " · " + fmtZap(c.whatsapp) : "") })));
  const nome = h("input", { type: "text", maxlength: "80", placeholder: "Nome da cliente" });
  const zap = h("input", { type: "tel", placeholder: "(85) 99999-9999" });
  const novaCli = h("div", { class: "grade-2" }, h("label", { class: "campo" }, "Nome", nome), h("label", { class: "campo" }, "WhatsApp", zap));
  selCliente.addEventListener("change", () => novaCli.classList.toggle("oculto", !!selCliente.value));

  const itensBox = h("div", { style: "display:flex;flex-direction:column;gap:8px" });
  const totalEl = h("b", { text: brl(0) });
  // atacado é automático no banco: a partir da quantidade mínima
  function precoPrevisto(prod, qtd) {
    if (prod.preco_atacado !== null && prod.preco_atacado !== undefined && qtd >= prod.atacado_min) return Math.min(prod.preco, prod.preco_atacado);
    return Number(prod.preco);
  }
  function atualizarTotal() {
    let t = 0;
    itensBox.querySelectorAll(".item-linha").forEach((l) => {
      const prod = ativos.find((p) => p.id === l.querySelector("select").value);
      const qtd = Math.max(1, Math.min(999, parseInt(l.querySelector("input[type=number]").value, 10) || 1));
      if (prod) t += precoPrevisto(prod, qtd) * qtd;
    });
    totalEl.textContent = brl(t);
  }
  function linhaItem() {
    const sel = h("select", { "aria-label": "Produto" }, ativos.map((p) => h("option", { value: p.id, text: p.nome + " · " + brl(p.preco) })));
    const cor = h("input", { type: "text", maxlength: "60", placeholder: "Cor (ex: Vinho / Nude)" });
    const qtd = h("input", { type: "number", min: "1", max: "999", value: "1", "aria-label": "Quantidade" });
    const modelo = h("select", { "aria-label": "Modelo", class: "sel-modelo" });
    const estoque = h("div", { class: "fraco" });
    const trocarProduto = () => {
      const prod = ativos.find((p) => p.id === sel.value) || {};
      modelo.replaceChildren(...((prod.modelos && prod.modelos.length) ? prod.modelos : ["—"]).map((m) => h("option", { value: m === "—" ? "" : m, text: m })));
      estoque.textContent = "Estoque: " + (prod.estoque ?? 0);
    };
    sel.addEventListener("change", trocarProduto); trocarProduto();
    const rem = h("button", { class: "btn btn-fan", type: "button", "aria-label": "Remover item", onclick: () => { if (itensBox.children.length > 1) { l.remove(); atualizarTotal(); } } }, ic("lixo"));
    const l = h("div", { class: "item-linha" },
      h("label", { class: "campo" }, "Produto", sel, estoque), h("label", { class: "campo" }, "Cor", cor),
      h("label", { class: "campo" }, "Modelo", modelo),
      h("label", { class: "campo" }, "Qtd", qtd), h("div", { style: "display:flex;gap:4px;align-items:center" }, rem));
    [sel, qtd].forEach((x) => x.addEventListener("input", atualizarTotal));
    itensBox.append(l); atualizarTotal();
  }
  linhaItem();

  const prazo = h("input", { type: "date", min: hojeISO() });
  const pag = h("select", null, ["Pix", "Boleto", "Dinheiro"].map((v) => h("option", { value: v, text: v + " (já recebido)" })));
  const endereco = h("input", { type: "text", maxlength: "400", placeholder: "Rua, número, bairro, cidade (Ceará)" });
  const prio = h("input", { type: "checkbox" });
  const obs = h("textarea", { rows: "2", maxlength: "1000" });
  const erroEl = h("div", { class: "erro-bloco oculto", role: "alert" });

  const btnSalvar = h("button", { class: "btn btn-pri", type: "submit" }, ic("check"), "Salvar pedido");
  const form = h("form", { novalidate: true },
    h("header", null, h("h2", { text: "Novo pedido" }), h("button", { class: "btn btn-fan", type: "button", "aria-label": "Fechar", onclick: () => fechar("dlg") }, ic("x"))),
    h("div", { class: "corpo" },
      h("label", { class: "campo" }, "Cliente", selCliente), novaCli,
      h("div", null, h("div", { class: "campo", style: "margin-bottom:8px", text: "Itens" }), itensBox,
        h("button", { class: "btn btn-fan btn-mini", type: "button", onclick: linhaItem, style: "margin-top:8px" }, ic("mais"), "Adicionar item")),
      h("p", { class: "ajuda", text: "Use para vendas fechadas fora do site (WhatsApp, Instagram). Lance só depois de receber o pagamento." }),
      h("div", { class: "grade-2" }, h("label", { class: "campo" }, "Prazo de entrega", prazo), h("label", { class: "campo" }, "Pagamento", pag)),
      h("label", { class: "campo" }, "Endereço da entrega (Ceará)", endereco),
      h("label", { class: "check" }, prio, "Prioridade"),
      h("label", { class: "campo" }, "Observações", obs),
      h("div", { class: "total-previa" }, h("span", { text: "Total previsto (o banco confere)" }), totalEl), erroEl),
    h("footer", null, h("button", { class: "btn btn-sec", type: "button", onclick: () => fechar("dlg") }, "Cancelar"), btnSalvar));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    erroEl.classList.add("oculto");
    const falha = (t) => { erroEl.textContent = t; erroEl.classList.remove("oculto"); };
    const dados = { cliente_id: selCliente.value || null, prazo_entrega: prazo.value || null, pagamento: pag.value || null,
      endereco_entrega: endereco.value.trim() || null, cidade: null, prioridade: prio.checked, observacoes: obs.value.trim() || null, itens: [] };
    if (!dados.cliente_id) {
      const n = nome.value.trim(), z = normalizaZap(zap.value);
      if (n.length < 2) return falha("Escreva o nome da cliente.");
      if (!z) return falha("WhatsApp inválido. Use DDD + número.");
      if (S.clientes.some((c) => c.whatsapp === z)) return falha("Já existe cliente com esse WhatsApp. Escolha na lista.");
      dados.novo_cliente = { nome: n, whatsapp: z };
    }
    if (!dados.endereco_entrega) return falha("Escreva o endereço da entrega.");
    itensBox.querySelectorAll(".item-linha").forEach((l) => {
      const prod = ativos.find((p) => p.id === l.querySelector("select").value);
      const cores = l.querySelector("input[type=text]").value.split("/").map((s) => s.trim()).filter(Boolean);
      dados.itens.push({ produto_id: prod.id, produto_nome: prod.nome, cor: cores[0] || null, cor2: cores[1] || null,
        modelo: l.querySelector(".sel-modelo").value || null,
        qtd: Math.max(1, Math.min(999, parseInt(l.querySelector("input[type=number]").value, 10) || 1)), atacado: false });
    });
    btnSalvar.disabled = true;
    try {
      const novo = await API.criarPedido(dados, S.usuario.id);
      S.pedidos.unshift(novo);
      API.produtos().then((l) => { S.produtos = l; }).catch(() => {}); // estoque mudou
      if (dados.novo_cliente) S.clientes = await API.clientes();
      fechar("dlg");
      render();
      avisar("Pedido #" + novo.numero + " criado.");
      recarregarPedidos();
      if (S.google.conectado && novo.prazo_entrega) API.google("agendar", { pedido_id: novo.id }).catch(() => {});
    } catch (err) { falha(mensagemErro(err)); }
    finally { btnSalvar.disabled = false; }
  });
  d.replaceChildren(form);
  abrir("dlg");
}

/* ---------------------------------------------------------
   TELA: Planilha automática (+ PDF)
   --------------------------------------------------------- */
function linhasPlanilha() {
  const linhas = [];
  S.pedidos
    .filter((p) => (S.planilhaMes === "todos" || mesChave(p.criado_em) === S.planilhaMes) && (!p.pagamento_status || p.pagamento_status === "aprovado"))
    .slice().sort((a, b) => a.numero - b.numero)
    .forEach((p) => (p.itens_pedido || []).forEach((i) => linhas.push({
      numero: p.numero, data: p.criado_em, cliente: p.clientes ? p.clientes.nome : "", produto: i.produto_nome,
      cor: [i.cor, i.cor2].filter(Boolean).join(" / "), qtd: i.qtd, unit: Number(i.preco_unit), valor: Number(i.subtotal), status: p.status
    })));
  return linhas;
}
function rotuloMes(chave) {
  if (chave === "todos") return "Todos os meses";
  const [a, m] = chave.split("-").map(Number);
  return MESES_LONGOS[m - 1].replace(/^./, (c) => c.toUpperCase()) + " de " + a;
}

function telaPlanilha() {
  const linhas = linhasPlanilha();
  const validas = linhas.filter((l) => l.status !== "cancelado");
  const totQtd = validas.reduce((s, l) => s + l.qtd, 0);
  const totVal = validas.reduce((s, l) => s + l.valor, 0);

  const meses = [...new Set(S.pedidos.map((p) => mesChave(p.criado_em)))].sort().reverse();
  if (!meses.includes(mesChave(new Date()))) meses.unshift(mesChave(new Date()));
  const sel = h("select", { "aria-label": "Mês da planilha", onchange: (e) => { S.planilhaMes = e.target.value; render(); } },
    meses.map((m) => h("option", { value: m, selected: S.planilhaMes === m, text: rotuloMes(m) })),
    h("option", { value: "todos", selected: S.planilhaMes === "todos", text: "Todos os meses" }));

  const cabeca = h("div", { class: "planilha-cabeca" },
    h("div", { class: "titulo" }, h("h2", { text: "Planilha de pedidos" }),
      h("p", { text: rotuloMes(S.planilhaMes) + " · cada item de pedido vira uma linha, na hora em que o pedido chega." })),
    h("div", { class: "filtros nao-imprime" }, sel,
      h("button", { class: "btn btn-sec btn-mini", onclick: () => exportarCSVPlanilha(linhas) }, ic("download"), "CSV"),
      h("button", { class: "btn btn-sec btn-mini", onclick: imprimirPlanilha }, ic("imprimir"), "Imprimir"),
      h("button", { class: "btn btn-sec btn-mini", onclick: () => baixarPDF(linhas, totQtd, totVal) }, ic("download"), "Baixar PDF"),
      ehAdmin() ? h("button", { class: "btn btn-pri btn-mini", onclick: enviarParaPlanilhas, title: "Cria ou atualiza a planilha “Nuvella — Pedidos” no Google Planilhas" }, ic("planilha"), "Google Planilhas") : null));

  let corpo;
  if (S.carregando) corpo = esqueleto(10, 30);
  else if (!linhas.length) corpo = vazio("planilha", "Nenhum pedido neste mês", "Escolha outro mês ou aguarde novos pedidos.");
  else corpo = h("div", { class: "tabela-wrap" }, h("table", { class: "planilha" },
    h("thead", null, h("tr", null, h("th", { text: "Nº do pedido" }), h("th", { text: "Data" }), h("th", { text: "Cliente" }), h("th", { text: "Produto" }),
      h("th", { text: "Cor" }), h("th", { class: "num", text: "Quantidade" }), h("th", { class: "num", text: "Valor unit." }), h("th", { class: "num", text: "Valor" }))),
    h("tbody", null, linhas.map((l) => h("tr", { style: l.status === "cancelado" ? "opacity:.5;text-decoration:line-through" : null, title: l.status === "cancelado" ? "Cancelado (fora do total)" : null },
      h("td", { class: "n-pedido", text: "#" + l.numero }), h("td", { text: new Date(l.data).toLocaleDateString("pt-BR") }), h("td", { text: l.cliente }),
      h("td", { text: l.produto }), h("td", { text: l.cor || "—" }), h("td", { class: "num", text: l.qtd }), h("td", { class: "num", text: brl(l.unit) }), h("td", { class: "num forte", text: brl(l.valor) })))),
    h("tfoot", null, h("tr", null, h("td", { colspan: "5", text: "Total (sem cancelados)" }), h("td", { class: "num", text: fmtInt.format(totQtd) }), h("td", null), h("td", { class: "num", text: brl(totVal) })))));

  return h("div", { class: "cartao" }, cabeca, corpo);
}

async function enviarParaPlanilhas(e) {
  if (!S.google.conectado) { avisar("Conecte a conta Google na aba Agenda de entregas primeiro.", "erro"); return; }
  const b = e.currentTarget; b.disabled = true;
  try {
    const r = await API.google("planilha");
    avisar(r.pedidos + " pedido(s) e " + r.itens + " item(ns) na planilha “Nuvella — Pedidos”.");
    if (r.planilha && /^https:\/\/docs\.google\.com\//.test(r.planilha)) window.open(r.planilha, "_blank", "noopener");
  } catch (err) { avisar(mensagemErro(err), "erro"); }
  finally { b.disabled = false; }
}

function imprimirPlanilha() {
  const sec = document.querySelector('main>section[data-tela="planilha"]');
  sec.classList.add("imprimindo");
  window.print();
  setTimeout(() => sec.classList.remove("imprimindo"), 500);
}

function baixarPDF(linhas, totQtd, totVal) {
  if (!window.jspdf || !window.jspdf.jsPDF) { avisar("A biblioteca de PDF não carregou. Use Imprimir > Salvar como PDF.", "erro"); return; }
  if (!linhas.length) { avisar("Não há linhas para exportar.", "erro"); return; }
  const doc = new window.jspdf.jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const ROSA = [246, 221, 226], AMEIXA = [123, 46, 80], TINTA = [42, 31, 38], ROSA_50 = [253, 244, 246];
  doc.setFillColor(...ROSA); doc.rect(0, 0, 210, 30, "F");
  doc.setTextColor(...AMEIXA); doc.setFont("times", "bold"); doc.setFontSize(20);
  doc.text("Nuvella", 14, 14);
  doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(...TINTA);
  doc.text("Planilha de pedidos · " + rotuloMes(S.planilhaMes), 14, 22);
  doc.text("Gerado em " + new Date().toLocaleString("pt-BR"), 196, 22, { align: "right" });
  doc.autoTable({
    startY: 38,
    head: [["Nº", "Data", "Cliente", "Produto", "Cor", "Qtd", "Valor"]],
    body: linhas.map((l) => ["#" + l.numero, new Date(l.data).toLocaleDateString("pt-BR"), l.cliente, l.produto, l.cor || "—", String(l.qtd), brl(l.valor) + (l.status === "cancelado" ? " (canc.)" : "")]),
    foot: [["", "", "", "", "Total (sem cancelados)", fmtInt.format(totQtd), brl(totVal)]],
    theme: "grid",
    styles: { font: "helvetica", fontSize: 9, cellPadding: 2.4, lineColor: [239, 227, 231], lineWidth: 0.2, textColor: TINTA },
    headStyles: { fillColor: ROSA, textColor: AMEIXA, fontStyle: "bold" },
    footStyles: { fillColor: [255, 255, 255], textColor: TINTA, fontStyle: "bold" },
    alternateRowStyles: { fillColor: ROSA_50 },
    columnStyles: { 0: { fontStyle: "bold", textColor: AMEIXA }, 5: { halign: "right" }, 6: { halign: "right" } },
    didParseCell: (c) => { if (c.section !== "body" && c.column.index >= 5) c.cell.styles.halign = "right"; },
    didDrawPage: () => {
      doc.setFontSize(8); doc.setTextColor(110, 97, 105);
      doc.text("Página " + doc.internal.getNumberOfPages(), 196, 290, { align: "right" });
    }
  });
  doc.save("planilha-pedidos-" + S.planilhaMes + ".pdf");
}

/* ---------------------------------------------------------
   Relatório do pedido (PDF) — pedido do Kaleb, 28/12.
   Gera no próprio navegador (jsPDF), com a logo e as cores da
   Nuvella: dados da cliente, itens, totais e pagamento.
   Nada sai do aparelho: o arquivo é montado aqui e baixado.
   --------------------------------------------------------- */
const LOJA_INFO = {
  nome: "Nuvella",
  linha: "Toucas de cetim e xuxinhas feitas à mão",
  cidade: "Fortaleza - CE",
  frase: "Durma linda, acorde com os fios perfeitos.",
  subfrase: "Toucas de cetim e xuxinhas feitas à mão em Fortaleza.",
  // CNPJ e endereço ficam no config.js (CNPJ_LOJA / ENDERECO_LOJA); vazios, não aparecem
};
const imagensPDF = {};
function imagemParaPDF(src, larguraMax) {
  if (imagensPDF[src]) return imagensPDF[src];
  imagensPDF[src] = new Promise((ok) => {
    const img = new Image();
    img.onload = () => {
      const esc = Math.min(1, larguraMax / img.naturalWidth);
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.naturalWidth * esc); cv.height = Math.round(img.naturalHeight * esc);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      ok({ dado: cv.toDataURL("image/png"), w: cv.width, h: cv.height });
    };
    img.onerror = () => { delete imagensPDF[src]; ok(null); };
    img.src = src;
  });
  return imagensPDF[src];
}
// recorta a foto no meio e deixa redonda (fica bonita no cabeçalho)
function fotoRedondaPDF(src, lado) {
  const chave = "redonda:" + src;
  if (imagensPDF[chave]) return imagensPDF[chave];
  imagensPDF[chave] = new Promise((ok) => {
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement("canvas"); cv.width = cv.height = lado;
      const c = cv.getContext("2d");
      c.beginPath(); c.arc(lado / 2, lado / 2, lado / 2, 0, Math.PI * 2); c.clip();
      const m = Math.min(img.naturalWidth, img.naturalHeight);
      c.drawImage(img, (img.naturalWidth - m) / 2, (img.naturalHeight - m) * 0.35, m, m, 0, 0, lado, lado);
      ok(cv.toDataURL("image/png"));
    };
    img.onerror = () => { delete imagensPDF[chave]; ok(null); };
    img.src = src;
  });
  return imagensPDF[chave];
}

async function baixarRelatorioPedido(p, botao) {
  if (!window.jspdf || !window.jspdf.jsPDF) { avisar("A biblioteca de PDF não carregou. Recarregue a página e tente de novo.", "erro"); return; }
  if (botao) botao.disabled = true;
  try {
    const [logo, foto] = await Promise.all([
      imagemParaPDF("../img/nuvella-nome-claro.webp", 900),
      fotoRedondaPDF("../img/nuvella-icone-512.png", 360)
    ]);
    const doc = new window.jspdf.jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const AMEIXA = [126, 53, 83], AMEIXA_ESC = [98, 39, 63], ROSA = [246, 221, 226], ROSA_50 = [253, 244, 246],
      TINTA = [42, 31, 38], CINZA = [110, 97, 105], LINHA = [239, 227, 231], BRANCO = [255, 255, 255];
    const W = 210, M = 14;
    const cli = p.clientes || {};
    const itens = p.itens_pedido || [];
    const pecas = itens.reduce((s, i) => s + (Number(i.qtd) || 0), 0);

    // ---- cabeçalho ameixa com a logo e a foto redonda
    doc.setFillColor(...AMEIXA); doc.rect(0, 0, W, 46, "F");
    doc.setFillColor(...AMEIXA_ESC); doc.rect(0, 46, W, 2.2, "F");
    if (logo) { const lw = 74; doc.addImage(logo.dado, "PNG", M, 13, lw, lw * logo.h / logo.w); }
    else { doc.setTextColor(...BRANCO); doc.setFont("helvetica", "bold"); doc.setFontSize(24); doc.text("NUVELLA", M, 22); }
    // frase de efeito da loja (pedido do Kaleb: no lugar dos contatos)
    doc.setTextColor(243, 233, 226); doc.setFont("times", "italic"); doc.setFontSize(17);
    doc.text(LOJA_INFO.frase, M, 30);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(230, 205, 214);
    doc.text(LOJA_INFO.subfrase, M, 36.5);
    if (foto) {
      doc.addImage(foto, "PNG", W - M - 30, 8, 30, 30);
      doc.setDrawColor(...ROSA); doc.setLineWidth(0.8); doc.circle(W - M - 15, 23, 15, "S");
    }

    // ---- título + número
    let y = 60;
    doc.setTextColor(...AMEIXA); doc.setFont("helvetica", "bold"); doc.setFontSize(16);
    doc.text("PEDIDO DE VENDA", M, y);
    doc.setFontSize(11); doc.setTextColor(...TINTA);
    doc.text("Nº " + p.numero, W - M, y - 5, { align: "right" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...CINZA);
    doc.text("Feito em " + fmtDataHora(p.criado_em), W - M, y, { align: "right" });
    // selos: situação e pagamento
    y += 6;
    const selo = (txt, x, cor, fundo) => {
      doc.setFont("helvetica", "bold"); doc.setFontSize(8);
      const w = doc.getTextWidth(txt) + 7;
      doc.setFillColor(...fundo); doc.roundedRect(x, y, w, 6, 3, 3, "F");
      doc.setTextColor(...cor); doc.text(txt, x + 3.5, y + 4.1);
      return x + w + 3;
    };
    let x = selo((STATUS[p.status] ? STATUS[p.status].rot : p.status).toUpperCase(), M, BRANCO, AMEIXA);
    const pago = p.pagamento_status === "aprovado" || (!p.pagamento_status && p.status !== "cancelado");
    x = selo(p.status === "cancelado" ? "CANCELADO" : pago ? "PAGO" : "AGUARDANDO PAGAMENTO", x,
      pago && p.status !== "cancelado" ? [47, 125, 91] : [138, 82, 0], pago && p.status !== "cancelado" ? [225, 243, 233] : [255, 241, 220]);
    if (p.prioridade) selo("PRIORITÁRIO", x, AMEIXA, ROSA);

    // ---- duas caixas: cliente e entrega/pagamento
    y += 12;
    // mede antes de desenhar, para as duas caixas ficarem da mesma altura
    const larg = (W - 2 * M - 6) / 2;
    const medir = (linhas, destaque) => linhas.map(([, v], k) => {
      doc.setFont("helvetica", destaque && k === 0 ? "bold" : "normal"); doc.setFontSize(destaque && k === 0 ? 11 : 9.5);
      return doc.splitTextToSize(String(v || "—"), larg - 31);
    });
    const altura = (txts) => 13 + txts.reduce((s, t) => s + 4.6 * t.length + 1.6, 0);
    const caixa = (x0, titulo, linhas, txts, destaque, hTot) => {
      doc.setFillColor(...ROSA_50); doc.roundedRect(x0, y, larg, hTot, 2.5, 2.5, "F");
      doc.setFillColor(...AMEIXA); doc.rect(x0, y + 3, 1.2, hTot - 6, "F");
      doc.setTextColor(...AMEIXA); doc.setFont("helvetica", "bold"); doc.setFontSize(8);
      doc.text(titulo, x0 + 5, y + 7);
      let yy = y + 13;
      linhas.forEach(([rot], k) => {
        doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...CINZA);
        doc.text(rot, x0 + 5, yy - 0.2);
        doc.setFont("helvetica", destaque && k === 0 ? "bold" : "normal"); doc.setFontSize(destaque && k === 0 ? 11 : 9.5); doc.setTextColor(...TINTA);
        doc.text(txts[k], x0 + 26, yy);
        yy += 4.6 * txts[k].length + 1.6;
      });
    };
    const ladoA = [["Nome", cli.nome], ["WhatsApp", cli.whatsapp ? fmtZap(cli.whatsapp) : "—"], ["E-mail", cli.email], ["Cidade", cli.cidade || "Fortaleza - CE"]];
    const ladoB = [["Entrega", p.endereco_entrega || "Entrega no Ceará"],
      ["Data", p.entrega_em ? fmtDataHora(p.entrega_em) : p.prazo_entrega ? "até " + fmtData(p.prazo_entrega) : "a combinar"],
      ["Pagamento", [p.pagamento || "—", p.pago_em ? "pago em " + fmtDataHora(p.pago_em) : ""].filter(Boolean).join(" · ")],
      ["Origem", p.origem === "site" ? "Site" : "Painel"]];
    const tA = medir(ladoA, true), tB = medir(ladoB, false);
    const hCaixa = Math.max(altura(tA), altura(tB));
    caixa(M, "DADOS DA CLIENTE", ladoA, tA, true, hCaixa);
    caixa(M + larg + 6, "ENTREGA E PAGAMENTO", ladoB, tB, false, hCaixa);
    y += hCaixa + 8;

    // ---- itens
    doc.autoTable({
      startY: y, margin: { left: M, right: M },
      head: [["ITEM", "PRODUTO", "QTD", "VALOR UNIT.", "TOTAL"]],
      body: itens.map((i, k) => [String(k + 1).padStart(2, "0"),
        i.produto_nome + "\n" + ([[i.cor, i.cor2].filter(Boolean).join(" / "), i.modelo, i.atacado ? "preço de atacado" : ""].filter(Boolean).join(" · ") || " "),
        i.qtd + " un", brl(i.preco_unit), brl(i.subtotal)]),
      theme: "plain",
      styles: { font: "helvetica", fontSize: 9.5, cellPadding: { top: 3, bottom: 3, left: 3, right: 3 }, textColor: TINTA, valign: "middle", lineColor: LINHA, lineWidth: { bottom: 0.25 } },
      headStyles: { fillColor: AMEIXA, textColor: BRANCO, fontStyle: "bold", fontSize: 8.5, lineWidth: 0 },
      alternateRowStyles: { fillColor: ROSA_50 },
      columnStyles: { 0: { cellWidth: 14, halign: "center", textColor: CINZA }, 2: { cellWidth: 20, halign: "center" }, 3: { cellWidth: 30, halign: "right" }, 4: { cellWidth: 30, halign: "right", fontStyle: "bold", textColor: AMEIXA } },
      didParseCell: (c) => {
        if (c.section === "head" && c.column.index >= 2) c.cell.styles.halign = c.column.index === 2 ? "center" : "right";
        // a coluna do produto é desenhada à mão (nome + detalhe); guarda 2 linhas de altura
        if (c.section === "body" && c.column.index === 1) c.cell.text = ["", ""];
      },
      // segunda linha do produto (cor/modelo) em texto menor e cinza
      didDrawCell: (c) => {
        if (c.section === "body" && c.column.index === 1) {
          const [nome, det] = String(c.cell.raw).split("\n");
          doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(...TINTA);
          const cy = c.cell.y + c.cell.height / 2;
          doc.text(nome, c.cell.x + 3, det && det.trim() ? cy - 0.6 : cy + 1.2);
          if (det && det.trim()) { doc.setFont("helvetica", "normal"); doc.setFontSize(7.8); doc.setTextColor(...CINZA); doc.text(det, c.cell.x + 3, cy + 3.4); }
        }
      },
      didDrawPage: () => rodapePDF(doc)
    });
    y = doc.lastAutoTable.finalY + 6;
    if (y > 240) { doc.addPage(); rodapePDF(doc); y = 20; }

    // ---- totais
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...CINZA);
    doc.text("Total de peças", W - M - 66, y + 4); doc.setTextColor(...TINTA); doc.setFont("helvetica", "bold");
    doc.text(pecas + " un", W - M, y + 4, { align: "right" });
    if (itens.some((i) => i.atacado)) {
      doc.setFont("helvetica", "normal"); doc.setTextColor(...CINZA); doc.setFontSize(8);
      doc.text("Preço de atacado a partir de 10 peças do mesmo tipo.", M, y + 4);
    }
    y += 9;
    doc.setFillColor(...AMEIXA); doc.roundedRect(W - M - 80, y, 80, 14, 2.5, 2.5, "F");
    doc.setTextColor(...BRANCO); doc.setFont("helvetica", "bold"); doc.setFontSize(10);
    doc.text("TOTAL DO PEDIDO", W - M - 75, y + 9);
    doc.setFontSize(14); doc.text(brl(p.total), W - M - 5, y + 9.3, { align: "right" });
    doc.setFont("helvetica", "italic"); doc.setFontSize(8); doc.setTextColor(...CINZA);
    doc.text("Valores em reais (R$).", M, y + 9);
    y += 22;

    // ---- observações
    if (p.observacoes) {
      const t = doc.splitTextToSize(p.observacoes, W - 2 * M - 10);
      if (y + 12 + t.length * 4.5 > 275) { doc.addPage(); rodapePDF(doc); y = 20; }
      doc.setFillColor(...ROSA_50); doc.roundedRect(M, y, W - 2 * M, 10 + t.length * 4.5, 2.5, 2.5, "F");
      doc.setTextColor(...AMEIXA); doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.text("OBSERVAÇÕES", M + 5, y + 6);
      doc.setTextColor(...TINTA); doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.text(t, M + 5, y + 11);
      y += 14 + t.length * 4.5;
    }

    // ---- agradecimento
    if (y > 262) { doc.addPage(); rodapePDF(doc); y = 30; }
    doc.setDrawColor(...AMEIXA); doc.setLineWidth(0.6); doc.line(M, y + 2, W - M, y + 2);
    doc.setTextColor(...AMEIXA); doc.setFont("helvetica", "bolditalic"); doc.setFontSize(11);
    doc.text("Obrigada pela preferência!", W / 2, y + 10, { align: "center" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...CINZA);
    doc.text("Dúvidas sobre o pedido? Fale com a gente no WhatsApp " + fmtZap(CFG.WHATSAPP_LOJA || "") + ".", W / 2, y + 15.5, { align: "center" });

    const nomeArq = "pedido-" + p.numero + "-" + String(cli.nome || "cliente").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) + ".pdf";
    doc.save(nomeArq);
    avisar("Relatório do pedido #" + p.numero + " baixado.");
  } catch (e) {
    console.error(e);
    avisar("Não deu para gerar o PDF. Tente de novo.", "erro");
  } finally { if (botao) botao.disabled = false; }
}
function rodapePDF(doc) {
  const n = doc.internal.getNumberOfPages();
  doc.setFillColor(246, 221, 226); doc.rect(0, 287, 210, 10, "F");
  doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(98, 39, 63);
  const cnpj = String(CFG.CNPJ_LOJA || "").trim(), end = String(CFG.ENDERECO_LOJA || "").trim();
  doc.text(["Nuvella", "WhatsApp " + fmtZap(CFG.WHATSAPP_LOJA || ""), cnpj ? "CNPJ " + cnpj : "",
    end || (CFG.SITE_URL || "").replace(/^https?:\/\//, "").replace(/\/$/, "")].filter(Boolean).join("  ·  "), 14, 293);
  doc.text("Gerado em " + new Date().toLocaleString("pt-BR") + "  ·  pág. " + n, 196, 293, { align: "right" });
}

// CSV para Excel brasileiro (; e BOM). Protege contra fórmulas injetadas.
function celulaCSV(v) {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function baixarCSV(nome, cab, linhas) {
  const txt = "﻿" + [cab, ...linhas].map((l) => l.map(celulaCSV).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([txt], { type: "text/csv;charset=utf-8" }));
  const a = h("a", { href: url, download: nome }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const numBR = (v) => Number(v).toFixed(2).replace(".", ",");
function exportarCSVPlanilha(linhas) {
  baixarCSV("planilha-pedidos-" + S.planilhaMes + ".csv", ["Nº do pedido", "Data", "Cliente", "Produto", "Cor", "Quantidade", "Valor unitário", "Valor", "Status"],
    linhas.map((l) => [l.numero, new Date(l.data).toLocaleDateString("pt-BR"), l.cliente, l.produto, l.cor, l.qtd, numBR(l.unit), numBR(l.valor), STATUS[l.status].rot]));
}
function exportarCSVPedidos(lista) {
  baixarCSV("pedidos-nuvella.csv", ["Nº", "Data", "Cliente", "WhatsApp", "Itens", "Total", "Prazo", "Status", "Origem", "Pagamento"],
    lista.map((p) => [p.numero, fmtDataHora(p.criado_em), p.clientes ? p.clientes.nome : "", p.clientes ? p.clientes.whatsapp : "", resumoItens(p), numBR(p.total), p.prazo_entrega ? fmtData(p.prazo_entrega) : "", STATUS[p.status].rot, p.origem, p.pagamento || ""]));
}

/* ---------------------------------------------------------
   TELA: Clientes
   --------------------------------------------------------- */
let buscaClientes = "";
function telaClientes() {
  const stats = new Map();
  S.pedidos.forEach((p) => {
    const s = stats.get(p.cliente_id) || { n: 0, total: 0, ultimo: null, aberto: null };
    if (confirmado(p)) { s.n++; s.total += Number(p.total); }
    if (!s.ultimo || p.criado_em > s.ultimo) s.ultimo = p.criado_em;
    // pedido em andamento mais recente: é o que a cliente está acompanhando
    if ((ABERTOS.includes(p.status) || aguardandoPagamento(p)) && (!s.aberto || p.criado_em > s.aberto.criado_em)) s.aberto = p;
    stats.set(p.cliente_id, s);
  });
  const termo = buscaClientes.trim().toLowerCase();
  const lista = S.clientes.filter((c) => !termo || (c.nome + " " + (c.whatsapp || "") + " " + (c.cidade || "")).toLowerCase().includes(termo))
    .sort((a, b) => ((stats.get(b.id) || {}).total || 0) - ((stats.get(a.id) || {}).total || 0));

  const busca = h("input", { type: "search", placeholder: "Buscar cliente", value: buscaClientes, "aria-label": "Buscar clientes" });
  busca.addEventListener("input", debounce(() => { buscaClientes = busca.value; render(); const b = $("main input[type=search]"); if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } }, 250));

  let corpo;
  if (S.carregando) corpo = esqueleto(8, 34);
  else if (!lista.length) corpo = vazio("clientes", termo ? "Ninguém encontrado" : "Nenhuma cliente ainda", termo ? "Tente outro nome ou número." : "Clientes entram aqui sozinhas quando pedem pelo site.");
  else corpo = h("div", { class: "tabela-wrap" }, h("table", null,
    h("thead", null, h("tr", null, h("th", { text: "Cliente" }), h("th", { text: "WhatsApp" }), h("th", { text: "Cidade" }), h("th", { class: "num", text: "Pedidos" }), h("th", { class: "num", text: "Total gasto" }), h("th", { text: "Acompanhamento" }))),
    h("tbody", null, lista.map((c) => {
      const s = stats.get(c.id) || { n: 0, total: 0, ultimo: null };
      const tr = h("tr", { class: "linha-click" },
        h("td", { class: "forte", text: c.nome }),
        h("td", null, c.whatsapp ? h("a", { href: linkZap(c.whatsapp, "Olá, " + c.nome + "! Aqui é da Nuvella."), target: "_blank", rel: "noopener noreferrer" }, fmtZap(c.whatsapp)) : "—"),
        h("td", { text: c.cidade || "—" }), h("td", { class: "num", text: s.n }), h("td", { class: "num forte", text: brl(s.total) }),
        h("td", { style: "min-width:190px" }, s.aberto
          ? [h("div", { class: "etqs" }, h("span", { class: "forte", text: "#" + s.aberto.numero }), aguardandoPagamento(s.aberto) ? seloPagamento(s.aberto) : etiqueta(s.aberto.status), seloAtraso(s.aberto)), trilha(s.aberto),
             s.aberto.entrega_em ? h("div", { class: "fraco", text: "Entrega: " + fmtDataHora(s.aberto.entrega_em) }) : null]
          : h("span", { class: "fraco", text: s.ultimo ? "Nada em aberto · último em " + fmtData(s.ultimo) : "—" })));
      tr.addEventListener("click", (e) => { if (!e.target.closest("a")) abrirCliente(c.id); });
      return tr;
    }))));

  return h("div", { class: "cartao" },
    h("div", { class: "filtros", style: "margin-bottom:16px" }, h("div", { class: "busca" }, ic("busca"), busca),
      h("button", { class: "btn btn-sec btn-mini empurra", onclick: () => editarCliente(null) }, ic("mais"), "Nova cliente")),
    corpo);
}

function abrirCliente(id) {
  const c = S.clientes.find((x) => x.id === id); if (!c) return;
  const pedidos = S.pedidos.filter((p) => p.cliente_id === id);
  const g = $("#gavetaConteudo");
  g.replaceChildren(
    h("header", null, h("h2", { text: c.nome }), h("button", { class: "btn btn-fan", "aria-label": "Fechar", onclick: () => fechar("gaveta") }, ic("x"))),
    h("div", { class: "corpo" },
      h("dl", { class: "det" }, h("dt", { text: "WhatsApp" }), h("dd", { text: fmtZap(c.whatsapp) }),
        h("dt", { text: "E-mail" }), h("dd", { text: c.email || "—" }),
        h("dt", { text: "Endereço" }), h("dd", { text: enderecoCliente(c) || c.cidade || "—" }),
        h("dt", { text: "Observações" }), h("dd", { text: c.observacoes || "—" }),
        h("dt", { text: "Total gasto" }), h("dd", { class: "forte", text: brl(pedidos.filter(confirmado).reduce((s, p) => s + Number(p.total), 0)) })),
      h("h3", { text: "Acompanhamento dos pedidos", style: "font-size:1.05rem" }),
      pedidos.length ? h("div", { class: "lista" }, pedidos.map((p) => h("div", { class: "item linha-click", tabindex: "0", onclick: () => abrirPedido(p.id), onkeydown: (e) => { if (e.key === "Enter") abrirPedido(p.id); } },
        h("div", { class: "meio" },
          h("div", { class: "etqs" }, h("b", { text: "#" + p.numero + " · " + brl(p.total), style: "display:inline" }), etiqueta(p.status), seloPagamento(p), seloAtraso(p)),
          trilha(p),
          h("span", { text: fmtData(p.criado_em) + " · " + resumoItens(p) + (p.entrega_em ? " · entrega " + fmtDataHora(p.entrega_em) : p.prazo_entrega ? " · prazo " + fmtData(p.prazo_entrega) : "") })),
        h("span", { class: "btn btn-fan btn-mini" }, "Abrir")))) : h("p", { class: "ajuda", text: "Nenhum pedido ainda." })),
    h("footer", null,
      c.whatsapp ? h("a", { class: "btn btn-sec", href: linkZap(c.whatsapp, "Olá, " + c.nome + "! Aqui é da Nuvella."), target: "_blank", rel: "noopener noreferrer" }, ic("conversa"), "WhatsApp") : null,
      h("button", { class: "btn btn-pri", onclick: () => { fechar("gaveta"); editarCliente(c); } }, ic("lapis"), "Editar")));
  abrir("gaveta");
}

function enderecoCliente(c) {
  if (!c || !c.logradouro) return "";
  return [c.logradouro + (c.numero ? ", " + c.numero : ""), c.complemento, c.bairro, [c.cidade, c.uf].filter(Boolean).join(" - "), c.cep ? "CEP " + c.cep.replace(/^(\d{5})(\d{3})$/, "$1-$2") : ""].filter(Boolean).join(", ");
}
function editarCliente(c) {
  const nome = h("input", { type: "text", maxlength: "80", value: c ? c.nome : "", required: true });
  const zap = h("input", { type: "tel", value: c && c.whatsapp ? fmtZap(c.whatsapp) : "", placeholder: "(85) 99999-9999" });
  const cidade = h("input", { type: "text", maxlength: "80", value: c ? c.cidade || "" : "" });
  const obs = h("textarea", { rows: "3", maxlength: "500", value: c ? c.observacoes || "" : "" });
  const email = h("input", { type: "email", maxlength: "120", value: c ? c.email || "" : "" });
  const cep = h("input", { type: "text", inputmode: "numeric", maxlength: "9", value: c && c.cep ? c.cep.replace(/^(\d{5})(\d{3})$/, "$1-$2") : "", placeholder: "00000-000" });
  const rua = h("input", { type: "text", maxlength: "120", value: c ? c.logradouro || "" : "" });
  const num = h("input", { type: "text", maxlength: "20", value: c ? c.numero || "" : "" });
  const compl = h("input", { type: "text", maxlength: "80", value: c ? c.complemento || "" : "" });
  const bairro = h("input", { type: "text", maxlength: "80", value: c ? c.bairro || "" : "" });
  const uf = h("input", { type: "text", maxlength: "2", value: c ? c.uf || "" : "", style: "text-transform:uppercase" });
  const erroEl = h("div", { class: "erro-bloco oculto", role: "alert" });
  const btn = h("button", { class: "btn btn-pri", type: "submit" }, ic("check"), "Salvar");
  const form = h("form", { novalidate: true },
    h("header", null, h("h2", { text: c ? "Editar cliente" : "Nova cliente" }), h("button", { class: "btn btn-fan", type: "button", "aria-label": "Fechar", onclick: () => fechar("dlg") }, ic("x"))),
    h("div", { class: "corpo" }, h("label", { class: "campo" }, "Nome", nome), h("div", { class: "grade-2" }, h("label", { class: "campo" }, "WhatsApp", zap), h("label", { class: "campo" }, "E-mail", email)),
      h("div", { class: "grade-3" }, h("label", { class: "campo" }, "CEP", cep), h("label", { class: "campo" }, "Rua", rua), h("label", { class: "campo" }, "Número", num)),
      h("div", { class: "grade-3" }, h("label", { class: "campo" }, "Complemento", compl), h("label", { class: "campo" }, "Bairro", bairro), h("label", { class: "campo" }, "Cidade", cidade)),
      h("div", { class: "grade-3" }, h("label", { class: "campo" }, "UF", uf)),
      h("label", { class: "campo" }, "Observações", obs), erroEl),
    h("footer", null, h("button", { class: "btn btn-sec", type: "button", onclick: () => fechar("dlg") }, "Cancelar"), btn));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const falha = (t) => { erroEl.textContent = t; erroEl.classList.remove("oculto"); };
    const z = zap.value.trim() ? normalizaZap(zap.value) : null;
    if (nome.value.trim().length < 2) return falha("Escreva o nome.");
    if (zap.value.trim() && !z) return falha("WhatsApp inválido. Use DDD + número.");
    const em = email.value.trim().toLowerCase(), cp = soDigitos(cep.value), u = uf.value.trim().toUpperCase();
    if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return falha("E-mail inválido.");
    if (cp && cp.length !== 8) return falha("CEP com 8 números.");
    if (u && !/^[A-Z]{2}$/.test(u)) return falha("UF com 2 letras, ex: CE.");
    btn.disabled = true;
    try {
      await API.salvarCliente({ id: c ? c.id : null, nome: nome.value.trim(), whatsapp: z, cidade: cidade.value.trim(), observacoes: obs.value.trim(),
        email: em, cep: cp, logradouro: rua.value.trim(), numero: num.value.trim(), complemento: compl.value.trim(), bairro: bairro.value.trim(), uf: u });
      S.clientes = await API.clientes();
      fechar("dlg"); avisar("Cliente salva."); render();
    } catch (err) { falha(/duplicate|unique/i.test(err.message) ? "Já existe cliente com esse WhatsApp." : mensagemErro(err)); }
    finally { btn.disabled = false; }
  });
  $("#dlgConteudo").replaceChildren(form);
  abrir("dlg");
}

/* ---------------------------------------------------------
   TELA: Produtos (controle de valores)
   --------------------------------------------------------- */
const CATEGORIAS = {
  simples: "Toucas de cetim simples", premium: "Premium: kits touca + xuxinha", faixa: "Toucas com faixa",
  duplas: "Toucas duplas com faixa", reguladora: "Toucas duplas com reguladora", acessorios: "Acessórios", kits: "Kits e combos (antigo)",
  monte: "Monte a sua (escolha de cor, fora da lista)", barbearia: "Capas de barbearia"
};
// fotos "img/..." ficam na pasta da loja, um nível acima do painel
const fotoSrc = (url) => !url ? "" : /^img\//.test(url) ? "../" + url : url;
let filtroProdutos = { cat: "todos", busca: "", fora: false };

function telaProdutos() {
  const vendidos = new Map();
  S.pedidos.filter((p) => p.status !== "cancelado").forEach((p) => (p.itens_pedido || []).forEach((i) => {
    const v = vendidos.get(i.produto_id) || { qtd: 0, valor: 0 };
    v.qtd += i.qtd; v.valor += Number(i.subtotal); vendidos.set(i.produto_id, v);
  }));
  const termo = filtroProdutos.busca.trim().toLowerCase();
  // por padrão mostra só o que está no site (ativo); os antigos ficam num botão à parte
  const foraSite = S.produtos.filter((p) => !p.ativo).length;
  const base = S.produtos.filter((p) => filtroProdutos.fora ? !p.ativo : p.ativo);
  const lista = base.filter((p) => (filtroProdutos.cat === "todos" || p.categoria === filtroProdutos.cat) &&
    (!termo || (p.nome + " " + p.codigo).toLowerCase().includes(termo)));
  const semEstoque = S.produtos.filter((p) => p.ativo && (p.estoque || 0) <= 0).length;
  const pouco = S.produtos.filter((p) => p.ativo && p.estoque > 0 && p.estoque <= 3).length;

  const chips = h("div", { class: "filtros", role: "group", "aria-label": "Filtrar por categoria" },
    [["todos", filtroProdutos.fora ? "Todos fora do site" : "Todos no site"], ...Object.entries(CATEGORIAS).filter(([k]) => base.some((p) => p.categoria === k))].map(([k, rot]) =>
      h("button", { class: "chip", "aria-pressed": String(filtroProdutos.cat === k), onclick: () => { filtroProdutos.cat = k; render(); } },
        rot, h("span", { class: "n", text: "(" + (k === "todos" ? base.length : base.filter((p) => p.categoria === k).length) + ")" }))),
    foraSite ? h("button", { class: "chip", "aria-pressed": String(!!filtroProdutos.fora), title: "Produtos antigos que não aparecem mais no site",
      onclick: () => { filtroProdutos.fora = !filtroProdutos.fora; filtroProdutos.cat = "todos"; render(); } },
      filtroProdutos.fora ? "Voltar aos do site" : "Fora do site", h("span", { class: "n", text: "(" + foraSite + ")" })) : null);
  const busca = h("input", { type: "search", placeholder: "Buscar produto", value: filtroProdutos.busca, "aria-label": "Buscar produtos" });
  busca.addEventListener("input", debounce(() => { filtroProdutos.busca = busca.value; render(); const b = $("main input[type=search]"); if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } }, 250));

  let corpo;
  if (S.carregando) corpo = esqueleto(6, 48);
  else if (!S.produtos.length) corpo = vazio("produtos", "Nenhum produto", "Cadastre as toucas, preços, fotos e estoque.", ehAdmin() ? h("button", { class: "btn btn-pri", onclick: () => editarProduto(null) }, ic("mais"), "Novo produto") : null);
  else if (!lista.length) corpo = vazio("busca", "Nada encontrado", "Tente outra categoria ou busca.");
  else corpo = h("div", { class: "tabela-wrap" }, h("table", null,
    h("thead", null, h("tr", null, h("th", { text: "Produto" }), h("th", { class: "num", text: "Preço" }), h("th", { class: "num", text: "Estoque" }),
      h("th", { class: "num", text: "Vendidos" }), h("th", { class: "num", text: "Faturado" }), h("th", { text: "Situação" }), ehAdmin() ? h("th", null) : null)),
    h("tbody", null, lista.map((p) => {
      const v = vendidos.get(p.id) || { qtd: 0, valor: 0 };
      const est = Number(p.estoque) || 0;
      // ajuste rápido de estoque (+1 / -1) sem abrir o formulário
      const ajustar = async (d) => {
        if (est + d < 0) return;
        try { await API.salvarProduto(Object.assign({}, p, { estoque: est + d })); S.produtos = await API.produtos(); render(); }
        catch (e) { avisar(mensagemErro(e), "erro"); }
      };
      return h("tr", null,
        h("td", null, h("div", { class: "prod-cel" },
          p.foto_url ? h("img", { src: fotoSrc(p.foto_url), alt: "", loading: "lazy", class: "miniatura" }) : h("span", { class: "miniatura vazia" }, ic("foto")),
          h("div", null, h("div", { class: "forte", text: p.nome }),
            h("div", { class: "fraco", text: (CATEGORIAS[p.categoria] || "Sem categoria") + " · " + p.codigo + (p.destaque ? " · destaque" : "") })))),
        h("td", { class: "num" }, h("div", { class: "forte", text: brl(p.preco) }),
          p.preco_atacado !== null && p.preco_atacado !== undefined && Number(p.preco_atacado) < Number(p.preco) ? h("div", { class: "fraco", text: "atacado " + brl(p.preco_atacado) + " (" + p.atacado_min + "+)" }) : null),
        h("td", { class: "num" }, ehAdmin()
          ? h("div", { class: "estoque-ctl" },
              h("button", { class: "btn btn-fan btn-mini", "aria-label": "Tirar 1 do estoque de " + p.nome, onclick: () => ajustar(-1) }, "−"),
              h("b", { class: est <= 0 ? "alerta-txt" : est <= 3 ? "aviso-txt" : "", text: est }),
              h("button", { class: "btn btn-fan btn-mini", "aria-label": "Somar 1 ao estoque de " + p.nome, onclick: () => ajustar(1) }, "+"))
          : h("b", { text: est })),
        h("td", { class: "num", text: fmtInt.format(v.qtd) }), h("td", { class: "num", text: brl(v.valor) }),
        h("td", null, h("span", { class: "etq " + (!p.ativo ? "cancelado" : est <= 0 ? "atrasado" : "concluido"), text: !p.ativo ? "Fora do site" : est <= 0 ? "Esgotado" : "No site" })),
        ehAdmin() ? h("td", null, h("button", { class: "btn btn-fan btn-mini", onclick: () => editarProduto(p) }, ic("lapis"), "Editar")) : null);
    }))));
  return h("div", { class: "cartao" },
    h("header", null, h("h2", { text: "Produtos, preços e estoque" }),
      ehAdmin() ? h("button", { class: "btn btn-sec btn-mini", onclick: () => editarProduto(null) }, ic("mais"), "Novo produto") : null,
      h("p", { class: "sub", text: "A loja mostra exatamente o que está aqui. O estoque baixa sozinho a cada pedido e volta se o pedido for cancelado." +
        (semEstoque ? " " + semEstoque + " esgotado(s)." : "") + (pouco ? " " + pouco + " com 3 ou menos." : "") })),
    h("div", { style: "display:flex;flex-direction:column;gap:12px;margin-bottom:16px" }, chips, h("div", { class: "filtros" }, h("div", { class: "busca" }, ic("busca"), busca))),
    corpo);
}

/* lista separada por vírgula -> array limpo e sem repetição */
const listaDeTexto = (t) => [...new Set(String(t || "").split(",").map((s) => s.trim()).filter(Boolean))].slice(0, 40);

function editarProduto(p) {
  const nome = h("input", { type: "text", maxlength: "80", value: p ? p.nome : "" });
  const codigo = h("input", { type: "text", maxlength: "40", value: p ? p.codigo : "", placeholder: "ex: touca-floral", disabled: !!p });
  const categoria = h("select", null, Object.entries(CATEGORIAS).filter(([k]) => k !== "kits" || (p && p.categoria === "kits")).map(([k, t]) => h("option", { value: k, text: t, selected: p ? p.categoria === k : k === "simples" })));
  const descricao = h("textarea", { rows: "4", maxlength: "1500", value: p ? p.descricao || "" : "" });
  const preco = h("input", { type: "number", min: "0", step: "0.01", value: p ? p.preco : "" });
  const atac = h("input", { type: "number", min: "0", step: "0.01", value: p && p.preco_atacado !== null && p.preco_atacado !== undefined ? p.preco_atacado : "" });
  const min = h("input", { type: "number", min: "1", step: "1", value: p ? p.atacado_min : 10 });
  const estoque = h("input", { type: "number", min: "0", step: "1", value: p ? p.estoque || 0 : 0 });
  const ordem = h("input", { type: "number", min: "0", step: "1", value: p ? p.ordem ?? 100 : 100 });
  const cores = h("textarea", { rows: "2", maxlength: "1200", value: p && p.cores ? p.cores.join(", ") : "", placeholder: "Rosa bebê, Lilás, Vinho" });
  const modelos = h("input", { type: "text", maxlength: "300", value: p && p.modelos ? p.modelos.join(", ") : "", placeholder: "Padrão, G (cabelo volumoso)" });
  const duas = h("input", { type: "checkbox", checked: p ? !!p.duas_cores : false });
  const destaque = h("input", { type: "checkbox", checked: p ? !!p.destaque : false });
  const ativo = h("input", { type: "checkbox", checked: p ? p.ativo : true });
  let fotoUrl = p ? p.foto_url || "" : "";
  const previa = h("img", { class: "foto-previa", alt: "Foto do produto", src: fotoSrc(fotoUrl) || null });
  if (!fotoUrl) previa.classList.add("oculto");
  const arquivo = h("input", { type: "file", accept: "image/webp,image/jpeg,image/png", class: "oculto" });
  const statusFoto = h("span", { class: "fraco", text: fotoUrl ? "" : "Sem foto" });
  arquivo.addEventListener("change", async () => {
    const f = arquivo.files[0]; if (!f) return;
    statusFoto.textContent = "Enviando foto…";
    try {
      fotoUrl = await API.enviarFoto(f, (p ? p.codigo : codigo.value) || "produto");
      previa.src = fotoSrc(fotoUrl); previa.classList.remove("oculto"); statusFoto.textContent = "Foto enviada. Clique em Salvar.";
    } catch (e) { statusFoto.textContent = ""; avisar(mensagemErro(e), "erro"); }
    arquivo.value = "";
  });
  const erroEl = h("div", { class: "erro-bloco oculto", role: "alert" });
  const btn = h("button", { class: "btn btn-pri", type: "submit" }, ic("check"), "Salvar");
  const excluir = p ? h("button", { class: "btn btn-sec perigo", type: "button", onclick: async () => {
    if (!confirm("Excluir \"" + p.nome + "\" de vez? Os pedidos antigos continuam com o nome do produto. Se quiser só tirar da loja, desmarque \"Disponível na loja\".")) return;
    excluir.disabled = true;
    try { await API.excluirProduto(p.id); S.produtos = await API.produtos(); fechar("dlg"); avisar("Produto excluído."); render(); }
    catch (e) { avisar(mensagemErro(e), "erro"); excluir.disabled = false; }
  } }, ic("lixo"), "Excluir") : null;

  const form = h("form", { novalidate: true },
    h("header", null, h("h2", { text: p ? "Editar produto" : "Novo produto" }), h("button", { class: "btn btn-fan", type: "button", "aria-label": "Fechar", onclick: () => fechar("dlg") }, ic("x"))),
    h("div", { class: "corpo" },
      h("div", { class: "foto-campo" }, previa,
        h("div", null, h("button", { class: "btn btn-sec btn-mini", type: "button", onclick: () => arquivo.click() }, ic("upload"), fotoUrl ? "Trocar foto" : "Enviar foto"),
          arquivo, h("div", null, statusFoto), h("p", { class: "ajuda", text: "WebP, JPG ou PNG até 2 MB. Foto quadrada ou em pé fica melhor." }))),
      h("div", { class: "grade-2" }, h("label", { class: "campo" }, "Nome", nome), h("label", { class: "campo" }, "Código", codigo)),
      p ? null : h("p", { class: "ajuda", text: "O código identifica o produto nos pedidos: letras minúsculas, números e hífen. Não muda depois." }),
      h("label", { class: "campo" }, "Categoria", categoria),
      h("label", { class: "campo" }, "Descrição completa", descricao),
      h("div", { class: "grade-3" }, h("label", { class: "campo" }, "Preço (R$)", preco), h("label", { class: "campo" }, "Preço atacado (R$)", atac), h("label", { class: "campo" }, "Atacado a partir de", min)),
      h("div", { class: "grade-2" }, h("label", { class: "campo" }, "Estoque (peças)", estoque), h("label", { class: "campo" }, "Ordem na loja", ordem)),
      h("label", { class: "campo" }, "Cores (separe por vírgula)", cores),
      h("label", { class: "check" }, duas, "A cliente escolhe também a cor da faixa"),
      h("label", { class: "campo" }, "Modelos (separe por vírgula)", modelos),
      h("label", { class: "check" }, destaque, "Destaque (aparece em Mais vendidos)"),
      h("label", { class: "check" }, ativo, "Disponível na loja"), erroEl),
    h("footer", null, excluir, h("button", { class: "btn btn-sec", type: "button", onclick: () => fechar("dlg") }, "Cancelar"), btn));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const falha = (t) => { erroEl.textContent = t; erroEl.classList.remove("oculto"); };
    const dados = { id: p ? p.id : null, codigo: p ? p.codigo : codigo.value.trim().toLowerCase(), nome: nome.value.trim(),
      categoria: categoria.value, descricao: descricao.value.trim(), foto_url: fotoUrl || null,
      preco: Number(preco.value), preco_atacado: atac.value === "" ? null : Number(atac.value), atacado_min: parseInt(min.value, 10) || 10,
      estoque: parseInt(estoque.value, 10), ordem: parseInt(ordem.value, 10) || 100,
      cores: listaDeTexto(cores.value), modelos: listaDeTexto(modelos.value),
      duas_cores: duas.checked, destaque: destaque.checked, ativo: ativo.checked };
    if (dados.nome.length < 2) return falha("Escreva o nome do produto.");
    if (!/^[a-z0-9_-]{2,40}$/.test(dados.codigo)) return falha("Código inválido: use letras minúsculas, números e hífen.");
    if (!(dados.preco >= 0) || preco.value === "") return falha("Preço inválido.");
    if (!(dados.estoque >= 0)) return falha("Estoque inválido.");
    if (dados.duas_cores && dados.cores.length < 2) return falha("Para escolher a cor da faixa, cadastre pelo menos 2 cores.");
    btn.disabled = true;
    try { await API.salvarProduto(dados); S.produtos = await API.produtos(); fechar("dlg"); avisar("Produto salvo. A loja já mostra a mudança."); render(); }
    catch (err) { falha(/duplicate|unique/i.test(err.message || "") ? "Já existe produto com esse código." : mensagemErro(err)); }
    finally { btn.disabled = false; }
  });
  $("#dlgConteudo").replaceChildren(form);
  abrir("dlg");
}

/* ---------------------------------------------------------
   TELA: Opiniões das clientes (enviadas pelo site)
   --------------------------------------------------------- */
const midiasCache = new Map();
function telaOpinioes() {
  const lista = S.opinioes;
  let corpo;
  if (lista === null) corpo = esqueleto(4, 60);
  else if (!lista.length) corpo = vazio("estrela", "Nenhuma opinião ainda", "Quando uma cliente deixar a opinião no site, ela aparece aqui.");
  else corpo = h("div", { class: "lista-opinioes" }, lista.map((o) => {
    const alternar = async () => {
      try { const n = await API.mudarOpiniao(o.id, { publicado: !o.publicado }); Object.assign(o, n); avisar(o.publicado ? "Opinião aparecendo no site." : "Opinião escondida do site."); render(); }
      catch (e) { avisar(mensagemErro(e), "erro"); }
    };
    const apagar = async () => {
      if (!confirm("Apagar esta opinião de vez?")) return;
      try { await API.excluirOpiniao(o.id); S.opinioes = S.opinioes.filter((x) => x.id !== o.id); avisar("Opinião apagada."); render(); }
      catch (e) { avisar(mensagemErro(e), "erro"); }
    };
    const fotos = h("div", { class: "op-midias" });
    if (o.tem_midia) {
      const cache = midiasCache.get(o.id);
      const pintar = (l) => fotos.replaceChildren(...(l.length ? l.map((m) => /^video\//.test(m.tipo)
        ? h("video", { src: m.url, controls: "", playsinline: "", preload: "metadata" })
        : h("a", { href: m.url, target: "_blank", rel: "noopener noreferrer", title: "Abrir foto" }, h("img", { src: m.url, alt: "Foto enviada por " + o.nome, loading: "lazy" })))
        : [h("span", { class: "fraco", text: "A cliente marcou foto/vídeo, mas o arquivo não chegou." })]));
      if (cache) pintar(cache);
      else { fotos.append(h("span", { class: "fraco", text: "Carregando fotos…" })); API.midiasOpiniao(o.id).then((l) => { midiasCache.set(o.id, l); pintar(l); }).catch(() => pintar([])); }
    }
    const aguardando = o.tem_midia && !o.publicado;
    return h("div", { class: "opiniao" + (o.publicado ? "" : " escondida") + (aguardando ? " aguardando" : "") },
      h("div", { class: "topo-op" },
        h("b", { text: o.nome }), h("span", { class: "fraco", text: [o.cidade, o.produto, fmtData(o.criado_em)].filter(Boolean).join(" · ") }),
        h("span", { class: "estrelas-op", "aria-label": o.nota + " de 5", text: "★".repeat(o.nota) + "☆".repeat(5 - o.nota) })),
      h("p", { text: o.comentario }),
      o.tem_midia ? fotos : null,
      ehAdmin() ? h("div", { class: "acoes-op" },
        h("span", { class: "etq " + (o.publicado ? "concluido" : aguardando ? "atrasado" : "cancelado"), text: o.publicado ? "No site" : aguardando ? "Esperando aprovação" : "Escondida" }),
        h("button", { class: "btn " + (aguardando ? "btn-pri" : "btn-fan") + " btn-mini", onclick: alternar }, o.publicado ? "Esconder do site" : aguardando ? "Aprovar e mostrar no site" : "Mostrar no site"),
        h("button", { class: "btn btn-fan btn-mini perigo", onclick: apagar }, ic("lixo"), "Apagar")) : null);
  }));
  const media = lista && lista.length ? (lista.reduce((s, o) => s + o.nota, 0) / lista.length).toFixed(1).replace(".", ",") : null;
  return h("div", { class: "cartao" },
    h("header", null, h("h2", { text: "Opiniões das clientes" }),
      h("p", { class: "sub", text: "Só texto aparece no site na hora. Com foto ou vídeo, espera a sua aprovação. Esconda as que não quiser mostrar." + (media ? " Nota média: " + media + " de 5." : "") })),
    corpo);
}

/* ---------------------------------------------------------
   TELA: Agenda (Google Agenda via Edge Function)
   --------------------------------------------------------- */
/* ---------------------------------------------------------
   TELA: Agenda de entregas — calendário do mês
   Mostra as entregas dos pedidos (dia marcado ou prazo) e os
   compromissos da Google Agenda. O que é criado aqui vai para a
   Google Agenda (pela função "google"), e cada pedido com dia de
   entrega entra lá sozinho e muda junto com o pedido.
   --------------------------------------------------------- */
const DIAS_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
let AG = { mes: mesChave(new Date()), dia: hojeISO(), visao: "mes" };
let cacheEventos = { chave: null, lista: [], erro: null, carregando: false };
const isoDia = (d) => mesChave(d) + "-" + String(d.getDate()).padStart(2, "0");
// intervalo visível do calendário (semanas completas do mês)
function gradeDoMes(chave) {
  const [a, m] = chave.split("-").map(Number);
  const primeiro = new Date(a, m - 1, 1);
  const inicio = new Date(a, m - 1, 1 - primeiro.getDay());
  const ultimo = new Date(a, m, 0);
  const fim = new Date(a, m - 1, ultimo.getDate() + (6 - ultimo.getDay()));
  const dias = [];
  for (let d = new Date(inicio); d <= fim; d.setDate(d.getDate() + 1)) dias.push(new Date(d));
  return { dias, inicio, fim: new Date(fim.getFullYear(), fim.getMonth(), fim.getDate() + 1) };
}
async function carregarEventos(forcar) {
  const { inicio, fim } = gradeDoMes(AG.mes);
  const chave = AG.mes;
  if (!forcar && cacheEventos.chave === chave && !cacheEventos.erro) return;
  cacheEventos = { chave, lista: cacheEventos.chave === chave ? cacheEventos.lista : [], erro: null, carregando: true };
  if (S.tela === "agenda") render();
  try {
    const r = await API.google("listar_eventos", { de: inicio.toISOString(), ate: fim.toISOString() });
    if (cacheEventos.chave !== chave) return; // trocou de mês no meio
    cacheEventos = { chave, lista: r.eventos || [], erro: null, carregando: false };
  } catch (e) { cacheEventos = { chave, lista: [], erro: mensagemErro(e), carregando: false }; }
  if (S.tela === "agenda") render();
}
// tudo o que cai em cada dia: entregas dos pedidos + compromissos do Google
function itensDaAgenda() {
  const porDia = new Map();
  const por = (dia, item) => { if (!porDia.has(dia)) porDia.set(dia, []); porDia.get(dia).push(item); };
  const pedidosNaAgenda = new Set();
  S.pedidos.filter((p) => confirmado(p) && p.status !== "cancelado" && diaEntrega(p)).forEach((p) => {
    pedidosNaAgenda.add(p.id);
    por(diaEntrega(p), { tipo: "entrega", pedido: p, hora: p.entrega_em ? new Date(p.entrega_em) : null,
      titulo: "#" + p.numero + " · " + (p.clientes ? p.clientes.nome : ""), concluido: p.status === "concluido", atrasado: estaAtrasado(p), marcado: !!p.entrega_em });
  });
  (cacheEventos.lista || []).forEach((e) => {
    if (e.pedido_id && pedidosNaAgenda.has(e.pedido_id)) return; // já aparece como entrega
    const ini = e.dia_inteiro ? dataLocal(String(e.inicio).slice(0, 10)) : new Date(e.inicio);
    por(isoDia(ini), { tipo: "google", evento: e, hora: e.dia_inteiro ? null : ini, titulo: e.titulo });
  });
  porDia.forEach((l) => l.sort((a, b) => (a.hora ? +a.hora : -1) - (b.hora ? +b.hora : -1)));
  return porDia;
}
const horaTxt = (d) => d ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";

function telaAgenda() {
  const g = S.google;
  const conexao = h("div", { class: "cartao" },
    h("header", null, h("h2", { text: "Google Agenda e Planilhas" })),
    !g.verificado ? esqueleto(1, 40) :
    h("div", { class: "conexao" },
      h("span", { class: "ponto" + (g.conectado ? " on" : "") }),
      h("div", { class: "txt" },
        h("b", { text: g.conectado ? "Conectado" + (g.email ? " a " + g.email : "") : "Não conectado" }),
        h("div", { class: "ajuda", text: g.conectado
          ? "Cada pedido com dia de entrega (ou prazo) entra na agenda sozinho e muda junto quando você muda o pedido. A planilha “Nuvella — Pedidos” é atualizada pela aba Planilha."
          : g.erro && !/Conecte/.test(g.erro) ? "A integração ainda não está publicada no Supabase (" + g.erro + "). Veja o LEIA-ME." : "Conecte a conta Google da loja para agendar as entregas e mandar os pedidos para o Google Planilhas." })),
      g.conectado
        ? [h("button", { class: "btn btn-sec btn-mini", onclick: async (e) => {
              e.currentTarget.disabled = true;
              try { const r = await API.google("sincronizar"); avisar(r.agendados ? r.agendados + " entrega(s) agendada(s)." : "Tudo já está na agenda."); recarregarPedidos(); carregarEventos(); }
              catch (err) { avisar(mensagemErro(err), "erro"); }
            } }, ic("sync"), "Sincronizar pedidos"),
           ehAdmin() ? h("button", { class: "btn btn-fan btn-mini", onclick: async () => {
              if (!confirm("Desconectar a conta Google do painel?")) return;
              try { await API.google("desconectar"); S.google = { conectado: false, verificado: true }; render(); } catch (err) { avisar(mensagemErro(err), "erro"); }
            } }, "Desconectar") : null]
        : ehAdmin() ? h("button", { class: "btn btn-pri", onclick: async (e) => {
              e.currentTarget.disabled = true;
              try { location.href = await API.googleConectar(); } catch (err) { avisar(mensagemErro(err), "erro"); e.currentTarget.disabled = false; }
            } }, ic("agenda"), "Conectar Google") : h("span", { class: "ajuda", text: "Peça para a administradora conectar." })));


  if (g.conectado && cacheEventos.chave !== AG.mes && !cacheEventos.carregando) setTimeout(() => carregarEventos(), 0);
  const porDia = itensDaAgenda();
  const [ano, mes] = AG.mes.split("-").map(Number);
  const mudarMes = (delta) => { const d = new Date(ano, mes - 1 + delta, 1); AG.mes = mesChave(d); AG.dia = delta === 0 ? hojeISO() : isoDia(d); if (delta === 0) AG.mes = mesChave(new Date()); render(); };

  // ---------- grade do mês ----------
  const { dias } = gradeDoMes(AG.mes);
  const chip = (it) => h("button", { type: "button", class: "ev " + (it.tipo === "google" ? "ev-google" : it.atrasado ? "ev-atraso" : it.concluido ? "ev-ok" : it.marcado ? "ev-entrega" : "ev-prazo"),
    title: (it.hora ? horaTxt(it.hora) + " · " : "") + it.titulo + (it.tipo === "entrega" && !it.marcado ? " (prazo, sem hora marcada)" : ""),
    onclick: (e) => { e.stopPropagation(); if (it.tipo === "entrega") abrirPedido(it.pedido.id); else { AG.dia = isoDia(it.hora || dataLocal(String(it.evento.inicio).slice(0, 10))); render(); } } },
    it.hora ? h("b", { text: horaTxt(it.hora) }) : null, h("span", { text: it.titulo }));
  const grade = h("div", { class: "cal", role: "grid", "aria-label": "Calendário de " + rotuloMes(AG.mes) },
    DIAS_SEMANA.map((d) => h("div", { class: "cal-sem", role: "columnheader", text: d })),
    dias.map((d) => {
      const iso = isoDia(d), itens = porDia.get(iso) || [];
      const fora = d.getMonth() !== mes - 1;
      const cel = h("div", { class: "cal-dia" + (fora ? " fora" : "") + (iso === hojeISO() ? " hoje" : "") + (iso === AG.dia ? " sel" : ""), role: "gridcell", tabindex: "0", "aria-label": d.toLocaleDateString("pt-BR", { day: "numeric", month: "long" }) + ", " + itens.length + " item(ns)",
        onclick: () => { AG.dia = iso; render(); }, onkeydown: (e) => { if (e.key === "Enter") { AG.dia = iso; render(); } } },
        h("span", { class: "n", text: d.getDate() }),
        itens.slice(0, 3).map(chip),
        itens.length > 3 ? h("span", { class: "mais", text: "+" + (itens.length - 3) + " mais" }) : null);
      return cel;
    }));

  const legenda = h("div", { class: "legenda" },
    h("span", null, h("i", { style: "background:var(--rosa-forte)" }), "Entrega marcada"),
    h("span", null, h("i", { style: "background:#F3DDE3;outline:1px solid #E2B3BE" }), "Prazo (sem hora)"),
    h("span", null, h("i", { style: "background:var(--atraso)" }), "Atrasado"),
    h("span", null, h("i", { style: "background:var(--ok)" }), "Concluído"),
    h("span", null, h("i", { style: "background:#E6EEF9;outline:1px solid #9DB8E3" }), "Google Agenda"));

  const cartaoCal = h("div", { class: "cartao" },
    h("header", null,
      h("h2", { text: rotuloMes(AG.mes) }),
      h("div", { class: "acoes-op" },
        h("button", { class: "btn btn-sec btn-mini", "aria-label": "Mês anterior", onclick: () => mudarMes(-1) }, "‹"),
        h("button", { class: "btn btn-sec btn-mini", onclick: () => mudarMes(0) }, "Hoje"),
        h("button", { class: "btn btn-sec btn-mini", "aria-label": "Próximo mês", onclick: () => mudarMes(1) }, "›"),
        g.conectado ? h("button", { class: "btn btn-fan btn-mini", onclick: () => carregarEventos(true) }, ic("sync"), cacheEventos.carregando ? "Atualizando…" : "Atualizar") : null)),
    legenda,
    cacheEventos.erro ? h("div", { class: "erro-bloco", style: "margin-bottom:12px" }, ic("alerta"), "Google Agenda: " + cacheEventos.erro) : null,
    !g.conectado && g.verificado ? h("p", { class: "ajuda", style: "margin-bottom:12px", text: "Mostrando só as entregas dos pedidos. Conecte o Google para ver e criar compromissos aqui e lá." }) : null,
    grade);

  // ---------- painel do dia escolhido ----------
  const dSel = dataLocal(AG.dia);
  const doDia = porDia.get(AG.dia) || [];
  const listaDia = !doDia.length ? h("p", { class: "ajuda", text: "Nada neste dia." }) : h("div", { class: "lista" }, doDia.map((it) => h("div", { class: "item" },
    h("div", { class: "data", style: "width:60px" }, h("b", { text: it.hora ? horaTxt(it.hora) : "dia", style: "font-size:.85rem" }), h("small", { text: it.tipo === "google" ? "google" : "entrega" })),
    h("div", { class: "meio" }, h("b", { text: it.titulo }),
      h("span", { text: it.tipo === "entrega" ? resumoItens(it.pedido) + " · " + (STATUS[it.pedido.status] || {}).rot + (it.marcado ? "" : " · só prazo, marque a hora") + (it.pedido.google_evento_id ? " · na Google Agenda" : "") : it.evento.dia_inteiro ? "Dia inteiro" : horaTxt(it.hora) + (it.evento.fim ? " – " + horaTxt(new Date(it.evento.fim)) : "") })),
    it.tipo === "entrega" ? h("button", { class: "btn btn-fan btn-mini", onclick: () => abrirPedido(it.pedido.id) }, "Abrir") : null,
    it.tipo === "google" && it.evento.link && /^https:\/\/(www\.)?google\.com\//.test(it.evento.link) ? h("a", { class: "btn btn-fan btn-mini", href: it.evento.link, target: "_blank", rel: "noopener noreferrer", "aria-label": "Abrir no Google Agenda" }, ic("link")) : null,
    it.tipo === "google" && ehAdmin() ? h("button", { class: "btn btn-fan btn-mini perigo", "aria-label": "Apagar compromisso", onclick: async () => {
      if (!confirm("Apagar “" + it.titulo + "” da Google Agenda?")) return;
      try { await API.google("remover_compromisso", { evento_id: it.evento.id }); avisar("Compromisso apagado da Google Agenda."); carregarEventos(true); } catch (e) { avisar(mensagemErro(e), "erro"); }
    } }, ic("lixo")) : null)));

  // novo compromisso já no dia escolhido (vai direto para a Google Agenda)
  const titulo = h("input", { type: "text", maxlength: "120", placeholder: "Ex.: Comprar cetim no centro" });
  const hIni = h("input", { type: "time", value: "09:00" });
  const hFim = h("input", { type: "time", value: "10:00" });
  const desc = h("textarea", { rows: "2", maxlength: "1000" });
  const btn = h("button", { class: "btn btn-pri", type: "submit", disabled: !g.conectado }, ic("mais"), "Criar na Google Agenda");
  const form = h("form", { novalidate: true, style: "display:flex;flex-direction:column;gap:12px" },
    h("label", { class: "campo" }, "Compromisso", titulo),
    h("div", { class: "grade-2" }, h("label", { class: "campo" }, "Início", hIni), h("label", { class: "campo" }, "Fim", hFim)),
    h("label", { class: "campo" }, "Detalhes", desc), btn,
    !g.conectado ? h("span", { class: "ajuda", text: "Conecte o Google para criar compromissos." }) : null);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!titulo.value.trim() || !hIni.value) { avisar("Escreva o compromisso e a hora de início.", "erro"); return; }
    const i = new Date(AG.dia + "T" + hIni.value), f = new Date(AG.dia + "T" + (hFim.value || hIni.value));
    if (f <= i) f.setTime(i.getTime() + 3600e3);
    btn.disabled = true;
    try {
      await API.google("criar_compromisso", { titulo: titulo.value.trim(), inicio: i.toISOString(), fim: f.toISOString(), descricao: desc.value.trim() });
      avisar("Compromisso criado na Google Agenda."); carregarEventos(true);
    } catch (err) { avisar(mensagemErro(err), "erro"); btn.disabled = false; }
  });

  const cartaoDia = h("div", { class: "cartao" },
    h("header", null, h("h2", { text: dSel.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }).replace(/^./, (c) => c.toUpperCase()) })),
    listaDia,
    h("h3", { text: "Novo compromisso neste dia", style: "font-size:1rem;margin:20px 0 10px" }), form);

  // pedidos pagos sem dia de entrega marcado: é daqui que a admin agenda
  const semDia = S.pedidos.filter((p) => ["novo", "em_andamento", "pronto"].includes(p.status) && confirmado(p) && !p.entrega_em)
    .sort((a, b) => (a.prazo_entrega || "9999").localeCompare(b.prazo_entrega || "9999"));
  const cartaoSemDia = h("div", { class: "cartao" },
    h("header", null, h("h2", { text: "Pagos sem dia de entrega" }), h("p", { class: "sub", text: "Toque no pedido, marque o dia e a hora e salve: vai para a Google Agenda e para o acompanhamento da cliente." })),
    S.carregando ? esqueleto(3, 40) : !semDia.length ? h("p", { class: "ajuda", text: "Todos os pedidos pagos já têm dia de entrega." })
      : h("div", { class: "lista" }, semDia.slice(0, 12).map((p) => h("div", { class: "item linha-click", tabindex: "0", onclick: () => abrirPedido(p.id), onkeydown: (e) => { if (e.key === "Enter") abrirPedido(p.id); } },
          h("div", { class: "meio" }, h("b", { text: "#" + p.numero + " · " + (p.clientes ? p.clientes.nome : "") }),
            h("span", { text: resumoItens(p) + (p.prazo_entrega ? " · prazo " + fmtData(p.prazo_entrega) : " · sem prazo") })),
          seloAtraso(p), h("span", { class: "btn btn-sec btn-mini" }, ic("agenda"), "Marcar dia")))));

  return [conexao, h("div", { class: "agenda-grade" }, cartaoCal, h("div", { style: "display:flex;flex-direction:column;gap:16px" }, cartaoDia, cartaoSemDia))];
}

/* ---------------------------------------------------------
   TELA: Funil de tráfego
   Visitas do site → viu produto → carrinho → checkout → pedido → pago,
   no total e por origem (utm_source ou o site que mandou a visita).
   Os números vêm do banco (funil_trafego, só admin).
   --------------------------------------------------------- */
let FU = { periodo: "30", dados: null, carregando: false, erro: null, chave: null };
function periodoFunil() {
  const agora = new Date();
  if (FU.periodo === "mes") return [new Date(agora.getFullYear(), agora.getMonth(), 1), new Date(agora.getTime() + 60e3)];
  return [new Date(agora.getTime() - Number(FU.periodo) * 864e5), new Date(agora.getTime() + 60e3)];
}
async function carregarFunil() {
  const [de, ate] = periodoFunil();
  FU.carregando = true; FU.chave = FU.periodo; if (S.tela === "funil") render();
  try { FU.dados = await API.funil(de.toISOString(), ate.toISOString()); FU.erro = null; }
  catch (e) { FU.erro = mensagemErro(e); FU.dados = []; }
  FU.carregando = false; if (S.tela === "funil") render();
}
const pct = (a, b) => b ? (a / b * 100).toFixed(1).replace(".", ",") + "%" : "—";

function telaFunil() {
  if (!ehAdmin()) return vazio("funil", "Só para a administradora", "Peça para a administradora ver esta parte.");
  if (FU.chave !== FU.periodo && !FU.carregando) setTimeout(carregarFunil, 0);
  const linhas = FU.dados || [];
  const soma = (k) => linhas.reduce((t, l) => t + Number(l[k] || 0), 0);
  const ETAPAS_F = [["visitas", "Visitas no site"], ["produto", "Viram um produto"], ["carrinho", "Puseram no carrinho"], ["checkout", "Foram para os dados"], ["pedidos", "Fizeram o pedido"], ["pagos", "Pagaram"]];
  const tot = ETAPAS_F.map(([k, r]) => ({ k, r, n: soma(k) }));
  const fat = soma("faturamento");

  const periodo = h("select", { "aria-label": "Período", onchange: (e) => { FU.periodo = e.target.value; render(); } },
    [["7", "Últimos 7 dias"], ["30", "Últimos 30 dias"], ["90", "Últimos 90 dias"], ["mes", "Este mês"]].map(([v, t]) => h("option", { value: v, selected: FU.periodo === v, text: t })));

  const kpis = h("div", { class: "kpis" },
    [["Visitas", fmtInt.format(tot[0].n), "pessoas diferentes que abriram o site"],
     ["Pedidos pagos", fmtInt.format(tot[5].n), pct(tot[5].n, tot[0].n) + " das visitas viraram venda"],
     ["Faturamento do tráfego", brl(fat), "vendas pagas que vieram do site"],
     ["Abandono no carrinho", pct(tot[2].n - tot[4].n, tot[2].n), fmtInt.format(Math.max(0, tot[2].n - tot[4].n)) + " puseram no carrinho e não pediram"]]
      .map(([r, v, c]) => h("div", { class: "cartao kpi" }, h("div", { class: "rot" }, h("span", { class: "pino" }), r),
        FU.carregando && !FU.dados ? h("div", { class: "esqueleto", style: "height:38px;margin:8px 0" }) : h("div", { class: "val", text: v }), h("span", { class: "comp", text: c }))));

  const maior = Math.max(1, tot[0].n);
  const funil = h("div", { class: "funil" }, tot.map((e, i) => h("div", { class: "funil-l" },
    h("div", { class: "funil-rot" }, h("b", { text: e.r }), h("span", { text: i ? pct(e.n, tot[i - 1].n) + " da etapa anterior" : "início" })),
    h("div", { class: "funil-trilho" }, h("i", { style: "width:" + Math.max(1.5, e.n / maior * 100) + "%;opacity:" + (1 - i * 0.12) })),
    h("b", { class: "funil-n", text: fmtInt.format(e.n) }))));

  const tabela = !linhas.length ? h("p", { class: "ajuda", text: "Ainda sem visitas registradas neste período." }) : h("div", { class: "tabela-wrap" }, h("table", null,
    h("thead", null, h("tr", null, ["Origem", "Campanha", "Visitas", "Carrinho", "Pedidos", "Pagos", "Conversão", "Faturamento"].map((t, i) => h("th", { class: i > 1 ? "num" : null, text: t })))),
    h("tbody", null, linhas.slice().sort((a, b) => b.faturamento - a.faturamento || b.visitas - a.visitas).map((l) => h("tr", null,
      h("td", { class: "forte", text: l.origem }), h("td", { text: l.campanha || "—" }),
      h("td", { class: "num", text: fmtInt.format(l.visitas) }), h("td", { class: "num", text: fmtInt.format(l.carrinho) }),
      h("td", { class: "num", text: fmtInt.format(l.pedidos) }), h("td", { class: "num forte", text: fmtInt.format(l.pagos) }),
      h("td", { class: "num", text: pct(l.pagos, l.visitas) }), h("td", { class: "num forte", text: brl(l.faturamento) }))))));

  // gerador de link com UTM: cada post/anúncio com o seu link mostra de onde veio a venda
  const base = (CFG.SITE_URL || location.origin + "/").replace(/[?#].*$/, "");
  const fonte = h("select", null, ["instagram", "facebook", "whatsapp", "tiktok", "google"].map((v) => h("option", { value: v, text: v })));
  const midia = h("select", null, [["bio", "Link da bio"], ["stories", "Stories"], ["reels", "Reels/post"], ["anuncio", "Anúncio pago"], ["direct", "Direct/mensagem"]].map(([v, t]) => h("option", { value: v, text: t })));
  const camp = h("input", { type: "text", maxlength: "40", placeholder: "ex.: natal, kit-premium" });
  const saida = h("input", { type: "text", readonly: true, "aria-label": "Link gerado" });
  const gerar = () => {
    const c = camp.value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_.-]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
    saida.value = base + "?utm_source=" + fonte.value + "&utm_medium=" + midia.value + (c ? "&utm_campaign=" + c : "");
  };
  [fonte, midia, camp].forEach((x) => x.addEventListener("input", gerar)); gerar();
  const copiar = h("button", { class: "btn btn-pri btn-mini", type: "button", onclick: async () => { try { await navigator.clipboard.writeText(saida.value); avisar("Link copiado."); } catch (_) { saida.select(); } } }, ic("link"), "Copiar link");

  return [
    h("div", { class: "filtros" }, periodo, FU.carregando ? h("span", { class: "ajuda", text: "Atualizando…" }) : null,
      h("button", { class: "btn btn-fan btn-mini empurra", onclick: carregarFunil }, ic("sync"), "Atualizar")),
    FU.erro ? h("div", { class: "erro-bloco" }, ic("alerta"), FU.erro) : null,
    kpis,
    h("div", { class: "duas" },
      h("div", { class: "cartao" }, h("header", null, h("h2", { text: "Funil de compra" }), h("p", { class: "sub", text: "Cada visita conta uma vez por etapa. Pagos = pedidos que o Inter confirmou." })), funil),
      h("div", { class: "cartao" }, h("header", null, h("h2", { text: "Link rastreado" }), h("p", { class: "sub", text: "Use um link diferente em cada lugar que você divulga. O funil mostra qual trouxe mais vendas." })),
        h("div", { style: "display:flex;flex-direction:column;gap:12px" },
          h("div", { class: "grade-2" }, h("label", { class: "campo" }, "Onde vai postar", fonte), h("label", { class: "campo" }, "Tipo", midia)),
          h("label", { class: "campo" }, "Campanha (opcional)", camp), h("label", { class: "campo" }, "Link para colar", saida), copiar))),
    h("div", { class: "cartao" }, h("header", null, h("h2", { text: "De onde vêm as vendas" })), FU.carregando && !FU.dados ? esqueleto(4, 30) : tabela)].filter(Boolean);
}

/* ---------------------------------------------------------
   TELA: Minha conta (login por e-mail e senha, troca de senha)
   --------------------------------------------------------- */
function telaConta() {
  const s1 = h("input", { type: "password", minlength: "8", maxlength: "72", autocomplete: "new-password" });
  const s2 = h("input", { type: "password", minlength: "8", maxlength: "72", autocomplete: "new-password" });
  const erroEl = h("div", { class: "erro-bloco oculto", role: "alert" });
  const btn = h("button", { class: "btn btn-pri", type: "submit" }, ic("check"), "Salvar senha nova");
  const form = h("form", { novalidate: true, style: "display:flex;flex-direction:column;gap:12px;max-width:420px" },
    S.recuperandoSenha ? h("div", { class: "ok-bloco", text: "Você entrou pelo link do e-mail. Crie a senha nova abaixo." }) : null,
    h("label", { class: "campo" }, "Senha nova", s1, h("span", { class: "ajuda", text: "Pelo menos 8 caracteres, com letras e números." })),
    h("label", { class: "campo" }, "Repita a senha nova", s2), erroEl, btn);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const falha = (t) => { erroEl.textContent = t; erroEl.classList.remove("oculto"); };
    erroEl.classList.add("oculto");
    if (s1.value.length < 8 || !/[a-z]/i.test(s1.value) || !/\d/.test(s1.value)) return falha("Use pelo menos 8 caracteres, com letras e números.");
    if (s1.value !== s2.value) return falha("As duas senhas estão diferentes.");
    btn.disabled = true;
    try { await API.trocarSenha(s1.value); form.reset(); S.recuperandoSenha = false; avisar("Senha trocada. Use a nova no próximo login."); render(); }
    catch (err) { falha(mensagemErro(err)); }
    finally { btn.disabled = false; }
  });
  return [h("div", { class: "cartao" },
      h("header", null, h("h2", { text: "Minha conta" })),
      h("dl", { class: "det" }, h("dt", { text: "Nome" }), h("dd", { text: (S.perfil && S.perfil.nome) || "—" }),
        h("dt", { text: "E-mail" }), h("dd", { text: (S.usuario && S.usuario.email) || "—" }),
        h("dt", { text: "Papel" }), h("dd", { text: ehAdmin() ? "Administradora (muda a situação dos pedidos)" : "Vendedora (vê e anota os pedidos)" }))),
    h("div", { class: "cartao" }, h("header", null, h("h2", { text: "Trocar senha" })), form),
    h("div", { class: "cartao" }, h("header", null, h("h2", { text: "Usar como aplicativo" })),
      h("p", { class: "ajuda", text: "Instale o painel no celular ou no computador: ele abre como app, com o ícone da Nuvella, e mostra os avisos de pedido pago." }),
      h("div", { class: "acoes-op", style: "margin-top:12px" },
        h("button", { class: "btn btn-sec btn-mini", onclick: () => $("#btnInstalar").click() }, ic("instalar"), "Instalar o painel"),
        h("button", { class: "btn btn-sec btn-mini", onclick: abrirAvisos }, ic("sino"), "Avisos no celular")))];
}

/* ---------------------------------------------------------
   Modais
   --------------------------------------------------------- */
function abrir(id) { const d = document.getElementById(id); if (!d.open) d.showModal(); }
function fechar(id) { const d = document.getElementById(id); if (d.open) d.close(); }
["dlg", "gaveta"].forEach((id) => {
  const d = document.getElementById(id);
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); }); // clique fora fecha
});

iniciar();
})();
