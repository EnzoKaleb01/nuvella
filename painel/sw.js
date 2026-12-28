/* Service worker do painel Nuvella.
   Guarda só a "casca" do painel (HTML, JS, fontes e ícones) para abrir
   rápido como aplicativo. Dados (Supabase, Google, Instagram) NUNCA vão
   para o cache: sempre vêm da rede, com o login de quem está usando. */
const VERSAO = "painel-nuvella-v1";
const CASCA = ["./", "index.html", "painel.js", "config.js", "manifest.webmanifest",
  "../fontes/unbounded.woff2", "../fontes/manrope.woff2", "../img/nuvella-nome-claro.webp",
  "../img/nuvella-icone-180.png", "../img/nuvella-icone-64.png", "../img/nuvella-icone-32.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(CASCA)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n !== VERSAO).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});
// rede primeiro; o cache só serve quando está sem internet. Só arquivos do próprio site.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok && CASCA.some((c) => url.pathname.endsWith(c.replace(/^\.\.?\//, "")))) {
      const copia = r.clone(); caches.open(VERSAO).then((c) => c.put(e.request, copia));
    }
    return r;
  }).catch(() => caches.match(e.request)));
});
// clicar na notificação abre (ou foca) o painel
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((l) => l.length ? l[0].focus() : self.clients.openWindow("./#pedidos")));
});
