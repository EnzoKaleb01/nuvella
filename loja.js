/* =========================================================
   NUVELLA — loja (catálogo, carrinho, pedido)
   - Produtos, estoque e preços vêm da tabela produtos do Supabase
     (gerenciada no painel). Sem banco, usa catalogo-base.js.
   - O pedido é gravado pela função criar_pedido_site, que confere
     preço, cor, modelo e estoque no banco. O total mostrado à cliente
     depois de finalizar é o que o banco calculou.
   - Nada de innerHTML com dados: tudo passa por textContent.
   ========================================================= */
(function () {
  "use strict";

  const CFG = window.CONFIG_LOJA || {};
  const params = new URLSearchParams(location.search);
  const configurado = CFG.SUPABASE_URL && CFG.SUPABASE_KEY && !/TROCAR/.test(CFG.SUPABASE_URL + CFG.SUPABASE_KEY);
  const DEMO = !!CFG.DEMO || params.has("demo") || !configurado || !window.supabase;
  const sb = DEMO ? null : window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const ZAP = String(CFG.WHATSAPP || "558596822257").replace(/\D/g, "");
  const CHAVE_CARRINHO = "tdm-carrinho-v2";
  const CHAVE_CLIENTE = "tdm-cliente-v1";

  /* ---------- utilidades ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const brl = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const SVG = "http://www.w3.org/2000/svg";

  /* h("div", {class:"x", onclick:fn}, "texto", outroNo) — cria nós sem innerHTML */
  function h(tag, attrs, ...filhos) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    for (const f of filhos.flat(Infinity)) {
      if (f === null || f === undefined || f === false) continue;
      el.append(f instanceof Node ? f : document.createTextNode(String(f)));
    }
    return el;
  }

  /* ícones SVG (traço estilo Lucide) */
  const ICONES = {
    x: ["M18 6 6 18", "m6 6 12 12"],
    sino: ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"],
    seta: ["M5 12h14", "m12 5 7 7-7 7"],
    zap: ["M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z"],  // logo oficial do WhatsApp (preenchido)
    cadeado: ["M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z", "M7 11V7a5 5 0 0 1 10 0v4"],
    pix: ["M3 3h7v7H3z", "M14 3h7v7h-7z", "M3 14h7v7H3z", "M14 14h3v3h-3z", "M20 14v7h-3", "M14 20h1"],
    sacola: ["M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z", "M3 6h18", "M16 10a4 4 0 0 1-8 0"],
    check: ["M20 6 9 17l-5-5"],
    voltar: ["m15 18-6-6 6-6"],
    mais: ["M12 5v14", "M5 12h14"],
    agulha: ["M14 3l7 7", "M3 21l11-11", "M17 6l1 1"],
    presente: ["M20 12v10H4V12", "M2 7h20v5H2z", "M12 22V7", "M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z", "M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"],
    caminhao: ["M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2", "M15 18H9", "M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14", "M19 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0", "M9 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0"],
    coracao: ["M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"]
  };
  function icone(nome, cls = "ic") {
    const s = document.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", cls); s.setAttribute("aria-hidden", "true");
    for (const d of ICONES[nome]) { const p = document.createElementNS(SVG, "path"); p.setAttribute("d", d); if (nome === "zap") { p.setAttribute("fill", "currentColor"); p.setAttribute("stroke", "none"); } s.append(p); }
    return s;
  }
  function estrela() {
    const s = document.createElementNS(SVG, "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", "M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"); s.append(p); return s;
  }

  let toastT;
  function avisar(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("ver");
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("ver"), 2600);
  }
  const zapLink = (texto) => "https://wa.me/" + ZAP + (texto ? "?text=" + encodeURIComponent(texto) : "");

  /* cor de cada amostra (nome da cor -> tom aproximado do tecido) */
  const COR_HEX = {
    "rosa bebê": "#F4C6D0", "rosa antigo": "#C98E98", "rosa": "#EBA8B8", "lilás": "#C7B2DC", "roxo": "#6F4A8E",
    "vinho": "#6E1F33", "vermelho": "#B3262E", "nude": "#E3C3A8", "marrom": "#6B4532", "dourado": "#C9A24B",
    "verde oliva": "#77804A", "petróleo": "#1F4E5A", "azul sereno": "#9FB9D6", "cinza": "#9A9A9E",
    "preto": "#1E1B1D", "branco": "#FFFFFF",
    "pink": "#C8457A", "pérola": "#ECE6DC", "chocolate": "#4E2E1E", "caramelo": "#C08A3E", "turquesa": "#16808A",
    "pêssego": "#E6A88A", "prata": "#B9BCC2", "marinho": "#1F2F6B", "azul céu": "#A9C8E6", "esmeralda": "#0F5E46", "champanhe": "#D9C394",
    // cores oficiais (29/12): as 14 que a Nuvella tem em estoque
    "rosa chiclete": "#EE6FA6", "goiaba": "#E9686F", "bege": "#E2CDAE", "verde": "#2F7A4B", "azul petróleo": "#1D4F63", "verde petróleo": "#1F5B52"
  };
  const corHex = (n) => COR_HEX[String(n || "").toLowerCase()] || "#E9D6C7";

  const CATEGORIAS = [
    { id: "simples", nome: "Toucas de cetim simples", curto: "Simples", foto: "img/criativos/c-simples-chocolate-e-champanhe.webp", texto: "Varejo R$ 5 · atacado R$ 2" },
    { id: "premium", nome: "Premium: touca + xuxinha", curto: "Premium", foto: "img/criativos/c-kit-simples-champanhe.webp", texto: "Kit = touca + 2 xuxinhas · simples R$ 20 · reguladora R$ 25" },
    { id: "faixa", nome: "Toucas com faixa", curto: "Com faixa", foto: "img/criativos/c-faixa-chocolate-e-nude.webp", texto: "Varejo R$ 10 · atacado R$ 5" },
    { id: "duplas", nome: "Toucas duplas com faixa", curto: "Dupla com faixa", foto: "img/criativos/c-dupla-faixa-pink-e-perola.webp", texto: "Dupla face · varejo R$ 20 · atacado R$ 10" },
    { id: "reguladora", nome: "Toucas duplas com reguladora", curto: "Com reguladora", foto: "img/criativos/c-reguladora-roxo-e-lilas.webp", texto: "Ajuste regulável · varejo R$ 15 · atacado R$ 7" },
    { id: "acessorios", nome: "Acessórios", curto: "Acessórios", foto: "img/criativos/c-modelador-lilas.webp", texto: "Xuxinhas e modelador de cachos" },
  ];
  const nomeCat = (id) => (CATEGORIAS.find((c) => c.id === id) || {}).nome || "";

  /* ---------- estado ---------- */
  let produtos = [];
  let maisVendidos = [];
  const filtro = { cat: "todos", busca: "", ordem: "destaque" };
  let carrinho = lerJSON(CHAVE_CARRINHO, []);
  /* ---------- funil de tráfego ----------
     Conta cada etapa da compra UMA vez por visita: visita → viu produto →
     carrinho → checkout → pedido. Guarda só um código aleatório da visita e
     de onde ela veio (utm_source/medium/campaign ou o site que mandou o link).
     Nenhum dado pessoal sai daqui. O banco limita as gravações (registrar_visita). */
  const FUNIL = (() => {
    let sessao = null, origem = {};
    try {
      sessao = sessionStorage.getItem("nv-sessao");
      if (!sessao) { sessao = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join(""); sessionStorage.setItem("nv-sessao", sessao); }
      origem = JSON.parse(sessionStorage.getItem("nv-origem") || "null");
      if (!origem) {
        const q = new URLSearchParams(location.search);
        let ref = ""; try { ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, "") : ""; } catch { ref = ""; }
        if (ref === location.hostname) ref = "";
        const daRef = /instagram/.test(ref) ? "instagram" : /facebook|fb\.com/.test(ref) ? "facebook" : /google\./.test(ref) ? "google" : /tiktok/.test(ref) ? "tiktok" : /whatsapp|wa\.me/.test(ref) ? "whatsapp" : ref;
        const limpa = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9_.-]/g, "").slice(0, 40);
        origem = { origem: limpa(q.get("utm_source")) || limpa(daRef) || "direto", midia: limpa(q.get("utm_medium")), campanha: limpa(q.get("utm_campaign")) };
        sessionStorage.setItem("nv-origem", JSON.stringify(origem));
      }
    } catch { sessao = null; }
    const feitas = new Set();
    return function (etapa, pedido) {
      if (DEMO || !sb || !sessao || feitas.has(etapa)) return;
      feitas.add(etapa);
      sb.rpc("registrar_visita", { p_sessao: sessao, p_etapa: etapa, p_origem: origem.origem || "direto", p_midia: origem.midia || null, p_campanha: origem.campanha || null, p_pedido: pedido || null }).then(() => {}, () => {});
    };
  })();
  FUNIL("visita");

  function lerJSON(chave, padrao) {
    try { const v = JSON.parse(localStorage.getItem(chave)); return v ?? padrao; } catch { return padrao; }
  }
  function salvarCarrinho() {
    try { localStorage.setItem(CHAVE_CARRINHO, JSON.stringify(carrinho)); } catch { /* modo anônimo */ }
    atualizarBolha();
  }

  /* ---------- carregamento ---------- */
  // Máximo de unidades de UM produto por compra (pedido do Kaleb, 28/12). O banco confere o mesmo limite.
  const LIMITE_PRODUTO = 50;
  const faltaMsg = (n, p) => p && p.estoque >= LIMITE_PRODUTO ? "O limite é de " + LIMITE_PRODUTO + " unidades por produto." : "Só temos " + n + " disponíveis.";
  const COLUNAS = "id,codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,linha,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem";

  function normalizar(p) {
    const foto = String(p.foto_url || "");
    return {
      codigo: String(p.codigo), nome: String(p.nome || ""), descricao: String(p.descricao || ""),
      categoria: p.categoria || "simples", preco: Number(p.preco) || 0,
      // linha = tipo da peça; o atacado soma todas as cores da mesma linha
      linha: String(p.linha || p.codigo),
      preco_atacado: p.preco_atacado === null || p.preco_atacado === undefined ? null : Number(p.preco_atacado),
      atacado_min: Number(p.atacado_min) || 10, estoque: Math.min(LIMITE_PRODUTO, Math.max(0, Number(p.estoque) || 0)), estoque_real: Math.max(0, Number(p.estoque) || 0),
      // só aceita foto https ou da pasta img/ do próprio site
      foto_url: /^(https:\/\/|img\/)/.test(foto) ? foto : "img/touca-simples.webp",
      cores: Array.isArray(p.cores) ? p.cores : [], modelos: Array.isArray(p.modelos) ? p.modelos : [],
      duas_cores: !!p.duas_cores, destaque: !!p.destaque, ordem: Number(p.ordem) || 100
    };
  }

  async function carregar() {
    renderEsqueleto();
    let lista = null;
    if (!DEMO) {
      try {
        const { data, error } = await sb.from("produtos").select(COLUNAS).eq("ativo", true).order("ordem");
        if (error) throw error;
        lista = data;
        const r = await sb.rpc("mais_vendidos", { n: 4 });
        if (!r.error && Array.isArray(r.data)) maisVendidos = r.data.map((x) => x.codigo);
      } catch (e) {
        console.warn("Catálogo do banco indisponível, usando o catálogo de reserva.", e && e.message);
      }
    }
    if (!lista || !lista.length) lista = (window.CATALOGO_BASE || []).filter((p) => p.ativo !== false);
    produtos = lista.map(normalizar);
    // limpa do carrinho o que saiu do catálogo
    carrinho = carrinho.filter((i) => produtos.some((p) => p.codigo === i.codigo));
    salvarCarrinho();
    renderTudo();
    lerDepoimentos();
  }

  /* ---------- vitrine ---------- */
  function renderEsqueleto() {
    for (const id of ["#gradeMais", "#gradeLoja"]) {
      const g = $(id); g.replaceChildren();
      for (let i = 0; i < 4; i++) g.append(h("div", { class: "esq", style: { aspectRatio: "4/6" }, "aria-hidden": "true" }));
    }
  }

  /* ---------- atacado: a partir de atacado_min peças da mesma linha (todas as cores somadas) ---------- */
  const temAtacado = (p) => p.preco_atacado !== null && p.preco_atacado < p.preco;
  const qtdLinha = (linha) => carrinho.reduce((s, i) => {
    const x = produtos.find((q) => q.codigo === i.codigo);
    return s + (x && x.linha === linha ? i.qtd : 0);
  }, 0);
  const unitario = (p, qtd) => temAtacado(p) && qtd >= p.atacado_min ? p.preco_atacado : p.preco;

  // campo de quantidade que aceita digitar (ex.: 50 peças no atacado)
  function campoQtd(valor, max, aoMudar, p) {
    const inp = h("input", { type: "number", inputmode: "numeric", min: 1, max: Math.max(1, max), step: 1, value: String(valor), "aria-label": "Quantidade" });
    inp.addEventListener("change", () => {
      let n = Math.floor(Number(inp.value));
      if (!Number.isFinite(n) || n < 1) n = 1;
      if (n > max) { avisar(faltaMsg(max, p)); n = Math.max(1, max); }
      aoMudar(n);
    });
    return inp;
  }

  function card(p, look) {
    const esgotado = p.estoque <= 0;
    const tag = esgotado ? h("span", { class: "tag alerta" }, "Esgotado")
      : p.estoque <= 3 ? h("span", { class: "tag alerta" }, "Últimas " + p.estoque)
      : p.destaque ? h("span", { class: "tag" }, "Destaque") : null;
    const abrirP = () => abrirProduto(p.codigo, look);
    return h("article", { class: "card" + (esgotado ? " esgotado" : "") },
      h("button", { class: "foto", type: "button", onclick: abrirP, "aria-label": "Ver " + p.nome },
        h("img", { src: look ? look.foto : p.foto_url, alt: p.nome + (look ? " " + look.legenda : ""), loading: "lazy", decoding: "async", width: 400, height: 500 }), tag),
      h("div", { class: "info" },
        h("span", { class: "cat" }, nomeCat(p.categoria)),
        h("h3", null, h("button", { type: "button", onclick: abrirP }, p.nome)),
        look ? h("span", { class: "legenda" }, look.legenda) : null,
        h("div", { class: "linha-preco" },
          h("span", { class: "preco" }, brl(p.preco), h("small", null, "varejo")),
          temAtacado(p) ? h("span", { class: "preco-atacado" }, brl(p.preco_atacado), h("small", null, "atacado " + p.atacado_min + "+")) : null),
        h("div", { class: "acoes" },
          h("button", { class: "btn btn-pri", type: "button", onclick: abrirP, disabled: esgotado || null },
            esgotado ? "Esgotado" : "Adicionar ao carrinho")))
    );
  }

  /* vitrine da página inicial: abas + trilho que desliza.
     Cada arte abre o produto já com as cores da foto escolhidas. */
  const ABAS = [["mais", "Mais vendidos"], ["dia", "Dia a dia"], ["premium", "Premium"], ["xux", "Xuxinhas"], ["monte", "Monte a sua"], ["barb", "Barbearia"]];
  const V = "img/vitrine/";
  const look = (codigo, n, legenda, cor, cor2) => ({ codigo, foto: V + n + ".webp", legenda, cor, cor2 });
  const LOOKS = {
    mais: [
      look("dupla", "faixa-1", "Marrom e bege", "Marrom", "Bege"),
      look("dupla", "faixa-2", "Lilás ou rosa", "Lilás", "Roxo"),
      look("dupla", "faixa-3", "Roxo ou lilás", "Roxo", "Roxo"),
      look("dupla", "faixa-4", "Roxo ou rosa", "Roxo", "Bege"),
      look("dupla", "faixa-5", "Petróleo ou preto", "Azul petróleo", "Azul petróleo"),
      look("dupla", "faixa-6", "Preto e azul petróleo", "Preto", "Azul petróleo")
    ],
    // Dia a dia: toucas simples (criativos da pasta do Kaleb)
    dia: ["simples-chocolate-champanhe", "simples-pink-perola", "simples-esmeralda-preto", "simples-chocolate-caramelo", "simples-marinho-azul-ceu", "simples-turquesa-pessego",
      "simples-vinho-rosa", "simples-preto-prata", "simples-esmeralda-champanhe", "simples-lilas-rosa", "simples-vinho-nude", "simples-marinho-azul-ceu-2"],
    // Premium: alterna kit simples + xuxinha e kit dupla com reguladora + xuxinha
    premium: ["kit-simples-champanhe", "kit-reg-pink-perola", "kit-simples-preto", "kit-reg-roxo-lilas", "kit-simples-esmeralda", "kit-reg-preto-champanhe",
      "kit-simples-vinho", "kit-reg-chocolate-nude", "kit-simples-lilas", "kit-reg-marinho-azul-ceu", "kit-simples-rosa", "kit-reg-esmeralda-pessego",
      "kit-simples-chocolate", "kit-reg-vinho-nude", "kit-simples-azul-ceu", "kit-reg-petroleo-prata"],
    xux: ["xux-caramelo-preto-chocolate", "xux-rosa-vinho-nude", "xux-lilas-pink-pessego", "xux-esmeralda-champanhe-perola", "xux-azul-ceu-marinho-prata"]
  };
  let abaAtual = "mais";
  function cardsDaAba() {
    // uma aba pode ser lista de artes (look) ou lista de códigos de produto (foto da própria peça)
    const cards = LOOKS[abaAtual].map((l) => typeof l === "string" ? [produtos.find((p) => p.codigo === l), null] : [produtos.find((p) => p.codigo === l.codigo), l])
      .filter(([p]) => p).map(([p, l]) => card(p, l || undefined));
    // se o produto saiu do catálogo, mostra o que houver da categoria
    if (cards.length) return cards;
    const cat = { mais: "faixa", dia: "simples", premium: "premium", xux: "acessorios" }[abaAtual];
    return produtos.filter((p) => p.categoria === cat).map((p) => card(p));
  }
  function renderMais() {
    const abas = $("#abasVitrine"); abas.replaceChildren();
    for (const [id, nome] of ABAS) abas.append(h("button", { type: "button", role: "tab", "aria-selected": String(id === abaAtual), "aria-controls": "gradeMais",
      onclick: () => { if (id === "barb") { location.hash = "#barbearia"; return; } abaAtual = id; renderMais(); abas.querySelector("[aria-selected=true]").focus({ preventScroll: true }); } }, nome));
    const eMonte = abaAtual === "monte";
    $(".trilho-caixa").hidden = eMonte; $("#monte").hidden = !eMonte;
    if (eMonte) { renderMonte(); return; }
    const g = $("#gradeMais"); g.replaceChildren(...cardsDaAba()); g.scrollLeft = 0;
    atualizarSetas();
  }
  // links "Monte a sua" (menu e coleções) abrem a aba na vitrine
  function abrirMonte() { abaAtual = "monte"; renderMais(); requestAnimationFrame(() => $("#destaques").scrollIntoView({ behavior: "smooth" })); }
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest('a[href="#monte"]');
    if (!a) return;
    e.preventDefault();
    if (location.hash === "#loja") { history.pushState(null, "", "#inicio"); rota(); }
    abrirMonte();
  });
  function atualizarSetas() {
    const g = $("#gradeMais");
    $("#setaAnt").disabled = g.scrollLeft < 8;
    $("#setaProx").disabled = g.scrollLeft + g.clientWidth > g.scrollWidth - 8;
  }
  $("#gradeMais").addEventListener("scroll", atualizarSetas, { passive: true });
  window.addEventListener("resize", atualizarSetas);
  $("#setaAnt").addEventListener("click", () => $("#gradeMais").scrollBy({ left: -$("#gradeMais").clientWidth, behavior: "smooth" }));
  $("#setaProx").addEventListener("click", () => $("#gradeMais").scrollBy({ left: $("#gradeMais").clientWidth, behavior: "smooth" }));

  /* o topo fica rosa enquanto a abertura está na tela */
  function corDoTopo() { document.body.classList.toggle("abre-topo", window.scrollY < 80); }
  window.addEventListener("scroll", corDoTopo, { passive: true });

  const CAPAS = { acessorios: V + "xuxinha-2.webp" };
  function renderCats() {
    const g = $("#gradeCats"); g.replaceChildren();
    const rod = $("#linksCats"); rod.replaceChildren();
    const seta = () => h("span", { class: "ir", "aria-hidden": "true" }, icone("seta"));
    for (const c of CATEGORIAS) {
      const qtd = produtos.filter((p) => p.categoria === c.id).length;
      if (!qtd) continue;   // categoria sem produto não aparece (ex.: toucas duplas)
      g.append(h("button", { class: "colecao", type: "button", onclick: () => escolherCat(c.id, true) },
        h("span", { class: "capa" }, h("img", { src: CAPAS[c.id] || c.foto, alt: "", loading: "lazy", width: 1000, height: 1250 })),
        h("span", { class: "info" }, h("span", null, h("b", null, c.nome), h("small", null, c.texto + " · " + qtd + (qtd === 1 ? " produto" : " produtos"))), seta())));
      rod.append(h("li", null, h("a", { href: "#loja", onclick: () => { filtro.cat = c.id; } }, c.nome)));
    }
    if (produtos.some((p) => p.categoria === "barbearia"))
      g.append(h("a", { class: "colecao", href: "#barbearia" },
        h("span", { class: "capa" }, h("img", { src: "img/barbearia/capa-vintage.webp", alt: "", loading: "lazy", width: 800, height: 1000 })),
        h("span", { class: "info" }, h("span", null, h("b", null, "Capas de barbearia"), h("small", null, "Tamanho M R$ 30 · G R$ 40")), seta())));
    // último card leva para o "Monte a sua"
    g.append(h("a", { class: "colecao monte-card", href: "#monte" },
      h("span", { class: "capa" }, desenhoPeca("faixa", corHex("Roxo"), corHex("Lilás")), h("em", null, "Do seu jeito")),
      h("span", { class: "info" }, h("span", null, h("b", null, "Monte a sua"), h("small", null, "Touca simples, com faixa, dupla, reguladora, modelador ou xuxinha")), seta())));
  }

  /* ---------- "Monte a sua": desenho em SVG que muda de cor na hora ---------- */
  function sv(tag, attrs, ...filhos) {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
    for (const f of filhos.flat()) if (f) el.append(f);
    return el;
  }
  // contorno franzido: raio que oscila em volta do centro (200,200)
  function franzido(rBase, amp, ondas, fase = 0, passo = 2) {
    let d = "";
    for (let g = 0; g <= 360; g += passo) {
      const t = g * Math.PI / 180;
      const r = rBase + amp * Math.sin(ondas * t + fase) + amp * 0.35 * Math.sin((ondas * 2 + 3) * t + fase * 2);
      d += (g ? "L" : "M") + (200 + r * Math.cos(t)).toFixed(1) + " " + (200 + r * Math.sin(t)).toFixed(1);
    }
    return d + "Z";
  }
  // dobras do cetim: cunhas claras e escuras do raio interno até a borda
  function dobras(rIn, rOut, n, fase, larg) {
    const g = sv("g");
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2 + fase, w = larg * (0.7 + 0.6 * ((i * 37) % 10) / 10);
      const p = (a, r) => (200 + r * Math.cos(a)).toFixed(1) + " " + (200 + r * Math.sin(a)).toFixed(1);
      const escura = i % 2 === 0;
      g.append(sv("path", { d: "M" + p(t, rIn) + "L" + p(t - w, rOut) + "L" + p(t + w * 0.4, rOut) + "Z",
        fill: escura ? "#000" : "#fff", opacity: escura ? 0.2 : 0.16 }));
    }
    return g;
  }
  let idDesenho = 0;
  function desenhoPeca(tipo, c1, c2) {
    const id = "m" + (++idDesenho);
    const defs = sv("defs", null,
      sv("radialGradient", { id: id + "brilho", cx: "38%", cy: "30%", r: "75%" },
        sv("stop", { offset: "0", "stop-color": "#fff", "stop-opacity": ".55" }),
        sv("stop", { offset: ".45", "stop-color": "#fff", "stop-opacity": "0" }),
        sv("stop", { offset: "1", "stop-color": "#000", "stop-opacity": ".38" })),
      sv("radialGradient", { id: id + "fundo", cx: "50%", cy: "50%", r: "50%" },
        sv("stop", { offset: ".55", "stop-color": "#000", "stop-opacity": ".28" }),
        sv("stop", { offset: "1", "stop-color": "#000", "stop-opacity": "0" })),
      sv("filter", { id: id + "sombra", x: "-30%", y: "-30%", width: "160%", height: "160%" }, sv("feGaussianBlur", { stdDeviation: "9" })),
      sv("filter", { id: id + "macio", x: "-10%", y: "-10%", width: "120%", height: "120%" }, sv("feGaussianBlur", { stdDeviation: "2.2" })),
      sv("filter", { id: id + "luz", x: "-50%", y: "-50%", width: "200%", height: "200%" }, sv("feGaussianBlur", { stdDeviation: "8" })));
    const s = sv("svg", { viewBox: "-10 -10 420 420", "aria-hidden": "true", class: "desenho", overflow: "visible" }, defs);
    const macio = (g) => { g.setAttribute("filter", "url(#" + id + "macio)"); return g; };
    const brilho = "url(#" + id + "brilho)";
    if (tipo === "xuxinha") {
      const anel = franzido(160, 9, 9) + franzido(60, 3, 9, 1).replace(/^M/, "M");
      s.append(sv("path", { d: anel, "fill-rule": "evenodd", fill: "#3a1a24", opacity: ".3", transform: "translate(10 16)", filter: "url(#" + id + "sombra)" }));
      const clip = sv("clipPath", { id: id + "anel" }, sv("path", { d: anel, "fill-rule": "evenodd", "clip-rule": "evenodd" }));
      defs.append(clip);
      const g = sv("g", { "clip-path": "url(#" + id + "anel)" },
        sv("rect", { x: 0, y: 0, width: 400, height: 400, fill: c1 }),
        macio(dobras(40, 190, 22, 0.1, 0.13)),
        sv("circle", { cx: 200, cy: 200, r: 110, fill: "none", stroke: "#000", "stroke-opacity": ".16", "stroke-width": 26 }),
        sv("rect", { x: 0, y: 0, width: 400, height: 400, fill: brilho }));
      s.append(g);
      return s;
    }
    if (tipo === "modelador") {
      // modelador de cachos: tubo de cetim em forma de U, visto de cima
      const U = "M118 340 C96 150 150 70 200 70 C250 70 304 150 282 340";
      const enrug = sv("g", { filter: "url(#" + id + "macio)" });
      for (let i = 0; i < 16; i++) enrug.append(sv("path", { d: U, fill: "none", stroke: i % 2 ? "#fff" : "#000", "stroke-opacity": i % 2 ? ".16" : ".18",
        "stroke-width": 44, "stroke-dasharray": "3 " + (19 + (i * 7) % 9), "stroke-dashoffset": String(i * 23) }));
      s.append(sv("path", { d: U, fill: "none", stroke: "#3a1a24", "stroke-opacity": ".3", "stroke-width": 52, "stroke-linecap": "round", transform: "translate(8 14)", filter: "url(#" + id + "sombra)" }),
        sv("path", { d: U, fill: "none", stroke: c1, "stroke-width": 50, "stroke-linecap": "round" }),
        enrug,
        sv("path", { d: U, fill: "none", stroke: "#fff", "stroke-opacity": ".4", "stroke-width": 10, "stroke-linecap": "round", transform: "translate(-9 -6)", filter: "url(#" + id + "macio)" }));
      return s;
    }
    // touca vista de cima, como nas fotos: babado franzido por fora,
    // faixa larga (ou elástico) no meio e a copa lisa no centro
    const P = (a, r) => (200 + r * Math.cos(a)).toFixed(1) + " " + (200 + r * Math.sin(a)).toFixed(1);
    const anel = (rIn, rOut) => franzido(rOut, 0, 1) + " " + franzido(rIn, 0, 1);
    defs.append(
      sv("radialGradient", { id: id + "babado", cx: 200, cy: 200, r: 182, gradientUnits: "userSpaceOnUse" },
        sv("stop", { offset: ".5", "stop-color": "#000", "stop-opacity": ".3" }),
        sv("stop", { offset: ".62", "stop-color": "#000", "stop-opacity": "0" }),
        sv("stop", { offset: ".86", "stop-color": "#fff", "stop-opacity": ".1" }),
        sv("stop", { offset: "1", "stop-color": "#000", "stop-opacity": ".38" })),
      sv("radialGradient", { id: id + "toro", cx: 200, cy: 200, r: 138, gradientUnits: "userSpaceOnUse" },
        sv("stop", { offset: ".6", "stop-color": "#000", "stop-opacity": ".42" }),
        sv("stop", { offset: ".69", "stop-color": "#000", "stop-opacity": ".05" }),
        sv("stop", { offset: ".8", "stop-color": "#fff", "stop-opacity": ".34" }),
        sv("stop", { offset: ".9", "stop-color": "#fff", "stop-opacity": "0" }),
        sv("stop", { offset: "1", "stop-color": "#000", "stop-opacity": ".36" })),
      sv("radialGradient", { id: id + "copaLuz", cx: "40%", cy: "36%", r: "70%" },
        sv("stop", { offset: "0", "stop-color": "#fff", "stop-opacity": ".42" }),
        sv("stop", { offset: ".5", "stop-color": "#fff", "stop-opacity": "0" }),
        sv("stop", { offset: "1", "stop-color": "#000", "stop-opacity": ".34" })));
    s.append(sv("path", { d: franzido(176, 7, 15), fill: "#3a1a24", opacity: ".3", transform: "translate(8 14)", filter: "url(#" + id + "sombra)" }));

    // babado: pregas que saem do centro e se abrem até a borda franzida
    defs.append(sv("clipPath", { id: id + "fora" }, sv("path", { d: franzido(176, 7, 15) })));
    const pregas = sv("g", { filter: "url(#" + id + "macio)" });
    const N = 30;
    for (let i = 0; i < N; i++) {
      const t = (i / N) * Math.PI * 2 + 0.07 * Math.sin(i * 2.3), w = 0.05 + 0.035 * ((i * 7) % 5) / 4, curva = 0.12 * Math.sin(i * 1.7);
      pregas.append(sv("path", {
        d: "M" + P(t, 96) + "Q" + P(t + curva, 150) + " " + P(t - w, 186) + "L" + P(t + w, 186) + "Q" + P(t + curva + w * 0.4, 150) + " " + P(t + 0.01, 96) + "Z",
        fill: i % 2 ? "#fff" : "#000", opacity: i % 2 ? 0.2 : 0.26 }));
    }
    const reflexo = sv("g", { filter: "url(#" + id + "luz)" },
      sv("path", { d: "M" + P(3.55, 150) + "A150 150 0 0 1 " + P(4.35, 150), fill: "none", stroke: "#fff", "stroke-width": 16, "stroke-opacity": ".5", "stroke-linecap": "round" }),
      sv("path", { d: "M" + P(0.35, 158) + "A158 158 0 0 1 " + P(0.85, 158), fill: "none", stroke: "#fff", "stroke-width": 10, "stroke-opacity": ".28", "stroke-linecap": "round" }));
    s.append(sv("g", { "clip-path": "url(#" + id + "fora)" },
      sv("rect", { x: 0, y: 0, width: 400, height: 400, fill: c1 }), pregas,
      sv("rect", { x: 0, y: 0, width: 400, height: 400, fill: "url(#" + id + "babado)" }), reflexo));

    if (tipo === "faixa") {
      // faixa larga e lisa, bufante como um tubo de cetim
      defs.append(sv("clipPath", { id: id + "fx" }, sv("path", { d: franzido(136, 1.6, 22, 0.4), "clip-rule": "evenodd" })));
      const vincos = sv("g", { filter: "url(#" + id + "macio)" });
      for (let i = 0; i < 26; i++) {
        const t = (i / 26) * Math.PI * 2 + 0.1;
        vincos.append(sv("path", { d: "M" + P(t, 84) + "Q" + P(t + 0.05, 110) + " " + P(t - 0.02, 137), fill: "none", stroke: i % 2 ? "#fff" : "#000", "stroke-opacity": i % 2 ? ".22" : ".2", "stroke-width": 4 }));
      }
      s.append(sv("circle", { cx: 203, cy: 206, r: 136, fill: "#000", opacity: ".3", filter: "url(#" + id + "macio)" }),
        sv("g", { "clip-path": "url(#" + id + "fx)" },
          sv("rect", { x: 0, y: 0, width: 400, height: 400, fill: c1 }), vincos,
          sv("rect", { x: 0, y: 0, width: 400, height: 400, fill: "url(#" + id + "toro)" }),
          sv("path", { d: "M" + P(3.6, 113) + "A113 113 0 0 1 " + P(4.5, 113), fill: "none", stroke: "#fff", "stroke-width": 9, "stroke-opacity": ".55", "stroke-linecap": "round", filter: "url(#" + id + "macio)" })));
    } else {
      // elástico franzido em volta da abertura
      s.append(sv("circle", { cx: 202, cy: 205, r: 104, fill: "#000", opacity: ".28", filter: "url(#" + id + "macio)" }));
      defs.append(sv("clipPath", { id: id + "el" }, sv("path", { d: franzido(104, 3, 46) })));
      const fr = sv("g", { filter: "url(#" + id + "macio)" });
      for (let i = 0; i < 46; i++) {
        const t = (i / 46) * Math.PI * 2;
        fr.append(sv("path", { d: "M" + P(t, 86) + "L" + P(t + 0.02, 108), stroke: i % 2 ? "#fff" : "#000", "stroke-opacity": i % 2 ? ".3" : ".32", "stroke-width": 4.5 }));
      }
      s.append(sv("g", { "clip-path": "url(#" + id + "el)" },
        sv("rect", { x: 0, y: 0, width: 400, height: 400, fill: c1 }), fr,
        sv("rect", { x: 0, y: 0, width: 400, height: 400, fill: "url(#" + id + "toro)", transform: "translate(200 200) scale(.8) translate(-200 -200)" })));
    }
    // copa (centro): lisa, com brilho de cetim e pregas leves
    const rc = tipo === "faixa" ? 84 : 88;
    defs.append(sv("clipPath", { id: id + "copa" }, sv("circle", { cx: 200, cy: 200, r: rc })));
    const dobrasCopa = sv("g", { filter: "url(#" + id + "luz)" });
    for (let i = 0; i < 7; i++) {
      const t = (i / 7) * Math.PI * 2 + 0.4;
      dobrasCopa.append(sv("path", { d: "M" + P(t, 20) + "Q" + P(t + 0.35, 55) + " " + P(t + 0.2, rc), fill: "none", stroke: i % 2 ? "#fff" : "#000", "stroke-opacity": i % 2 ? ".3" : ".22", "stroke-width": 10 }));
    }
    s.append(sv("g", { "clip-path": "url(#" + id + "copa)" },
      sv("rect", { x: 0, y: 0, width: 400, height: 400, fill: c2 }), dobrasCopa,
      sv("circle", { cx: 200, cy: 200, r: rc, fill: "url(#" + id + "copaLuz)" }),
      sv("ellipse", { cx: 176, cy: 170, rx: 34, ry: 18, fill: "#fff", opacity: ".38", filter: "url(#" + id + "luz)", transform: "rotate(-30 176 170)" }),
      sv("circle", { cx: 200, cy: 200, r: rc, fill: "none", stroke: "#000", "stroke-opacity": ".28", "stroke-width": 6, filter: "url(#" + id + "macio)" })));
    if (tipo === "reguladora") {
      // cordão regulador saindo do elástico, com a trava de pérola
      const a0 = 0.78;
      const cord = (da, r2) => "M" + P(a0 + da, 102) + "Q" + P(a0 + da * 3, 132) + " " + P(a0, r2);
      s.append(sv("g", { fill: "none", "stroke-linecap": "round" },
        sv("path", { d: cord(-0.05, 168), stroke: "#000", "stroke-opacity": ".3", "stroke-width": 7, transform: "translate(2 4)" }),
        sv("path", { d: cord(0.05, 168), stroke: "#000", "stroke-opacity": ".3", "stroke-width": 7, transform: "translate(2 4)" }),
        sv("path", { d: cord(-0.05, 168), stroke: "#2a1418", "stroke-opacity": ".45", "stroke-width": 8 }),
        sv("path", { d: cord(0.05, 168), stroke: "#2a1418", "stroke-opacity": ".45", "stroke-width": 8 }),
        sv("path", { d: cord(-0.05, 168), stroke: c2, "stroke-width": 5 }),
        sv("path", { d: cord(0.05, 168), stroke: c2, "stroke-width": 5 })),
        sv("circle", { cx: 200 + 150 * Math.cos(a0), cy: 200 + 150 * Math.sin(a0), r: 17, fill: "#f3ece4", stroke: "#000", "stroke-opacity": ".25", "stroke-width": 2 }),
        sv("circle", { cx: 195 + 150 * Math.cos(a0), cy: 195 + 150 * Math.sin(a0), r: 5, fill: "#fff", opacity: ".9" }));
    }
    void anel;
    return s;
  }

  // desenho: qual SVG usar; uma = a faixa tem a mesma cor da touca
  const TIPOS_MONTE = [
    { id: "simples", codigo: "simples", desenho: "simples", nome: "Touca simples", partes: [["cor", "Cor da touca"]] },
    { id: "faixa", codigo: "faixa", desenho: "faixa", uma: true, nome: "Com faixa (uma cor)", partes: [["cor", "Cor da touca"]] },
    { id: "dupla", codigo: "dupla", desenho: "faixa", nome: "Dupla com faixa", partes: [["cor", "Cor de fora (e da faixa)"], ["cor2", "Cor de dentro"]] },
    { id: "reguladora", codigo: "reguladora", desenho: "reguladora", nome: "Dupla com reguladora", partes: [["cor", "Cor de fora"], ["cor2", "Cor de dentro"]] },
    { id: "modelador", codigo: "modelador", desenho: "modelador", nome: "Modelador de cachos", partes: [["cor", "Cor do modelador"]] },
    { id: "xuxinha", codigo: "xuxinha", desenho: "xuxinha", nome: "Xuxinha", partes: [["cor", "Cor da xuxinha"]] }
  ];
  const monte = { tipo: "dupla", cor: "Roxo", cor2: "Lilás", modelo: null, qtd: 1 };
  function renderMonte() {
    const caixa = $("#monteOpcoes"), palco = $("#monteDesenho");
    if (!caixa || !palco) return;
    const tipos = TIPOS_MONTE.filter((t) => produtos.some((p) => p.codigo === t.codigo && p.cores.length));
    if (!tipos.length) { caixa.replaceChildren(h("p", null, "Em breve.")); return; }
    if (!tipos.some((t) => t.id === monte.tipo)) monte.tipo = tipos[0].id;
    const tipo = tipos.find((t) => t.id === monte.tipo);
    const p = produtos.find((x) => x.codigo === tipo.codigo);
    if (!p.cores.includes(monte.cor)) monte.cor = p.cores[0];
    if (!p.cores.includes(monte.cor2)) monte.cor2 = p.cores[1] || p.cores[0];
    if (!p.modelos.includes(monte.modelo)) monte.modelo = p.modelos[0] || null;
    const livre = () => Math.max(0, p.estoque - noCarrinho(p.codigo));
    if (monte.qtd > livre()) monte.qtd = Math.max(1, livre());

    const duas = tipo.partes.length > 1;
    const resumo = () => tipo.nome + (tipo.id === "dupla" ? ", " + monte.cor + " por fora e na faixa, " + monte.cor2 + " por dentro"
      : tipo.id === "reguladora" ? ", " + monte.cor + " por fora e " + monte.cor2 + " por dentro" : ", cor " + monte.cor);
    palco.replaceChildren(desenhoPeca(tipo.desenho, corHex(monte.cor), corHex(duas ? monte.cor2 : monte.cor)));
    palco.setAttribute("aria-label", "Desenho da " + resumo());
    $("#monteLegenda").textContent = resumo();

    const unit = unitario(p, monte.qtd + qtdLinha(p.linha));
    caixa.replaceChildren(...[
      h("div", { class: "monte-tipos", role: "radiogroup", "aria-label": "Peça" }, tipos.map((t) => h("button", {
        class: "chip", type: "button", role: "radio", "aria-checked": String(t.id === monte.tipo), "aria-pressed": String(t.id === monte.tipo),
        onclick: () => { monte.tipo = t.id; renderMonte(); }
      }, t.nome))),
      ...tipo.partes.map(([chave, titulo]) => h("div", { class: "monte-grupo" },
        h("p", { class: "opcao-tit" }, titulo, h("span", null, monte[chave])),
        h("div", { class: "amostras", role: "radiogroup", "aria-label": titulo }, p.cores.map((c) => h("button", {
          class: "amostra", type: "button", role: "radio", style: { background: corHex(c) }, title: c, "aria-label": c,
          "aria-checked": String(monte[chave] === c), "aria-pressed": String(monte[chave] === c),
          onclick: () => { monte[chave] = c; renderMonte(); }
        }))))),
      p.modelos.length > 1 ? h("div", { class: "monte-grupo" }, h("p", { class: "opcao-tit" }, "Modelo"),
        h("div", { class: "modelos" }, p.modelos.map((md) => h("button", { class: "chip", type: "button", "aria-pressed": String(monte.modelo === md),
          onclick: () => { monte.modelo = md; renderMonte(); } }, md)))) : null,
      h("div", { class: "monte-fim" },
        h("div", { class: "qtd" },
          h("button", { type: "button", "aria-label": "Diminuir", onclick: () => { monte.qtd = Math.max(1, monte.qtd - 1); renderMonte(); } }, "−"),
          campoQtd(monte.qtd, livre(), (n) => { monte.qtd = n; renderMonte(); }, p),
          h("button", { type: "button", "aria-label": "Aumentar", onclick: () => { if (monte.qtd < livre()) { monte.qtd++; renderMonte(); } else avisar(faltaMsg(livre(), p)); } }, "+")),
        h("p", { class: "preco" }, brl(unit * monte.qtd))),
      h("div", { class: "acoes" },
        h("button", { class: "btn btn-pri btn-cheio", type: "button", disabled: livre() <= 0 ? true : null, onclick: () => {
          if (livre() <= 0) return;
          adicionar(p, { cor: monte.cor, cor2: p.duas_cores && duas ? monte.cor2 : null, modelo: monte.modelo, qtd: monte.qtd });
          avisar(monte.qtd + "× " + p.nome + " no carrinho"); renderMonte();
        } }, icone("sacola"), livre() <= 0 ? "Indisponível" : "Adicionar ao carrinho"))
    ].filter(Boolean));
  }

  function renderChips() {
    const g = $("#chipsCat"); g.replaceChildren();
    const opcoes = [{ id: "todos", curto: "Todos" }, ...CATEGORIAS.filter((c) => produtos.some((p) => p.categoria === c.id))];
    for (const c of opcoes) {
      g.append(h("button", { class: "chip", type: "button", "aria-pressed": String(filtro.cat === c.id), onclick: () => escolherCat(c.id, false) },
        c.id === "todos" ? null : h("img", { src: (produtos.find((p) => p.categoria === c.id) || {}).foto_url || c.foto, alt: "", width: 34, height: 34 }), c.curto));
      if (c.id === "todos") g.lastChild.classList.add("so");
    }
  }

  function escolherCat(id, irParaLoja) {
    filtro.cat = id; renderChips(); renderLoja();
    // com a página rolada, leva de volta ao começo da lista
    const barra = $(".barra-filtros");
    if (location.hash === "#loja" && barra.getBoundingClientRect().top <= 77) window.scrollTo(0, $(".loja-topo").offsetTop + $(".loja-topo").offsetHeight - 76);
    if (irParaLoja && location.hash !== "#loja") location.hash = "#loja";
  }

  /* ---------- duas páginas: início e loja completa (#loja) ---------- */
  function rota() {
    const naLoja = location.hash === "#loja";
    const naBarb = location.hash === "#barbearia";
    $("#paginaInicio").hidden = naLoja || naBarb;
    $("#paginaLoja").hidden = !naLoja;
    $("#paginaBarbearia").hidden = !naBarb;
    // a página das capas troca o cenário do site todo (preto e dourado)
    document.body.classList.toggle("tema-barb", naBarb);
    const fx = $(".faixa");
    if (fx) { if (!fx.dataset.normal) fx.dataset.normal = fx.innerHTML;
      if (naBarb) fx.replaceChildren(h("b", null, "Capas de barbearia"), " · Pix ou boleto · Entrega em todo o Ceará");
      else fx.innerHTML = fx.dataset.normal; }
    corDoTopo();
    document.querySelectorAll(".menu a").forEach((a) => a.toggleAttribute("aria-current", (naLoja && a.getAttribute("href") === "#loja") || (naBarb && a.getAttribute("href") === "#barbearia")));
    if (naLoja) { renderChips(); renderLoja(); window.scrollTo(0, 0); }
    else if (naBarb) { renderBarbearia(); window.scrollTo(0, 0); }
    else if (location.hash === "#inicio") window.scrollTo(0, 0);
    else if (location.hash && location.hash.length > 1) {
      const alvo = document.getElementById(location.hash.slice(1));
      if (location.hash === "#monte") abrirMonte();
      else if (alvo) requestAnimationFrame(() => alvo.scrollIntoView());
    }
  }
  window.addEventListener("hashchange", rota);

  const semAcento = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  function renderLoja() {
    const g = $("#gradeLoja"); g.replaceChildren();
    const termo = "";
    // "monte" = produtos com escolha de cor, usados só no Monte a sua e nas artes da vitrine
    let lista = produtos.filter((p) => p.categoria !== "monte" && p.categoria !== "barbearia" && (filtro.cat === "todos" || p.categoria === filtro.cat) &&
      (!termo || semAcento(p.nome + " " + p.descricao + " " + p.cores.join(" ")).includes(termo)));
    const ord = {
      destaque: (a, b) => (b.destaque - a.destaque) || (a.ordem - b.ordem),
      menor: (a, b) => a.preco - b.preco, maior: (a, b) => b.preco - a.preco,
      nome: (a, b) => a.nome.localeCompare(b.nome, "pt-BR")
    }[filtro.ordem];
    lista.sort(ord);
    const cat = CATEGORIAS.find((c) => c.id === filtro.cat);
    $("#tLoja").textContent = cat ? cat.nome : "Todos os produtos";
    $("#contaLoja").textContent = lista.length + (lista.length === 1 ? " produto" : " produtos");
    if (!lista.length) {
      g.append(h("div", { class: "vazio" }, h("b", null, "Nenhum produto encontrado"), "Tente outra cor ou veja a loja toda.",
        h("div", { style: { marginTop: "16px" } }, h("button", { class: "btn btn-sec", type: "button", onclick: () => { escolherCat("todos", false); } }, "Limpar filtros"))));
      return;
    }
    lista.forEach((p) => g.append(card(p)));
  }


  /* ---------- BARBEARIA: capas de corte (30/12) ----------
     No banco cada estampa tem 2 produtos: capa-<estampa>-m (R$ 30) e capa-<estampa>-g (R$ 40).
     Aqui eles viram um card só, com a escolha do tamanho e o provador "no cliente". */
  const TAMANHOS = [["m", "M"], ["g", "G"]];
  const MEDIDAS = { m: "1,40 × 1,50 m", g: "1,50 × 1,50 m" }; // comprimento × largura
  function estampas() {
    const grupos = new Map();
    for (const p of produtos) {
      if (p.categoria !== "barbearia") continue;
      const m = /^capa-([a-z0-9-]+)-(m|g)$/.exec(p.codigo); if (!m) continue;
      const e = grupos.get(m[1]) || { id: m[1], nome: p.nome.replace(/\s*[—-]\s*Tamanho\s+[MG]$/i, "").replace(/^Capa de barbearia\s+/i, ""), foto: p.foto_url, descricao: p.descricao, ordem: p.ordem, tam: {} };
      e.tam[m[2]] = p; e.ordem = Math.min(e.ordem, p.ordem);
      grupos.set(m[1], e);
    }
    return [...grupos.values()].sort((a, b) => a.ordem - b.ordem);
  }
  function renderBarbearia() {
    const g = $("#gradeCapas"); if (!g) return;
    const lista = estampas();
    if (!lista.length) { g.replaceChildren(h("div", { class: "vazio" }, h("b", null, "As capas voltam em breve"), "Fale com a gente no WhatsApp.")); return; }
    g.replaceChildren(...lista.map((e) => {
      const abrir = () => abrirCapa(e.id);
      return h("article", { class: "capa-card" },
        h("button", { class: "foto", type: "button", onclick: abrir, "aria-label": "Ver a capa " + e.nome },
          h("img", { src: e.foto, alt: "Capa de barbearia preta com a estampa " + e.nome, loading: "lazy", width: 900, height: 1125 })),
        h("h3", null, e.nome),
        h("div", { class: "precos" }, TAMANHOS.filter(([t]) => e.tam[t]).map(([t, T]) => h("span", null, T + " ", h("b", null, brl(e.tam[t].preco))))),
        h("button", { class: "btn", type: "button", onclick: abrir }, "Ver no cliente e comprar"));
    }));
  }
  const irCapas = $("#irCapas");
  if (irCapas) irCapas.addEventListener("click", () => $("#capas").scrollIntoView({ behavior: "smooth" }));

  /* provador: foto da capa no cliente (cliente-<estampa>.webp). A troca do tom de pele põe por cima
     só a faixa do rosto (tom-0..3.webp), que tem exatamente o mesmo enquadramento. */
  const TONS_PELE = ["#E8BE9C", "#C08A62", "#8A5A3C", "#4E3324"];
  function fotoCliente(foto, nome, tom) {
    return h("div", { class: "cliente-foto" },
      h("img", { src: foto, alt: "Cliente na cadeira da barbearia usando a capa " + nome, width: 900, height: 1125 }),
      tom === 1 ? null : h("img", { class: "tom", src: "img/barbearia/tom-" + tom + ".webp", alt: "", width: 900, height: 163 }));
  }

  function abrirCapa(idEstampa) {
    const e = estampas().find((x) => x.id === idEstampa); if (!e) return;
    FUNIL("produto");
    const foto = "img/barbearia/cliente-" + e.id + ".webp";
    const vistas = [["cliente", "No cliente"], ["capa", "A capa"]];
    const sel = { tam: e.tam.m ? "m" : "g", qtd: 1, vista: "cliente", tom: 1 };
    const prod = () => e.tam[sel.tam];
    const livre = () => Math.max(0, prod().estoque - noCarrinho(prod().codigo));

    const vista = h("div", { class: "vista" });
    const tons = h("div", { class: "tons", role: "group", "aria-label": "Tom de pele do cliente" }, h("span", null, "Cliente:"),
      ...TONS_PELE.map((c, i) => h("button", { type: "button", style: { background: c }, "aria-label": "Tom de pele " + (i + 1), "aria-pressed": String(i === sel.tom),
        onclick: (ev) => { sel.tom = i; tons.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === ev.currentTarget))); desenharVista(); } })));
    const nota = h("p", { class: "nota" }, "Imagem ilustrativa. A estampa real pode variar um pouco de tamanho.");
    const abas = h("div", { class: "abas-vista", role: "group", "aria-label": "Como ver a capa" },
      ...vistas.map(([v, nome]) => h("button", { type: "button", "aria-pressed": String(v === sel.vista),
        onclick: (ev) => { sel.vista = v; abas.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === ev.currentTarget))); desenharVista(); } }, nome)));
    function desenharVista() {
      tons.hidden = sel.vista !== "cliente";
      if (sel.vista === "cliente") vista.replaceChildren(fotoCliente(foto, e.nome, sel.tom));
      else vista.replaceChildren(h("img", { src: e.foto, alt: "Capa de barbearia com a estampa " + e.nome }));
    }

    const m = $("#modalProduto"); m.replaceChildren(); m.classList.add("capa-modal");
    const out = campoQtd(1, livre(), (n) => { sel.qtd = n; atualizar(); }, prod());
    const precoEl = h("p", { class: "preco" });
    const descEl = h("p", { class: "desc" });
    const txtEstoque = h("p", { class: "estoque" });
    const btnAdd = h("button", { class: "btn btn-pri btn-cheio", type: "button" });
    const chips = TAMANHOS.filter(([t]) => e.tam[t]).map(([t, T]) => h("button", { class: "chip", type: "button", "aria-pressed": String(t === sel.tam),
      onclick: (ev) => { sel.tam = t; chips.forEach((c) => c.setAttribute("aria-pressed", String(c === ev.currentTarget))); atualizar(); } },
      h("b", null, "Tamanho " + T), h("small", null, MEDIDAS[t]), h("small", null, brl(e.tam[t].preco))));
    function atualizar() {
      const lv = livre();
      if (sel.qtd > lv) sel.qtd = Math.max(1, lv);
      out.value = String(sel.qtd); out.max = String(Math.max(1, lv));
      descEl.textContent = prod().descricao; // traz a medida do tamanho escolhido
      precoEl.textContent = brl(prod().preco);
      txtEstoque.textContent = lv <= 0 ? "Esgotado neste tamanho." : lv + (lv === 1 ? " disponível" : " disponíveis");
      txtEstoque.className = "estoque" + (lv <= 3 ? " pouco" : "");
      btnAdd.replaceChildren(icone("sacola"), lv <= 0 ? "Indisponível" : "Adicionar ao carrinho · " + brl(prod().preco * sel.qtd));
      btnAdd.disabled = lv <= 0;
    }
    m.append(
      h("button", { class: "icone-btn fechar", type: "button", "aria-label": "Fechar", onclick: () => dlgP.close() }, icone("x")),
      h("div", { class: "galeria" }, h("div", { class: "provador" }, vista, h("div", { class: "controles" }, abas, tons))),
      h("div", { class: "lado" },
        h("span", { class: "eyebrow" }, "Capa de barbearia"),
        h("h2", { id: "pNome" }, e.nome),
        precoEl,
        descEl,
        h("div", null, h("p", { class: "opcao-tit" }, "Tamanho (comprimento × largura)"), h("div", { class: "tamanhos" }, chips)),
        h("div", null, h("p", { class: "opcao-tit" }, "Quantidade"),
          h("div", { style: { display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap", marginTop: "8px" } },
            h("div", { class: "qtd" },
              h("button", { type: "button", "aria-label": "Diminuir", onclick: () => { sel.qtd = Math.max(1, sel.qtd - 1); atualizar(); } }, "−"),
              out,
              h("button", { type: "button", "aria-label": "Aumentar", onclick: () => { if (sel.qtd < livre()) { sel.qtd++; atualizar(); } else avisar(faltaMsg(livre(), prod())); } }, "+")),
            txtEstoque)),
        h("div", { class: "acoes" }, btnAdd), nota));
    btnAdd.addEventListener("click", () => {
      if (livre() <= 0) return;
      adicionar(prod(), { cor: null, cor2: null, modelo: null, qtd: sel.qtd });
      dlgP.close();
      avisar(sel.qtd + "× " + prod().nome + " no carrinho");
    });
    desenharVista(); atualizar();
    dlgP.showModal();
  }

  function renderTudo() {
    const tf = produtos.find((p) => p.codigo === ($("#fichaTouca") || {}).dataset?.produto);
    if (tf) $("#precoMinimo").textContent = brl(tf.preco);
    renderMais(); renderCats(); renderMonte(); renderChips(); renderLoja(); renderBarbearia();
    document.dispatchEvent(new Event("produtos-prontos"));
  }

  /* ---------- opiniões das clientes ---------- */
  let opinioesLocais = []; // só no modo demonstração
  async function lerDepoimentos() {
    const g = $("#gradeDepos"); g.replaceChildren(); g.hidden = false;
    let lista = [];
    if (!DEMO) {
      try {
        const { data, error } = await sb.rpc("avaliacoes_publicas", { n: 6 });
        if (!error && data) lista = data;
      } catch { /* sem opiniões */ }
    } else lista = opinioesLocais;
    if (!lista.length) {
      // ainda sem opiniões reais: nenhum cartão, só o formulário
      g.hidden = true;
      return;
    }
    for (const d of lista.slice(0, 6)) {
      const nota = Math.max(1, Math.min(5, Number(d.nota) || 5));
      const caixaMidia = h("div", { class: "depo-midias" });
      g.append(h("figure", { class: "depo" },
        h("div", { class: "estrelas", role: "img", "aria-label": nota + " de 5 estrelas" }, Array.from({ length: nota }, estrela)),
        h("blockquote", null, "“" + String(d.comentario || "").trim().slice(0, 300) + "”"),
        Array.isArray(d.midias) && d.midias.length ? caixaMidia : null,
        h("footer", null, h("b", null, String(d.nome || "Cliente")), [d.cidade, d.produto].filter(Boolean).map((x) => " · " + x).join(""))));
      if (Array.isArray(d.midias) && d.midias.length) mostrarMidias(caixaMidia, d.midias.slice(0, 4), String(d.nome || "cliente"));
    }
  }
  // fotos e vídeos ficam num cofre privado: o site pede um link que vale 1 hora, só de opinião aprovada
  async function mostrarMidias(caixa, midias, nome) {
    let urls = midias.map((m) => m.url || null);
    if (!DEMO) {
      try {
        const { data } = await sb.storage.from("opinioes").createSignedUrls(midias.map((m) => String(m.path)), 3600);
        urls = (data || []).map((x) => (x && x.signedUrl) || null);
      } catch { return; }
    }
    midias.forEach((m, i) => {
      const u = urls[i];
      if (!u || !/^(https:|blob:)/.test(u)) return;
      const video = /^video\//.test(String(m.tipo || ""));
      caixa.append(video
        ? h("video", { src: u, controls: "", playsinline: "", preload: "metadata", "aria-label": "Vídeo enviado por " + nome })
        : h("img", { src: u, alt: "Foto enviada por " + nome, loading: "lazy" }));
    });
  }

  function ligarOpiniao() {
    let nota = 0;
    const caixa = $("#notas");
    const botoes = [1, 2, 3, 4, 5].map((n) => h("button", { type: "button", role: "radio", "aria-checked": "false", "aria-label": n + (n === 1 ? " estrela" : " estrelas"),
      onclick: () => { nota = n; botoes.forEach((b, i) => { b.classList.toggle("on", i < n); b.setAttribute("aria-checked", String(i === n - 1)); }); } }, estrela()));
    caixa.append(...botoes);
    const sel = $("#opProduto");
    const preencher = () => { sel.replaceChildren(h("option", { value: "" }, "Escolha"), ...produtos.filter((p) => p.categoria !== "monte").map((p) => h("option", { value: p.nome }, p.nome))); };
    preencher(); document.addEventListener("produtos-prontos", preencher);

    // fotos e vídeo escolhidos (até 4 fotos ou 1 vídeo de até 1 min / 30 MB)
    let midias = [];
    const listaM = $("#opMidias");
    const TIPOS_VIDEO = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };
    const desenharMidias = () => listaM.replaceChildren(...midias.map((m, i) => h("div", { class: "midia-item" },
      m.tipo === "video" ? h("video", { src: m.url, muted: "", playsinline: "", preload: "metadata" }) : h("img", { src: m.url, alt: "Foto " + (i + 1) }),
      m.tipo === "video" ? h("span", { class: "selo" }, "vídeo") : null,
      h("button", { class: "tira", type: "button", "aria-label": "Tirar " + (m.tipo === "video" ? "vídeo" : "foto " + (i + 1)),
        onclick: () => { URL.revokeObjectURL(m.url); midias.splice(i, 1); desenharMidias(); } }, icone("x")))));
    const duracao = (arq) => new Promise((ok) => {
      const v = document.createElement("video"); v.preload = "metadata"; v.muted = true;
      const u = URL.createObjectURL(arq);
      v.onloadedmetadata = () => { URL.revokeObjectURL(u); ok(v.duration); };
      v.onerror = () => { URL.revokeObjectURL(u); ok(NaN); };
      v.src = u;
    });
    // foto: diminui para no máximo 1600 px (sobe rápido e tira os dados de localização da câmera)
    async function prepararFoto(arq) {
      const bmp = await createImageBitmap(arq);
      const esc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas"); c.width = Math.round(bmp.width * esc); c.height = Math.round(bmp.height * esc);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
      if (!blob) throw new Error("foto");
      return blob;
    }
    async function adicionarArquivos(lista) {
      const erro = $("#opErro"); erro.hidden = true;
      for (const arq of lista) {
        try {
          if (/^video\//.test(arq.type) || /\.(mp4|mov|webm)$/i.test(arq.name)) {
            const tipo = TIPOS_VIDEO[arq.type] ? arq.type : /\.mov$/i.test(arq.name) ? "video/quicktime" : /\.webm$/i.test(arq.name) ? "video/webm" : "video/mp4";
            if (midias.length) throw new Error("Envie só 1 vídeo, sem fotos junto.");
            if (arq.size > 30 * 1024 * 1024) throw new Error("O vídeo passou de 30 MB. Grave um vídeo mais curto (até 1 minuto).");
            const d = await duracao(arq);
            if (d > 65) throw new Error("O vídeo pode ter até 1 minuto.");
            midias = [{ tipo: "video", blob: arq, mime: tipo, ext: TIPOS_VIDEO[tipo], url: URL.createObjectURL(arq) }];
          } else if (/^image\//.test(arq.type) || /\.(jpe?g|png|webp|heic)$/i.test(arq.name)) {
            if (midias.some((m) => m.tipo === "video")) throw new Error("Com vídeo não dá para juntar fotos. Tire o vídeo para mandar fotos.");
            if (midias.length >= 4) throw new Error("Você pode mandar até 4 fotos.");
            let blob;
            try { blob = await prepararFoto(arq); } catch { throw new Error("Não consegui abrir essa foto. Tente tirar de novo ou escolher outra."); }
            midias.push({ tipo: "foto", blob, mime: "image/jpeg", ext: "jpg", url: URL.createObjectURL(blob) });
          } else throw new Error("Escolha uma foto ou um vídeo.");
        } catch (er) { erro.textContent = er.message; erro.hidden = false; }
      }
      desenharMidias();
    }
    ["#opCamera", "#opGaleria"].forEach((sel2) => $(sel2).addEventListener("change", (e) => { adicionarArquivos([...e.target.files]); e.target.value = ""; }));

    $("#formOpiniao").addEventListener("submit", async (e) => {
      e.preventDefault();
      const erro = $("#opErro"), ok = $("#opOk"), btn = e.target.querySelector("button[type=submit]");
      erro.hidden = true; ok.hidden = true;
      const d = { nome: $("#opNome").value.trim(), cidade: $("#opCidade").value.trim(), produto: sel.value, comentario: $("#opTexto").value.trim(), nota, site: $("#opSite").value };
      const falha = !nota ? "Toque nas estrelas para dar sua nota." : d.nome.length < 2 ? "Escreva seu nome." : d.comentario.length < 10 ? "Conte um pouco mais (pelo menos 10 letras)." : /https?:\/\/|www\./i.test(d.comentario) ? "Não use links na opinião." : null;
      if (falha) { erro.textContent = falha; erro.hidden = false; return; }
      btn.disabled = true; const rotulo = btn.textContent;
      const comMidia = midias.length > 0;
      let faltou = 0;
      try {
        if (DEMO) {
          await new Promise((r) => setTimeout(r, 300));
          if (!comMidia) opinioesLocais.unshift({ nome: d.nome.split(" ")[0], cidade: d.cidade, produto: d.produto, nota, comentario: d.comentario });
        } else {
          const { data, error } = await sb.rpc("enviar_avaliacao", { dados: Object.assign({}, d, { com_midia: comMidia ? "true" : "" }) });
          if (error) throw error;
          // cada arquivo vai para a pasta da opinião (o banco só aceita até 4, nos 30 min seguintes)
          for (let i = 0; i < midias.length; i++) {
            btn.textContent = "Enviando " + (midias[i].tipo === "video" ? "o vídeo" : "foto " + (i + 1) + " de " + midias.length) + "…";
            const { error: eUp } = await sb.storage.from("opinioes").upload(data.id + "/" + i + "." + midias[i].ext, midias[i].blob, { contentType: midias[i].mime, upsert: false });
            if (eUp) faltou++;
          }
        }
        ok.textContent = !comMidia ? "Obrigada! Sua opinião já aparece no site."
          : faltou ? "Recebemos sua opinião, mas " + (faltou === 1 ? "um arquivo não subiu" : faltou + " arquivos não subiram") + ". Ela aparece depois da nossa aprovação."
          : "Obrigada! Recebemos sua opinião " + (midias[0].tipo === "video" ? "com o vídeo" : "com as fotos") + ". Ela aparece no site assim que a Nuvella aprovar.";
        ok.hidden = false;
        e.target.reset(); nota = 0; botoes.forEach((b) => { b.classList.remove("on"); b.setAttribute("aria-checked", "false"); });
        midias.forEach((m) => URL.revokeObjectURL(m.url)); midias = []; desenharMidias();
        lerDepoimentos();
      } catch (er) { erro.textContent = (er && er.message) || "Não deu para enviar agora. Tente de novo."; erro.hidden = false; }
      finally { btn.disabled = false; btn.textContent = rotulo; }
    });
  }

  /* ---------- acompanhe seu pedido ---------- */
  const ETAPAS = [
    { st: "novo", tit: "Pedido recebido", txt: "Já está na nossa lista.", campo: "criado_em", ic: "check" },
    { st: "em_andamento", tit: "Em produção", txt: "Sua touca está sendo costurada.", campo: "producao_em", ic: "agulha" },
    { st: "pronto", tit: "Pronto", txt: "Conferido e embalado com carinho.", campo: "pronto_em", ic: "presente" },
    { st: "enviado", tit: "A caminho", txt: "Saiu para entrega.", campo: "enviado_em", ic: "caminhao" },
    { st: "concluido", tit: "Entregue", txt: "Aproveite o seu toque especial.", campo: "concluido_em", ic: "coracao" }
  ];
  const fmtDia = (iso) => iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  /* ---------- avisos do pedido no celular (fora do site, como app de entrega) ----------
     O navegador da cliente recebe a notificação mesmo com o site fechado.
     Android/computador: Chrome, Edge ou Firefox. iPhone: só com a Nuvella
     adicionada à Tela de Início (regra da Apple, iOS 16.4 ou mais novo). */
  const ehIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const instalado = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const pushOk = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext;
  const CHAVE_AVISOS = "nuvella_avisos";
  const b64uParaBytes = (t) => { const b = atob((t + "=".repeat((4 - t.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
  async function erroFuncao(r, padrao) { try { const c = await r.error.context.json(); if (c && c.erro) return c.erro; } catch { /* sem corpo */ } return padrao; }
  /* Escolha da cliente, por aparelho: "som" (mensagem com som), "mensagem" (só a
     mensagem, silenciosa) ou "off". Fica também no Cache porque o service worker,
     que mostra o aviso com o site fechado, não enxerga o localStorage. */
  const CHAVE_MODO = "nuvella_modo_aviso";
  const lerModo = () => { try { return localStorage.getItem(CHAVE_MODO) === "mensagem" ? "mensagem" : "som"; } catch { return "som"; } };
  async function gravarModo(m) {
    try { localStorage.setItem(CHAVE_MODO, m); } catch { /* modo anônimo */ }
    try { const c = await caches.open("nuvella-avisos"); await c.put("modo-aviso", new Response(m)); } catch { /* sem cache: vale o som */ }
  }
  /* sons de cada etapa, feitos na hora pelo navegador: [nota em Hz, início em s, duração em s] */
  const SONS = {
    ligado: [[784, 0, .35], [1047, .12, .6]],
    novo: [[659, 0, .3], [880, .13, .6]],
    em_andamento: [[523, 0, .28], [523, .17, .28], [659, .34, .65]],
    pronto: [[659, 0, .3], [784, .13, .3], [1047, .26, .9]],
    enviado: [[880, 0, .22], [1175, .11, .3], [880, .36, .22], [1175, .47, .75]],
    concluido: [[523, 0, .3], [659, .12, .3], [784, .24, .3], [1047, .36, 1.1]],
    cancelado: [[440, 0, .35], [349, .2, .7]]
  };
  let audio = null;
  const prepararAudio = () => {
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return null;
    audio = audio || new A(); if (audio.state === "suspended") audio.resume().catch(() => {});
    return audio;
  };
  function tocarEtapa(etapa) {
    const ac = prepararAudio(); if (!ac) return false;
    const t0 = ac.currentTime + .03;
    (SONS[etapa] || SONS.ligado).forEach(([hz, ini, dur]) => {
      // a nota e um harmônico baixinho: som de sininho, sem arquivo para baixar
      [[1, .22], [2.01, .06]].forEach(([mult, vol]) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = "sine"; o.frequency.value = hz * mult;
        g.gain.setValueAtTime(0, t0 + ini); g.gain.linearRampToValueAtTime(vol, t0 + ini + .012);
        g.gain.exponentialRampToValueAtTime(.0008, t0 + ini + dur);
        o.connect(g).connect(ac.destination); o.start(t0 + ini); o.stop(t0 + ini + dur + .05);
      });
    });
    return true;
  }
  // com o site aberto, o service worker pede o som da etapa; a resposta diz se tocou
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (!e.data || e.data.tipo !== "aviso-etapa") return;
      const pode = lerModo() === "som" && audio && audio.state === "running";
      if (pode) tocarEtapa(String(e.data.etapa));
      if (e.ports[0]) e.ports[0].postMessage({ tocou: !!pode });
    });
    // o navegador só libera som depois de um toque na página
    if (lerJSON(CHAVE_AVISOS, []).length) document.addEventListener("pointerdown", () => { if (lerModo() === "som") prepararAudio(); }, { once: true });
  }

  function caixaAvisos(numero, whatsapp) {
    const n = String(numero);
    const ligado = () => Notification.permission === "granted" && lerJSON(CHAVE_AVISOS, []).includes(n);
    const msg = h("p", { class: "avisos-msg", role: "status" });
    const miolo = h("div", null, h("b", null, "Avisos do pedido no celular"),
      h("small", null, "A mensagem aparece no celular a cada etapa, mesmo com o site fechado."));
    const caixa = h("div", { class: "avisos" }, h("span", { class: "avisos-ic" }, icone("sino")), miolo);
    if (!pushOk()) {
      msg.textContent = ehIOS && !instalado()
        ? "No iPhone: toque em Compartilhar e depois em “Adicionar à Tela de Início”. Abra a Nuvella pelo ícone e ligue os avisos por lá."
        : "Este navegador não recebe avisos. Tente pelo Chrome no Android ou pelo Safari no iPhone.";
      miolo.append(msg); return caixa;
    }
    if (Notification.permission === "denied") { msg.textContent = "As notificações estão bloqueadas para este site. Libere nas configurações do navegador e tente de novo."; miolo.append(msg); return caixa; }

    const OPCOES = [["som", "Mensagem com som"], ["mensagem", "Só mensagem"], ["off", "Desativado"]];
    const grupo = "avisos-" + n + "-" + Math.random().toString(36).slice(2, 7);
    const radios = {};
    const lista = h("div", { class: "avisos-op", role: "radiogroup", "aria-label": "Avisos do pedido nº " + n },
      OPCOES.map(([v, rot]) => { radios[v] = h("input", { type: "radio", name: grupo, value: v }); return h("label", null, radios[v], h("span", null, rot)); }));
    const sons = h("div", { class: "avisos-sons" }, h("span", null, "Ouvir os sons:"),
      [["em_andamento", "Em produção"], ["pronto", "Pronto"], ["enviado", "A caminho"]].map(([et, rot]) =>
        h("button", { type: "button", onclick: () => tocarEtapa(et) }, rot)));
    const marcar = (texto) => {
      const atual = ligado() ? lerModo() : "off";
      radios[atual].checked = true; sons.hidden = atual !== "som";
      msg.textContent = texto != null ? texto : atual === "som" ? "Ligado com som neste aparelho." : atual === "mensagem" ? "Ligado sem som neste aparelho." : "";
    };
    async function ligar(modo) {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") throw new Error("Para receber os avisos, toque em “Permitir” quando o celular perguntar.");
      await gravarModo(modo);
      if (ligado()) return; // já recebe: só mudou o jeito de avisar
      await navigator.serviceWorker.register("sw.js");
      const reg = await navigator.serviceWorker.ready;
      if (DEMO) {
        await reg.showNotification("Avisos ligados", { body: "Demonstração: é assim que chega o aviso de cada etapa do pedido nº " + n + ".", icon: "img/nuvella-icone-180.png", tag: "pedido-" + n, silent: modo !== "som" });
      } else {
        const k = await sb.functions.invoke("aviso-pedido", { body: { acao: "chave" } });
        if (k.error || !k.data || !k.data.chave) throw new Error(await erroFuncao(k, "Não deu para ligar os avisos agora. Tente de novo."));
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uParaBytes(k.data.chave) });
        const r = await sb.functions.invoke("aviso-pedido", { body: { acao: "assinar", numero: Number(numero), whatsapp: String(whatsapp || ""), assinatura: sub.toJSON() } });
        if (r.error) throw new Error(await erroFuncao(r, "Não deu para ligar os avisos agora. Tente de novo."));
      }
      try { localStorage.setItem(CHAVE_AVISOS, JSON.stringify([...new Set([...lerJSON(CHAVE_AVISOS, []), n])].slice(-20))); } catch { /* modo anônimo */ }
    }
    // desligar cancela a assinatura do aparelho: o servidor não consegue mais avisar aqui
    async function desligar() {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg && reg.pushManager && await reg.pushManager.getSubscription();
      if (sub && !(await sub.unsubscribe())) throw new Error("Não deu para desativar agora. Tente de novo.");
      try { localStorage.removeItem(CHAVE_AVISOS); } catch { /* modo anônimo */ }
    }
    lista.addEventListener("change", async (e) => {
      const modo = e.target.value;
      if (modo === "som") prepararAudio(); // precisa ser dentro do toque da cliente
      Object.values(radios).forEach((r) => { r.disabled = true; });
      msg.textContent = modo === "off" ? "Desativando…" : "Salvando…";
      try {
        if (modo === "off") { await desligar(); marcar("Avisos desativados neste aparelho."); }
        else {
          await ligar(modo);
          if (modo === "som") tocarEtapa("ligado");
          marcar(modo === "som" ? "Pronto! Você recebe a mensagem com som a cada etapa." : "Pronto! Você recebe só a mensagem, sem som.");
        }
      } catch (er) { marcar((er && er.message) || "Não deu para mudar os avisos agora."); }
      finally { Object.values(radios).forEach((r) => { r.disabled = false; }); radios[ligado() ? lerModo() : "off"].focus({ preventScroll: true }); }
    });
    marcar();
    miolo.append(lista, msg, sons);
    return caixa;
  }

  function mostrarAcomp(p, whatsapp) {
    const box = $("#resAcomp"); box.replaceChildren();
    if (!p) { box.append(h("p", { class: "erro-msg", style: { marginTop: "16px" } }, "Não encontramos esse pedido. Confira o número e o WhatsApp usado na compra.")); return; }
    if (p.status === "cancelado") {
      box.append(h("p", { class: "erro-msg", style: { marginTop: "16px" } }, "O pedido nº " + p.numero + " foi cancelado. Fale com a gente no WhatsApp se tiver dúvida."));
      return;
    }
    const idx = Math.max(0, ETAPAS.findIndex((e) => e.st === p.status));
    const PAG = { pendente: "aguardando pagamento", aprovado: "pago", estornado: "pagamento estornado" };
    box.append(h("div", { style: { marginTop: "24px" } },
      h("div", { class: "resumo-acomp" }, h("h3", null, "Pedido nº " + p.numero),
        h("span", { style: { color: "var(--tinta-2)", fontSize: ".9rem" } }, [brl(p.total), p.pagamento, PAG[p.pagamento_status]].filter(Boolean).join(" · "))),
      p.pagamento_status === "pendente" ? h("p", { class: "aviso-pag" }, "Ainda não recebemos o pagamento. Assim que ele entrar, o pedido vai para a produção.") : null,
      // dia da entrega marcado pela loja no painel
      p.status !== "concluido" ? caixaAvisos(p.numero, whatsapp) : null,
      p.entrega_em && !["concluido", "cancelado"].includes(p.status) ? h("p", { class: "aviso-pag", style: { background: "var(--rosa-50)", color: "var(--ameixa-esc)" } },
        "Entrega marcada para " + new Date(p.entrega_em).toLocaleString("pt-BR", { weekday: "long", day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" }) + ".") : null,
      h("ol", { class: "linha-tempo" }, ETAPAS.map((e, i) => {
        const estado = i < idx || p.status === "concluido" ? "feito" : i === idx ? "atual" : "";
        const quando = p[e.campo];
        return h("li", { class: estado, "aria-current": i === idx ? "step" : null },
          h("span", { class: "bola" }, icone(estado === "feito" ? "check" : e.ic)),
          h("div", null, h("b", null, e.tit),
            h("small", null, i <= idx ? [e.txt, quando ? fmtDia(quando) : ""].filter(Boolean).join(" · ") : e.txt),
            null));
      })),
      p.itens && p.itens.length ? h("p", { style: { fontSize: ".86rem", color: "var(--tinta-2)" } }, p.itens.map((i) => i.qtd + "× " + i.produto + (i.cor ? " (" + [i.cor, i.cor2].filter(Boolean).join(" / ") + ")" : "")).join(" · ")) : null));
  }
  function ligarAcomp() {
    const num = $("#acNumero"), zap = $("#acZap");
    zap.addEventListener("input", (e) => mascaraZap(e.target));
    // vindo do pedido recém-feito, já deixa preenchido
    const salvo = lerJSON(CHAVE_CLIENTE, {});
    if (salvo.whatsapp) zap.value = salvo.whatsapp;
    if (salvo.ultimo_numero) num.value = salvo.ultimo_numero;
    $("#formAcomp").addEventListener("submit", async (e) => {
      e.preventDefault();
      const n = num.value.replace(/\D/g, ""), z = zap.value.replace(/\D/g, "");
      const box = $("#resAcomp");
      if (!n || z.length < 10) { box.replaceChildren(h("p", { class: "erro-msg", style: { marginTop: "16px" } }, "Digite o número do pedido e o WhatsApp com DDD.")); return; }
      const btn = e.target.querySelector("button"); btn.disabled = true; btn.textContent = "Procurando…";
      try {
        if (DEMO) {
          // demonstração: mostra um pedido de exemplo em produção
          await new Promise((ok) => setTimeout(ok, 400));
          const agora = Date.now();
          mostrarAcomp({ numero: n, status: "em_andamento", total: 48, pagamento: "Pix", pagamento_status: "aprovado",
            criado_em: new Date(agora - 864e5 * 2).toISOString(), producao_em: new Date(agora - 864e5).toISOString(), entrega_em: new Date(agora + 864e5 * 2).toISOString(),
            itens: [{ qtd: 2, produto: "Touca Simples (exemplo)", cor: "Vinho" }, { qtd: 1, produto: "Premium Rosa & Lilás (exemplo)" }] }, z);
        } else {
          const { data, error } = await sb.rpc("acompanhar_pedido", { p_numero: Number(n), p_whatsapp: z });
          if (error) throw error;
          mostrarAcomp(data, z);
        }
      } catch { box.replaceChildren(h("p", { class: "erro-msg", style: { marginTop: "16px" } }, "Não conseguimos consultar agora. Tente de novo em instantes.")); }
      finally { btn.disabled = false; btn.textContent = "Ver andamento"; }
    });
  }
  function mascaraZap(el) {
    const d = el.value.replace(/\D/g, "").slice(0, 11);
    el.value = d.length > 6 ? "(" + d.slice(0, 2) + ") " + d.slice(2, d.length - 4) + "-" + d.slice(-4) : d.length > 2 ? "(" + d.slice(0, 2) + ") " + d.slice(2) : d;
  }

  /* ---------- diálogo do produto ---------- */
  const dlgP = $("#dlgProduto");
  function noCarrinho(codigo) { return carrinho.filter((i) => i.codigo === codigo).reduce((s, i) => s + i.qtd, 0); }

  function abrirProduto(codigo, look) {
    const p = produtos.find((x) => x.codigo === codigo); if (!p) return;
    FUNIL("produto");
    const sel = { cor: p.cores[0] || null, cor2: p.duas_cores ? (p.cores[1] || p.cores[0] || null) : null, modelo: p.modelos[0] || null, qtd: 1 };
    if (look && p.cores.includes(look.cor)) sel.cor = look.cor;
    if (look && p.duas_cores && p.cores.includes(look.cor2)) sel.cor2 = look.cor2;
    // aberto pela vitrine: mostra a mesma arte do card; pela página de produtos: a foto da touca
    const fotos = [look ? look.foto : p.foto_url];
    const fotoGrande = h("img", { class: "principal" + (look ? " arte" : ""), src: fotos[0], alt: p.nome });
    const livre = () => Math.max(0, p.estoque - noCarrinho(p.codigo));

    const m = $("#modalProduto"); m.replaceChildren(); m.classList.remove("capa-modal");
    const out = campoQtd(1, livre(), (n) => { sel.qtd = n; atualizar(); }, p);
    const txtEstoque = h("p", { class: "estoque" });
    const dica = h("p", { class: "dica" });
    const precoEl = h("p", { class: "preco" });
    const btnAdd = h("button", { class: "btn btn-pri btn-cheio", type: "button" });
    // conta as peças da mesma linha que já estão no carrinho (outras cores também)
    const unit = () => unitario(p, sel.qtd + qtdLinha(p.linha));
    function atualizar() {
      const lv = livre();
      if (sel.qtd > lv) sel.qtd = Math.max(1, lv);
      out.value = String(sel.qtd); out.max = String(Math.max(1, lv));
      precoEl.textContent = brl(unit());
      txtEstoque.textContent = lv <= 0 ? (p.estoque <= 0 ? "Esgotado no momento." : (p.estoque >= LIMITE_PRODUTO ? "Você já colocou o limite de " + LIMITE_PRODUTO + " no carrinho." : "Você já colocou todo o estoque no carrinho."))
        : lv + (lv === 1 ? " disponível" : " disponíveis") + (noCarrinho(p.codigo) ? " (além das " + noCarrinho(p.codigo) + " no carrinho)" : "");
      txtEstoque.className = "estoque" + (lv <= 3 ? " pouco" : "");
      dica.hidden = !temAtacado(p);
      if (temAtacado(p)) {
        const total = sel.qtd + qtdLinha(p.linha), falta = p.atacado_min - total;
        dica.textContent = falta <= 0
          ? "Preço de atacado aplicado: " + brl(p.preco_atacado) + " a peça (" + total + " peças desta linha)."
          : "Faltam " + falta + (falta === 1 ? " peça" : " peças") + " para o atacado (" + brl(p.preco_atacado) + " cada). Pode misturar as cores.";
      }
      btnAdd.replaceChildren(icone("sacola"), lv <= 0 ? "Indisponível" : "Adicionar ao carrinho · " + brl(unit() * sel.qtd));
      btnAdd.disabled = lv <= 0;
    }

    function grupoCores(titulo, chave) {
      const rot = h("span", null, sel[chave] || "");
      const caixa = h("div", { class: "amostras", role: "radiogroup", "aria-label": titulo });
      const botoes = p.cores.map((c) => h("button", {
        class: "amostra", type: "button", role: "radio", style: { background: corHex(c) }, title: c, "aria-label": c,
        "aria-checked": String(sel[chave] === c), "aria-pressed": String(sel[chave] === c),
        onclick: (e) => {
          sel[chave] = c; rot.textContent = c;
          botoes.forEach((b) => { const on = b === e.currentTarget; b.setAttribute("aria-pressed", String(on)); b.setAttribute("aria-checked", String(on)); });
          atualizar();
        }
      }));
      caixa.append(...botoes);
      return h("div", null, h("p", { class: "opcao-tit" }, titulo, rot), caixa);
    }

    const blocoModelo = p.modelos.length ? (() => {
      const chips = p.modelos.map((md) => h("button", {
        class: "chip", type: "button", "aria-pressed": String(sel.modelo === md),
        onclick: (e) => { sel.modelo = md; chips.forEach((c) => c.setAttribute("aria-pressed", String(c === e.currentTarget))); atualizar(); }
      }, md));
      return h("div", null, h("p", { class: "opcao-tit" }, "Modelo"), h("div", { class: "modelos" }, chips));
    })() : null;

    m.append(
      h("button", { class: "icone-btn fechar", type: "button", "aria-label": "Fechar", onclick: () => dlgP.close() }, icone("x")),
      h("div", { class: "galeria" }, fotoGrande,
        fotos.length > 1 ? h("div", { class: "miniaturas" }, fotos.map((f, i) => h("button", { type: "button", "aria-label": "Ver foto " + (i + 1), "aria-pressed": String(i === 0),
          onclick: (e) => { fotoGrande.src = f; e.currentTarget.parentNode.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === e.currentTarget))); } },
          h("img", { src: f, alt: "", loading: "lazy" })))) : null),
      h("div", { class: "lado" },
        h("span", { class: "eyebrow" }, nomeCat(p.categoria)),
        h("h2", { id: "pNome" }, p.nome),
        precoEl,
        temAtacado(p) ? h("ul", { class: "tabela-precos" },
          h("li", null, h("span", null, "Varejo (1 a " + (p.atacado_min - 1) + " peças)"), h("b", null, brl(p.preco))),
          h("li", null, h("span", null, "Atacado (" + p.atacado_min + " ou mais)"), h("b", null, brl(p.preco_atacado)))) : null,
        h("p", { class: "desc" }, p.descricao),
        p.cores.length ? grupoCores(p.duas_cores ? "Cor da touca" : "Cor", "cor") : null,
        p.duas_cores && p.cores.length ? grupoCores("Cor de dentro", "cor2") : null,
        blocoModelo,
        h("div", null, h("p", { class: "opcao-tit" }, "Quantidade"),
          h("div", { style: { display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap", marginTop: "8px" } },
            h("div", { class: "qtd" },
              h("button", { type: "button", "aria-label": "Diminuir", onclick: () => { sel.qtd = Math.max(1, sel.qtd - 1); atualizar(); } }, "−"),
              out,
              h("button", { type: "button", "aria-label": "Aumentar", onclick: () => { if (sel.qtd < livre()) { sel.qtd++; atualizar(); } else avisar(faltaMsg(livre(), p)); } }, "+")),
            txtEstoque)),
        dica,
        h("div", { class: "acoes" }, btnAdd))
    );
    btnAdd.addEventListener("click", () => {
      if (livre() <= 0) return;
      adicionar(p, sel);
      dlgP.close();
      avisar(sel.qtd + "× " + p.nome + " no carrinho");
    });
    atualizar();
    dlgP.showModal();
  }
  dlgP.addEventListener("click", (e) => { if (e.target === dlgP) dlgP.close(); });

  /* ---------- carrinho ---------- */
  function chaveItem(i) { return [i.codigo, i.cor || "", i.cor2 || "", i.modelo || ""].join("|"); }
  function adicionar(p, sel) {
    const novo = { codigo: p.codigo, cor: sel.cor, cor2: sel.cor2, modelo: sel.modelo, qtd: sel.qtd };
    const ja = carrinho.find((i) => chaveItem(i) === chaveItem(novo));
    if (ja) ja.qtd += sel.qtd; else carrinho.push(novo);
    salvarCarrinho();
    FUNIL("carrinho");
    const b = $("#bolhaCarrinho"); b.classList.add("pulo"); setTimeout(() => b.classList.remove("pulo"), 220);
  }
  function atualizarBolha() {
    const n = carrinho.reduce((s, i) => s + i.qtd, 0);
    const b = $("#bolhaCarrinho"); b.textContent = String(n); b.hidden = n === 0;
    $("#btnCarrinho").setAttribute("aria-label", n ? "Abrir carrinho, " + n + " " + (n === 1 ? "item" : "itens") : "Abrir carrinho");
  }
  /* preço estimado no navegador (o banco recalcula ao finalizar) */
  function precoItem(i) {
    const p = produtos.find((x) => x.codigo === i.codigo); if (!p) return 0;
    return unitario(p, qtdLinha(p.linha));
  }
  const totalCarrinho = () => carrinho.reduce((s, i) => s + precoItem(i) * i.qtd, 0);
  const descreverOpcoes = (i) => [i.cor && (i.cor2 ? i.cor + " por fora, " + i.cor2 + " por dentro" : i.cor), i.modelo].filter(Boolean).join(" · ");

  const dlgC = $("#dlgCarrinho");
  let passo = "itens"; // itens | dados | pagar | ok
  let ultimoPedido = null;
  $("#btnCarrinho").addEventListener("click", () => {
    if (passo === "ok") passo = "itens";
    if (lerPendente() && passo !== "ok") passo = "pagar";
    renderGaveta(); dlgC.showModal();
  });
  dlgC.addEventListener("click", (e) => { if (e.target === dlgC) dlgC.close(); });

  function cabecaGaveta(titulo, voltar) {
    return h("header", null,
      voltar ? h("button", { class: "icone-btn", type: "button", "aria-label": "Voltar ao carrinho", onclick: voltar }, icone("voltar")) : null,
      h("h2", null, titulo),
      h("button", { class: "icone-btn", type: "button", "aria-label": "Fechar carrinho", onclick: () => dlgC.close() }, icone("x")));
  }
  function barraPassos(n) {
    return h("div", { class: "passos", "aria-hidden": "true" },
      ["Carrinho", "Dados", "Pagamento", "Confirmado"].map((t, i) => h("span", { class: i < n ? "feito" : "" }, t)));
  }

  // peça de cor escolhida: mostra o desenho com as cores dela, não uma foto de outra cor
  const TIPO_DESENHO = { simples: "simples", faixa: "faixa", dupla: "faixa", reguladora: "reguladora", modelador: "modelador", xuxinha: "xuxinha" };
  function miniatura(p, i) {
    const tipo = TIPO_DESENHO[p.codigo];
    if (tipo && i.cor) return h("span", { class: "mini-desenho", role: "img", "aria-label": p.nome + " " + descreverOpcoes(i) }, desenhoPeca(tipo, corHex(i.cor), corHex(i.cor2 || i.cor)));
    return h("img", { src: p.foto_url, alt: "", loading: "lazy" });
  }
  function renderGaveta() {
    const g = $("#gaveta"); g.replaceChildren();
    if (passo === "dados") { FUNIL("checkout"); return renderDados(g); }
    if (passo === "ok") return renderOk(g);
    if (passo === "pagar") return renderPagar(g);
    const corpo = h("div", { class: "corpo" }, barraPassos(1));
    g.append(cabecaGaveta("Seu carrinho"), corpo);
    if (!carrinho.length) {
      corpo.append(h("div", { class: "vazio" }, h("b", null, "Seu carrinho está vazio"), "Escolha uma touca e a cor que você mais gosta.",
        h("p", { style: { marginTop: "16px" } }, h("a", { class: "btn btn-pri", href: "#loja", onclick: () => dlgC.close() }, "Ver produtos"))));
      return;
    }
    for (const i of carrinho) {
      const p = produtos.find((x) => x.codigo === i.codigo);
      const mudar = (d) => {
        const outros = noCarrinho(i.codigo) - i.qtd;
        const nova = i.qtd + d;
        if (nova < 1) return;
        if (outros + nova > p.estoque) { avisar(p.estoque >= LIMITE_PRODUTO ? "O limite é de " + LIMITE_PRODUTO + " unidades de " + p.nome + "." : "Só temos " + p.estoque + " de " + p.nome + "."); renderGaveta(); return; }
        i.qtd = nova; salvarCarrinho(); renderGaveta();
      };
      corpo.append(h("div", { class: "item" },
        miniatura(p, i),
        h("div", null, h("b", null, p.nome), h("small", null, descreverOpcoes(i) || "Modelo único"),
          h("small", null, brl(precoItem(i)) + " cada"),
          h("div", { class: "qtd", style: { marginTop: "8px" } },
            h("button", { type: "button", "aria-label": "Diminuir " + p.nome, onclick: () => mudar(-1) }, "−"),
            campoQtd(i.qtd, p.estoque - (noCarrinho(i.codigo) - i.qtd), (n) => mudar(n - i.qtd), p),
            h("button", { type: "button", "aria-label": "Aumentar " + p.nome, onclick: () => mudar(1) }, "+"))),
        h("div", { class: "dir" }, h("b", null, brl(precoItem(i) * i.qtd)),
          h("button", { class: "tirar", type: "button", onclick: () => { carrinho = carrinho.filter((x) => x !== i); salvarCarrinho(); renderGaveta(); } }, "Remover"))));
    }
    const n = carrinho.reduce((s, i) => s + i.qtd, 0);
    g.append(h("footer", null,
      h("div", { class: "totais" },
        h("div", { class: "l" }, h("span", null, "Subtotal (" + n + (n === 1 ? " peça)" : " peças)")), h("span", null, brl(totalCarrinho()))),
        h("div", { class: "l" }, h("span", null, "Total"), h("span", { class: "total" }, brl(totalCarrinho()))),
        h("small", null, "Entregamos em todo o Ceará. A taxa de entrega é combinada pelo WhatsApp.")),
      h("button", { class: "btn btn-pri btn-cheio", type: "button", onclick: () => { passo = "dados"; renderGaveta(); } }, "Continuar para os dados")));
  }

  function campo(rotulo, input, opcional) {
    return h("label", { class: "campo" }, h("span", null, rotulo, opcional ? h("span", { class: "opc" }, " (opcional)") : null), input);
  }
  function escolha(nome, valor, titulo, sub, marcado) {
    return h("label", { class: "escolha" }, h("input", { type: "radio", name: nome, value: valor, checked: marcado || null, required: true }),
      h("span", null, h("b", null, titulo), sub ? h("small", null, sub) : null));
  }

  function renderDados(g) {
    pararConferencia();
    const salvo = lerJSON(CHAVE_CLIENTE, {});
    const en = salvo.endereco || {};
    const inp = (name, attrs = {}) => h("input", Object.assign({ type: "text", name, id: "f-" + name, value: salvo[name] || en[name] || null }, attrs));
    const erro = h("p", { class: "erro-msg", role: "alert", hidden: true });
    const blocoEnd = h("div", { class: "campos" },
      h("p", { class: "grupo-tit" }, "Endereço de entrega (Ceará)"),
      h("div", { class: "duplo" },
        campo("CEP", inp("cep", { inputmode: "numeric", autocomplete: "postal-code", maxlength: 9, placeholder: "60000-000", required: true })),
        campo("Número", inp("numero", { type: "text", maxlength: 12, autocomplete: "address-line2", required: true }))),
      campo("Rua", inp("logradouro", { type: "text", maxlength: 120, autocomplete: "address-line1", required: true })),
      campo("Complemento", inp("complemento", { type: "text", maxlength: 80 }), true),
      campo("Bairro", inp("bairro", { type: "text", maxlength: 80, required: true })),
      h("div", { class: "triplo", style: { gridTemplateColumns: "1fr 90px" } },
        campo("Cidade", inp("cidade", { type: "text", maxlength: 80, autocomplete: "address-level2", required: true, value: salvo.cidade || en.cidade || "Fortaleza" })),
        campo("UF", h("input", { type: "text", name: "uf", value: "CE", readonly: true, tabindex: "-1" }))));

    const form = h("form", { novalidate: true, id: "formPedido" },
      h("div", { class: "campos" },
        h("p", { class: "grupo-tit" }, "Seus dados"),
        campo("Nome completo", inp("nome", { type: "text", required: true, minlength: 2, maxlength: 80, autocomplete: "name" })),
        campo("WhatsApp", inp("whatsapp", { type: "tel", required: true, inputmode: "tel", autocomplete: "tel-national", placeholder: "(85) 99999-9999", maxlength: 16 })),
        campo("E-mail", inp("email", { type: "email", maxlength: 120, autocomplete: "email", required: true })),
        h("p", { class: "nota-entrega" }, icone("caminhao"), h("span", null, h("b", null, "Entregamos em todo o Ceará."), " A taxa de entrega é combinada pelo WhatsApp.")),
        h("input", { type: "hidden", name: "entrega_tipo", value: "entrega_local" }),
        blocoEnd,
        h("p", { class: "grupo-tit" }, "Forma de pagamento"),
        h("div", { class: "escolhas" },
          escolha("pagamento", "Pix", "Pix", "QR Code na hora, aprovação em segundos", salvo.pagamento !== "Boleto"),
          escolha("pagamento", "Boleto", "Boleto", "Vence em 3 dias. O pedido começa quando compensar", salvo.pagamento === "Boleto")),
        campo("Observações", h("textarea", { name: "observacoes", rows: 3, maxlength: 500, placeholder: "Ex.: é para presente, preciso até sexta" }), true),
        // isca para robôs: pessoas não veem este campo
        h("div", { class: "isca", "aria-hidden": "true" }, h("label", null, "Site", h("input", { name: "site", tabindex: "-1", autocomplete: "off" }))),
        erro));

    form.elements.whatsapp.addEventListener("input", (e) => mascaraZap(e.target));
    form.elements.cep.addEventListener("input", (e) => {
      const d = e.target.value.replace(/\D/g, "").slice(0, 8);
      e.target.value = d.length > 5 ? d.slice(0, 5) + "-" + d.slice(5) : d;
    });

    const btn = h("button", { class: "btn btn-pri btn-cheio", type: "submit", form: "formPedido" }, "Ir para o pagamento · " + brl(totalCarrinho()));
    form.addEventListener("submit", (e) => { e.preventDefault(); finalizar(form, btn, erro); });

    g.append(cabecaGaveta("Seus dados", () => { passo = "itens"; renderGaveta(); }),
      h("div", { class: "corpo" }, barraPassos(2), form),
      h("footer", null,
        h("div", { class: "totais" }, h("div", { class: "l" }, h("span", null, "Total"), h("span", { class: "total" }, brl(totalCarrinho()))),
          h("small", null, "O pedido só é confirmado depois que o pagamento entrar.")), btn));
  }

  function lerForm(form) {
    const v = (n) => String((form.elements[n] && form.elements[n].value) || "").trim();
    return {
      nome: v("nome"), whatsapp: v("whatsapp"), email: v("email"), entrega_tipo: "entrega_local",
      endereco: {
        cep: v("cep"), logradouro: v("logradouro"), numero: v("numero"), complemento: v("complemento"),
        bairro: v("bairro"), cidade: v("cidade"), uf: "CE"
      },
      pagamento: v("pagamento"), observacoes: v("observacoes"), site: v("site"),
      itens: carrinho.map((i) => ({ codigo: i.codigo, qtd: i.qtd, cor: i.cor, cor2: i.cor2, modelo: i.modelo }))
    };
  }

  /* validação no navegador (o banco valida de novo) */
  function validar(d) {
    if (d.nome.length < 2) return ["nome", "Escreva seu nome."];
    const zap = d.whatsapp.replace(/\D/g, "");
    if (zap.length < 10 || zap.length > 11) return ["whatsapp", "WhatsApp com DDD, ex: (85) 99999-9999."];
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return ["email", "Escreva um e-mail válido: o comprovante chega nele."];
    const e = d.endereco;
    if (e.cep.replace(/\D/g, "").length !== 8) return ["cep", "CEP com 8 números."];
    // CEPs do Ceará vão de 60000-000 a 63999-999
    if (!/^6[0-3]/.test(e.cep.replace(/\D/g, ""))) return ["cep", "Esse CEP não é do Ceará. No momento entregamos só no Ceará."];
    if (!e.cidade || e.cidade.length < 2) return ["cidade", "Escreva a cidade."];
    if (!e.logradouro) return ["logradouro", "Escreva a rua."];
    if (!e.numero) return ["numero", "Escreva o número (ou s/n)."];
    if (!e.bairro) return ["bairro", "Escreva o bairro."];
    if (!["Pix", "Boleto"].includes(d.pagamento)) return ["pagamento", "Escolha Pix ou boleto."];
    if (!d.itens.length) return [null, "Seu carrinho está vazio."];
    return null;
  }

  /* mensagem curta para o WhatsApp depois do pagamento */
  function mensagemZap(nome, numero) {
    const primeiro = String(nome || "").trim().split(/\s+/)[0] || "";
    return "Olá! Sou " + primeiro + ". Finalizei o pedido no site, meu número é " + numero + ".";
  }

  /* itens calculados no navegador (só no modo demonstração) */
  function itensLocais() {
    return carrinho.map((i) => {
      const p = produtos.find((x) => x.codigo === i.codigo);
      const u = precoItem(i);
      return { produto: p.nome, codigo: i.codigo, cor: i.cor, cor2: i.cor2, modelo: i.modelo, qtd: i.qtd, preco_unit: u, subtotal: u * i.qtd };
    });
  }

  /* 1º passo do pagamento: grava o pedido (o banco confere preço e estoque) */
  async function finalizar(form, btn, erro) {
    erro.hidden = true;
    const d = lerForm(form);
    const falha = validar(d);
    if (falha) {
      erro.textContent = falha[1]; erro.hidden = false;
      const el = falha[0] && form.elements[falha[0]];
      if (el && el.focus) el.focus(); else if (el && el[0]) el[0].focus();
      return;
    }
    btn.disabled = true; const rotulo = btn.textContent; btn.textContent = "Preparando o pagamento…";
    let r;
    try {
      if (DEMO) {
        await new Promise((ok) => setTimeout(ok, 400));
        r = { numero: 1000 + Math.floor(Math.random() * 900), chave: "demo", total: totalCarrinho(), itens: itensLocais(), demo: true };
      } else {
        const { data, error } = await sb.rpc("criar_pedido_site", { dados: d });
        if (error) throw error;
        if (!data || !data.numero || !data.chave) throw new Error("Não deu para registrar o pedido. Tente de novo.");
        r = data;
        FUNIL("pedido", Number(data.numero));
      }
    } catch (e) {
      const msg = String((e && e.message) || "");
      erro.textContent = /fetch|network|Failed|Load failed/i.test(msg) || !msg ? "Sem conexão com a loja agora. Tente de novo em instantes." : msg;
      erro.hidden = false; btn.disabled = false; btn.textContent = rotulo; return;
    }
    try {
      localStorage.setItem(CHAVE_CLIENTE, JSON.stringify({ nome: d.nome, whatsapp: d.whatsapp, email: d.email,
        pagamento: d.pagamento, endereco: d.endereco, ultimo_numero: r.demo ? null : String(r.numero) }));
    } catch { /* ignore */ }
    const metodo = d.pagamento === "Boleto" ? "boleto" : "pix";
    // guarda o pedido aguardando pagamento: se fechar a página, dá para voltar e pagar
    salvarPendente({ numero: r.numero, chave: r.chave, total: Number(r.total), metodo, demo: !!r.demo,
      nome: d.nome, whatsapp: d.whatsapp, itens: (r.itens || itensLocais()).map((i, k) => Object.assign({}, i, { codigo: (carrinho[k] || {}).codigo || i.codigo })),
      carrinho: carrinho.slice(), criado: Date.now() });
    carrinho = []; salvarCarrinho();
    if (!DEMO) carregarEstoque();
    passo = "pagar"; renderGaveta();
  }

  /* ---------- pagamento pelo site (Banco Inter) ----------
     Pix: QR Code + copia e cola, cobrança criada na conta Inter Empresas.
     Boleto: emitido na hora pelo Inter (com Pix junto), PDF para baixar.
     O pedido só é confirmado quando o Inter avisa que o dinheiro entrou
     (e o servidor confere direto na API do banco antes de aceitar). */
  const CHAVE_PEND = "nuv-pedido-pendente-v1";
  const salvarPendente = (p) => { try { p ? localStorage.setItem(CHAVE_PEND, JSON.stringify(p)) : localStorage.removeItem(CHAVE_PEND); } catch { /* ignore */ } };
  const lerPendente = () => {
    const p = lerJSON(CHAVE_PEND, null);
    if (!p || !p.numero) return null;
    if (Date.now() - (p.criado || 0) > (p.metodo === "boleto" ? 4 * 864e5 : 3600e3)) { salvarPendente(null); return null; }
    return p;
  };
  let timerPag = null, contaPag = 0;
  function pararConferencia() { if (timerPag) clearInterval(timerPag); timerPag = null; }

  async function chamarPagamento(corpo) {
    const pend = lerPendente();
    if (!pend) throw new Error("Esse pedido expirou. Monte o carrinho de novo, por favor.");
    const { data, error } = await sb.functions.invoke("pagamento", { body: Object.assign({ numero: pend.numero, chave: pend.chave }, corpo) });
    if (error) {
      let msg = "";
      try { msg = (await error.context.json()).erro; } catch { /* sem corpo */ }
      throw new Error(msg || "Não deu para falar com o pagamento agora. Tente de novo.");
    }
    if (data && data.erro) throw new Error(data.erro);
    return data || {};
  }

  function pagamentoAprovado() {
    const pend = lerPendente();
    pararConferencia();
    if (!pend) return;
    ultimoPedido = { nome: pend.nome, whatsapp: pend.whatsapp, numero: pend.numero, total: pend.total, itens: pend.itens, metodo: pend.metodo, demo: pend.demo };
    salvarPendente(null);
    passo = "ok";
    if (dlgC.open) renderGaveta(); else { avisar("Pagamento aprovado! Pedido nº " + pend.numero); renderGaveta(); dlgC.showModal(); }
  }
  function pedidoExpirou() {
    pararConferencia(); salvarPendente(null);
    passo = "itens"; renderGaveta();
    avisar("O tempo para pagar acabou e o pedido foi cancelado. Monte de novo quando quiser.");
  }

  // confere a cada 4 s no banco; a cada 20 s pergunta direto ao Inter (reserva do aviso automático)
  function conferirPagamento() {
    pararConferencia(); contaPag = 0;
    const pend = lerPendente();
    if (!pend || pend.demo) return;
    timerPag = setInterval(async () => {
      const p = lerPendente(); if (!p) { pararConferencia(); return; }
      contaPag++;
      try {
        let st;
        if (contaPag % 5 === 0) st = (await chamarPagamento({ acao: "conferir" })).status;
        else {
          const { data } = await sb.rpc("status_pagamento", { p_numero: p.numero, p_chave: p.chave });
          st = data ? (data.status === "cancelado" ? "expirado" : data.pagamento_status) : null;
        }
        if (st === "aprovado") pagamentoAprovado();
        else if (st === "expirado") pedidoExpirou();
      } catch { /* tenta de novo no próximo ciclo */ }
    }, 4000);
  }

  function copiar(texto, botao) {
    const ok = () => { const t = botao.textContent; botao.textContent = "Copiado!"; setTimeout(() => { botao.textContent = t; }, 1800); };
    if (navigator.clipboard) navigator.clipboard.writeText(texto).then(ok, () => avisar("Selecione e copie o código."));
    else avisar("Selecione e copie o código.");
  }
  const caixaCodigo = (rotulo, codigo) => {
    const bt = h("button", { class: "btn btn-sec", type: "button" }, "Copiar");
    bt.addEventListener("click", () => copiar(codigo, bt));
    return h("div", { class: "codigo-pag" }, h("span", { class: "rot" }, rotulo),
      h("textarea", { readonly: true, rows: 3, "aria-label": rotulo, onfocus: (e) => e.target.select() }, codigo), bt);
  };
  // replaceChildren escreveria "null" na tela: ignora os itens vazios
  const trocar = (el, ...itens) => el.replaceChildren(...itens.filter((x) => x !== null && x !== undefined && x !== false));
  const carregando = (txt) => h("div", { class: "pag-carregando" }, h("span", { class: "giro", "aria-hidden": "true" }), txt);
  const botaoDemo = () => h("button", { class: "btn btn-sec btn-cheio", type: "button", onclick: pagamentoAprovado }, "Simular pagamento aprovado (demonstração)");

  async function telaPix(area, erro) {
    area.replaceChildren(carregando("Gerando o QR Code do Pix…"));
    try {
      const r = DEMO ? { pix: { codigo: "00020126580014BR.GOV.BCB.PIX0136demo-nuvella-pedido-de-demonstracao5204000053039865802BR5925NUVELLA6009FORTALEZA62070503***6304ABCD", qr_base64: null } }
                     : await chamarPagamento({ acao: "pagar", metodo: "pix" });
      if (r.status === "aprovado") return pagamentoAprovado();
      if (!r.pix || !r.pix.codigo) throw new Error("O Pix não foi gerado. Tente de novo.");
      const b64 = /^[A-Za-z0-9+/=]+$/.test(r.pix.qr_base64 || "") ? r.pix.qr_base64 : null;
      trocar(area,
        h("div", { class: "pix-qr" }, b64 ? h("img", { src: "data:image/png;base64," + b64, alt: "QR Code do Pix", width: 220, height: 220 })
                                          : h("div", { class: "qr-demo", "aria-label": "QR Code de demonstração" }, icone("pix"))),
        h("ol", { class: "pix-passos" },
          h("li", null, "Abra o app do seu banco e escolha Pix."),
          h("li", null, "Leia o QR Code ou cole o código abaixo."),
          h("li", null, "Pronto: a confirmação aparece aqui sozinha.")),
        caixaCodigo("Pix copia e cola", r.pix.codigo),
        h("p", { class: "pag-nota" }, "O código vale por 1 hora."),
        DEMO ? botaoDemo() : null);
      conferirPagamento();
    } catch (e) { erro.textContent = e.message; erro.hidden = false; area.replaceChildren(); }
  }

  function telaBoleto(area, erro) {
    const cpf = h("input", { type: "text", inputmode: "numeric", autocomplete: "off", maxlength: 14, placeholder: "000.000.000-00", id: "f-cpf" });
    cpf.addEventListener("input", (e) => {
      const d = e.target.value.replace(/\D/g, "").slice(0, 11);
      e.target.value = d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
    });
    const bt = h("button", { class: "btn btn-pri btn-cheio", type: "button" }, "Gerar boleto");
    bt.addEventListener("click", async () => {
      erro.hidden = true;
      if (!cpfValido(cpf.value)) { erro.textContent = "CPF inválido. Confira os números."; erro.hidden = false; cpf.focus(); return; }
      bt.disabled = true; bt.textContent = "Gerando o boleto…";
      try {
        const r = DEMO ? { boleto: { pronto: true, linha: "07790.00116 12345.678901 23456.789012 1 99990000002000", pix: "00020126580014BR.GOV.BCB.PIX0136demo-nuvella-boleto5204000053039865802BR5925NUVELLA6009FORTALEZA62070503***6304ABCD" } }
                       : await chamarPagamento({ acao: "pagar", metodo: "boleto", cpf: cpf.value });
        if (r.status === "aprovado") return pagamentoAprovado();
        if (!r.boleto) throw new Error("O boleto não foi gerado. Tente de novo.");
        const btPdf = h("button", { class: "btn btn-pri btn-cheio", type: "button" }, "Baixar o boleto (PDF)");
        btPdf.addEventListener("click", () => baixarPdf(btPdf, erro));
        trocar(area,
          h("div", { class: "boleto-ok" }, icone("check"), h("p", null, h("b", null, r.boleto.pronto ? "Boleto gerado." : "Boleto pedido ao banco."),
            r.boleto.pronto ? " Pague pelo código de barras ou pelo Pix do próprio boleto." : " A linha digitável aparece em alguns segundos: toque em “Gerar boleto” de novo se não aparecer.")),
          DEMO ? null : btPdf,
          r.boleto.linha ? caixaCodigo("Linha digitável", r.boleto.linha) : null,
          r.boleto.pix ? caixaCodigo("Pix do boleto (copia e cola)", r.boleto.pix) : null,
          h("p", { class: "pag-nota" }, "Vence em 3 dias. Pagando pelo Pix do boleto, a confirmação sai na hora; pelo código de barras, até 2 dias úteis. Você pode fechar esta janela: acompanhe em \u201cAcompanhar pedido\u201d."),
          DEMO ? botaoDemo() : null);
        if (!r.boleto.pronto) { bt.disabled = false; bt.textContent = "Gerar boleto"; area.append(campo("CPF", cpf), bt); }
        conferirPagamento();
      } catch (e) { erro.textContent = e.message; erro.hidden = false; bt.disabled = false; bt.textContent = "Gerar boleto"; }
    });
    trocar(area,
      h("p", { class: "pag-nota" }, "O banco exige o CPF de quem paga para emitir o boleto. Ele vai direto para o Banco Inter e não fica no site."),
      campo("CPF", cpf), bt);
  }
  // PDF do boleto: o servidor busca no Inter e devolve em base64
  async function baixarPdf(bt, erro) {
    erro.hidden = true; bt.disabled = true; const t = bt.textContent; bt.textContent = "Baixando…";
    try {
      const r = await chamarPagamento({ acao: "pdf" });
      if (!/^[A-Za-z0-9+/=\s]+$/.test(r.pdf || "")) throw new Error("O boleto ainda está sendo emitido. Tente de novo em instantes.");
      const bin = atob(r.pdf.replace(/\s/g, "")); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const a = h("a", { href: url, download: String(r.nome || "boleto-nuvella.pdf").replace(/[^\w.-]/g, "") });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { erro.textContent = e.message; erro.hidden = false; }
    bt.disabled = false; bt.textContent = t;
  }
  function cpfValido(v) {
    const c = String(v).replace(/\D/g, "");
    if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
    const dig = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
    return dig(9) === Number(c[9]) && dig(10) === Number(c[10]);
  }

  function renderPagar(g) {
    const pend = lerPendente();
    if (!pend) { passo = "itens"; return renderGaveta(); }
    pararConferencia();
    const erro = h("p", { class: "erro-msg", role: "alert", hidden: true });
    const area = h("div", { class: "pag-area" });
    const METODOS = [["pix", "Pix"], ["boleto", "Boleto"]];
    if (pend.metodo !== "boleto") pend.metodo = "pix";
    const abas = h("div", { class: "pag-abas", role: "tablist", "aria-label": "Forma de pagamento" }, METODOS.map(([id, nome]) => h("button", {
      type: "button", role: "tab", "aria-selected": String(pend.metodo === id),
      onclick: () => { const p = lerPendente(); if (!p) return; p.metodo = id; salvarPendente(p); renderGaveta(); }
    }, nome)));
    g.append(cabecaGaveta("Pagamento"),
      h("div", { class: "corpo" }, barraPassos(3),
        h("div", { class: "pag-topo" }, h("span", null, "Pedido nº " + pend.numero), h("b", null, brl(pend.total))),
        abas, erro, area,
        h("p", { class: "pag-seguro" }, icone("cadeado"), "Pagamento direto na conta Nuvella no Banco Inter, com confirmação automática.")),
      h("footer", null,
        h("button", { class: "btn btn-link", type: "button", onclick: () => {
          if (!confirm("Desistir deste pedido? Os produtos voltam para o carrinho.")) return;
          pararConferencia(); carrinho = (lerPendente() || {}).carrinho || []; salvarCarrinho(); salvarPendente(null); passo = "itens"; renderGaveta();
        } }, "Desistir e voltar ao carrinho")));
    if (pend.metodo === "pix") telaPix(area, erro);
    else telaBoleto(area, erro);
  }

  /* atualiza só o estoque depois de uma venda */
  async function carregarEstoque() {
    try {
      const { data } = await sb.from("produtos").select("codigo,estoque").eq("ativo", true);
      if (data) { for (const x of data) { const p = produtos.find((y) => y.codigo === x.codigo); if (p) { p.estoque_real = Math.max(0, Number(x.estoque) || 0); p.estoque = Math.min(LIMITE_PRODUTO, p.estoque_real); } } renderTudo(); }
    } catch { /* fica como está */ }
  }

  function renderOk(g) {
    pararConferencia();
    const u = ultimoPedido;
    if (!u) { passo = "itens"; return renderGaveta(); }
    const link = h("a", { class: "btn btn-pri btn-cheio", href: zapLink(mensagemZap(u.nome, u.numero)), target: "_blank", rel: "noopener" }, icone("zap"), "Avisar no WhatsApp");
    const corpo = h("div", { class: "corpo" }, barraPassos(4),
      h("div", { class: "sucesso" },
        h("span", { class: "bola" }, icone("check")),
        h("p", null, u.demo ? "Pagamento de demonstração" : "Pagamento aprovado"), h("p", { class: "num" }, "nº " + u.numero),
        h("p", null, "Seu pedido está confirmado e já entrou na fila de produção."),
        h("div", { class: "resumo-env" },
          (u.itens || []).map((i) => h("div", { class: "l", style: { display: "flex", justifyContent: "space-between", gap: "8px" } },
            h("span", null, i.qtd + "× " + i.produto), h("span", null, brl(i.subtotal)))),
          h("div", { style: { display: "flex", justifyContent: "space-between", fontWeight: 700, marginTop: "6px" } }, h("span", null, "Total pago"), h("span", null, brl(u.total))))),
        caixaAvisos(u.numero, u.whatsapp),
        h("p", { style: { fontSize: ".88rem", color: "var(--tinta-2)" } }, "Acompanhe em “Acompanhar pedido” com o nº " + u.numero + " e o seu WhatsApp."));
    g.append(cabecaGaveta("Pedido confirmado"), corpo,
      h("footer", null, link,
        h("a", { class: "btn btn-sec btn-cheio", href: "#acompanhar", onclick: () => {
          passo = "itens"; dlgC.close(); $("#acNumero").value = String(u.numero); $("#acZap").value = u.whatsapp;
          if (!u.demo) setTimeout(() => $("#formAcomp").requestSubmit(), 300);
        } }, "Acompanhar meu pedido"),
        h("button", { class: "btn btn-link", type: "button", onclick: () => { passo = "itens"; dlgC.close(); } }, "Continuar comprando")));
  }

  /* ---------- ligações da página ---------- */
  function ligarPagina() {
    const oi = zapLink("Olá! Vim pelo site da Nuvella e quero tirar uma dúvida.");
    // 27/12: o único botão de WhatsApp é o flutuante
    const flut = $("#zapFlutua"); if (flut) flut.href = oi;
    // ficha do topo: abre direto a touca da foto
    const ficha = $("#fichaTouca");
    if (ficha) ficha.addEventListener("click", (e) => {
      const cod = ficha.dataset.produto;
      if (!produtos.some((p) => p.codigo === cod)) return; // sem o produto, segue para a loja
      e.preventDefault(); abrirProduto(cod);
    });
    const insta = "https://www.instagram.com/" + String(CFG.INSTAGRAM || "nuvellatoucas").replace(/[^\w.]/g, "") + "/";
    $("#canalInsta").href = insta; $("#rodInsta").href = insta;
    $("#txtInsta").textContent = "@" + String(CFG.INSTAGRAM || "nuvellatoucas").replace(/[^\w.]/g, "");
    const n = ZAP.replace(/^55/, "");
    $("#txtZap").textContent = n.length >= 10 ? "(" + n.slice(0, 2) + ") " + n.slice(2, n.length - 4) + "-" + n.slice(-4) : n;
    if (CFG.ENDERECO) $("#txtEndereco").textContent = CFG.ENDERECO;
    if (CFG.HORARIO) $("#txtHorario").textContent = CFG.HORARIO;
    $("#ano").textContent = String(new Date().getFullYear());

    const menu = $("#menu"), bm = $("#btnMenu");
    bm.addEventListener("click", () => { const ab = menu.classList.toggle("aberto"); bm.setAttribute("aria-expanded", String(ab)); });
    menu.addEventListener("click", (e) => { if (e.target.closest("a")) { menu.classList.remove("aberto"); bm.setAttribute("aria-expanded", "false"); } });

    atualizarBolha();
  }

  ligarPagina();
  ligarOpiniao();
  ligarAcomp();
  rota();
  carregar();
})();
