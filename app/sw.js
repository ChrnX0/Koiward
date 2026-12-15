// Service worker do Koiward: guarda a "casca" do app para abrir sem rede.
// Só guarda arquivos do próprio app; os dados (motor na Cloudflare) nunca ficam aqui.
const CASCA = "koiward-casca-v61";
// Extrato que chega pelo "Compartilhar" do celular (share_target do manifest): fica aqui até o app abrir a prévia.
const GUARDA = "koiward-compartilhado";
const ARQUIVOS = ["/", "/config.js", "/aporte.js", "/dolar.js", "/estresse.js", "/aparelho.js", "/xlsx.js", "/planilha.js", "/exportar.js", "/nota-pdf.js", "/fundamentos.js", "/dados.js", "/busca-ativos.js", "/facil.js", "/vida.css", "/vida.js", "/ativos.json", "/manifest.webmanifest", "/icone.svg", "/icone-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CASCA).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  // apaga cascas de versões antigas
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CASCA && k !== GUARDA).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.origin === location.origin && url.pathname === "/compartilhar") {
    e.respondWith((async () => {
      try {
        await caches.delete(GUARDA); // nunca sobra um arquivo de antes
        const c = await caches.open(GUARDA);
        const dados = await e.request.formData();
        const quando = String(Date.now());
        // Notas em PDF (uma ou várias): até 20 arquivos de até 15 MB, 60 MB no total. O app lê neste aparelho.
        const pdfs = dados.getAll("nota").filter((f) => f && typeof f !== "string" && f.size > 0);
        if (pdfs.length) {
          let total = 0, guardados = 0, grandes = 0;
          for (const f of pdfs.slice(0, 20)) {
            if (f.size > 15 * 1024 * 1024 || total + f.size > 60 * 1024 * 1024) { grandes++; continue; }
            total += f.size;
            await c.put("/compartilhado/pdf/" + guardados++, new Response(f, { headers: { "x-nome": encodeURIComponent(f.name || "nota.pdf") } }));
          }
          await c.put("/compartilhado", new Response("", { headers: { "x-pdfs": String(guardados), "x-fora": String(grandes + Math.max(0, pdfs.length - 20)), "x-quando": quando } }));
          return Response.redirect("/?compartilhado=1#carteira", 303);
        }
        const f = dados.get("extrato");
        // Só um arquivo, até 10 MB; o app confere o tipo e mostra a prévia antes de importar.
        if (f && typeof f !== "string" && f.size > 0 && f.size <= 10 * 1024 * 1024) {
          await c.put("/compartilhado", new Response(f, { headers: { "x-nome": encodeURIComponent(f.name || "extrato.xlsx"), "x-tipo": f.type || "", "x-quando": quando } }));
        } else if (f && typeof f !== "string" && f.size > 10 * 1024 * 1024) {
          await c.put("/compartilhado", new Response("", { headers: { "x-grande": "1", "x-quando": quando } }));
        }
      } catch { /* sem arquivo: o app avisa */ }
      return Response.redirect("/?compartilhado=1#carteira", 303);
    })());
    return;
  }
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // API e Google passam direto
  // Rede primeiro (versão nova assim que publicada); sem rede, a cópia guardada.
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copia = r.clone(); caches.open(CASCA).then((c) => c.put(e.request, copia)); return r; })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("/")))
  );
});

// Avisos no celular (Web Push): o Coordenador manda o alerta cifrado; o navegador
// decifra e entrega aqui. Mostramos a notificação; o toque abre o app.
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { titulo: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.titulo || "Koiward", {
    body: d.corpo || "",
    icon: "/icone-192.png",
    badge: "/icone-192.png",
    data: { url: typeof d.url === "string" && d.url.startsWith("/") ? d.url : "/" }, // só endereços do próprio app
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data && e.notification.data.url || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((abertas) => {
    const ja = abertas.find((c) => c.url.startsWith(self.location.origin));
    return ja ? ja.focus().then((c) => c && c.navigate(url)) : self.clients.openWindow(url);
  }));
});
