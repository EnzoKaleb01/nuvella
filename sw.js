/* Nuvella — avisos do pedido no celular (Web Push).
   Este service worker NÃO guarda o site em cache: só mostra os avisos
   e abre a página do pedido quando a cliente toca na notificação. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { texto: e.data ? e.data.text() : "" }; }
  const titulo = String(d.titulo || "Nuvella").slice(0, 60);
  e.waitUntil(mostrarAviso(titulo, d));
});

/* jeito de vibrar de cada etapa (Android); o som com o site fechado é o de notificação do celular */
const VIBRA = {
  em_andamento: [120, 80, 120],
  pronto: [80, 60, 80, 60, 260],
  enviado: [220, 90, 220],
  concluido: [90, 60, 90, 60, 90, 60, 320]
};
const POR_TITULO = { "Em produção": "em_andamento", "Pedido pronto": "pronto", "Saiu para entrega": "enviado", "Pedido entregue": "concluido", "Pedido cancelado": "cancelado", "Pagamento confirmado": "novo" };

async function lerModo() {
  try { const r = await (await caches.open("nuvella-avisos")).match("modo-aviso"); return r && (await r.text()) === "mensagem" ? "mensagem" : "som"; } catch (_) { return "som"; }
}
// site aberto na frente: ele toca o som próprio da etapa e responde se conseguiu
async function tocarNaPagina(etapa) {
  const abertas = await self.clients.matchAll({ type: "window" });
  const c = abertas.find((x) => x.visibilityState === "visible");
  if (!c) return false;
  return new Promise((ok) => {
    const canal = new MessageChannel(), fim = setTimeout(() => ok(false), 400);
    canal.port1.onmessage = (m) => { clearTimeout(fim); ok(!!(m.data && m.data.tocou)); };
    c.postMessage({ tipo: "aviso-etapa", etapa }, [canal.port2]);
  });
}

async function mostrarAviso(titulo, d) {
  const etapa = String(d.etapa || POR_TITULO[titulo] || "ligado");
  const comSom = (await lerModo()) === "som";
  const paginaTocou = comSom && await tocarNaPagina(etapa);
  const silencioso = !comSom || paginaTocou; // evita dois sons ao mesmo tempo
  const op = {
    body: String(d.texto || "Seu pedido foi atualizado.").slice(0, 160),
    icon: "img/nuvella-icone-180.png",
    badge: "img/nuvella-icone-64.png",
    tag: String(d.tag || "nuvella"),
    renotify: true,
    silent: silencioso,
    data: { url: String(d.url || "./#acompanhar") }
  };
  if (!silencioso && VIBRA[etapa]) op.vibrate = VIBRA[etapa]; // vibrar + silent junto dá erro
  return self.registration.showNotification(titulo, op);
}

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // só abre páginas do próprio site
  const alvo = new URL(e.notification.data && e.notification.data.url || "./#acompanhar", self.registration.scope);
  if (alvo.origin !== location.origin) return;
  e.waitUntil((async () => {
    const abertas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of abertas) {
      if (c.url.startsWith(self.registration.scope)) { await c.focus(); if ("navigate" in c) c.navigate(alvo.href); return; }
    }
    await self.clients.openWindow(alvo.href);
  })());
});
