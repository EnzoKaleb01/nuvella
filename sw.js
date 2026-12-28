/* Nuvella — avisos do pedido no celular (Web Push).
   Este service worker NÃO guarda o site em cache: só mostra os avisos
   e abre a página do pedido quando a cliente toca na notificação. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { texto: e.data ? e.data.text() : "" }; }
  const titulo = String(d.titulo || "Nuvella").slice(0, 60);
  e.waitUntil(self.registration.showNotification(titulo, {
    body: String(d.texto || "Seu pedido foi atualizado.").slice(0, 160),
    icon: "img/nuvella-icone-180.png",
    badge: "img/nuvella-icone-64.png",
    tag: String(d.tag || "nuvella"),
    renotify: true,
    data: { url: String(d.url || "./#acompanhar") }
  }));
});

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
