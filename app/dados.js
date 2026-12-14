// Ponte entre o desenho do protótipo (index.html) e o motor de dados na Cloudflare.
// O desenho não muda: este arquivo só troca os dados de exemplo pelos da pessoa
// depois do login, e manda para o motor o que ela lança (operações e alertas).
//
// Por que um arquivo separado: a thread de design continua dona do visual. Quando o
// protótipo muda, scripts/montar-app.js gera um index.html novo e esta ponte segue igual.
(() => {
  "use strict";
  // O que o protótipo entrega pela "porta" (ver scripts/montar-app.js).
  const { ST, POS, A, render, toast, num, $ } = window.TW;
  const CFG = window.KOIWARD_CONFIG || {};
  const fb = CFG.firebase || {};
  const loginLigado = !!(fb.apiKey && fb.projectId && fb.appId);
  let auth = null; // módulo de login do Firebase, carregado só se configurado
  let usuario = null; // pessoa logada (objeto do Firebase) ou null

  // ---------- faixa no topo: diz sempre de onde vêm os números ----------
  const faixa = document.createElement("div");
  faixa.id = "tw-faixa";
  faixa.setAttribute("role", "status");
  faixa.style.cssText = "position:sticky;top:0;z-index:50;padding:6px 14px;font:13px/1.4 system-ui,sans-serif;text-align:center;background:var(--s2,#222);color:var(--ink,#eee);border-bottom:1px solid var(--line,#333)";
  document.body.prepend(faixa);
  function mostrarFaixa(texto) { faixa.textContent = texto; faixa.hidden = !texto; }

  // ---------- conversa com o motor ----------
  async function api(metodo, caminho, corpo) {
    const token = await auth.mod.getIdToken(usuario); // renova sozinho quando vence (1 h)
    const r = await fetch(CFG.api + caminho, {
      method: metodo,
      headers: { authorization: "Bearer " + token, ...(corpo ? { "content-type": "application/json" } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || "o motor respondeu " + r.status);
    return j;
  }

  // Bolsa provável pelo código: 4 letras + número = B3; cripto conhecida; o resto, EUA.
  const CRIPTO = new Set(["BTC", "ETH", "SOL", "ADA", "XRP", "DOGE", "USDT", "USDC"]);
  function mercado(ativo, moeda) {
    if (CRIPTO.has(ativo) || CRIPTO.has(ativo.replace(/-USD$/, ""))) return "Cripto";
    if (/^(USD|EUR)BRL$/.test(ativo)) return "Câmbio";
    if (moeda === "BRL" || /^[A-Z]{4}\d{1,2}F?$/.test(ativo)) return "B3";
    return "EUA";
  }
  // O desenho espera cada ativo em A[ativo]; sem dado da semana ou do dia, fica 0.
  function garantirAtivo(ativo, moeda) {
    if (!A[ativo]) A[ativo] = { n: ativo, m: mercado(ativo, moeda), p: 0, d: 0, w: 0, s: 2 };
    return A[ativo];
  }

  async function carregar() {
    mostrarFaixa("Carregando os seus dados…");
    try {
      const { posicoes } = await api("GET", "/api/posicoes");
      for (const k of Object.keys(POS)) delete POS[k]; // tira as posições de exemplo
      for (const p of posicoes) { POS[p.ativo] = [p.quantidade, p.precoMedio]; garantirAtivo(p.ativo, p.moeda); }
      const semPreco = [];
      const creditos = new Set(); // créditos que a licença de cada fonte pede para mostrar
      await Promise.all(posicoes.map(async (p) => {
        try {
          const c = await api("GET", "/api/cotacao/" + encodeURIComponent(p.ativo));
          if (c.mostrar && c.mostrar.preco > 0) A[p.ativo].p = c.mostrar.preco; else semPreco.push(p.ativo);
          if (c.atribuicao) creditos.add(c.atribuicao);
        } catch { semPreco.push(p.ativo); }
      }));
      ST.state = posicoes.length ? "normal" : "empty";
      if (typeof $ === "function" && $("#st")) $("#st").value = ST.state;
      render();
      mostrarFaixa("Prévia: carteira, cotações e alertas são seus. O resto das telas ainda mostra exemplos." +
        (semPreco.length ? " Sem cotação agora: " + semPreco.join(", ") + "." : "") +
        (creditos.size ? " " + [...creditos].join(" · ") + "." : ""));
      oferecerAvisos();
    } catch (e) {
      mostrarFaixa("Não consegui falar com o motor: " + e.message);
    }
  }

  // ---------- avisos no celular (Web Push) ----------
  // Só aparece se o navegador aceita push, a chave pública está no config e a
  // pessoa ainda não decidiu. O pedido de permissão só sai depois do toque dela.
  function oferecerAvisos() {
    if (!CFG.vapidPublica || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
    if (Notification.permission === "denied") return;
    navigator.serviceWorker.ready.then((reg) => reg.pushManager.getSubscription()).then((ja) => {
      if (ja) return enviarInscricao(ja).catch(() => {}); // já inscrito: garante que o motor sabe
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "Receber alertas no celular";
      b.style.cssText = "margin-left:8px;font:inherit;padding:2px 10px;border-radius:8px;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer";
      b.addEventListener("click", async () => {
        b.disabled = true;
        try {
          if ((await Notification.requestPermission()) !== "granted") { b.remove(); return; }
          const reg = await navigator.serviceWorker.ready;
          const insc = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deB64(CFG.vapidPublica) });
          await enviarInscricao(insc);
          b.remove();
          toast("Pronto: os alertas também chegam neste aparelho.");
        } catch (e) {
          b.disabled = false;
          toast("Não consegui ligar os alertas: " + e.message);
        }
      });
      faixa.append(b);
    }).catch(() => {});
  }
  function enviarInscricao(insc) {
    return api("POST", "/api/push", { inscricao: insc.toJSON() });
  }
  function deB64(t) {
    const s = atob(t.replaceAll("-", "+").replaceAll("_", "/"));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  }

  // ---------- login com Google (Firebase) ----------
  async function iniciarLogin() {
    if (!loginLigado) return;
    const v = CFG.firebaseVersao;
    const [app, mod] = await Promise.all([
      import(`https://www.gstatic.com/firebasejs/${v}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${v}/firebase-auth.js`),
    ]);
    const instancia = mod.getAuth(app.initializeApp(fb));
    auth = { mod, instancia };
    mod.onAuthStateChanged(instancia, (u) => {
      usuario = u;
      if (u) carregar();
      else { ST.state = "login"; render(); mostrarFaixa(""); }
    });
  }

  // ---------- botões do desenho que passam a falar com o motor ----------
  // Escuta na fase de captura: roda antes do código do protótipo.
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("button, a");
    if (!b) return;
    const d = b.dataset;

    if ("login" in d) {
      ev.stopImmediatePropagation(); // o protótipo só mudaria de tela; aqui é o login de verdade
      if (!loginLigado || !auth) { toast("O login com Google ainda está sendo ligado. Por enquanto, use sem conta."); return; }
      try { await auth.mod.signInWithPopup(auth.instancia, new auth.mod.GoogleAuthProvider()); }
      catch (e) { if (e.code !== "auth/popup-closed-by-user") toast("O login não deu certo: " + (e.code || e.message)); }
      return;
    }
    if ("logout" in d && usuario) { auth.mod.signOut(auth.instancia); return; }
    if (!usuario) return; // sem login, o protótipo segue sozinho, só neste aparelho

    if (d.saved === "Operação lançada") {
      const tipo = { c: "compra", v: "venda" }[(document.querySelector("[data-tp][aria-pressed=true]") || { dataset: {} }).dataset.tp || "c"];
      const ativo = (document.getElementById("ftk").value || "").trim().toUpperCase();
      const quantidade = num(document.getElementById("fq").value), preco = num(document.getElementById("fp").value);
      const data = document.getElementById("fdt").value;
      if (!tipo) { ev.stopImmediatePropagation(); toast("Por enquanto, só compra e venda vão para a sua carteira."); return; }
      const a = garantirAtivo(ativo);
      try {
        await api("POST", "/api/lancamentos", { ativo, tipo, quantidade, preco, data, moeda: a.m === "B3" ? "BRL" : "USD" });
        carregar();
      } catch (e) { toast("O motor não aceitou: " + e.message); }
      return;
    }
    if (d.saved === "Alerta criado") {
      const lado = (document.querySelector("#alk [aria-pressed=true]") || { dataset: {} }).dataset.alk || "abaixo";
      const ativo = (document.getElementById("alt").value || "").trim().toUpperCase();
      const limite = num(document.getElementById("alv").value);
      if (lado !== "abaixo" && lado !== "acima") { ev.stopImmediatePropagation(); toast("Por enquanto, o motor avisa só acima ou abaixo de um preço."); return; }
      try { await api("POST", "/api/alertas", { ativo, lado, limite }); }
      catch (e) { toast("O motor não aceitou o alerta: " + e.message); }
    }
  }, true);

  // ---------- começo ----------
  ST.state = "login";
  if (typeof $ === "function" && $("#st")) $("#st").value = "login";
  render();
  mostrarFaixa(loginLigado ? "" : "Exemplo com dados fictícios. O login com Google ainda está sendo ligado.");
  iniciarLogin().catch((e) => mostrarFaixa("Não consegui carregar o login: " + e.message));

  // Modo sem conta: deixa claro que os números são de exemplo.
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-nologin]");
    if (b) mostrarFaixa("Sem conta: o que você fizer fica só neste aparelho. Os números iniciais são de exemplo.");
  }, true);

  // App instalável: guarda a casca para abrir sem rede.
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
})();
