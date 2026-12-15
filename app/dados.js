// Ponte entre o desenho do protótipo (index.html) e o motor de dados na Cloudflare.
// O desenho não muda: este arquivo liga o "modo real" do protótipo depois do login,
// troca os dados de exemplo pelos da pessoa e manda para o motor o que ela lança
// (operações, posições do primeiro uso e alertas).
//
// Por que um arquivo separado: a thread de design continua dona do visual. Quando o
// protótipo muda, scripts/montar-app.js gera um index.html novo e esta ponte segue igual.
(() => {
  "use strict";
  // O que o protótipo entrega pela "porta" (ver scripts/montar-app.js).
  const { ST, POS, A, render, toast, num, $ } = window.TW;
  const APARELHO = window.KoiwardAparelho; // cotações que o próprio celular busca (app/aparelho.js)
  const CFG = window.KOIWARD_CONFIG || {};
  const fb = CFG.firebase || {};
  const loginLigado = !!(fb.apiKey && fb.projectId && fb.appId);
  let auth = null; // módulo de login do Firebase, carregado só se configurado
  let usuario = null; // pessoa logada (objeto do Firebase) ou null

  // ---------- faixa no topo: só aparece quando algo não veio, ou com os créditos que as fontes pedem ----------
  const faixa = document.createElement("div");
  faixa.id = "tw-faixa";
  faixa.setAttribute("role", "status");
  faixa.style.cssText = "position:sticky;top:0;z-index:50;padding:6px 14px;font:13px/1.4 system-ui,sans-serif;text-align:center;background:var(--s2,#222);color:var(--ink,#eee);border-bottom:1px solid var(--line,#333)";
  document.body.prepend(faixa);
  // Texto e convite (botão dos avisos) em partes separadas: trocar o texto não apaga o convite.
  const faixaTexto = document.createElement("span");
  const faixaConvite = document.createElement("span");
  faixa.append(faixaTexto, faixaConvite);
  function mostrarFaixa(texto) { faixaTexto.textContent = texto; faixa.hidden = !texto && !faixaConvite.childElementCount; }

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

  // A parte social (app/social.js) fala com o motor pelo mesmo login.
  window.KoiwardApi = { api: (...a) => api(...a), logado: () => !!usuario && !!ST.real, nome: () => usuario?.displayName || "" };

  // Bolsa provável pelo código: 4 letras + número = B3; cripto conhecida; o resto, EUA.
  const CRIPTO = new Set(["BTC", "ETH", "SOL", "ADA", "XRP", "DOGE", "USDT", "USDC"]);
  function mercado(ativo, moeda) {
    if (CRIPTO.has(ativo) || CRIPTO.has(ativo.replace(/-USD$/, ""))) return "Cripto";
    if (/^(USD|EUR)BRL$/.test(ativo)) return "Câmbio";
    if (moeda === "BRL" || /^[A-Z]{4}\d{1,2}F?$/.test(ativo)) return "B3";
    return "EUA";
  }
  // O desenho espera cada ativo em A[ativo]. Sem variação do dia ou da semana vinda do
  // motor, "nd" diz ao desenho para não mostrar variação nem minigráfico.
  function garantirAtivo(ativo, moeda) {
    if (!A[ativo]) A[ativo] = { n: ativo, m: mercado(ativo, moeda), k: "Ação", p: 0, d: 0, w: 0, s: 2 };
    A[ativo].nd = 1;
    return A[ativo];
  }

  // Busca a cotação de cada ativo que aparece na tela e ainda não tem preço do motor.
  const semPreco = new Set();
  const creditos = new Set(); // créditos que a licença de cada fonte pede para mostrar
  function atualizarFaixa() {
    const falta = [...semPreco].filter((t) => POS[t]);
    const outros = [...semPreco].filter((t) => !POS[t]);
    mostrarFaixa([
      falta.length ? "Sem cotação agora: " + falta.join(", ") + " (" + (falta.length > 1 ? "contados" : "contado") + " pelo preço de compra)." : "",
      outros.length ? "Sem cotação agora: " + outros.join(", ") + "." : "",
      creditos.size ? [...creditos].join(" · ") + "." : "",
    ].filter(Boolean).join(" "));
  }
  async function cotar(ativos) {
    await Promise.all(ativos.map(async (t) => {
      const a = garantirAtivo(t);
      a.pede = 1;
      try {
        // O desenho converte em reais tudo que não é da B3 pelo dólar: cripto vem então em dólar (BTC-USD).
        const codigo = a.m === "Cripto" && !t.endsWith("-USD") ? t + "-USD" : t;
        let c = null;
        try { c = await api("GET", "/api/cotacao/" + encodeURIComponent(codigo)); } catch { c = null; }
        let preco = c && c.mostrar && c.mostrar.preco > 0 ? c.mostrar.preco : 0, credito = c && c.mostrar ? c.atribuicao : null;
        // O motor não trouxe: as fontes abertas atendem o aparelho direto.
        if (!preco && APARELHO && a.m === "Cripto") {
          const d = await APARELHO.cripto(codigo, fetch.bind(window));
          if (d) { preco = d.preco; credito = d.atribuicao; }
        }
        if (preco) { a.p = preco; a.d = 0; a.w = 0; a.real = 1; a.porCusto = 0; semPreco.delete(t); conferirAlertasAqui(t, preco); }
        else semPreco.add(t);
        if (credito) creditos.add(credito);
      } catch { semPreco.add(t); }
    }));
    atualizarFaixa();
  }
  // Dólar do Banco Central (PTAX venda) no lugar do valor fixo do desenho.
  async function atualizarDolar() {
    if (typeof window.TW.fx !== "function") return;
    // Primeiro o celular, direto do Banco Central (dólar do dia). O motor vem
    // depois: na Cloudflare o Banco Central recusa, e o motor usa o Ipeadata,
    // que fica um dia útil atrás.
    let preco = 0, credito = null;
    if (APARELHO) {
      const d = await APARELHO.dolar(fetch.bind(window));
      if (d) { preco = d.preco; credito = d.atribuicao; }
    }
    if (!preco) {
      try {
        const c = await api("GET", "/api/cotacao/USDBRL");
        if (c.mostrar && c.mostrar.preco > 0) { preco = c.mostrar.preco; credito = c.atribuicao; }
      } catch { /* fica o valor do desenho */ }
    }
    if (!preco) return; // fica o valor do desenho
    window.TW.fx(preco);
    if (credito) { creditos.add(credito); atualizarFaixa(); }
    // Quem chama (carregar) desenha a tela depois.
  }
  let cotando = false;
  async function cotarFaltantes() {
    if (!usuario || cotando || typeof ST.semCotacao !== "function") return;
    const faltam = ST.semCotacao();
    if (!faltam.length) return;
    cotando = true;
    try { await cotar(faltam); render(); } finally { cotando = false; }
  }

  async function carregar() {
    try {
      const [{ posicoes, avisos: avisosCarteira }, { alertas }, { avisos }, { fontes }] = await Promise.all([
        api("GET", "/api/posicoes?carteira=" + encodeURIComponent(carteiraAtual)), api("GET", "/api/alertas"), api("GET", "/api/avisos"),
        api("GET", "/api/fontes").catch(() => ({ fontes: [] })),
      ]);
      temChaveCripto = (fontes || []).some((f) => f.id === "coingecko-usd" && f.temChave);
      if (typeof ST.ativarReal === "function") ST.ativarReal(); // tira tudo que é exemplo
      ir = null; // lançamentos podem ter mudado: o imposto é recalculado na próxima vez
      for (const k of Object.keys(POS)) delete POS[k];
      for (const p of posicoes) {
        POS[p.ativo] = [p.quantidade, p.precoMedio];
        const a = garantirAtivo(p.ativo, p.moeda);
        // Até chegar a cotação, a posição vale o que custou (o desenho traz preços de
        // exemplo, como BTC a 96.400, que não podem entrar no patrimônio de ninguém).
        if (!a.real) { a.p = APARELHO ? APARELHO.precoProvisorio(p) : p.precoMedio; a.d = 0; a.w = 0; a.porCusto = 1; }
      }
      // O motor guarda alerta de cripto em dólar (BTC-USD); a tela mostra BTC.
      ST.rAl = (alertas || []).map((a) => ({ ...a, motor: a.ativo, ativo: a.ativo.replace(/-USD$/, "") }));
      ST.rAv = avisos || [];
      await Promise.all([cotar(posicoes.map((p) => p.ativo)), atualizarDolar()]);
      // Sem posição e sem ter passado pelo primeiro uso: abre o primeiro uso.
      ST.state = posicoes.length || ST.obok ? "normal" : "empty";
      if (typeof $ === "function" && $("#st")) $("#st").value = ST.state;
      historico = null; // lançamentos podem ter mudado: a comparação é refeita
      proventos = null;
      carteiras = null;
      metas = null;
      espelho = null;
      rendaFixa = null;
      declaracao = null;
      agendaProv = null;
      disciplina = null;
      if (avisosCarteira && avisosCarteira.length) toast(avisosCarteira.join(" "));
      render();
      fotografar();
      cotarFaltantes();
      oferecerAvisos();
      oferecerChaveCripto();
    } catch (e) {
      mostrarFaixa("Não consegui falar com o motor: " + e.message);
    }
  }

  // ---------- alertas de cripto com o app aberto ----------
  // O motor só consegue preço de cripto com a chave CoinGecko da própria pessoa
  // (a CoinPaprika sem chave recusa a Cloudflare). Sem a chave, quem confere é o
  // app, com o preço que o celular buscou: funciona enquanto o Koiward está aberto.
  let temChaveCripto = false;
  const DISPAROU = "koiward-alertas-aqui";
  function conferirAlertasAqui(t, preco) {
    if (temChaveCripto || !Array.isArray(ST.rAl)) return;
    const base = t.replace(/-USD$/, "");
    let feitos = {};
    try { feitos = JSON.parse(sessionStorage.getItem(DISPAROU) || "{}"); } catch { feitos = {}; }
    for (const al of ST.rAl) {
      if (al.ativo !== base || !/-USD$/.test(al.motor || "") || feitos[al.id]) continue;
      const passou = al.lado === "acima" ? preco >= +al.limite : al.lado === "abaixo" ? preco <= +al.limite : false;
      if (!passou) continue;
      feitos[al.id] = 1; // uma vez por sessão do app; o motor não marca nada
      const texto = base + (al.lado === "acima" ? " passou de US$ " : " caiu abaixo de US$ ") + (+al.limite).toLocaleString("pt-BR") +
        ": agora US$ " + preco.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + ".";
      toast(texto);
      if ("Notification" in window && Notification.permission === "granted" && "serviceWorker" in navigator) {
        navigator.serviceWorker.ready.then((reg) => reg.showNotification("Koiward", { body: texto, tag: "alerta-" + al.id })).catch(() => {});
      }
    }
    try { sessionStorage.setItem(DISPAROU, JSON.stringify(feitos)); } catch { /* sem guardar: pode avisar de novo */ }
  }
  // Convite para cadastrar a chave grátis do CoinGecko (plano Demo, criada pela própria pessoa).
  let conviteChave = null;
  function oferecerChaveCripto() {
    const temAlertaCripto = (ST.rAl || []).some((a) => /-USD$/.test(a.motor || ""));
    if (temChaveCripto || !temAlertaCripto) { if (conviteChave) { conviteChave.remove(); conviteChave = null; mostrarFaixa(faixaTexto.textContent); } return; }
    if (conviteChave) return;
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "Alertas de cripto com o app fechado";
    b.style.cssText = "margin-left:8px;font:inherit;padding:2px 10px;border-radius:8px;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer";
    b.addEventListener("click", async () => {
      const chave = (window.prompt(
        "Os alertas de cripto com o Koiward fechado usam a sua chave grátis do CoinGecko (plano Demo). " +
        "Crie em coingecko.com/en/api/pricing e cole aqui. Ela fica guardada cifrada e serve só para os seus alertas.") || "").trim();
      if (!chave) return;
      if (!/^[A-Za-z0-9_-]{10,80}$/.test(chave)) { toast("Essa chave não parece do CoinGecko."); return; }
      b.disabled = true;
      try {
        await api("POST", "/api/fontes", { catalogo: "coingecko-usd", chave });
        temChaveCripto = true;
        toast("Pronto: os alertas de cripto também chegam com o app fechado.");
        carregar();
      } catch (e) { b.disabled = false; toast("Não consegui guardar a chave: " + e.message); }
    });
    conviteChave = b;
    faixaConvite.append(b);
    faixa.hidden = false;
  }

  // ---------- lançamentos do ativo: corrigir e apagar ----------
  // O desenho ainda não tem a lista de lançamentos. Até ter, a ponte põe um
  // quadro simples no fim da página do ativo, com Corrigir e Apagar. O motor
  // refaz a posição e recusa o que deixaria uma venda maior que a posição.
  const lancamentosDe = new Map(); // ativo -> lista do motor (ou "carregando")
  function quadroLancamentos() {
    if (!usuario || !ST.real || !String(ST.r || "").startsWith("ativo-")) return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-lanc")) return;
    const ativo = ST.r.slice(6).toUpperCase();
    const lista = lancamentosDe.get(ativo);
    if (lista === undefined) {
      lancamentosDe.set(ativo, "carregando");
      api("GET", "/api/lancamentos?ativo=" + encodeURIComponent(ativo))
        .then((j) => { lancamentosDe.set(ativo, j.lancamentos || []); quadroLancamentos(); })
        .catch(() => lancamentosDe.delete(ativo));
      return;
    }
    if (lista === "carregando" || !lista.length) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-lanc";
    caixa.className = "surf";
    caixa.style.marginTop = "14px";
    const h = document.createElement("h2");
    h.textContent = "Seus lançamentos de " + ativo;
    caixa.append(h);
    for (const l of lista) {
      const linha = document.createElement("div");
      linha.className = "row between";
      linha.style.cssText = "gap:8px;margin-top:10px;flex-wrap:wrap";
      const texto = document.createElement("span");
      const d = l.data.split("-").reverse().join("/");
      texto.textContent = d + ": " + l.tipo + " de " + l.quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 8 }) + " a " +
        (l.moeda === "BRL" ? "R$ " : "US$ ") + l.preco.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
      const botoes = document.createElement("span");
      botoes.className = "row";
      botoes.style.gap = "6px";
      const corrigir = document.createElement("button");
      corrigir.type = "button"; corrigir.className = "btn sm"; corrigir.textContent = "Corrigir";
      corrigir.addEventListener("click", async () => {
        const q = window.prompt("Quantidade (use vírgula ou ponto para decimais):", String(l.quantidade).replace(".", ","));
        if (q === null) return;
        const pr = window.prompt("Preço por unidade em " + (l.moeda === "BRL" ? "reais" : "dólares") + ":", String(l.preco).replace(".", ","));
        if (pr === null) return;
        const quantidade = num(q), preco = num(pr);
        if (!(quantidade > 0) || !(preco > 0)) { toast("Quantidade e preço precisam ser maiores que zero."); return; }
        try { await api("PATCH", "/api/lancamentos/" + l.id, { quantidade, preco }); toast("Lançamento corrigido."); depoisDeMudar(ativo); }
        catch (e) { toast("O motor não aceitou: " + e.message); }
      });
      const apagar = document.createElement("button");
      apagar.type = "button"; apagar.className = "btn sm q"; apagar.textContent = "Apagar";
      apagar.addEventListener("click", async () => {
        if (!window.confirm("Apagar " + texto.textContent + "? A posição é refeita sem ele. Não dá para desfazer.")) return;
        try { await api("DELETE", "/api/lancamentos/" + l.id); toast("Lançamento apagado."); depoisDeMudar(ativo); }
        catch (e) { toast("O motor não aceitou: " + e.message); }
      });
      botoes.append(corrigir, apagar);
      linha.append(texto, botoes);
      caixa.append(linha);
    }
    main.append(caixa);
  }
  function depoisDeMudar(ativo) {
    lancamentosDe.delete(ativo);
    const a = A[ativo];
    if (a) { a.real = 0; a.pede = 0; } // a posição mudou: recota e recalcula
    carregar();
  }
  // ---------- imposto de renda (estimativa do motor, na página da Carteira) ----------
  let ir = null; // resposta de /api/ir, ou "carregando"
  const brl = (v) => "R$ " + Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dataBr = (iso) => String(iso).split("-").reverse().join("/");
  const NOME_MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  // ---------- várias carteiras e contas ----------
  // "todas" mostra tudo junto; uma carteira mostra só as posições dela. O imposto
  // e o histórico somam todas (a Receita junta todas as corretoras).
  const CHAVE_CART = "koiward-carteira";
  let carteiraAtual = localStorage.getItem(CHAVE_CART) || "todas";
  let carteiras = null; // lista do motor, "carregando" ou null
  const carteiraDeLancar = () => (carteiraAtual === "todas" ? "principal" : carteiraAtual);
  const nomeDaCarteira = (id) => (Array.isArray(carteiras) && carteiras.find((c) => c.id === id)?.nome) || (id === "principal" ? "Principal" : id);

  function seletorCarteira() {
    if (!usuario || !ST.real || ST.r !== "carteira") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-cart")) return;
    if (carteiras === null) {
      carteiras = "carregando";
      api("GET", "/api/carteiras").then((j) => {
        carteiras = j.carteiras;
        if (carteiraAtual !== "todas" && !carteiras.some((c) => c.id === carteiraAtual)) { mudarCarteira("todas"); return; }
        const velho = document.getElementById("tw-cart"); if (velho) velho.remove();
        seletorCarteira();
      }).catch(() => { carteiras = null; });
      return;
    }
    if (!Array.isArray(carteiras)) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-cart";
    caixa.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:12px";
    const rotulo = document.createElement("label");
    rotulo.className = "sub small";
    rotulo.textContent = "Carteira";
    const sel = document.createElement("select");
    sel.className = "btn sm";
    sel.setAttribute("aria-label", "Escolher carteira");
    const opc = (valor, texto) => { const o = document.createElement("option"); o.value = valor; o.textContent = texto; sel.append(o); };
    opc("todas", "Todas juntas");
    for (const c of carteiras) opc(c.id, c.nome + (c.instituicao && c.instituicao !== c.nome ? " · " + c.instituicao : ""));
    opc("+nova", "Nova carteira ou conta…");
    sel.value = carteiraAtual;
    sel.addEventListener("change", async () => {
      if (sel.value !== "+nova") { mudarCarteira(sel.value); return; }
      sel.value = carteiraAtual;
      const nome = (window.prompt("Nome da carteira (ex.: Aposentadoria, Filhos, Day trade):") || "").trim();
      if (!nome) return;
      const instituicao = (window.prompt("Corretora ou banco (opcional):") || "").trim();
      try { const c = await api("POST", "/api/carteiras", { nome, instituicao: instituicao || undefined }); carteiras = null; mudarCarteira(c.id); }
      catch (e) { toast("O motor não aceitou: " + e.message); }
    });
    rotulo.append(" ", sel);
    caixa.append(rotulo);
    const atual = carteiras.find((c) => c.id === carteiraAtual);
    if (atual && atual.id !== "principal") {
      const ren = document.createElement("button");
      ren.type = "button"; ren.className = "btn sm"; ren.textContent = "Renomear";
      ren.addEventListener("click", async () => {
        const nome = (window.prompt("Novo nome:", atual.nome) || "").trim();
        if (!nome) return;
        try { await api("PATCH", "/api/carteiras/" + atual.id, { nome }); carteiras = null; render(); } catch (e) { toast("O motor não aceitou: " + e.message); }
      });
      caixa.append(ren);
      if (!atual.lancamentos && !atual.proventos) {
        const ap = document.createElement("button");
        ap.type = "button"; ap.className = "btn sm"; ap.textContent = "Apagar";
        ap.addEventListener("click", async () => {
          if (!window.confirm("Apagar a carteira " + atual.nome + "? Ela está vazia.")) return;
          try { await api("DELETE", "/api/carteiras/" + atual.id); carteiras = null; mudarCarteira("todas"); } catch (e) { toast("O motor não aceitou: " + e.message); }
        });
        caixa.append(ap);
      }
    }
    if (carteiraAtual !== "todas") {
      const nota = document.createElement("span");
      nota.className = "sub small";
      nota.textContent = "O que você lançar agora vai para esta carteira. Proventos e imposto somam todas.";
      caixa.append(nota);
    }
    main.prepend(caixa);
  }

  function mudarCarteira(id) {
    carteiraAtual = id;
    localStorage.setItem(CHAVE_CART, id);
    carregar();
  }

  // ---------- busca de ativos (com as chaves da pessoa, quando houver) ----------
  function quadroBusca() {
    if (!usuario || !ST.real || ST.r !== "carteira") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-busca")) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-busca";
    caixa.style.marginBottom = "12px";
    const campo = document.createElement("input");
    campo.type = "search";
    campo.placeholder = "Buscar ativo por nome ou código";
    campo.setAttribute("aria-label", "Buscar ativo por nome ou código");
    campo.style.cssText = "width:100%;padding:8px 10px;border-radius:8px;border:1px solid var(--line,#333);background:var(--s1,transparent);color:var(--ink,inherit);font:inherit";
    const lista = document.createElement("div");
    lista.setAttribute("role", "list");
    let espera = null, pedido = 0;
    campo.addEventListener("input", () => {
      clearTimeout(espera);
      const q = campo.value.trim();
      if (q.length < 2) { lista.replaceChildren(); return; }
      espera = setTimeout(async () => {
        const meu = ++pedido;
        try {
          const r = await api("GET", "/api/busca?q=" + encodeURIComponent(q));
          if (meu === pedido) mostrarBusca(lista, r);
        } catch (e) { if (meu === pedido) { lista.replaceChildren(); const x = document.createElement("p"); x.className = "sub small"; x.textContent = e.message; lista.append(x); } }
      }, 350);
    });
    caixa.append(campo, lista);
    const cart = main.querySelector("#tw-cart");
    if (cart) cart.after(caixa); else main.prepend(caixa);
  }

  function mostrarBusca(lista, r) {
    lista.replaceChildren();
    for (const x of r.resultados) {
      const linha = document.createElement("button");
      linha.type = "button";
      linha.setAttribute("role", "listitem");
      linha.style.cssText = "display:flex;justify-content:space-between;gap:8px;width:100%;text-align:left;padding:8px 4px;background:none;border:0;border-bottom:1px solid var(--line,#333);color:inherit;font:inherit;cursor:pointer";
      const esq = document.createElement("span");
      const cod = document.createElement("strong"); cod.textContent = x.ativo;
      esq.append(cod, " " + [x.nome, x.mercado, x.setor].filter(Boolean).join(" · "));
      const dir = document.createElement("span");
      dir.className = "sub small";
      dir.textContent = x.fechamento != null ? "fechou " + brl(x.fechamento) : x.ranking ? "#" + x.ranking + " em valor de mercado" + (x.cotavel ? "" : " · sem cotação ainda") : "";
      linha.append(esq, dir);
      linha.addEventListener("click", () => {
        const a = garantirAtivo(x.ativo, x.mercado === "B3" ? "BRL" : "USD");
        if (x.nome) a.n = x.nome;
        cotar([x.ativo]).then(() => render());
        location.hash = "ativo-" + x.ativo.toLowerCase();
      });
      lista.append(linha);
    }
    const nota = [r.resultados.length ? "" : "Nada encontrado.", ...(r.avisos || []), r.atribuicao || ""].filter(Boolean).join(" ");
    if (nota) { const e = document.createElement("p"); e.className = "sub small"; e.style.marginTop = "6px"; e.textContent = nota; lista.append(e); }
  }

  // ---------- histórico: foto do dia e comparação com CDI, IPCA e dólar ----------
  // Uma foto por dia com o valor da carteira, mandada depois que tudo foi cotado.
  // Se algum ativo ficou sem cotação (contado pelo custo), a foto não sai: ela mentiria.
  function fotografar() {
    if (carteiraAtual !== "todas") return; // a foto do dia é da carteira inteira
    if (typeof window.TW.totais !== "function" || !Object.keys(POS).length) return;
    if (Object.keys(POS).some((t) => !A[t] || A[t].porCusto)) return;
    const t = window.TW.totais();
    const caixa = t.r.filter((x) => !x.ign);
    const valor = caixa.reduce((s, x) => s + x.v, 0), investido = caixa.reduce((s, x) => s + x.c, 0);
    if (!(valor > 0) || !Number.isFinite(investido)) return;
    api("POST", "/api/historico", { valor, investido }).then(() => {
      // A comparação pode ter sido pedida antes de a foto chegar: pede de novo com ela.
      historico = null;
      const velho = document.getElementById("tw-hist");
      if (velho) { velho.remove(); quadroHistorico(); }
    }).catch(() => { /* fica para a próxima vez que abrir */ });
  }

  let historico = null; // resposta do motor, "carregando" ou null
  const CORES = { carteira: "var(--sig,#e5484d)", cdi: "var(--c2,#3e9b6e)", ipca: "var(--c3,#c98a2b)", dolar: "var(--c4,#5b7fd6)", investido: "var(--mute,#888)" };
  const NOMES = { carteira: "Sua carteira", cdi: "Mesmos aportes no CDI", ipca: "Corrigidos pelo IPCA", dolar: "Em dólar", investido: "Dinheiro posto" };

  function quadroHistorico() {
    if (!usuario || !ST.real || ST.r !== "carteira" || carteiraAtual !== "todas") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-hist")) return;
    // O lugar fica reservado já, para o quadro não cair embaixo dos outros quando a resposta chegar.
    const caixa = document.createElement("div");
    caixa.id = "tw-hist";
    caixa.className = "surf";
    caixa.style.marginTop = "14px";
    caixa.hidden = true;
    main.append(caixa);
    const desenhar = () => { if (caixa.isConnected) preencherHistorico(caixa); };
    if (historico === null) {
      historico = "carregando";
      api("GET", "/api/historico").then((j) => { historico = j; desenhar(); }).catch(() => { historico = null; });
      return;
    }
    if (historico !== "carregando") desenhar();
  }

  function preencherHistorico(caixa) {
    const h = historico, pts = h.comparacao.pontos;
    if (!pts.length) return; // sem lançamentos, nada a comparar
    caixa.replaceChildren();
    caixa.hidden = false;
    const p = (texto, cls) => { const e = document.createElement("p"); e.textContent = texto; if (cls) e.className = cls; e.style.marginTop = "8px"; caixa.append(e); return e; };
    const titulo = document.createElement("h2");
    titulo.textContent = "Sua carteira contra CDI, IPCA e dólar";
    caixa.append(titulo);
    const fim = pts.at(-1);
    const t = typeof window.TW.totais === "function" ? window.TW.totais() : null;
    const agoraVale = t ? t.r.filter((x) => !x.ign).reduce((s, x) => s + x.v, 0) : null;
    p("Desde " + dataBr(pts[0].data) + ", você pôs " + brl(fim.investido) + " na carteira (compras menos vendas e proventos recebidos)." +
      (agoraVale > 0 ? " Hoje ela vale " + brl(agoraVale) + "." : ""));
    p("Os mesmos valores, nas mesmas datas, valeriam hoje: no CDI " + brl(fim.cdi) + "; corrigidos pelo IPCA " + brl(fim.ipca) +
      (fim.dolar != null ? "; em dólar " + brl(fim.dolar) : "") + ".");
    if (h.periodos) caixa.append(quadroPeriodos(h.periodos));
    caixa.append(grafico(pts, h.fotos));
    if (h.risco) caixa.append(quadroRisco(h.risco));
    const ult = [h.comparacao.ultimoCdi && "CDI até " + dataBr(h.comparacao.ultimoCdi),
      h.comparacao.ultimoIpca && "IPCA até " + NOME_MES[+h.comparacao.ultimoIpca.slice(5, 7) - 1] + "/" + h.comparacao.ultimoIpca.slice(0, 4) + " (o de cada mês sai no seguinte)"].filter(Boolean).join("; ");
    p((ult ? ult + ". " : "") + (h.fotos.length
      ? "A linha da carteira começa em " + dataBr(h.fotos[0].data) + ", o primeiro dia em que o Koiward a guardou com cotações; ganha um ponto por dia em que você abre o app."
      : "A linha da carteira aparece a partir de hoje: o Koiward guarda um ponto por dia em que você abre o app com cotações.") +
      (h.fonte ? " Fonte dos índices: " + h.fonte + "." : ""), "sub small");
    for (const a of h.avisos || []) p(a, "sub small");
  }

  // Risco: quanto a carteira oscila, a pior queda e o retorno acima do CDI por ponto de oscilação.
  function quadroRisco(r) {
    const bloco = document.createElement("section");
    bloco.style.cssText = "margin-top:18px;padding-top:16px;border-top:1px solid var(--line)";
    bloco.setAttribute("aria-label", "Risco da carteira");
    const hd = document.createElement("div"); hd.className = "hd";
    const h = document.createElement("h3"); h.textContent = "Quanto ela balança";
    const per = document.createElement("span"); per.className = "lbl"; per.textContent = dataBr(r.desde) + " a " + dataBr(r.ate);
    hd.append(h, per); bloco.append(hd);
    const n = (v) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const kv = document.createElement("div"); kv.className = "kv"; kv.style.gridTemplateColumns = "repeat(auto-fit,minmax(150px,1fr))";
    const item = (rotulo, valor, legenda, cls) => {
      const d = document.createElement("div");
      const a = document.createElement("span"); a.textContent = rotulo;
      const b = document.createElement("strong"); b.textContent = valor; if (cls) b.className = cls;
      const c = document.createElement("span"); c.textContent = legenda;
      d.append(a, b, c); kv.append(d);
    };
    item("Oscilação no ano", n(r.volatilidade) + "%", "volatilidade");
    item("Pior queda", r.piorQueda ? n(r.piorQueda.pct) + "%" : "nenhuma", r.piorQueda ? dataBr(r.piorQueda.pico) + " a " + dataBr(r.piorQueda.vale) : "desde " + dataBr(r.desde), r.piorQueda ? "dn" : null);
    item("Abaixo do pico", r.abaixoDoPico < 0 ? n(-r.abaixoDoPico) + "%" : "no pico", r.abaixoDoPico < 0 ? "hoje, contra o ponto mais alto" : "hoje é o ponto mais alto");
    if (r.sharpe != null) item("Ganho por oscilação", n(r.sharpe), n(r.retornoAnual) + "% ao ano contra " + n(r.cdiAnual) + "% do CDI (índice de Sharpe)", r.sharpe > 0 ? "up" : r.sharpe < 0 ? "dn" : null);
    bloco.append(kv);
    const nota = document.createElement("p"); nota.className = "note"; nota.style.marginTop = "12px";
    nota.textContent = "Em cerca de 2 de cada 3 anos, o resultado fica a menos de uma oscilação da média. " +
      (r.sharpe != null ? "Ganho por oscilação acima de 0 quer dizer que rendeu mais que o CDI. " : "") +
      "Base: " + r.fotos + " dias guardados, sem contar aportes. Mede o passado; não diz o que fazer.";
    bloco.append(nota);
    return bloco;
  }

  // Rentabilidade por período: % pelo tempo (TWR, o dinheiro que entra não conta como ganho) e ganho em reais.
  function quadroPeriodos(per) {
    const grade = document.createElement("div");
    grade.style.cssText = "display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:10px";
    const nomes = { hoje: "Hoje", mes: "No mês", ano: "No ano", inicio: "Desde o início" };
    let algum = false;
    for (const k of ["hoje", "mes", "ano", "inicio"]) {
      const c = document.createElement("div");
      const r = per[k];
      const t = document.createElement("div"); t.className = "sub small"; t.textContent = nomes[k];
      const v = document.createElement("div"); v.style.cssText = "font-weight:600;font-variant-numeric:tabular-nums";
      const g = document.createElement("div"); g.className = "sub small"; g.style.fontVariantNumeric = "tabular-nums";
      if (r) {
        algum = true;
        v.textContent = (r.retorno > 0 ? "+" : "") + r.retorno.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
        g.textContent = (r.ganho < 0 ? "−" : "+") + brl(Math.abs(r.ganho)) + (r.parcial ? " desde " + dataBr(r.desde) : "");
      } else { v.textContent = "—"; g.textContent = "falta histórico"; }
      c.append(t, v, g);
      grade.append(c);
    }
    const bloco = document.createElement("div");
    bloco.append(grade);
    const nota = document.createElement("p");
    nota.className = "sub small"; nota.style.marginTop = "6px";
    nota.textContent = algum
      ? "Percentual pelo tempo (TWR): o dinheiro que você põe ou tira não conta como ganho nem perda. Em reais: valor de agora menos o do começo do período, sem o que entrou."
      : "Os percentuais por período aparecem a partir do segundo dia em que o Koiward guardar a carteira com cotações.";
    bloco.append(nota);
    return bloco;
  }

  // Gráfico de linhas simples em SVG, nas cores do tema escolhido.
  function grafico(pts, fotos) {
    const NS = "http://www.w3.org/2000/svg", L = 320, A_ = 150, M = 4;
    const series = { investido: pts.map((x) => [x.data, x.investido]), cdi: pts.map((x) => [x.data, x.cdi]),
      ipca: pts.map((x) => [x.data, x.ipca]), dolar: pts.filter((x) => x.dolar != null).map((x) => [x.data, x.dolar]),
      carteira: fotos.map((f) => [f.data, f.valor]) };
    const dias = (d) => Date.parse(d) / 86400000;
    const x0 = dias(pts[0].data), x1 = Math.max(dias(pts.at(-1).data), x0 + 1);
    const todos = Object.values(series).flat().map((v) => v[1]);
    let y0 = Math.min(...todos), y1 = Math.max(...todos);
    if (y1 - y0 < 1) { y0 -= 1; y1 += 1; }
    const px = (d) => M + ((dias(d) - x0) / (x1 - x0)) * (L - 2 * M);
    const py = (v) => A_ - M - ((v - y0) / (y1 - y0)) * (A_ - 2 * M);
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${L} ${A_}`);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Gráfico do valor da carteira e dos mesmos aportes no CDI, no IPCA e em dólar");
    svg.style.cssText = "width:100%;height:auto;margin-top:10px;display:block";
    for (const nome of ["investido", "ipca", "dolar", "cdi", "carteira"]) {
      const s = series[nome];
      if (!s.length) continue;
      const linha = document.createElementNS(NS, s.length > 1 ? "polyline" : "circle");
      if (s.length > 1) {
        linha.setAttribute("points", s.map(([d, v]) => px(d).toFixed(1) + "," + py(v).toFixed(1)).join(" "));
        linha.setAttribute("fill", "none");
        linha.setAttribute("stroke-width", nome === "carteira" ? "2.5" : "1.5");
        if (nome === "investido") linha.setAttribute("stroke-dasharray", "4 3");
      } else {
        linha.setAttribute("cx", px(s[0][0]).toFixed(1)); linha.setAttribute("cy", py(s[0][1]).toFixed(1)); linha.setAttribute("r", "3.5");
        linha.style.fill = CORES[nome];
      }
      linha.style.stroke = CORES[nome];
      svg.append(linha);
    }
    const legenda = document.createElement("div");
    legenda.className = "sub small";
    legenda.style.cssText = "display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:6px";
    for (const nome of ["carteira", "cdi", "ipca", "dolar", "investido"]) {
      if (!series[nome].length) continue;
      const item = document.createElement("span");
      const marca = document.createElement("span");
      marca.style.cssText = "display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px;background:" + CORES[nome];
      item.append(marca, NOMES[nome]);
      legenda.append(item);
    }
    const eixo = document.createElement("div");
    eixo.className = "sub small";
    eixo.style.cssText = "display:flex;justify-content:space-between;margin-top:2px";
    const ini = document.createElement("span"), meio = document.createElement("span"), fimE = document.createElement("span");
    ini.textContent = dataBr(pts[0].data); fimE.textContent = dataBr(pts.at(-1).data);
    meio.textContent = "de " + brl(y0) + " a " + brl(y1);
    eixo.append(ini, meio, fimE);
    const bloco = document.createElement("div");
    bloco.append(svg, eixo, legenda);
    return bloco;
  }

  function quadroIR() {
    if (!usuario || !ST.real || ST.r !== "carteira") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-ir")) return;
    if (ir === null) {
      ir = "carregando";
      api("GET", "/api/ir").then((j) => { ir = j; quadroIR(); }).catch(() => { ir = null; });
      return;
    }
    if (ir === "carregando" || (!ir.meses.length && !ir.semClasse.length)) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-ir";
    caixa.className = "surf";
    caixa.style.marginTop = "14px";
    const p = (texto, cls) => { const e = document.createElement("p"); e.textContent = texto; if (cls) e.className = cls; e.style.marginTop = "8px"; caixa.append(e); return e; };
    const h = document.createElement("h2");
    h.textContent = "Imposto de renda (estimativa)";
    caixa.append(h);
    for (const m of ir.meses.slice(-12).reverse()) {
      const [a, mm] = m.mes.split("-");
      const partes = [];
      if (m.acoes.vendas) partes.push("vendas de ações " + brl(m.acoes.vendas) + (m.acoes.isento ? " (isentas, até R$ 20 mil)" : ""));
      if (m.daytrade.ganho) partes.push("day trade " + brl(m.daytrade.ganho));
      if (m.fii.ganho) partes.push("FII " + brl(m.fii.ganho));
      if (m.imposto) partes.push("imposto " + brl(m.imposto) + ", menos " + brl(m.irrf) + " retido na fonte");
      if (m.darf6015.valor) partes.push("DARF 6015 de " + brl(m.darf6015.valor) + " até " + dataBr(m.darf6015.vence));
      else if (m.darf6015.acumulaParaOProximo) partes.push(brl(m.darf6015.acumulaParaOProximo) + " ficam para o mês seguinte (DARF abaixo de R$ 10)");
      if (m.cripto.vendas) partes.push("cripto: vendas " + brl(m.cripto.vendas) + (m.cripto.isento ? " (isentas, até R$ 35 mil)" : ", imposto " + brl(m.cripto.imposto) + (m.cripto.darf4600.valor ? ", DARF 4600 até " + dataBr(m.cripto.darf4600.vence) : "")));
      if (!partes.length) partes.push("sem vendas");
      p(NOME_MES[+mm - 1] + "/" + a + ": " + partes.join("; ") + ".");
    }
    const pr = ir.prejuizos;
    if (pr.comum || pr.daytrade || pr.fii) {
      p("Prejuízo a compensar: " + [pr.comum && "comum " + brl(pr.comum), pr.daytrade && "day trade " + brl(pr.daytrade), pr.fii && "FII " + brl(pr.fii)].filter(Boolean).join(", ") + ".");
    }
    for (const e of ir.exterior) p("Exterior em " + e.ano + ": ganho " + brl(e.ganho) + ", cerca de " + brl(e.imposto15) + " de imposto na declaração anual (15%).");
    for (const ativo of ir.semClasse) {
      const linha = p(ativo + " termina em 11 e pode ser FII, ETF ou unit. ");
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn sm"; b.textContent = "Dizer o que é";
      b.addEventListener("click", async () => {
        const r = (window.prompt(ativo + " é FII, ETF ou unit? Escreva uma das três palavras.") || "").trim().toLowerCase();
        const classe = { fii: "fii", etf: "etf", unit: "unit" }[r];
        if (!classe) { if (r) toast("Escreva FII, ETF ou unit."); return; }
        try { await api("POST", "/api/ir/classe", { ativo, classe }); ir = null; render(); }
        catch (e) { toast("O motor não aceitou: " + e.message); }
      });
      linha.append(b);
    }
    for (const a of ir.avisos) p(a, "sub small");
    p(ir.aviso + " Regras: Lei 11.033/2004, IN RFB 1.585/2015 e Perguntas e Respostas IRPF 2026.", "sub small");
    main.append(caixa);
  }

  // ---------- proventos: dividendos, JCP, rendimentos de FII ----------
  let proventos = null; // resposta do motor, "carregando" ou null
  const NOME_PROV = { dividendo: "dividendo", jcp: "JCP", rendimento: "rendimento", juros: "juros", outro: "outro" };

  async function importarProventos(abas) {
    const { proventos: lista, ignoradas } = window.KoiwardXlsx.lerMovimentacao(abas);
    if (!lista.length) { toast("Não achei dividendos, JCP ou rendimentos já pagos neste arquivo."); return; }
    const total = lista.reduce((s, x) => s + x.valor, 0);
    const datas = lista.map((x) => x.data).sort();
    const msg = "Achei " + lista.length + " proventos de " + dataBr(datas[0]) + " a " + dataBr(datas.at(-1)) + ", somando " + brl(total) + "." +
      (ignoradas.length ? " " + ignoradas.length + " linhas de outros eventos (desdobro, bonificação, transferências, valores ainda sem preço) ficam de fora." : "") +
      " Os que já estiverem no Koiward não entram de novo. Importar?";
    if (!window.confirm(msg)) return;
    const r = await api("POST", "/api/proventos/lote", { proventos: lista, origem: "b3", carteira: carteiraDeLancar() });
    toast(r.importados + " proventos importados" + (r.repetidos ? ", " + r.repetidos + " já estavam aqui" : "") + ".");
    proventos = null; historico = null;
    render();
  }

  function quadroProventos() {
    if (!usuario || !ST.real || ST.r !== "carteira") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-prov")) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-prov";
    caixa.className = "surf";
    caixa.style.marginTop = "14px";
    main.append(caixa);
    const desenhar = () => { if (caixa.isConnected) preencherProventos(caixa); };
    if (proventos === null) {
      proventos = "carregando";
      api("GET", "/api/proventos").then((j) => { proventos = j; desenhar(); }).catch(() => { proventos = null; });
    }
    desenhar();
  }

  function preencherProventos(caixa) {
    caixa.replaceChildren();
    const p = (texto, cls) => { const e = document.createElement("p"); e.textContent = texto; if (cls) e.className = cls; e.style.marginTop = "8px"; caixa.append(e); return e; };
    const titulo = document.createElement("h2");
    titulo.textContent = "Proventos";
    caixa.append(titulo);
    if (proventos === "carregando" || proventos === null) { p("Carregando…", "sub small"); return; }
    const { resumo, proximos } = proventos;
    const recebidos = proventos.proventos.filter((x) => !proximos.some((y) => y.id === x.id));
    const em = (m) => Object.entries(m || {}).map(([moeda, v]) => (moeda === "BRL" ? brl(v.total ?? v) : moeda + " " + Number(v.total ?? v).toFixed(2))).join(" + ");
    if (!proventos.proventos.length) {
      p("Nenhum provento ainda. Lance um à mão ou importe o extrato de Movimentação da B3 (no quadro Importar da B3).", "sub small");
    } else {
      p("Nos últimos 12 meses: " + (em(resumo.ultimos12) || brl(0)) + ".");
      const meses = Object.keys(resumo.porMes.BRL || {}).sort().slice(-6);
      if (meses.length) p("Por mês: " + meses.map((m) => NOME_MES[+m.slice(5, 7) - 1] + "/" + m.slice(2, 4) + " " + brl(resumo.porMes.BRL[m])).join(" · ") + ".");
      const porAtivo = Object.entries(resumo.porAtivo.BRL || {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
      if (porAtivo.length) p("Quem mais pagou: " + porAtivo.map(([a, v]) => a + " " + brl(v)).join(" · ") + ".");
    }
    if (proximos.length) {
      p("A receber: " + proximos.map((x) => dataBr(x.data) + " " + x.ativo + " " + NOME_PROV[x.tipo] + " " + (x.moeda === "BRL" ? brl(x.valor) : x.moeda + " " + x.valor)).join(" · ") + ".");
    }
    for (const x of recebidos.slice(-5).reverse()) {
      const linha = p(dataBr(x.data) + " · " + x.ativo + " · " + NOME_PROV[x.tipo] + " · " + (x.moeda === "BRL" ? brl(x.valor) : x.moeda + " " + x.valor) + " ", "sub small");
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn sm"; b.textContent = "Apagar";
      b.addEventListener("click", async () => {
        if (!window.confirm("Apagar o provento de " + x.ativo + " de " + dataBr(x.data) + "?")) return;
        try { await api("DELETE", "/api/proventos/" + x.id); proventos = null; historico = null; render(); }
        catch (e) { toast("O motor não aceitou: " + e.message); }
      });
      linha.append(b);
    }
    const novo = document.createElement("button");
    novo.type = "button"; novo.className = "btn sm"; novo.style.marginTop = "10px"; novo.textContent = "Lançar provento";
    novo.addEventListener("click", lancarProvento);
    caixa.append(novo);
    p("Valor como caiu na conta (o JCP já vem com imposto retido: 15% até 2025, 17,5% desde 2026). Data futura entra em \"A receber\".", "sub small");
  }

  async function lancarProvento() {
    const ativo = (window.prompt("Código do ativo (ex.: PETR4, HGLG11):") || "").trim().toUpperCase();
    if (!ativo) return;
    const t = (window.prompt("Tipo: dividendo, JCP, rendimento ou juros?", "dividendo") || "").trim().toLowerCase();
    const tipo = { dividendo: "dividendo", jcp: "jcp", rendimento: "rendimento", juros: "juros" }[t];
    if (!tipo) { if (t) toast("Escreva dividendo, JCP, rendimento ou juros."); return; }
    const d = (window.prompt("Data do pagamento (dd/mm/aaaa):", dataBr(hoje())) || "").trim();
    const data = window.KoiwardXlsx ? window.KoiwardXlsx.data(d) : null;
    if (!data) { if (d) toast("Data no formato dd/mm/aaaa."); return; }
    const valor = num(window.prompt("Valor recebido, em reais:") || "");
    if (!(valor > 0)) return;
    try { await api("POST", "/api/proventos", { ativo, tipo, data, valor, moeda: "BRL", carteira: carteiraDeLancar() }); proventos = null; historico = null; render(); toast("Provento lançado."); }
    catch (e) { toast("O motor não aceitou: " + e.message); }
  }

  // ---------- importar o extrato de Negociação da B3 (arquivo .xlsx da Área do Investidor) ----------
  // O arquivo é lido no próprio celular (app/xlsx.js); só as operações vão ao motor.
  function quadroImportar() {
    if (!usuario || !ST.real || ST.r !== "carteira" || !window.KoiwardXlsx) return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-b3")) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-b3";
    caixa.className = "surf";
    caixa.style.marginTop = "14px";
    const h = document.createElement("h2");
    h.textContent = "Importar da B3";
    const p = document.createElement("p");
    p.className = "sub small";
    p.style.marginTop = "6px";
    p.textContent = "Na Área do Investidor (investidor.b3.com.br), abra Extratos, escolha Negociação (compras e vendas) ou Movimentação (proventos), " +
      "o período, e baixe em Excel. Depois escolha o arquivo aqui. Ele é lido neste aparelho; só as operações e os proventos vão para a sua carteira.";
    const entrada = document.createElement("input");
    entrada.type = "file";
    entrada.accept = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    entrada.style.marginTop = "10px";
    entrada.addEventListener("change", async () => {
      const arq = entrada.files && entrada.files[0];
      entrada.value = "";
      if (!arq) return;
      try {
        const abas = await window.KoiwardXlsx.lerXlsx(await arq.arrayBuffer());
        if (window.KoiwardXlsx.tipoDeExtrato(abas) === "movimentacao") { await importarProventos(abas); return; }
        const { lancamentos, ignoradas } = window.KoiwardXlsx.lerNegociacao(abas);
        if (!lancamentos.length) { toast("Não achei compras ou vendas no mercado à vista neste arquivo."); return; }
        const datas = lancamentos.map((l) => l.data).sort();
        const compras = lancamentos.filter((l) => l.tipo === "compra").length;
        const resumo = "Achei " + lancamentos.length + " operações de " + dataBr(datas[0]) + " a " + dataBr(datas.at(-1)) + ": " +
          compras + " compras e " + (lancamentos.length - compras) + " vendas." +
          (ignoradas.length ? " " + ignoradas.length + " linhas de opções, futuros ou termo ficam de fora." : "") +
          " O extrato não traz corretagem; as que já estiverem no Koiward não entram de novo. Importar?";
        if (!window.confirm(resumo)) return;
        const insts = [...new Set(lancamentos.map((l) => l.instituicao).filter(Boolean))];
        const porInstituicao = insts.length > 1 && window.confirm("O extrato tem operações em " + insts.length + " corretoras (" + insts.join(", ") +
          "). Separar uma carteira para cada corretora? (Cancelar põe tudo na carteira " + nomeDaCarteira(carteiraDeLancar()) + ".)");
        const r = await api("POST", "/api/lancamentos/lote", { lancamentos, origem: "b3", carteira: carteiraDeLancar(), porInstituicao });
        toast(r.importados + " operações importadas" + (r.repetidos ? ", " + r.repetidos + " já estavam aqui" : "") + ".");
        lancamentosDe.clear();
        carregar();
      } catch (e) { toast("Não consegui importar: " + e.message); }
    });
    caixa.append(h, p, entrada);
    main.append(caixa);
  }

  // ---------- metas com simulação de aportes no CDI ----------
  let metas = null;
  const mesAno = (aaaamm) => NOME_MES[+aaaamm.slice(5, 7) - 1] + "/" + aaaamm.slice(0, 4);
  const pct = (v) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";

  function quadroMetas() {
    if (!usuario || !ST.real || ST.r !== "carteira") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-metas")) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-metas";
    caixa.className = "surf";
    caixa.style.marginTop = "14px";
    main.append(caixa);
    const desenhar = () => { if (caixa.isConnected) preencherMetas(caixa); };
    if (metas === null) {
      metas = "carregando";
      api("GET", "/api/metas").then((j) => { metas = j; desenhar(); }).catch(() => { metas = null; });
    }
    desenhar();
  }

  function preencherMetas(caixa) {
    caixa.replaceChildren();
    const p = (texto, cls) => { const e = document.createElement("p"); e.textContent = texto; if (cls) e.className = cls; e.style.marginTop = "8px"; caixa.append(e); return e; };
    const titulo = document.createElement("h2");
    titulo.textContent = "Metas";
    caixa.append(titulo);
    if (metas === "carregando" || metas === null) { p("Carregando…", "sub small"); return; }
    if (!metas.metas.length) p("Nenhuma meta ainda. Uma meta tem valor, prazo e quanto você põe por mês; o Koiward simula no CDI.", "sub small");
    for (const m of metas.metas) {
      const bloco = document.createElement("div");
      bloco.style.marginTop = "12px";
      const nome = document.createElement("div");
      nome.style.fontWeight = "600";
      nome.textContent = m.nome + ": " + brl(m.alvo) + " até " + mesAno(m.prazo);
      bloco.append(nome);
      if (m.simulacao) {
        const feito = Math.max(0, Math.min(1, m.atual / m.alvo));
        const barra = document.createElement("div");
        barra.setAttribute("role", "progressbar");
        barra.setAttribute("aria-valuenow", String(Math.round(feito * 100)));
        barra.setAttribute("aria-valuemin", "0"); barra.setAttribute("aria-valuemax", "100");
        barra.style.cssText = "height:6px;border-radius:3px;background:var(--line,#333);margin-top:6px;overflow:hidden";
        const cheio = document.createElement("div");
        cheio.style.cssText = "height:100%;background:var(--sig,#e5484d);width:" + (feito * 100).toFixed(1) + "%";
        barra.append(cheio);
        bloco.append(barra);
        const sim = m.simulacao;
        const linhas = [
          "Hoje: " + brl(m.atual) + " (" + Math.round(feito * 100) + "%)" + (m.inicial == null ? ", o valor da carteira." : "."),
          "Pondo " + brl(m.aporte) + " por mês no CDI, em " + mesAno(m.prazo) + " seriam " + brl(sim.valorNoPrazo) + " (" + brl(sim.emDinheiroDeHoje) + " em dinheiro de hoje).",
          sim.chega ? "Nesse ritmo, a meta é alcançada no prazo." :
            "Para chegar no prazo, o aporte seria " + (sim.aporteNecessario == null ? "maior que o tempo permite" : brl(sim.aporteNecessario) + " por mês") + "." +
            (sim.mesesParaChegar != null ? " No ritmo de agora, chega em " + mesAno(somarMeses(sim.mesesParaChegar)) + "." : ""),
        ];
        for (const t of linhas) { const e = document.createElement("p"); e.className = "sub small"; e.style.marginTop = "4px"; e.textContent = t; bloco.append(e); }
      }
      const apagar = document.createElement("button");
      apagar.type = "button"; apagar.className = "btn sm"; apagar.style.marginTop = "6px"; apagar.textContent = "Apagar meta";
      apagar.addEventListener("click", async () => {
        if (!window.confirm("Apagar a meta " + m.nome + "?")) return;
        try { await api("DELETE", "/api/metas/" + m.id); metas = null; render(); } catch (e) { toast("O motor não aceitou: " + e.message); }
      });
      bloco.append(apagar);
      caixa.append(bloco);
    }
    const nova = document.createElement("button");
    nova.type = "button"; nova.className = "btn sm"; nova.style.marginTop = "12px"; nova.textContent = "Nova meta";
    nova.addEventListener("click", novaMeta);
    caixa.append(nova);
    if (metas.taxas) p("Simulação com o CDI dos últimos 12 meses (" + pct(metas.taxas.cdi12m) + " ao ano), sem imposto nem taxas" +
      (metas.taxas.ipca12m != null ? ", e a inflação do IPCA de 12 meses (" + pct(metas.taxas.ipca12m) + ")" : "") + ". É conta, não promessa.", "sub small");
    if (metas.aviso) p(metas.aviso, "sub small");
  }

  function somarMeses(n) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  }

  async function novaMeta() {
    const nome = (window.prompt("Nome da meta (ex.: Aposentadoria, Entrada do apartamento):") || "").trim();
    if (!nome) return;
    const alvo = num(window.prompt("Quanto quer juntar, em reais:") || "");
    if (!(alvo > 0)) return;
    const pr = /^(\d{1,2})\/(\d{4})$/.exec((window.prompt("Até quando (mm/aaaa):") || "").trim());
    if (!pr) { toast("Prazo no formato mm/aaaa."); return; }
    const aporte = num(window.prompt("Quanto vai pôr por mês, em reais:", "0") || "0") || 0;
    const ini = (window.prompt("Quanto já tem para esta meta? Deixe vazio para usar o valor da carteira.") || "").trim();
    const corpo = { nome, alvo, prazo: pr[2] + "-" + pr[1].padStart(2, "0"), aporte, ...(ini ? { inicial: num(ini) } : {}) };
    try { await api("POST", "/api/metas", corpo); metas = null; render(); toast("Meta criada."); }
    catch (e) { toast("O motor não aceitou: " + e.message); }
  }

  // ---------- agenda de proventos ----------
  // Com a chave da brapi da pessoa: o que vem por aí, o que já caiu e falta lançar, e os últimos 12 meses.
  let agendaProv = null;
  function quadroAgenda() {
    if (!usuario || !ST.real || ST.r !== "carteira" || carteiraAtual !== "todas") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-agenda")) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-agenda";
    caixa.className = "surf";
    caixa.style.marginTop = "14px";
    caixa.hidden = true;
    main.append(caixa);
    const desenhar = () => { if (caixa.isConnected) preencherAgenda(caixa); };
    if (agendaProv === null) {
      agendaProv = "carregando";
      api("GET", "/api/proventos/agenda").then((j) => { agendaProv = j; desenhar(); }).catch(() => { agendaProv = null; });
    }
    desenhar();
  }

  function preencherAgenda(caixa) {
    caixa.replaceChildren();
    const a = agendaProv;
    if (a === "carregando" || a === null) { caixa.hidden = true; return; }
    const nada = !a.proximos.length && !a.faltando.length && !a.doze.length;
    if (nada && !a.semChave) { caixa.hidden = true; return; }
    caixa.hidden = false;
    const p = (texto, cls) => { const e = document.createElement("p"); e.textContent = texto; if (cls) e.className = cls; e.style.marginTop = "6px"; caixa.append(e); return e; };
    const h = document.createElement("h2"); h.textContent = "Agenda de proventos"; caixa.append(h);
    if (a.semChave) { p("Com a sua chave da brapi (grátis, em Ajustes > Fontes), o Koiward mostra os proventos anunciados com a data-com e os que já caíram e faltam lançar.", "sub small"); return; }
    const nomeTipo = { dividendo: "Dividendo", jcp: "JCP", rendimento: "Rendimento", outro: "Provento" };
    if (a.proximos.length) {
      const s = document.createElement("h3"); s.textContent = "Anunciados"; s.style.marginTop = "12px"; caixa.append(s);
      for (const x of a.proximos) p(x.ativo + " · " + nomeTipo[x.tipo] + ": " + brl(x.liquido) + (x.tipo === "jcp" ? " líquido (" + brl(x.bruto) + " bruto)" : "") +
        (x.pagamento ? ", paga em " + dataBr(x.pagamento) : ", sem data de pagamento") + ". Data-com " + dataBr(x.dataCom) +
        (x.seMantiverAteADataCom ? ", vale para quem tiver as ações ao fim desse dia." : ", com as " + x.quantidade.toLocaleString("pt-BR") + " que você tinha."), "small");
    }
    if (a.faltando.length) {
      const s = document.createElement("h3"); s.textContent = "Já pagos e não lançados"; s.style.marginTop = "12px"; caixa.append(s);
      const total = a.faltando.reduce((t, x) => t + x.liquido, 0);
      p(a.faltando.length + " pagamento" + (a.faltando.length > 1 ? "s" : "") + ", " + brl(total) + " pela quantidade que você tinha em cada data-com:", "small");
      for (const x of a.faltando.slice(0, 8)) p(x.ativo + " · " + nomeTipo[x.tipo] + " · " + dataBr(x.pagamento) + ": " + brl(x.liquido), "sub small");
      if (a.faltando.length > 8) p("e mais " + (a.faltando.length - 8) + ".", "sub small");
      const b = document.createElement("button"); b.type = "button"; b.className = "btn sm"; b.style.marginTop = "8px";
      b.textContent = "Lançar " + (a.faltando.length > 1 ? "os " + a.faltando.length : "este");
      b.addEventListener("click", async () => {
        if (!window.confirm("Lançar " + a.faltando.length + " provento(s), " + brl(total) + " no total? Confira depois com o extrato da corretora.")) return;
        const lista = a.faltando.map((x) => ({ ativo: x.ativo, tipo: x.tipo === "outro" ? "outro" : x.tipo, data: x.pagamento, valor: x.liquido, quantidade: x.quantidade, moeda: "BRL" }));
        try { await api("POST", "/api/proventos/lote", { proventos: lista, origem: "brapi", carteira: "principal" }); agendaProv = null; proventos = null; historico = null; render(); toast("Proventos lançados."); }
        catch (e) { toast("O motor não aceitou: " + e.message); }
      });
      caixa.append(b);
    }
    if (a.doze.length) {
      const s = document.createElement("h3"); s.textContent = "Últimos 12 meses, com a posição de hoje"; s.style.marginTop = "12px"; caixa.append(s);
      const total = a.doze.reduce((t, x) => t + x.valor, 0);
      p("Os proventos pagos nos últimos 12 meses dariam " + brl(total) + " por ano com o que você tem hoje. É o passado, não previsão.", "small");
      for (const x of [...a.doze].sort((u, v) => v.valor - u.valor).slice(0, 10)) p(x.ativo + ": " + brl(x.valor) + (x.sobreCusto != null ? " · " + pct(x.sobreCusto) + " sobre o que você pagou" : ""), "sub small");
    }
    for (const t of a.avisos || []) p(t, "sub small");
    p("Dados da brapi, pela sua chave. O JCP sai com o imposto retido estimado (17,5% desde 2026).", "sub small");
  }

  // ---------- declaração anual ----------
  // Rascunho de Bens e Direitos e dos rendimentos para o IRPF. Só carrega quando a pessoa abre.
  let declaracao = null;
  function quadroDeclaracao() {
    if (!usuario || !ST.real || ST.r !== "carteira" || carteiraAtual !== "todas") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-decl")) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-decl";
    caixa.className = "surf";
    caixa.style.marginTop = "14px";
    main.append(caixa);
    preencherDeclaracao(caixa);
  }

  function preencherDeclaracao(caixa) {
    caixa.replaceChildren();
    const p = (texto, cls, onde = caixa) => { const e = document.createElement("p"); e.textContent = texto; if (cls) e.className = cls; e.style.marginTop = "6px"; onde.append(e); return e; };
    const botao = (texto, fn, onde = caixa) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn sm"; b.style.marginTop = "8px"; b.style.marginRight = "6px"; b.textContent = texto; b.addEventListener("click", fn); onde.append(b); return b; };
    const h = document.createElement("h2");
    h.textContent = "Declaração anual (rascunho)";
    caixa.append(h);
    const abrir = (ano) => {
      declaracao = "carregando"; preencherDeclaracao(caixa);
      api("GET", "/api/declaracao" + (ano ? "?ano=" + ano : "")).then((j) => { declaracao = j; if (caixa.isConnected) preencherDeclaracao(caixa); })
        .catch((e) => { declaracao = null; toast("O motor não aceitou: " + e.message); if (caixa.isConnected) preencherDeclaracao(caixa); });
    };
    if (declaracao === null) {
      p("Bens e Direitos com o custo em 31/12, proventos separados pela ficha e saldos da renda fixa, prontos para copiar no programa da Receita.", "sub small");
      botao("Montar o rascunho", () => abrir(null));
      return;
    }
    if (declaracao === "carregando") { p("Montando…", "sub small"); return; }
    const d = declaracao;
    p("Ano-base " + d.ano + ", declaração de " + d.declaracaoDe + (d.previa ? ". Prévia: o ano ainda não acabou." : "."), "sub small");
    for (const a of d.anosComLancamentos.filter((x) => x !== d.ano)) botao("Ver " + a, () => abrir(a));
    const copiar = (texto) => { navigator.clipboard?.writeText(texto).then(() => toast("Copiado."), () => toast("Não deu para copiar.")); };
    const secao = (titulo) => { const e = document.createElement("h3"); e.textContent = titulo; e.style.marginTop = "14px"; caixa.append(e); };
    const item = (cabeca, linhas, discriminacao) => {
      const bloco = document.createElement("div");
      bloco.style.marginTop = "10px";
      const n = document.createElement("div"); n.style.fontWeight = "600"; n.textContent = cabeca; bloco.append(n);
      for (const l of linhas) p(l, "sub small", bloco);
      if (discriminacao) { p("Discriminação: " + discriminacao, "small", bloco); botao("Copiar discriminação", () => copiar(discriminacao), bloco); }
      caixa.append(bloco);
    };
    const situacao = (x) => "Situação em 31/12/" + (d.ano - 1) + ": " + brl(x.situacaoAnterior) + " · em 31/12/" + d.ano + ": " + brl(x.situacaoAtual);
    if (d.bens.length) {
      secao("Bens e Direitos: ações, fundos e cripto");
      for (const b of d.bens) item(b.ativo + " · " + (b.grupo ? "grupo " + b.grupo + ", código " + b.codigo + " (" + b.nomeCodigo + ")" : "grupo e código: escolha no programa"),
        [situacao(b) + (b.incompleto ? " (faltou o dólar de alguma data)" : "")], b.discriminacao);
    }
    if (d.rendaFixa.length) {
      secao("Bens e Direitos: renda fixa");
      for (const t of d.rendaFixa) item(t.nome + (t.emissor ? " · " + t.emissor : "") + " · grupo " + t.grupo + ", código " + t.codigo, [situacao(t) + " (estimado na curva)"], t.discriminacao);
    }
    if (d.rendimentos.length) {
      secao("Rendimentos de proventos em " + d.ano);
      for (const r of d.rendimentos) item(r.ficha + (r.codigo ? ", código " + r.codigo : "") + ": " + brl(r.total),
        [r.descricao + ". " + Object.entries(r.porAtivo).map(([a, v]) => a + " " + brl(v)).join(" · ")]);
    }
    if (!d.bens.length && !d.rendaFixa.length && !d.rendimentos.length) p("Nada para declarar neste ano pelos seus lançamentos.", "sub small");
    for (const a of d.avisos) p(a, "sub small");
    p(d.aviso, "sub small");
    botao("Fechar", () => { declaracao = null; preencherDeclaracao(caixa); });
  }

  // ---------- renda fixa ----------
  // CDB, LCI, LCA, Tesouro e afins na curva, com imposto estimado e a cobertura do FGC.
  // Fica fora do total e da rentabilidade da carteira, que vêm dos lançamentos de ações e cripto.
  let rendaFixa = null;
  const TIPOS_RF = { cdb: "CDB", rdb: "RDB", lci: "LCI", lca: "LCA", lc: "Letra de Câmbio", lcd: "LCD", lh: "Letra Hipotecária", poupanca: "Poupança",
    debenture: "Debênture", cri: "CRI", cra: "CRA", lf: "Letra Financeira", "tesouro-selic": "Tesouro Selic", "tesouro-ipca": "Tesouro IPCA+", "tesouro-pre": "Tesouro Prefixado", outro: "Outro" };
  function quadroRendaFixa() {
    if (!usuario || !ST.real || ST.r !== "carteira") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-rf")) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-rf";
    caixa.className = "surf";
    caixa.style.marginTop = "14px";
    main.append(caixa);
    const desenhar = () => { if (caixa.isConnected) preencherRendaFixa(caixa); };
    if (rendaFixa === null) {
      rendaFixa = "carregando";
      api("GET", "/api/renda-fixa").then((j) => { rendaFixa = j; desenhar(); }).catch(() => { rendaFixa = null; });
    }
    desenhar();
  }

  function preencherRendaFixa(caixa) {
    caixa.replaceChildren();
    const p = (texto, cls, onde = caixa) => { const e = document.createElement("p"); e.textContent = texto; if (cls) e.className = cls; e.style.marginTop = "6px"; onde.append(e); return e; };
    const titulo = document.createElement("h2");
    titulo.textContent = "Renda fixa";
    caixa.append(titulo);
    if (rendaFixa === "carregando" || rendaFixa === null) { p("Carregando…", "sub small"); return; }
    const visiveis = rendaFixa.titulos.filter((t) => carteiraAtual === "todas" || t.carteira === carteiraAtual);
    if (!visiveis.length) p("Nenhum título ainda. CDB, LCI, LCA e Tesouro entram aqui, com o rendimento até hoje e o FGC por banco.", "sub small");
    if (visiveis.length) {
      const ativos = visiveis.filter((t) => !t.venceu);
      const s = (k) => ativos.reduce((x, t) => x + t[k], 0);
      p("Aplicado " + brl(s("aplicado")) + " · hoje " + brl(s("bruto")) + " · líquido se resgatasse hoje " + brl(s("liquido")) + ".");
    }
    const taxaTexto = (t) => t.indexador === "cdi" ? pct(t.taxa) + " do CDI" : t.indexador === "ipca" ? "IPCA + " + pct(t.taxa) : t.indexador === "pre" ? pct(t.taxa) + " ao ano" : "poupança";
    for (const t of visiveis) {
      const bloco = document.createElement("div");
      bloco.style.marginTop = "12px";
      const nome = document.createElement("div");
      nome.style.fontWeight = "600";
      nome.textContent = t.nome + (t.emissor ? " · " + t.emissor : "") + " · " + taxaTexto(t);
      bloco.append(nome);
      p((t.venceu ? "Venceu em " + dataBr(t.vencimento) + ": " : "Hoje: ") + brl(t.bruto) + " (aplicou " + brl(t.aplicado) + " em " + dataBr(t.data) + ")." +
        (t.ir || t.iof ? " Imposto se resgatasse hoje: " + brl(t.ir + t.iof) + (t.iof ? " (com IOF)" : "") + ", líquido " + brl(t.liquido) + "." : t.isento ? " Isento de IR." : ""), "sub small", bloco);
      if (!t.venceu && t.vencimento) p("Vence em " + dataBr(t.vencimento) + ". " + (t.coberto ? "Tem garantia do FGC." : "Sem garantia do FGC."), "sub small", bloco);
      const apagar = document.createElement("button");
      apagar.type = "button"; apagar.className = "btn sm"; apagar.style.marginTop = "6px"; apagar.textContent = "Apagar título";
      apagar.addEventListener("click", async () => {
        if (!window.confirm("Apagar " + t.nome + (t.emissor ? " (" + t.emissor + ")" : "") + "?")) return;
        try { await api("DELETE", "/api/renda-fixa/" + t.id); rendaFixa = null; render(); } catch (e) { toast("O motor não aceitou: " + e.message); }
      });
      bloco.append(apagar);
      caixa.append(bloco);
    }
    const f = rendaFixa.fgc;
    if (f && f.grupos.length) {
      const h = document.createElement("h3");
      h.textContent = "Garantia do FGC por instituição";
      h.style.marginTop = "16px";
      caixa.append(h);
      for (const g of f.grupos) {
        p(g.emissor + ": " + brl(g.total) + (g.descoberto > 0 ? ". Passa do limite de R$ 250 mil em " + brl(g.descoberto) + ", que fica sem garantia." : ", dentro do limite de R$ 250 mil."),
          g.descoberto > 0 ? "small" : "sub small");
      }
      p("O FGC garante até R$ 250 mil por CPF em cada instituição ou conglomerado, e até R$ 1 milhão no total a cada 4 anos. Use o mesmo nome para bancos do mesmo grupo. Tesouro Direto, debêntures, CRI, CRA e LF não têm FGC.", "sub small");
      if (f.passaDoTetoGlobal) p("O que está garantido passa de R$ 1 milhão, o teto global do FGC.", "small");
    }
    const novo = document.createElement("button");
    novo.type = "button"; novo.className = "btn sm"; novo.style.marginTop = "12px"; novo.textContent = "Adicionar título";
    novo.addEventListener("click", novoTitulo);
    caixa.append(novo);
    p("Valores na curva, pela taxa contratada, com o CDI e o IPCA publicados. Vender antes do vencimento pode render mais ou menos que isto. Não entra no total nem na rentabilidade da carteira acima.", "sub small");
    for (const a of rendaFixa.avisos || []) p(a.charAt(0).toUpperCase() + a.slice(1) + ".", "sub small");
  }

  async function novoTitulo() {
    const t = (window.prompt("Tipo: CDB, LCI, LCA, LC, RDB, poupança, debênture, CRI, CRA, LF, Tesouro Selic, Tesouro IPCA ou Tesouro Prefixado:", "CDB") || "").trim().toLowerCase()
      .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\+/g, "").replace(/\s+/g, "-");
    const tipo = { "tesouro-ipca": "tesouro-ipca", "tesouro-prefixado": "tesouro-pre", "tesouro-pre": "tesouro-pre", "tesouro-selic": "tesouro-selic", "letra-de-cambio": "lc" }[t] ?? t;
    if (!TIPOS_RF[tipo]) { if (t) toast("Tipo não reconhecido."); return; }
    const tesouro = tipo.startsWith("tesouro");
    const emissor = tesouro ? "Tesouro Nacional" : (window.prompt("Banco ou empresa que emitiu (ex.: Banco Inter):") || "").trim();
    let indexador = tesouro ? { "tesouro-selic": "cdi", "tesouro-ipca": "ipca", "tesouro-pre": "pre" }[tipo] : tipo === "poupanca" ? "poupanca" : null;
    if (!indexador) {
      const i = (window.prompt("Rende quanto? Responda CDI (ex.: 110% do CDI), IPCA (IPCA + taxa) ou PRE (taxa fixa ao ano):", "CDI") || "").trim().toLowerCase();
      indexador = { cdi: "cdi", ipca: "ipca", pre: "pre", prefixado: "pre" }[i];
      if (!indexador) { if (i) toast("Responda CDI, IPCA ou PRE."); return; }
    }
    let taxa = 0;
    if (indexador !== "poupanca") {
      const pergunta = tipo === "tesouro-selic" ? "Percentual do CDI (o Tesouro Selic rende perto de 100%):" : indexador === "cdi" ? "Percentual do CDI (ex.: 110):" : indexador === "ipca" ? "Juro acima do IPCA, % ao ano (ex.: 6,5):" : "Taxa fixa, % ao ano (ex.: 13,2):";
      taxa = num(window.prompt(pergunta, tipo === "tesouro-selic" ? "100" : "") || "");
      if (!Number.isFinite(taxa) || (indexador === "cdi" && !(taxa > 0))) return;
    }
    const aplicado = num(window.prompt("Quanto aplicou, em reais:") || "");
    if (!(aplicado > 0)) return;
    const X = window.KoiwardXlsx;
    const d = (window.prompt("Data da aplicação (dd/mm/aaaa):", dataBr(hoje())) || "").trim();
    const data = X ? X.data(d) : null;
    if (!data) { if (d) toast("Data no formato dd/mm/aaaa."); return; }
    const v = tipo === "poupanca" ? "" : (window.prompt("Vencimento (dd/mm/aaaa). Deixe vazio se tiver liquidez diária sem prazo:") || "").trim();
    const vencimento = v ? (X ? X.data(v) : null) : null;
    if (v && !vencimento) { toast("Vencimento no formato dd/mm/aaaa."); return; }
    const nome = TIPOS_RF[tipo] + (indexador === "cdi" && tipo !== "tesouro-selic" ? " " + String(taxa).replace(".", ",") + "% CDI" : "");
    try {
      await api("POST", "/api/renda-fixa", { tipo, nome, emissor, indexador, taxa, aplicado, data, vencimento, carteira: carteiraDeLancar() });
      rendaFixa = null; render(); toast("Título adicionado.");
    } catch (e) { toast("O motor não aceitou: " + e.message); }
  }

  // ---------- espelho das decisões ----------
  // Mostra o que as próprias decisões custaram ou renderam, nos dois sentidos, sem sugerir compra.
  let espelho = null;
  function quadroEspelho() {
    if (!usuario || !ST.real || ST.r !== "carteira" || carteiraAtual !== "todas") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-esp")) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-esp";
    caixa.className = "surf";
    caixa.style.marginTop = "14px";
    caixa.hidden = true;
    main.append(caixa);
    const desenhar = () => { if (caixa.isConnected) preencherEspelho(caixa); };
    if (espelho === null) {
      espelho = "carregando";
      api("GET", "/api/espelho").then(async (j) => {
        espelho = j;
        // Cotação de hoje do que foi vendido e já saiu da carteira.
        const faltam = j.vendas.map((v) => v.ativo).filter((t) => !A[t] || !A[t].real);
        if (faltam.length) await cotar(faltam).catch(() => {});
        desenhar();
      }).catch(() => { espelho = null; });
      return;
    }
    if (espelho !== "carregando") desenhar();
  }

  function preencherEspelho(caixa) {
    const e = espelho;
    const linhas = [];
    let soma = { BRL: 0, USD: 0 }, comPreco = 0;
    const din = (moeda, v) => (moeda === "BRL" ? brl(v) : "US$ " + Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    for (const v of e.vendas) {
      const a = A[v.ativo];
      if (!a || !a.real || !(a.p > 0)) { linhas.push("Você vendeu " + fmtQtd(v.quantidade) + " " + v.ativo + " e recebeu " + din(v.moeda, v.recebido) + ". Sem cotação agora para comparar."); continue; }
      const hoje = v.quantidade * a.p, dif = hoje - v.recebido;
      soma[v.moeda] = (soma[v.moeda] ?? 0) + dif; comPreco++;
      linhas.push("Você vendeu " + fmtQtd(v.quantidade) + " " + v.ativo + (v.vezes > 1 ? " em " + v.vezes + " vezes" : " em " + dataBr(v.ultima)) + " e recebeu " + din(v.moeda, v.recebido) +
        ". Pela cotação de agora, valeriam " + din(v.moeda, hoje) + ": " + din(v.moeda, Math.abs(dif)) + (dif >= 0 ? " a mais" : " a menos") + " do que recebeu.");
    }
    if (!linhas.length && !e.ritmo) return; // nada a mostrar ainda
    caixa.replaceChildren();
    caixa.hidden = false;
    const p = (texto, cls) => { const x = document.createElement("p"); x.textContent = texto; if (cls) x.className = cls; x.style.marginTop = "8px"; caixa.append(x); return x; };
    const h = document.createElement("h2");
    h.textContent = "Espelho das suas decisões";
    caixa.append(h);
    if (e.ritmo) {
      const dif = Math.round((e.ritmo.tir - e.ritmo.twr) * 100) / 100;
      p("Desde " + dataBr(e.ritmo.desde) + ", os seus ativos renderam " + pct(e.ritmo.twr) + " ao ano. Contando as datas em que você pôs e tirou dinheiro, " + pct(e.ritmo.tir) + " ao ano. " +
        (Math.abs(dif) < 0.1 ? "As datas quase não mudaram o resultado." : "As datas das suas decisões " + (dif > 0 ? "somaram " : "tiraram ") + pct(Math.abs(dif)).replace("%", " pontos") + " por ano."));
    }
    for (const t of linhas) p(t);
    if (comPreco > 1) p("Somando: " + Object.entries(soma).filter(([, v]) => v).map(([m, v]) => din(m, Math.abs(v)) + (v >= 0 ? " a mais" : " a menos")).join(" e ") + " do que recebeu nas vendas, pela cotação de agora.");
    p("É o retrovisor, não um conselho: não conta o que você fez com o dinheiro das vendas nem o imposto que pagou.", "sub small");
  }
  const fmtQtd = (q) => Number(q).toLocaleString("pt-BR", { maximumFractionDigits: 8 });

  // ---------- você seguindo os seus alvos ("eu disciplinado") ----------
  let disciplina = null;
  const CLASSE = { "Ações BR": "acoes", EUA: "eua", Cripto: "cripto", Caixa: "caixa" };
  const NOME_CLASSE = { acoes: "ações BR", eua: "EUA", cripto: "cripto", caixa: "caixa" };
  // Os alvos por classe que a pessoa escolheu no desenho (a porta entrega CLS).
  const alvosDoDesenho = () => Object.fromEntries(Object.entries(window.TW.CLS || {}).map(([k, v]) => [k, Number(v && v.alvo) || 0]));
  function quadroDisciplina() {
    if (!usuario || !ST.real || ST.r !== "carteira" || carteiraAtual !== "todas" || !window.TW.CLS) return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-disc")) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-disc";
    caixa.className = "surf";
    caixa.style.marginTop = "14px";
    caixa.hidden = true;
    main.append(caixa);
    const alvos = Object.entries(alvosDoDesenho()).filter(([k]) => CLASSE[k]).map(([k, v]) => CLASSE[k] + ":" + v);
    const desenhar = () => { if (caixa.isConnected) preencherDisciplina(caixa); };
    if (disciplina === null) {
      disciplina = "carregando";
      api("GET", "/api/disciplina?alvos=" + encodeURIComponent(alvos.join(","))).then((j) => { disciplina = j; desenhar(); }).catch(() => { disciplina = null; });
      return;
    }
    if (disciplina !== "carregando") desenhar();
  }

  function preencherDisciplina(caixa) {
    const d = disciplina;
    if (d.valor == null) return;
    caixa.replaceChildren();
    caixa.hidden = false;
    const p = (texto, cls) => { const x = document.createElement("p"); x.textContent = texto; if (cls) x.className = cls; x.style.marginTop = "8px"; caixa.append(x); return x; };
    const h = document.createElement("h2");
    h.textContent = "Você seguindo os seus alvos";
    caixa.append(h);
    const alvos = alvosDoDesenho();
    const t = window.TW.totais();
    const vale = t.r.filter((x) => !x.ign).reduce((s, x) => s + x.v, 0);
    p("Com os seus alvos (" + Object.entries(alvos).filter(([k, v]) => CLASSE[k] && v > 0).map(([k, v]) => k + " " + v + "%").join(", ") +
      "), o mesmo dinheiro, nas mesmas datas, valeria hoje " + brl(d.valor) + "." + (vale > 0 ? " Sua carteira vale " + brl(vale) + "." : ""));
    const como = [];
    if (d.usadas.includes("acoes")) como.push("ações BR pelo Ibovespa (com a sua chave da brapi)");
    if (d.usadas.includes("caixa")) como.push("caixa pelo CDI");
    if (d.usadas.includes("eua") || d.usadas.includes("cripto")) como.push("EUA e cripto pelo dólar, porque o Koiward ainda não tem índice americano nem de cripto");
    p("Como conta: " + como.join("; ") + ". Cada aporte é dividido pelos alvos, sem rebalancear." +
      (d.faltam.length ? " Ficou de fora: " + d.faltam.map((c) => NOME_CLASSE[c]).join(", ") + "; os outros alvos foram refeitos na proporção." : ""), "sub small");
    for (const a of d.avisos || []) p(a, "sub small");
    p("Não é recomendação: mostra o efeito de escolher ativos e datas contra seguir os próprios alvos.", "sub small");
  }

  // ---------- apagar a conta inteira (em Ajustes) ----------
  // Apaga no motor tudo o que é da pessoa (carteira, chaves, alertas, avisos, conexões de IA,
  // parte social) e depois o login dela no Firebase. Confirmação forte: digitar APAGAR.
  function quadroApagarConta() {
    if (!usuario || !ST.real || ST.r !== "dados") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-apagar-conta")) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-apagar-conta";
    caixa.className = "surf";
    caixa.style.marginTop = "14px";
    const h = document.createElement("h2");
    h.textContent = "Apagar a conta";
    const p1 = document.createElement("p");
    p1.className = "sub small"; p1.style.marginTop = "6px";
    p1.textContent = "Apaga para sempre tudo o que o Koiward guarda de você: lançamentos, carteiras, metas, alertas, chaves de fontes e de IA, conexões de IA, avisos, a parte social (perfil, círculos que você criou, o que escreveu e as amizades) e o seu login. Não dá para desfazer. Se quiser guardar uma cópia, baixe a planilha na página da Carteira antes.";
    const rot = document.createElement("label");
    rot.className = "field"; rot.style.marginTop = "12px";
    const rs = document.createElement("span");
    rs.textContent = "Para confirmar, escreva APAGAR";
    const campo = document.createElement("input");
    campo.autocomplete = "off"; campo.setAttribute("autocapitalize", "characters"); campo.setAttribute("aria-label", "Escreva APAGAR para confirmar");
    rot.append(rs, campo);
    const botao = document.createElement("button");
    botao.type = "button"; botao.className = "btn"; botao.disabled = true;
    botao.style.cssText = "color:var(--dn);border-color:var(--dn)";
    botao.textContent = "Apagar a conta para sempre";
    campo.addEventListener("input", () => { botao.disabled = campo.value.trim() !== "APAGAR"; });
    botao.addEventListener("click", async () => {
      if (campo.value.trim() !== "APAGAR") return;
      botao.disabled = true; campo.disabled = true;
      botao.textContent = "Apagando…";
      try { await api("DELETE", "/api/conta", { confirmar: "APAGAR" }); }
      catch (e) { toast("Nada foi apagado: " + e.message); botao.textContent = "Apagar a conta para sempre"; botao.disabled = false; campo.disabled = false; return; }
      // Avisos do celular: cancela a inscrição neste aparelho.
      try { const reg = await navigator.serviceWorker?.getRegistration(); const sub = await reg?.pushManager?.getSubscription(); await sub?.unsubscribe(); } catch { /* segue */ }
      // Login: o Firebase pede um login recente para apagar; se pedir, abre o Google de novo uma vez.
      let semLogin = false;
      try { await auth.mod.deleteUser(usuario); semLogin = true; }
      catch (e) {
        if (e.code === "auth/requires-recent-login") {
          try { await auth.mod.reauthenticateWithPopup(usuario, new auth.mod.GoogleAuthProvider()); await auth.mod.deleteUser(usuario); semLogin = true; } catch { /* abaixo */ }
        }
      }
      try { localStorage.clear(); } catch { /* segue */ }
      if (!semLogin) { try { await auth.mod.signOut(auth.instancia); } catch { /* segue */ } }
      window.alert(semLogin
        ? "Conta apagada. Os seus dados e o seu login no Koiward não existem mais."
        : "Os seus dados foram apagados, mas o login do Google no Koiward continuou. Se entrar de novo, começa uma conta vazia. Para tirar o acesso do Koiward à sua conta Google, vá nas configurações da sua conta Google, na parte de apps de terceiros conectados.");
      location.replace("/");
    });
    const p2 = document.createElement("p");
    p2.className = "note"; p2.style.marginTop = "10px";
    const link = document.createElement("a");
    link.href = "/privacidade"; link.target = "_blank"; link.rel = "noopener"; link.textContent = "Como o Koiward trata os seus dados";
    p2.append(link);
    caixa.append(h, p1, rot, botao, p2);
    main.append(caixa);
  }

  // ---------- levar os dados embora: planilha e CSV ----------
  // Tudo é montado neste aparelho a partir do que o motor guarda; nenhum arquivo passa por servidor.
  function quadroExportar() {
    if (!usuario || !ST.real || ST.r !== "carteira" || !window.KoiwardExportar) return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-exp")) return;
    const caixa = document.createElement("div");
    caixa.id = "tw-exp";
    caixa.className = "surf";
    caixa.style.marginTop = "14px";
    const h = document.createElement("h2");
    h.textContent = "Levar seus dados";
    const p = document.createElement("p");
    p.className = "sub small"; p.style.marginTop = "6px";
    p.textContent = "Lançamentos, posições, proventos, carteiras, histórico e alertas. As chaves que você guardou não saem.";
    const linha = document.createElement("div");
    linha.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;margin-top:10px";
    const botao = (texto, fazer) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn sm"; b.textContent = texto;
      b.addEventListener("click", async () => {
        try { const d = await api("GET", "/api/exportar"); fazer(window.KoiwardExportar.tabelas(d)); }
        catch (e) { toast("Não consegui exportar: " + e.message); }
      });
      linha.append(b);
    };
    const dia = hoje();
    botao("Planilha (.xlsx)", (tabs) => baixar(window.KoiwardExportar.xlsx(tabs), "koiward-" + dia + ".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"));
    botao("CSV (.zip)", (tabs) => baixar(window.KoiwardExportar.zip(Object.fromEntries(tabs.map((t) => [t.arquivo + ".csv", window.KoiwardExportar.csv(t.linhas)]))),
      "koiward-" + dia + "-csv.zip", "application/zip"));
    caixa.append(h, p, linha);
    main.append(caixa);
  }
  function baixar(bytes, nome, tipo) {
    const url = URL.createObjectURL(new Blob([bytes], { type: tipo }));
    const a = document.createElement("a");
    a.href = url; a.download = nome;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  const principal = document.getElementById("main");
  if (principal) new MutationObserver(() => { seletorCarteira(); quadroBusca(); quadroHistorico(); quadroProventos(); quadroAgenda(); quadroMetas(); quadroRendaFixa(); quadroEspelho(); quadroDisciplina(); quadroLancamentos(); quadroImportar(); quadroIR(); quadroDeclaracao(); quadroExportar(); quadroApagarConta(); }).observe(principal, { childList: true });

  // ---------- avisos no celular (Web Push) ----------
  // Só aparece se o navegador aceita push, a chave pública está no config e a
  // pessoa ainda não decidiu. O pedido de permissão só sai depois do toque dela.
  let avisosOferecidos = false; // a carteira recarrega a cada lançamento: o convite entra uma vez só
  function oferecerAvisos() {
    if (avisosOferecidos) return;
    if (!CFG.vapidPublica || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
    if (Notification.permission === "denied") return;
    avisosOferecidos = true;
    navigator.serviceWorker.ready.then((reg) => reg.pushManager.getSubscription()).then((ja) => {
      if (ja) return enviarInscricao(ja).catch(() => {}); // já inscrito: garante que o motor sabe
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "Receber alertas no celular";
      b.style.cssText = "margin-left:8px;font:inherit;padding:2px 10px;border-radius:8px;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer";
      b.addEventListener("click", async () => {
        b.disabled = true;
        try {
          if ((await Notification.requestPermission()) !== "granted") { b.remove(); mostrarFaixa(faixaTexto.textContent); return; }
          const reg = await navigator.serviceWorker.ready;
          const insc = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deB64(CFG.vapidPublica) });
          await enviarInscricao(insc);
          b.remove();
          mostrarFaixa(faixaTexto.textContent);
          toast("Pronto: os alertas também chegam neste aparelho.");
        } catch (e) {
          b.disabled = false;
          toast("Não consegui ligar os alertas: " + e.message);
        }
      });
      faixaConvite.append(b);
      faixa.hidden = false; // a faixa some quando não há aviso; com o convite, ela aparece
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
      if (u) { ST.user = { nome: u.displayName || "", email: u.email || "" }; mostrarFaixa("Carregando os seus dados…"); carregar(); }
      else { ST.state = "login"; render(); mostrarFaixa(""); }
    });
  }

  const hoje = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }; // data local, não UTC
  const moedaDe = (a) => (a.m === "B3" ? "BRL" : "USD");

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
    if ("logout" in d && usuario) { ev.stopImmediatePropagation(); await auth.mod.signOut(auth.instancia); location.reload(); return; }
    if (!usuario) return; // sem login, o protótipo segue sozinho, só neste aparelho

    if (d.saved === "Operação lançada") {
      const tipo = { c: "compra", v: "venda" }[(document.querySelector("[data-tp][aria-pressed=true]") || { dataset: {} }).dataset.tp || "c"];
      const ativo = (document.getElementById("ftk").value || "").trim().toUpperCase();
      const quantidade = num(document.getElementById("fq").value), preco = num(document.getElementById("fp").value);
      const data = document.getElementById("fdt").value;
      if (!tipo) { ev.stopImmediatePropagation(); toast("Por enquanto, só compra e venda vão para a sua carteira."); return; }
      const a = garantirAtivo(ativo);
      try {
        await api("POST", "/api/lancamentos", { ativo, tipo, quantidade, preco, data, moeda: moedaDe(a), carteira: carteiraDeLancar() });
        lancamentosDe.delete(ativo);
        carregar();
      } catch (e) { toast("O motor não aceitou: " + e.message); }
      return;
    }
    if (d.saved === "Alerta criado") {
      const lado = (document.querySelector("#alk [aria-pressed=true]") || { dataset: {} }).dataset.alk || "abaixo";
      const ativo = (document.getElementById("alt").value || "").trim().toUpperCase();
      const limite = num(document.getElementById("alv").value);
      if (lado !== "abaixo" && lado !== "acima") { ev.stopImmediatePropagation(); toast("Por enquanto, o motor avisa só acima ou abaixo de um preço."); return; }
      const ehCripto = garantirAtivo(ativo).m === "Cripto";
      try {
        // Cripto aparece em dólar no app, então o alerta também é em dólar (BTC-USD no motor).
        await api("POST", "/api/alertas", { ativo: ehCripto && !ativo.endsWith("-USD") ? ativo + "-USD" : ativo, lado, limite });
        if (ehCripto && !temChaveCripto) setTimeout(() => toast("Sem a sua chave do CoinGecko, este alerta só avisa com o Koiward aberto."), 1600);
        if (ativo === "USDBRL") setTimeout(() => toast("Com o app fechado, o alerta do dólar usa a PTAX do dia útil anterior (Ipeadata)."), 1600);
        carregar();
      } catch (e) { toast("O motor não aceitou o alerta: " + e.message); }
      return;
    }
    if (d.alx) { // apagar um alerta real
      ev.stopImmediatePropagation();
      try { await api("DELETE", "/api/alertas/" + encodeURIComponent(d.alx)); toast("Alerta apagado."); carregar(); }
      catch (e) { toast("Não consegui apagar: " + e.message); }
      return;
    }
    if ("obdone" in d) { // primeiro uso: as posições marcadas vão para o motor
      const lancar = Object.entries(ST.hold || {}).filter(([, h]) => num(h[0]) > 0);
      if (!lancar.length) return;
      const falhas = [];
      for (const [ativo, h] of lancar) {
        const a = garantirAtivo(ativo);
        let preco = num(h[1]);
        if (!(preco > 0)) {
          try { const c = await api("GET", "/api/cotacao/" + encodeURIComponent(ativo)); preco = c.mostrar && c.mostrar.preco; } catch { preco = 0; }
        }
        if (!(preco > 0)) { falhas.push(ativo); continue; }
        try { await api("POST", "/api/lancamentos", { ativo, tipo: "compra", quantidade: num(h[0]), preco, data: hoje(), moeda: moedaDe(a), carteira: carteiraDeLancar() }); }
        catch { falhas.push(ativo); }
      }
      if (falhas.length) toast("Sem preço médio nem cotação para " + falhas.join(", ") + ". Lance em Carteira.");
      carregar();
    }
  }, true);
  // Depois de cada toque e de cada troca de tela: cota o que apareceu sem preço.
  document.addEventListener("click", () => setTimeout(cotarFaltantes, 60));
  window.addEventListener("hashchange", () => setTimeout(cotarFaltantes, 60));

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
