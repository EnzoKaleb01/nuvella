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
    seta: ["M5 12h14", "m12 5 7 7-7 7"],
    zap: ["M7.9 20A9 9 0 1 0 4 16.1L2 22z"],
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
    for (const d of ICONES[nome]) { const p = document.createElementNS(SVG, "path"); p.setAttribute("d", d); s.append(p); }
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
    "pêssego": "#E6A88A", "prata": "#B9BCC2", "marinho": "#1F2F6B", "azul céu": "#A9C8E6", "esmeralda": "#0F5E46", "champanhe": "#D9C394"
  };
  const corHex = (n) => COR_HEX[String(n || "").toLowerCase()] || "#E9D6C7";

  const CATEGORIAS = [
    { id: "simples", nome: "Toucas de cetim simples", curto: "Simples", foto: "img/touca-simples.webp", texto: "Uma cor, 26 opções" },
    { id: "premium", nome: "Toucas premium", curto: "Premium", foto: "img/premium-5.webp", texto: "Combinações prontas" },
    { id: "faixa", nome: "Toucas com faixa", curto: "Com faixa", foto: "img/pessoa-marrom.webp", capa: true, texto: "Você escolhe as duas cores" },
    { id: "duplas", nome: "Toucas duplas", curto: "Duplas", foto: "img/cena-duo.webp", capa: true, texto: "Dupla face" },
    { id: "acessorios", nome: "Acessórios", curto: "Acessórios", foto: "img/xuxinha.webp", texto: "Xuxinhas de cetim" },
    { id: "kits", nome: "Kits e combos", curto: "Kits", foto: "img/galeria-1.webp", texto: "Para presentear" }
  ];
  const nomeCat = (id) => (CATEGORIAS.find((c) => c.id === id) || {}).nome || "";

  /* ---------- estado ---------- */
  let produtos = [];
  let maisVendidos = [];
  const filtro = { cat: "todos", busca: "", ordem: "destaque" };
  let carrinho = lerJSON(CHAVE_CARRINHO, []);
  function lerJSON(chave, padrao) {
    try { const v = JSON.parse(localStorage.getItem(chave)); return v ?? padrao; } catch { return padrao; }
  }
  function salvarCarrinho() {
    try { localStorage.setItem(CHAVE_CARRINHO, JSON.stringify(carrinho)); } catch { /* modo anônimo */ }
    atualizarBolha();
  }

  /* ---------- carregamento ---------- */
  const COLUNAS = "id,codigo,nome,preco,preco_atacado,atacado_min,ativo,descricao,categoria,estoque,foto_url,cores,modelos,duas_cores,destaque,ordem";

  function normalizar(p) {
    const foto = String(p.foto_url || "");
    return {
      codigo: String(p.codigo), nome: String(p.nome || ""), descricao: String(p.descricao || ""),
      categoria: p.categoria || "simples", preco: Number(p.preco) || 0,
      preco_atacado: p.preco_atacado === null || p.preco_atacado === undefined ? null : Number(p.preco_atacado),
      atacado_min: Number(p.atacado_min) || 10, estoque: Math.max(0, Number(p.estoque) || 0),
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

  function card(p, look) {
    const esgotado = p.estoque <= 0;
    const tag = esgotado ? h("span", { class: "tag alerta" }, "Esgotado")
      : p.estoque <= 3 ? h("span", { class: "tag alerta" }, "Últimas " + p.estoque)
      : p.destaque ? h("span", { class: "tag" }, "Destaque") : null;
    const amostras = p.cores.slice(0, 5).map((c) => h("i", { style: { background: corHex(c) }, title: c }));
    const abrirP = () => abrirProduto(p.codigo, look);
    return h("article", { class: "card" + (esgotado ? " esgotado" : "") },
      h("button", { class: "foto", type: "button", onclick: abrirP, "aria-label": "Ver " + p.nome },
        h("img", { src: look ? look.foto : p.foto_url, alt: p.nome + (look ? " " + look.legenda : ""), loading: "lazy", decoding: "async", width: 400, height: 500 }), tag),
      h("div", { class: "info" },
        h("span", { class: "cat" }, nomeCat(p.categoria)),
        h("h3", null, h("button", { type: "button", onclick: abrirP }, p.nome)),
        look ? h("span", { class: "legenda" }, look.legenda) : null,
        h("div", { class: "linha-preco" },
          h("span", { class: "preco" }, brl(p.preco)),
          p.cores.length ? h("span", { class: "pontos", "aria-label": p.cores.length + " cores" }, amostras,
            p.cores.length > 5 ? h("small", null, "+" + (p.cores.length - 5)) : null) : null),
        h("div", { class: "acoes" },
          h("button", { class: "btn btn-pri", type: "button", onclick: abrirP, disabled: esgotado || null },
            esgotado ? "Esgotado" : "Adicionar ao carrinho")))
    );
  }

  /* vitrine da página inicial: abas + trilho que desliza.
     Cada arte abre o produto já com as cores da foto escolhidas. */
  const ABAS = [["mais", "Mais vendidos"], ["dia", "Dia a dia"], ["premium", "Premium"], ["xux", "Xuxinhas"], ["monte", "Monte a sua"]];
  const V = "img/vitrine/";
  const look = (codigo, n, legenda, cor, cor2) => ({ codigo, foto: V + n + ".webp", legenda, cor, cor2 });
  const LOOKS = {
    mais: [
      look("dupla", "faixa-1", "Marrom e nude", "Marrom", "Nude"),
      look("dupla", "faixa-2", "Lilás ou rosa", "Lilás", "Pink"),
      look("dupla", "faixa-3", "Roxo ou lilás", "Roxo", "Pink"),
      look("dupla", "faixa-4", "Roxo ou rosa", "Roxo", "Pink"),
      look("dupla", "faixa-5", "Petróleo ou preto", "Petróleo", "Petróleo"),
      look("dupla", "faixa-6", "Preto e turquesa", "Preto", "Turquesa")
    ],
    dia: [
      look("simples", "simples-1", "Pink ou pérola", "Pink"),
      look("simples", "simples-2", "Chocolate ou caramelo", "Chocolate"),
      look("simples", "simples-3", "Turquesa ou pêssego", "Turquesa"),
      look("simples", "simples-4", "Preto ou prata", "Preto"),
      look("simples", "simples-5", "Marinho ou azul céu", "Marinho"),
      look("simples", "simples-6", "Esmeralda ou champanhe", "Esmeralda"),
      look("simples", "simples-7", "Lilás ou rosa", "Lilás"),
      look("simples", "simples-8", "Vinho ou nude", "Vinho")
    ],
    premium: [
      look("kit-touca-xuxinha", "combo-1", "Rosa", "Rosa bebê"),
      look("kit-touca-xuxinha", "combo-2", "Vinho e nude", "Vinho"),
      look("kit-touca-xuxinha", "combo-3", "Lilás e roxo", "Lilás"),
      look("kit-touca-xuxinha", "combo-4", "Preto e prata", "Preto"),
      look("kit-touca-xuxinha", "combo-5", "Petróleo e prata", "Petróleo"),
      look("kit-touca-xuxinha", "combo-6", "Esmeralda e champanhe", "Esmeralda")
    ],
    xux: [
      look("xuxinha", "xuxinha-1", "Caramelo, preto ou chocolate", "Caramelo"),
      look("xuxinha", "xuxinha-2", "Rosa, vinho ou nude", "Rosa bebê"),
      look("xuxinha", "xuxinha-3", "Lilás, pink ou pêssego", "Lilás"),
      look("xuxinha", "xuxinha-4", "Esmeralda, champanhe ou pérola", "Esmeralda"),
      look("xuxinha", "xuxinha-5", "Azul céu, marinho ou prata", "Azul céu")
    ]
  };
  let abaAtual = "mais";
  function cardsDaAba() {
    const cards = LOOKS[abaAtual].map((l) => [produtos.find((p) => p.codigo === l.codigo), l]).filter(([p]) => p).map(([p, l]) => card(p, l));
    // se o produto saiu do catálogo, mostra o que houver da categoria
    if (cards.length) return cards;
    const cat = { mais: "faixa", dia: "simples", premium: "kits", xux: "acessorios" }[abaAtual];
    return produtos.filter((p) => p.categoria === cat).map((p) => card(p));
  }
  function renderMais() {
    const abas = $("#abasVitrine"); abas.replaceChildren();
    for (const [id, nome] of ABAS) abas.append(h("button", { type: "button", role: "tab", "aria-selected": String(id === abaAtual), "aria-controls": "gradeMais",
      onclick: () => { abaAtual = id; renderMais(); abas.querySelector("[aria-selected=true]").focus({ preventScroll: true }); } }, nome));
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

  const CAPAS = { simples: "simples-1", faixa: "faixa-1", premium: "faixa-3", acessorios: "xuxinha-2", kits: "combo-1", duplas: "simples-8" };
  function renderCats() {
    const g = $("#gradeCats"); g.replaceChildren();
    const rod = $("#linksCats"); rod.replaceChildren();
    const seta = () => h("span", { class: "ir", "aria-hidden": "true" }, icone("seta"));
    for (const c of CATEGORIAS) {
      const qtd = produtos.filter((p) => p.categoria === c.id).length;
      if (!qtd) continue;   // categoria sem produto não aparece (ex.: toucas duplas)
      g.append(h("button", { class: "colecao", type: "button", onclick: () => escolherCat(c.id, true) },
        h("span", { class: "capa" }, h("img", { src: V + (CAPAS[c.id] || "simples-1") + ".webp", alt: "", loading: "lazy", width: 1000, height: 1250 })),
        h("span", { class: "info" }, h("span", null, h("b", null, c.nome), h("small", null, c.texto + " · " + qtd + (qtd === 1 ? " produto" : " produtos"))), seta())));
      rod.append(h("li", null, h("a", { href: "#loja", onclick: () => { filtro.cat = c.id; } }, c.nome)));
    }
    // último card leva para o "Monte a sua"
    g.append(h("a", { class: "colecao monte-card", href: "#monte" },
      h("span", { class: "capa" }, desenhoPeca("faixa", corHex("Roxo"), corHex("Pink")), h("em", null, "Do seu jeito")),
      h("span", { class: "info" }, h("span", null, h("b", null, "Monte a sua"), h("small", null, "Escolha as cores da touca, da faixa ou da xuxinha")), seta())));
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
          sv("rect", { x: 0, y: 0, width: 400, height: 400, fill: c2 }), vincos,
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
      sv("rect", { x: 0, y: 0, width: 400, height: 400, fill: c1 }), dobrasCopa,
      sv("circle", { cx: 200, cy: 200, r: rc, fill: "url(#" + id + "copaLuz)" }),
      sv("ellipse", { cx: 176, cy: 170, rx: 34, ry: 18, fill: "#fff", opacity: ".38", filter: "url(#" + id + "luz)", transform: "rotate(-30 176 170)" }),
      sv("circle", { cx: 200, cy: 200, r: rc, fill: "none", stroke: "#000", "stroke-opacity": ".28", "stroke-width": 6, filter: "url(#" + id + "macio)" })));
    void anel;
    return s;
  }

  const TIPOS_MONTE = [
    { id: "simples", codigo: "simples", nome: "Touca simples", partes: [["cor", "Cor da touca"]] },
    { id: "faixa", codigo: "dupla", nome: "Touca com faixa", partes: [["cor", "Cor da touca"], ["cor2", "Cor da faixa"]] },
    { id: "xuxinha", codigo: "xuxinha", nome: "Xuxinha", partes: [["cor", "Cor da xuxinha"]] }
  ];
  const monte = { tipo: "faixa", cor: "Roxo", cor2: "Pink", modelo: null, qtd: 1 };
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

    const resumo = () => tipo.nome + (tipo.id === "faixa" ? ", touca " + monte.cor + " com faixa " + monte.cor2 : ", cor " + monte.cor);
    palco.replaceChildren(desenhoPeca(tipo.id, corHex(monte.cor), corHex(monte.cor2)));
    palco.setAttribute("aria-label", "Desenho da " + resumo());
    $("#monteLegenda").textContent = resumo();

    const unit = p.preco_atacado !== null && monte.qtd >= p.atacado_min ? Math.min(p.preco_atacado, p.preco) : p.preco;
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
          h("output", { "aria-live": "polite" }, String(monte.qtd)),
          h("button", { type: "button", "aria-label": "Aumentar", onclick: () => { if (monte.qtd < livre()) { monte.qtd++; renderMonte(); } else avisar("Só temos " + livre() + " disponíveis."); } }, "+")),
        h("p", { class: "preco" }, brl(unit * monte.qtd))),
      h("div", { class: "acoes" },
        h("button", { class: "btn btn-pri btn-cheio", type: "button", disabled: livre() <= 0 ? true : null, onclick: () => {
          if (livre() <= 0) return;
          adicionar(p, { cor: monte.cor, cor2: p.duas_cores ? monte.cor2 : null, modelo: monte.modelo, qtd: monte.qtd });
          avisar(monte.qtd + "× " + p.nome + " no carrinho"); renderMonte();
        } }, icone("sacola"), livre() <= 0 ? "Indisponível" : "Adicionar ao carrinho"),
        h("a", { class: "btn btn-zap btn-cheio", target: "_blank", rel: "noopener",
          href: zapLink("Olá! Montei no site: " + resumo() + (monte.modelo ? ", modelo " + monte.modelo : "") + ", " + monte.qtd + " un. Valor: " + brl(unit * monte.qtd) + ".") },
          icone("zap"), "Pedir pelo WhatsApp"))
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
    $("#paginaInicio").hidden = naLoja;
    $("#paginaLoja").hidden = !naLoja;
    corDoTopo();
    document.querySelectorAll(".menu a").forEach((a) => a.toggleAttribute("aria-current", naLoja && a.getAttribute("href") === "#loja"));
    if (naLoja) { renderChips(); renderLoja(); window.scrollTo(0, 0); }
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
    const termo = semAcento(filtro.busca.trim());
    let lista = produtos.filter((p) => (filtro.cat === "todos" || p.categoria === filtro.cat) &&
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
        h("div", { style: { marginTop: "16px" } }, h("button", { class: "btn btn-sec", type: "button", onclick: () => { filtro.busca = ""; $("#busca").value = ""; escolherCat("todos", false); } }, "Limpar filtros"))));
      return;
    }
    lista.forEach((p) => g.append(card(p)));
  }

  function renderTudo() {
    const min = Math.min(...produtos.filter((p) => p.categoria !== "acessorios").map((p) => p.preco));
    if (isFinite(min)) $("#precoMinimo").textContent = brl(min);
    renderMais(); renderCats(); renderMonte(); renderChips(); renderLoja();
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
      g.append(h("figure", { class: "depo" },
        h("div", { class: "estrelas", role: "img", "aria-label": nota + " de 5 estrelas" }, Array.from({ length: nota }, estrela)),
        h("blockquote", null, "“" + String(d.comentario || "").trim().slice(0, 300) + "”"),
        h("footer", null, h("b", null, String(d.nome || "Cliente")), [d.cidade, d.produto].filter(Boolean).map((x) => " · " + x).join(""))));
    }
  }

  function ligarOpiniao() {
    let nota = 0;
    const caixa = $("#notas");
    const botoes = [1, 2, 3, 4, 5].map((n) => h("button", { type: "button", role: "radio", "aria-checked": "false", "aria-label": n + (n === 1 ? " estrela" : " estrelas"),
      onclick: () => { nota = n; botoes.forEach((b, i) => { b.classList.toggle("on", i < n); b.setAttribute("aria-checked", String(i === n - 1)); }); } }, estrela()));
    caixa.append(...botoes);
    const sel = $("#opProduto");
    const preencher = () => { sel.replaceChildren(h("option", { value: "" }, "Escolha"), ...produtos.map((p) => h("option", { value: p.nome }, p.nome))); };
    preencher(); document.addEventListener("produtos-prontos", preencher);
    $("#formOpiniao").addEventListener("submit", async (e) => {
      e.preventDefault();
      const erro = $("#opErro"), ok = $("#opOk"), btn = e.target.querySelector("button[type=submit]");
      erro.hidden = true; ok.hidden = true;
      const d = { nome: $("#opNome").value.trim(), cidade: $("#opCidade").value.trim(), produto: sel.value, comentario: $("#opTexto").value.trim(), nota, site: $("#opSite").value };
      const falha = !nota ? "Toque nas estrelas para dar sua nota." : d.nome.length < 2 ? "Escreva seu nome." : d.comentario.length < 10 ? "Conte um pouco mais (pelo menos 10 letras)." : /https?:\/\/|www\./i.test(d.comentario) ? "Não use links na opinião." : null;
      if (falha) { erro.textContent = falha; erro.hidden = false; return; }
      btn.disabled = true;
      try {
        if (DEMO) { opinioesLocais.unshift({ nome: d.nome.split(" ")[0], cidade: d.cidade, produto: d.produto, nota, comentario: d.comentario }); }
        else { const { error } = await sb.rpc("enviar_avaliacao", { dados: d }); if (error) throw error; }
        ok.textContent = "Obrigada! Sua opinião já aparece no site."; ok.hidden = false;
        e.target.reset(); nota = 0; botoes.forEach((b) => { b.classList.remove("on"); b.setAttribute("aria-checked", "false"); });
        lerDepoimentos();
      } catch (er) { erro.textContent = (er && er.message) || "Não deu para enviar agora. Tente de novo."; erro.hidden = false; }
      finally { btn.disabled = false; }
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
  function mostrarAcomp(p) {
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
            criado_em: new Date(agora - 864e5 * 2).toISOString(), producao_em: new Date(agora - 864e5).toISOString(),
            itens: [{ qtd: 2, produto: "Touca Simples (exemplo)", cor: "Vinho" }, { qtd: 1, produto: "Premium Rosa & Lilás (exemplo)" }] });
        } else {
          const { data, error } = await sb.rpc("acompanhar_pedido", { p_numero: Number(n), p_whatsapp: z });
          if (error) throw error;
          mostrarAcomp(data);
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
    const sel = { cor: p.cores[0] || null, cor2: p.duas_cores ? (p.cores[1] || p.cores[0] || null) : null, modelo: p.modelos[0] || null, qtd: 1 };
    if (look && p.cores.includes(look.cor)) sel.cor = look.cor;
    if (look && p.duas_cores && p.cores.includes(look.cor2)) sel.cor2 = look.cor2;
    // aberto pela vitrine: mostra a mesma arte do card; pela página de produtos: a foto da touca
    const fotos = [look ? look.foto : p.foto_url];
    const fotoGrande = h("img", { class: "principal" + (look ? " arte" : ""), src: fotos[0], alt: p.nome });
    const livre = () => Math.max(0, p.estoque - noCarrinho(p.codigo));

    const m = $("#modalProduto"); m.replaceChildren();
    const out = h("output", { "aria-live": "polite" }, "1");
    const txtEstoque = h("p", { class: "estoque" });
    const dica = h("p", { class: "dica" });
    const precoEl = h("p", { class: "preco" });
    const btnAdd = h("button", { class: "btn btn-pri btn-cheio", type: "button" });
    const linkZap = h("a", { class: "btn btn-zap btn-cheio", target: "_blank", rel: "noopener" }, icone("zap"), "Comprar pelo WhatsApp");

    function unit() {
      const at = p.preco_atacado !== null && sel.qtd >= p.atacado_min ? Math.min(p.preco_atacado, p.preco) : p.preco;
      return at;
    }
    function atualizar() {
      const lv = livre();
      if (sel.qtd > lv) sel.qtd = Math.max(1, lv);
      out.textContent = String(sel.qtd);
      precoEl.textContent = brl(unit());
      txtEstoque.textContent = lv <= 0 ? (p.estoque <= 0 ? "Esgotado no momento." : "Você já colocou todo o estoque no carrinho.")
        : lv + (lv === 1 ? " disponível" : " disponíveis") + (noCarrinho(p.codigo) ? " (além das " + noCarrinho(p.codigo) + " no carrinho)" : "");
      txtEstoque.className = "estoque" + (lv <= 3 ? " pouco" : "");
      const temAtacado = p.preco_atacado !== null && p.preco_atacado < p.preco;
      dica.hidden = !temAtacado;
      if (temAtacado) dica.textContent = sel.qtd >= p.atacado_min
        ? "Preço de atacado aplicado: " + brl(p.preco_atacado) + " a peça."
        : "Atacado: a partir de " + p.atacado_min + " peças sai " + brl(p.preco_atacado) + " cada.";
      btnAdd.replaceChildren(icone("sacola"), lv <= 0 ? "Indisponível" : "Adicionar ao carrinho · " + brl(unit() * sel.qtd));
      btnAdd.disabled = lv <= 0;
      const partes = [p.nome, sel.cor && "cor " + sel.cor + (sel.cor2 ? " com faixa " + sel.cor2 : ""), sel.modelo && "modelo " + sel.modelo, sel.qtd + " un."].filter(Boolean);
      linkZap.href = zapLink("Olá! Quero comprar: " + partes.join(", ") + ". Valor: " + brl(unit() * sel.qtd) + ".");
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
        h("p", { class: "desc" }, p.descricao),
        p.cores.length ? grupoCores(p.duas_cores ? "Cor da touca" : "Cor", "cor") : null,
        p.duas_cores && p.cores.length ? grupoCores("Cor da faixa", "cor2") : null,
        blocoModelo,
        h("div", null, h("p", { class: "opcao-tit" }, "Quantidade"),
          h("div", { style: { display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap", marginTop: "8px" } },
            h("div", { class: "qtd" },
              h("button", { type: "button", "aria-label": "Diminuir", onclick: () => { sel.qtd = Math.max(1, sel.qtd - 1); atualizar(); } }, "−"),
              out,
              h("button", { type: "button", "aria-label": "Aumentar", onclick: () => { if (sel.qtd < livre()) { sel.qtd++; atualizar(); } else avisar("Só temos " + livre() + " disponíveis."); } }, "+")),
            txtEstoque)),
        dica,
        h("div", { class: "acoes" }, btnAdd, linkZap))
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
    const qtdProduto = noCarrinho(p.codigo);
    return p.preco_atacado !== null && qtdProduto >= p.atacado_min ? Math.min(p.preco_atacado, p.preco) : p.preco;
  }
  const totalCarrinho = () => carrinho.reduce((s, i) => s + precoItem(i) * i.qtd, 0);
  const descreverOpcoes = (i) => [i.cor && (i.cor2 ? i.cor + " com faixa " + i.cor2 : i.cor), i.modelo].filter(Boolean).join(" · ");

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
  const TIPO_DESENHO = { simples: "simples", dupla: "faixa", xuxinha: "xuxinha" };
  function miniatura(p, i) {
    const tipo = TIPO_DESENHO[p.codigo];
    if (tipo && i.cor) return h("span", { class: "mini-desenho", role: "img", "aria-label": p.nome + " " + descreverOpcoes(i) }, desenhoPeca(tipo, corHex(i.cor), corHex(i.cor2 || i.cor)));
    return h("img", { src: p.foto_url, alt: "", loading: "lazy" });
  }
  function renderGaveta() {
    const g = $("#gaveta"); g.replaceChildren();
    if (passo === "dados") return renderDados(g);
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
        if (outros + nova > p.estoque) { avisar("Só temos " + p.estoque + " de " + p.nome + "."); return; }
        i.qtd = nova; salvarCarrinho(); renderGaveta();
      };
      corpo.append(h("div", { class: "item" },
        miniatura(p, i),
        h("div", null, h("b", null, p.nome), h("small", null, descreverOpcoes(i) || "Modelo único"),
          h("small", null, brl(precoItem(i)) + " cada"),
          h("div", { class: "qtd", style: { marginTop: "8px" } },
            h("button", { type: "button", "aria-label": "Diminuir " + p.nome, onclick: () => mudar(-1) }, "−"),
            h("output", null, String(i.qtd)),
            h("button", { type: "button", "aria-label": "Aumentar " + p.nome, onclick: () => mudar(1) }, "+"))),
        h("div", { class: "dir" }, h("b", null, brl(precoItem(i) * i.qtd)),
          h("button", { class: "tirar", type: "button", onclick: () => { carrinho = carrinho.filter((x) => x !== i); salvarCarrinho(); renderGaveta(); } }, "Remover"))));
    }
    const n = carrinho.reduce((s, i) => s + i.qtd, 0);
    g.append(h("footer", null,
      h("div", { class: "totais" },
        h("div", { class: "l" }, h("span", null, "Subtotal (" + n + (n === 1 ? " peça)" : " peças)")), h("span", null, brl(totalCarrinho()))),
        h("div", { class: "l" }, h("span", null, "Total"), h("span", { class: "total" }, brl(totalCarrinho()))),
        h("small", null, "Entrega só em Fortaleza. A taxa de entrega é combinada pelo WhatsApp.")),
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
      h("p", { class: "grupo-tit" }, "Endereço de entrega em Fortaleza"),
      h("div", { class: "duplo" },
        campo("CEP", inp("cep", { inputmode: "numeric", autocomplete: "postal-code", maxlength: 9, placeholder: "60000-000", required: true })),
        campo("Número", inp("numero", { type: "text", maxlength: 12, autocomplete: "address-line2", required: true }))),
      campo("Rua", inp("logradouro", { type: "text", maxlength: 120, autocomplete: "address-line1", required: true })),
      campo("Complemento", inp("complemento", { type: "text", maxlength: 80 }), true),
      campo("Bairro", inp("bairro", { type: "text", maxlength: 80, required: true })),
      h("div", { class: "triplo", style: { gridTemplateColumns: "1fr 90px" } },
        campo("Cidade", h("input", { type: "text", name: "cidade", value: "Fortaleza", readonly: true, tabindex: "-1" })),
        campo("UF", h("input", { type: "text", name: "uf", value: "CE", readonly: true, tabindex: "-1" }))));

    const form = h("form", { novalidate: true, id: "formPedido" },
      h("div", { class: "campos" },
        h("p", { class: "grupo-tit" }, "Seus dados"),
        campo("Nome completo", inp("nome", { type: "text", required: true, minlength: 2, maxlength: 80, autocomplete: "name" })),
        campo("WhatsApp", inp("whatsapp", { type: "tel", required: true, inputmode: "tel", autocomplete: "tel-national", placeholder: "(85) 99999-9999", maxlength: 16 })),
        campo("E-mail", inp("email", { type: "email", maxlength: 120, autocomplete: "email", required: true })),
        h("p", { class: "nota-entrega" }, icone("caminhao"), h("span", null, h("b", null, "Entregamos só em Fortaleza."), " A taxa de entrega é combinada pelo WhatsApp.")),
        h("input", { type: "hidden", name: "entrega_tipo", value: "entrega_local" }),
        blocoEnd,
        h("p", { class: "grupo-tit" }, "Forma de pagamento"),
        h("div", { class: "escolhas" },
          escolha("pagamento", "Pix", "Pix", "QR Code na hora, aprovação em segundos", (salvo.pagamento || "Pix") === "Pix"),
          escolha("pagamento", "Cartão", "Cartão de crédito ou débito", "Ambiente seguro do Mercado Pago", salvo.pagamento === "Cartão"),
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
        bairro: v("bairro"), cidade: "Fortaleza", uf: "CE"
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
    if (!/^6/.test(e.cep.replace(/\D/g, ""))) return ["cep", "Esse CEP não é de Fortaleza. No momento entregamos só em Fortaleza."];
    if (!e.logradouro) return ["logradouro", "Escreva a rua."];
    if (!e.numero) return ["numero", "Escreva o número (ou s/n)."];
    if (!e.bairro) return ["bairro", "Escreva o bairro."];
    if (!["Pix", "Cartão", "Boleto"].includes(d.pagamento)) return ["pagamento", "Escolha Pix, cartão ou boleto."];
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
    const metodo = { Pix: "pix", "Cartão": "cartao", Boleto: "boleto" }[d.pagamento];
    // guarda o pedido aguardando pagamento: se fechar a página, dá para voltar e pagar
    salvarPendente({ numero: r.numero, chave: r.chave, total: Number(r.total), metodo, demo: !!r.demo,
      nome: d.nome, whatsapp: d.whatsapp, itens: (r.itens || itensLocais()).map((i, k) => Object.assign({}, i, { codigo: (carrinho[k] || {}).codigo || i.codigo })),
      carrinho: carrinho.slice(), criado: Date.now() });
    carrinho = []; salvarCarrinho();
    if (!DEMO) carregarEstoque();
    passo = "pagar"; renderGaveta();
  }

  /* ---------- pagamento pelo site (Mercado Pago) ----------
     Pix: QR Code + copia e cola. Cartão: formulário do próprio Mercado Pago
     (Card Payment Brick): número, validade e CVV vão direto para ele e viram
     um token; a loja nunca vê nem guarda o cartão. Boleto: gerado na hora e
     enviado também por e-mail. O pedido só é confirmado quando o Mercado Pago
     avisa que o dinheiro entrou. */
  const CHAVE_PEND = "nuv-pedido-pendente-v1";
  const salvarPendente = (p) => { try { p ? localStorage.setItem(CHAVE_PEND, JSON.stringify(p)) : localStorage.removeItem(CHAVE_PEND); } catch { /* ignore */ } };
  const lerPendente = () => {
    const p = lerJSON(CHAVE_PEND, null);
    if (!p || !p.numero) return null;
    if (Date.now() - (p.criado || 0) > (p.metodo === "boleto" ? 4 * 864e5 : 3600e3)) { salvarPendente(null); return null; }
    return p;
  };
  let timerPag = null, contaPag = 0, brickCartao = null;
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
    if (brickCartao) { try { brickCartao.unmount(); } catch { /* ignore */ } brickCartao = null; }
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

  // confere a cada 4 s no banco; a cada 20 s pergunta direto ao Mercado Pago (reserva do aviso automático)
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
      area.replaceChildren(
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

  function carregarSdkMP() {
    if (window.MercadoPago) return Promise.resolve();
    return new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = "https://sdk.mercadopago.com/js/v2"; s.onload = ok; s.onerror = () => falha(new Error("Não deu para abrir o pagamento com cartão. Confira a internet."));
      document.head.append(s);
    });
  }
  async function telaCartao(area, erro) {
    const pend = lerPendente();
    if (DEMO) {
      area.replaceChildren(
        h("div", { class: "cartao-demo" }, icone("cadeado"),
          h("p", null, h("b", null, "Aqui aparece o formulário seguro do Mercado Pago."),
            " A cliente digita número, validade, CVV e CPF, escolhe crédito ou débito e as parcelas. Os dados vão direto para o Mercado Pago: a loja não vê nem guarda o cartão.")),
        botaoDemo());
      return;
    }
    if (!CFG.MP_PUBLIC_KEY) { erro.textContent = "Cartão ainda não disponível. Escolha Pix ou boleto."; erro.hidden = false; return; }
    area.replaceChildren(carregando("Abrindo o pagamento seguro…"), h("div", { id: "mpCartao" }));
    try {
      await carregarSdkMP();
      const mpObj = new window.MercadoPago(CFG.MP_PUBLIC_KEY, { locale: "pt-BR" });
      if (brickCartao) { try { brickCartao.unmount(); } catch { /* ignore */ } }
      brickCartao = await mpObj.bricks().create("cardPayment", "mpCartao", {
        initialization: { amount: pend.total },
        customization: {
          visual: { style: { theme: "default", customVariables: { baseColor: "#7A2E4E", borderRadiusMedium: "12px" } } },
          paymentMethods: { maxInstallments: 3, types: { included: ["credit_card", "debit_card"] } }
        },
        callbacks: {
          onReady: () => { const c = area.querySelector(".pag-carregando"); if (c) c.remove(); },
          onError: () => { erro.textContent = "Confira os dados do cartão."; erro.hidden = false; },
          onSubmit: async (dadosCartao) => {
            erro.hidden = true;
            try {
              const r = await chamarPagamento({ acao: "pagar", metodo: "cartao", cartao: dadosCartao });
              if (r.status === "aprovado") { pagamentoAprovado(); return; }
              if (r.status_mp === "in_process" || r.status_mp === "pending") {
                area.replaceChildren(carregando("Pagamento em análise pelo banco. A confirmação aparece aqui sozinha."));
                conferirPagamento(); return;
              }
              throw new Error(MOTIVO_RECUSA[r.detalhe] || "O cartão foi recusado. Confira os dados ou use outro cartão.");
            } catch (e) { erro.textContent = e.message; erro.hidden = false; throw e; }
          }
        }
      });
    } catch (e) { erro.textContent = e.message || "Não deu para abrir o cartão."; erro.hidden = false; }
  }
  const MOTIVO_RECUSA = {
    cc_rejected_insufficient_amount: "Saldo ou limite insuficiente. Tente outro cartão ou o Pix.",
    cc_rejected_bad_filled_security_code: "O código de segurança (CVV) está errado.",
    cc_rejected_bad_filled_date: "A validade do cartão está errada.",
    cc_rejected_bad_filled_other: "Confira os dados do cartão.",
    cc_rejected_call_for_authorize: "O banco pediu autorização. Ligue para o banco e tente de novo.",
    cc_rejected_high_risk: "O pagamento foi recusado por segurança. Tente o Pix.",
    cc_rejected_duplicated_payment: "Esse pagamento já foi feito. Confira seu extrato."
  };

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
        const r = DEMO ? { boleto: { url: null, linha: "23793.38128 60000.000003 00000.000400 1 99990000002000" } }
                       : await chamarPagamento({ acao: "pagar", metodo: "boleto", cpf: cpf.value });
        if (r.status === "aprovado") return pagamentoAprovado();
        if (!r.boleto) throw new Error("O boleto não foi gerado. Tente de novo.");
        const url = /^https:\/\//.test(r.boleto.url || "") ? r.boleto.url : null;
        area.replaceChildren(
          h("div", { class: "boleto-ok" }, icone("check"), h("p", null, h("b", null, "Boleto gerado."), " Também enviamos para o seu e-mail.")),
          url ? h("a", { class: "btn btn-pri btn-cheio", href: url, target: "_blank", rel: "noopener" }, "Abrir o boleto (PDF)") : null,
          r.boleto.linha ? caixaCodigo("Linha digitável", r.boleto.linha) : null,
          h("p", { class: "pag-nota" }, "Vence em 3 dias. O pedido entra em produção quando o boleto compensar (até 2 dias úteis depois do pagamento). Você pode fechar esta janela: acompanhe em \u201cAcompanhar pedido\u201d."),
          DEMO ? botaoDemo() : null);
        conferirPagamento();
      } catch (e) { erro.textContent = e.message; erro.hidden = false; bt.disabled = false; bt.textContent = "Gerar boleto"; }
    });
    area.replaceChildren(
      h("p", { class: "pag-nota" }, "O banco exige o CPF de quem paga para emitir o boleto. Ele vai só para o Mercado Pago."),
      campo("CPF", cpf), bt);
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
    const METODOS = [["pix", "Pix"], ["cartao", "Cartão"], ["boleto", "Boleto"]];
    const abas = h("div", { class: "pag-abas", role: "tablist", "aria-label": "Forma de pagamento" }, METODOS.map(([id, nome]) => h("button", {
      type: "button", role: "tab", "aria-selected": String(pend.metodo === id),
      onclick: () => { const p = lerPendente(); if (!p) return; p.metodo = id; salvarPendente(p); renderGaveta(); }
    }, nome)));
    g.append(cabecaGaveta("Pagamento"),
      h("div", { class: "corpo" }, barraPassos(3),
        h("div", { class: "pag-topo" }, h("span", null, "Pedido nº " + pend.numero), h("b", null, brl(pend.total))),
        abas, erro, area,
        h("p", { class: "pag-seguro" }, icone("cadeado"), "Pagamento processado pelo Mercado Pago. A Nuvella não recebe nem guarda dados de cartão.")),
      h("footer", null,
        h("button", { class: "btn btn-link", type: "button", onclick: () => {
          if (!confirm("Desistir deste pedido? Os produtos voltam para o carrinho.")) return;
          pararConferencia(); carrinho = (lerPendente() || {}).carrinho || []; salvarCarrinho(); salvarPendente(null); passo = "itens"; renderGaveta();
        } }, "Desistir e voltar ao carrinho")));
    if (pend.metodo === "pix") telaPix(area, erro);
    else if (pend.metodo === "cartao") telaCartao(area, erro);
    else telaBoleto(area, erro);
  }

  /* atualiza só o estoque depois de uma venda */
  async function carregarEstoque() {
    try {
      const { data } = await sb.from("produtos").select("codigo,estoque").eq("ativo", true);
      if (data) { for (const x of data) { const p = produtos.find((y) => y.codigo === x.codigo); if (p) p.estoque = Math.max(0, Number(x.estoque) || 0); } renderTudo(); }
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
    for (const id of ["#canalZap", "#rodZap", "#zapFlutua", "#fimZap"]) { const el = $(id); if (el) el.href = oi; }
    const insta = "https://www.instagram.com/" + String(CFG.INSTAGRAM || "toquedemaetoucas").replace(/[^\w.]/g, "") + "/";
    $("#canalInsta").href = insta; $("#rodInsta").href = insta;
    $("#txtInsta").textContent = "@" + String(CFG.INSTAGRAM || "toquedemaetoucas").replace(/[^\w.]/g, "");
    const n = ZAP.replace(/^55/, "");
    $("#txtZap").textContent = n.length >= 10 ? "(" + n.slice(0, 2) + ") " + n.slice(2, n.length - 4) + "-" + n.slice(-4) : n;
    if (CFG.ENDERECO) $("#txtEndereco").textContent = CFG.ENDERECO;
    if (CFG.HORARIO) $("#txtHorario").textContent = CFG.HORARIO;
    $("#ano").textContent = String(new Date().getFullYear());

    const menu = $("#menu"), bm = $("#btnMenu");
    bm.addEventListener("click", () => { const ab = menu.classList.toggle("aberto"); bm.setAttribute("aria-expanded", String(ab)); });
    menu.addEventListener("click", (e) => { if (e.target.closest("a")) { menu.classList.remove("aberto"); bm.setAttribute("aria-expanded", "false"); } });

    let tb;
    $("#busca").addEventListener("input", (e) => { clearTimeout(tb); tb = setTimeout(() => { filtro.busca = e.target.value.slice(0, 60); renderLoja(); }, 150); });
    $("#ordem").addEventListener("change", (e) => { filtro.ordem = e.target.value; renderLoja(); });
    atualizarBolha();
  }

  ligarPagina();
  ligarOpiniao();
  ligarAcomp();
  rota();
  carregar();
})();
