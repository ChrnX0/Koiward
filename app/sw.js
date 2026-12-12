// Service worker do Tickwell: guarda a "casca" do app para abrir sem rede.
// Só guarda arquivos do próprio app; os dados (motor na Cloudflare) nunca ficam aqui.
const CASCA = "tickwell-casca-v1";
const ARQUIVOS = ["/", "/config.js", "/dados.js", "/manifest.webmanifest", "/icone.svg", "/icone-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CASCA).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  // apaga cascas de versões antigas
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CASCA).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // API e Google passam direto
  // Rede primeiro (versão nova assim que publicada); sem rede, a cópia guardada.
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copia = r.clone(); caches.open(CASCA).then((c) => c.put(e.request, copia)); return r; })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("/")))
  );
});
