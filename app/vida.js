// Koiward: detalhes vivos da identidade "lago à noite" (v10).
// 1) Separa "R$", inteiros e centavos dos números grandes (.big), para o R$ ficar pequeno e alto.
// 2) Marca o bloco do patrimônio como um lago (.lago), põe um koi-sombra nadando no fundo e solta
//    uma onda quando o valor muda de verdade.
// 3) Na primeira vez que o patrimônio aparece na sessão, o número conta até o valor.
// 4) Ao trocar de tela, as seções entram uma depois da outra e as barras crescem (o gráfico já se revela pelo index.html).
// 8) Carregando: o koi nada numa linha d'água; no computador, trocar de tela é uma transição.
// 7) Cada tela tem a cor de um koi (título com onda, pontos, gráfico, abas, menu).
// 6) O lugar do gráfico sem histórico vira um lago parado, com o koi esperando.
// 5) Trocar tema ou paleta vira uma transição suave da tela inteira (View Transitions, onde o navegador tem).
// Não mexe em dado nenhum: só lê o texto que as telas já escreveram. "Menos movimento" desliga 3, 4 e 5.
(() => {
  const RE = /^\s*(R\$|US\$|\$)\s?([\d.]+)(,\d+)?\s*$/;
  const calmo = matchMedia("(prefers-reduced-motion: reduce)");
  // O script do index.html fica dentro de um bloco { }: ST, MASC e KOIMARK não são globais.
  // O que ele mostra para fora fica em window.TW (ST e MASC); a marca do koi eu copio da própria tela.
  const st = () => (window.TW && window.TW.ST) || null;
  const masc = (humor) => (window.TW && window.TW.MASC && window.TW.MASC[humor]) || "";
  const marca = () => { const m = document.querySelector(".koimark"); return m ? m.outerHTML : ""; };
  const esc = (t) => t.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  let ultimoPatrimonio = ""; // as telas redesenham o <main> inteiro, então guardo o texto, não o elemento

  function partes(el) {
    if (el.querySelector(".vm")) return; // já separado (e a contagem mexe só dentro dele)
    const txt = el.textContent.replace(/\s/g, "");
    const m = el.textContent.match(RE);
    el.dataset.vtxt = txt;
    if (!m) return;
    el.innerHTML = `<span class="vm">${esc(m[1])}</span><span class="vi">${esc(m[2])}</span>${m[3] ? `<span class="vc">${esc(m[3])}</span>` : ""}`;
  }

  function onda(lago) {
    if (calmo.matches) return;
    let a = lago.querySelector(":scope > .anel");
    if (!a) { a = document.createElement("i"); a.className = "anel"; a.setAttribute("aria-hidden", "true"); lago.prepend(a); }
    a.classList.remove("vai"); void a.offsetWidth; a.classList.add("vai");
  }

  // Conta de 0 até o valor, uma vez por sessão (é o momento de "chegar" no app, não a cada toque).
  function contar(el) {
    if (calmo.matches || sessionStorage.getItem("kw-contou")) return;
    // nem no esqueleto de carregamento, nem na demonstração: a conta é para o valor de verdade
    const s = st();
    if (el.classList.contains("sk") || (s && (s.state === "loading" || !s.real))) return;
    const vi = el.querySelector(".vi");
    if (!vi) return;
    const alvo = Number(vi.textContent.replace(/\./g, ""));
    if (!Number.isFinite(alvo) || alvo < 10) return;
    sessionStorage.setItem("kw-contou", "1");
    const fmt = (n) => Math.round(n).toLocaleString("pt-BR");
    const t0 = performance.now(), dur = 1100;
    const passo = (t) => {
      if (!vi.isConnected) return;
      const p = Math.min(1, (t - t0) / dur);
      vi.textContent = fmt(alvo * (1 - Math.pow(2, -10 * p))); // ease-out exponencial
      if (p < 1) requestAnimationFrame(passo); else vi.textContent = fmt(alvo);
    };
    requestAnimationFrame(passo);
  }

  function sombra(lago) {
    const koi = marca();
    if (lago.querySelector(":scope > .sombra") || !koi) return;
    const s = document.createElement("span");
    s.className = "sombra"; s.setAttribute("aria-hidden", "true");
    s.innerHTML = koi; // o mesmo koi da marca, só que como sombra na água
    lago.prepend(s);
  }

  function passarNumeros() {
    document.querySelectorAll("main .big").forEach((el) => {
      partes(el);
      const lago = el.closest(".homegrid > div");
      if (!lago) return;
      if (!lago.classList.contains("lago")) { lago.classList.add("lago"); contar(el); }
      sombra(lago);
      const txt = el.dataset.vtxt;
      // só no modo real: na demonstração o preço anda sem redesenhar a tela, e a onda pareceria resposta a um toque
      const real = st() ? !!st().real : true;
      if (real && ultimoPatrimonio && ultimoPatrimonio !== txt) onda(lago);
      ultimoPatrimonio = txt;
    });
  }

  // Entrada da tela: só quando a tela mudou, nunca a cada atualização de preço.
  // Comparo a rota eu mesmo: o app às vezes redesenha duas vezes seguidas e o ST.fresh já volta a falso.
  let fimEntrada = 0, ultimaRota = null;
  function entrada(main) {
    const s = st();
    const rota = s ? s.r + "|" + s.state : null;
    const fresco = !!s && rota !== ultimaRota && !calmo.matches;
    if (s) ultimaRota = rota;
    if (!fresco) return; // não tiro a classe aqui: uma segunda pintura no meio da entrada não corta a animação
    main.classList.add("entra");
    let i = 0;
    for (const el of main.querySelectorAll(":scope > *, :scope .blocks > *, :scope .grid > *")) el.style.setProperty("--i", Math.min(i++, 9));
    clearTimeout(fimEntrada);
    fimEntrada = setTimeout(() => main.classList.remove("entra"), 1400);
  }

  // Lugar do gráfico ainda sem histórico: em vez de uma caixa de texto, a água parada com o koi esperando.
  // É só desenho: o texto da tela continua dizendo que o gráfico vem quando houver histórico.
  function lagoVazio() {
    document.querySelectorAll("main .semhist:not([data-vida])").forEach((el) => {
      el.dataset.vida = "1";
      const onda = (y, a) => {
        let d = `M-100 ${y}`;
        for (let x = -100; x < 700; x += 100) d += ` Q${x + 25} ${y - a} ${x + 50} ${y} T${x + 100} ${y}`;
        return d;
      };
      const koi = masc("pensando");
      const w = document.createElement("div");
      w.className = "lagoa"; w.setAttribute("aria-hidden", "true");
      w.innerHTML = `<svg viewBox="0 0 400 120" preserveAspectRatio="xMidYMid slice"><g class="ondas o1"><path d="${onda(54, 7)}"/></g><g class="ondas o2"><path d="${onda(76, 5)}"/></g><g class="ondas o3"><path d="${onda(96, 4)}"/></g></svg><span class="lagoa-koi">${koi}</span>`;
      el.querySelector("h2") ? el.querySelector("h2").after(w) : el.prepend(w);
    });
  }

  // Cada tela tem o seu koi: o <html> recebe data-tela (e data-classe na tela de um ativo),
  // e o CSS pinta título, pontos das seções, gráfico, abas e menu com a cor desse koi.
  function marcarTela() {
    const s = st();
    if (!s || !s.r) return;
    const r = String(s.r);
    const tela = r.startsWith("ativo") ? "ativo" : r;
    const html = document.documentElement;
    if (html.dataset.tela !== tela) html.dataset.tela = tela;
    let classe = "";
    if (tela === "ativo") {
      const t = r.slice(6).toUpperCase();
      const a = window.TW && window.TW.A && window.TW.A[t];
      classe = a ? (a.m === "B3" ? "br" : a.m === "EUA" ? "eua" : a.m === "Cripto" ? "cripto" : "") : "";
    }
    if ((html.dataset.classe || "") !== classe) { if (classe) html.dataset.classe = classe; else delete html.dataset.classe; }
  }

  // Carregando: em vez de só cinza piscando, o koi nada numa linha d'água logo abaixo do topo.
  // O vida.js marca html[data-estado] com o estado do app; o CSS mostra a linha só em "loading".
  function marcarEstado() {
    const s = st();
    const html = document.documentElement;
    const e = s && s.state ? String(s.state) : "";
    if ((html.dataset.estado || "") !== e) { if (e) html.dataset.estado = e; else delete html.dataset.estado; }
    if (e === "loading" && !document.querySelector(".carregando")) {
      const koi = marca();
      if (!koi) return;
      const c = document.createElement("div");
      c.className = "carregando"; c.setAttribute("aria-hidden", "true");
      c.innerHTML = `<i class="agua"></i><span class="nadador">${koi}</span>`;
      (document.querySelector("header.top") || document.body).append(c); // na borda de baixo do topo
    }
  }

  let pedido = 0;
  const passar = () => {
    pedido = 0;
    marcarTela();
    marcarEstado();
    passarNumeros();
    lagoVazio();
  };
  const agendar = () => { if (!pedido) pedido = requestAnimationFrame(passar); };
  new MutationObserver(agendar).observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  const ligarMain = () => {
    const main = document.getElementById("main");
    if (!main || main.dataset.vida) return;
    main.dataset.vida = "1";
    new MutationObserver(() => entrada(main)).observe(main, { childList: true });
  };
  addEventListener("DOMContentLoaded", () => { ligarMain(); agendar(); });
  ligarMain();
  agendar();

  // Trocar de tela no computador: a tela velha sai e a nova entra deslizando de leve (View Transitions).
  // Só para cliques em links internos (#inicio, #carteira...); voltar e avançar do navegador ficam como estão.
  const largo = matchMedia("(min-width: 960px)");
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a || !document.startViewTransition || calmo.matches || !largo.matches) return;
    const destino = a.getAttribute("href");
    if (!/^#[a-z]/.test(destino) || destino === location.hash || a.closest(".sheet")) return;
    e.preventDefault();
    document.documentElement.classList.add("vt-tela");
    const vt = document.startViewTransition(() => new Promise((ok) => {
      const pronto = () => { removeEventListener("hashchange", pronto); ok(); };
      addEventListener("hashchange", pronto); // o app redesenha no hashchange dele, que vem antes deste
      location.hash = destino;
      setTimeout(pronto, 300); // se o hash não mudar, não trava a tela
    }));
    const nada = () => {};
    vt.ready.catch(nada); vt.updateCallbackDone.catch(nada);
    vt.finished.catch(nada).finally(() => document.documentElement.classList.remove("vt-tela"));
  });

  // Tema e paleta: a tela troca de cor com uma transição. Reenvia o mesmo clique dentro da transição.
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("button[data-tema],button[data-paleta]"); // o <html> também tem data-paleta
    if (!b || e.vidaReenvio || !document.startViewTransition || calmo.matches) return;
    e.stopImmediatePropagation(); e.preventDefault();
    const vt = document.startViewTransition(() => {
      const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
      ev.vidaReenvio = true;
      b.dispatchEvent(ev);
    });
    // se a tela mudar de tamanho no meio, o navegador desiste da transição; a troca de cor acontece do mesmo jeito
    const nada = () => {};
    vt.ready.catch(nada); vt.finished.catch(nada); vt.updateCallbackDone.catch(nada);
  }, true);
})();
