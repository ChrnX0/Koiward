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
    if (!r.ok) { const e = new Error(j.erro || "o motor respondeu " + r.status); e.status = r.status; throw e; }
    return j;
  }

  // A parte social (app/social.js) fala com o motor pelo mesmo login.
  window.KoiwardApi = { api: (...a) => api(...a), logado: () => !!usuario && !!ST.real, nome: () => usuario?.displayName || "",
    // Para app/facil.js: cotação de um ativo (preço ou 0), carteiras e a carteira de agora, e recarregar a tela.
    cotacao: async (t) => { const a = garantirAtivo(t); if (!a.real) { a.pede = 0; await cotar([t]); } return a.real ? a.p : 0; },
    carteiras: () => (Array.isArray(carteiras) ? carteiras : null),
    pedirCarteiras: () => { if (carteiras === null) { carteiras = "carregando"; return api("GET", "/api/carteiras").then((j) => { carteiras = j.carteiras; return carteiras; }).catch(() => { carteiras = null; return null; }); } return Promise.resolve(Array.isArray(carteiras) ? carteiras : null); },
    carteiraDeLancar: () => carteiraDeLancar(),
    recarregar: () => { lancamentosDe.clear(); return carregar(); }, // facil.js mudou lançamentos: a lista por ativo é lida de novo
    esquecerLancamentos: (t) => lancamentosDe.delete(t),
  };

  // Bolsa provável pelo código: 4 letras + número = B3; cripto conhecida; o resto, EUA.
  const CRIPTO = new Set(["BTC", "ETH", "SOL", "ADA", "XRP", "DOGE", "USDT", "USDC"]);
  function mercado(ativo, moeda) {
    if (moeda === "BRL" && !/^(USD|EUR)BRL$/.test(ativo)) return "B3";
    if (window.KoiwardBusca) return window.KoiwardBusca.mercadoPeloCodigo(ativo); // conhece B3SA3, cripto e câmbio
    if (CRIPTO.has(ativo) || CRIPTO.has(ativo.replace(/-USD$/, ""))) return "Cripto";
    if (/^(USD|EUR)BRL$/.test(ativo)) return "Câmbio";
    if (moeda === "BRL" || /^[A-Z]{4}\d{1,2}F?$/.test(ativo)) return "B3";
    return "EUA";
  }
  // O desenho espera cada ativo em A[ativo]. Sem variação do dia ou da semana vinda do
  // motor, "nd" diz ao desenho para não mostrar variação nem minigráfico.
  function garantirAtivo(ativo, moeda) {
    if (!A[ativo]) A[ativo] = { n: ativo, m: mercado(ativo, moeda), k: "Ação", p: 0, d: 0, w: 0, s: 2 };
    // Ativo criado antes por uma lista (pelo código só) pode ter o mercado errado: corrige enquanto não tem cotação.
    else if (!A[ativo].real && moeda) A[ativo].m = mercado(ativo, moeda);
    if (moeda) A[ativo].moedaPos = moeda;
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
        if (preco) {
          a.p = preco; a.d = 0; a.w = 0; a.real = 1; a.porCusto = 0; a.moedaCot = (c && c.mostrar && c.mostrar.moeda) || (a.m === "Cripto" ? "USD" : null);
          // De onde veio e quando (a folha "De onde vem o preço" mostra isto no lugar do texto de exemplo).
          const f = c && c.mostrar && c.mostrar.preco > 0 ? String(c.mostrar.fonte || "") : "";
          a.fonteTxt = f ? (/brapi/i.test(f) ? "brapi, com a sua chave" : /coingecko/i.test(f) ? "CoinGecko, com a sua chave" : /massive|polygon/i.test(f) ? "Massive, com a sua chave (fechamento do dia útil anterior)" : /bcb|ipea|ptax/i.test(f) ? "Banco Central" : f) : credito ? String(credito) : "fonte aberta, pelo seu aparelho";
          const ts = c && c.mostrar && c.mostrar.tsBolsa ? new Date(c.mostrar.tsBolsa) : new Date();
          a.quandoTxt = isNaN(ts) ? "" : ts.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
          semPreco.delete(t); conferirAlertasAqui(t, preco);
        }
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

  let zonas = {}; // zonas de compra da conta, por ativo
  async function carregar() {
    try {
      const [{ posicoes, avisos: avisosCarteira, custoReais }, { alertas }, { avisos }, { fontes }] = await Promise.all([
        api("GET", "/api/posicoes?carteira=" + encodeURIComponent(carteiraAtual)), api("GET", "/api/alertas"), api("GET", "/api/avisos"),
        api("GET", "/api/fontes").catch(() => ({ fontes: null })),
      ]);
      if (Array.isArray(fontes)) { // sem a lista (falha), fica o que já se sabia
        temChaveCripto = fontes.some((f) => f.id === "coingecko-usd" && f.temChave);
        fontesMotor = fontes; // Ajustes > Fontes de dados mostra o mesmo estado
      }
      // O último aporte fica no aparelho; só vale para a mesma conta que o digitou.
      if (ST.cfg && ST.cfg.aporteDono !== usuario.uid) { ST.cfg.aporteUltimo = null; ST.cfg.aporteDono = usuario.uid; if (window.TW.save) window.TW.save(); }
      if (typeof ST.ativarReal === "function") ST.ativarReal(); // tira tudo que é exemplo
      ir = null; // lançamentos podem ter mudado: o imposto é recalculado na próxima vez
      for (const k of Object.keys(POS)) delete POS[k];
      // Custo em reais das posições em dólar, pelo dólar de cada compra (o motor calcula).
      ST.custoBRL = custoReais && typeof custoReais === "object" ? custoReais : {};
      for (const p of posicoes) {
        POS[p.ativo] = [p.quantidade, p.precoMedio];
        moedaPos[p.ativo] = p.moeda;
        const a = garantirAtivo(p.ativo, p.moeda);
        // Até chegar a cotação, a posição vale o que custou (o desenho traz preços de
        // exemplo, como BTC a 96.400, que não podem entrar no patrimônio de ninguém).
        // O preço provisório é o preço médio, na moeda dos lançamentos.
        if (!a.real) { a.p = APARELHO ? APARELHO.precoProvisorio(p) : p.precoMedio; a.d = 0; a.w = 0; a.porCusto = 1; a.moedaCot = p.moeda; }
      }
      // O motor guarda alerta de cripto em dólar (BTC-USD); a tela mostra BTC.
      ST.rAl = (alertas || []).map((a) => ({ ...a, motor: a.ativo, ativo: a.ativo.replace(/-USD$/, "") }));
      // Zonas de compra guardadas na conta: a lista Quero comprar mostra a faixa e a página do ativo, os valores.
      try {
        const { zonas: zs = [] } = await api("GET", "/api/zonas");
        zonas = Object.fromEntries(zs.map((z) => [z.ativo, z]));
        const Lc = window.TW.LISTS && window.TW.LISTS().find((l) => l.id === "comprar");
        if (Lc) { Lc.alvo = {}; for (const z of zs) Lc.alvo[z.ativo] = [z.de || z.ate, z.ate]; }
      } catch { /* sem zonas, fica o que havia */ }
      await lerAlvos();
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
      rendaFixa = null; formRF = false; editarRF = false; calendario = null; calendarioTodos = false; taxas = null; taxasRefeito = false; resetNotas(); guardioes = null; acompanho = null; codigoNovo = null; window.KoiwardRF = null; bens = null; formBem = null; editarBens = false; window.KoiwardBens = null; simuladas = null; for (const k of Object.keys(resumoCache)) delete resumoCache[k];
      declaracao = null;
      agendaProv = null;
      disciplina = null;
      if (avisosCarteira && avisosCarteira.length) toast(avisosCarteira.join(" "));
      await lerListas();
      render();
      fotografar();
      abrirCompartilhado();
      abrirConviteDoLink();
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
      const r = await window.KW.formulario({
        titulo: "Alertas de cripto com o app fechado",
        texto: "Usam a sua chave grátis do CoinGecko (plano Demo). Crie em coingecko.com, em API, e cole aqui. Ela fica guardada cifrada e serve só para os seus alertas.",
        campos: [{ id: "chave", rotulo: "Chave do CoinGecko", tipo: "texto", obrigatorio: true, placeholder: "CG-…", faltou: "Cole a chave que o CoinGecko mostrou.",
          validar: (v) => (/^[A-Za-z0-9_-]{10,80}$/.test(v) ? "" : "Essa chave não parece do CoinGecko: ela começa com CG- e tem letras e números.") }],
        botao: "Guardar a chave", enviando: "Guardando…", erro: "Não consegui guardar a chave",
        enviar: async (v) => { await api("POST", "/api/fontes", { catalogo: "coingecko-usd", chave: v.chave.trim() }); },
      });
      if (!r) return;
      temChaveCripto = true;
      toast("Pronto: os alertas de cripto também chegam com o app fechado.");
      carregar();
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
        .then((j) => { lancamentosDe.set(ativo, j.lancamentos || []); quadroLancamentos(); quadroSimular(); })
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
        const fmt = (v) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 8 });
        const contas = Array.isArray(carteiras) && carteiras.length > 1 ? carteiras : null;
        const r = await window.KW.formulario({
          titulo: "Corrigir lançamento de " + ativo,
          texto: "A posição e o preço médio são refeitos com a correção.",
          campos: [
            { id: "tipo", rotulo: "Tipo", tipo: "escolha", valor: l.tipo, opcoes: [["compra", "Compra"], ["venda", "Venda"]] },
            { id: "data", rotulo: "Data", tipo: "data", valor: l.data, obrigatorio: true },
            { id: "quantidade", rotulo: "Quantidade", tipo: "numero", valor: fmt(l.quantidade), obrigatorio: true, validar: (v) => (v > 0 ? "" : "A quantidade precisa ser maior que zero.") },
            { id: "preco", rotulo: "Preço por unidade, em " + (l.moeda === "BRL" ? "reais" : "dólares"), tipo: "dinheiro", valor: fmt(l.preco), obrigatorio: true, validar: (v) => (v > 0 ? "" : "O preço precisa ser maior que zero.") },
            { id: "taxas", rotulo: "Taxas", tipo: "dinheiro", valor: l.taxas ? fmt(l.taxas) : "", placeholder: "0,00" },
            ...(contas ? [{ id: "carteira", rotulo: "Carteira", tipo: "lista", valor: l.carteira || "principal", opcoes: contas.map((c) => [c.id, c.nome]) }] : []),
          ],
          botao: "Salvar a correção", erro: "O motor não aceitou a correção",
          enviar: (v) => api("PATCH", "/api/lancamentos/" + l.id, { tipo: v.tipo, data: v.data, quantidade: v.quantidade, preco: v.preco, taxas: v.taxas || 0, ...(contas ? { carteira: v.carteira } : {}) }),
        });
        if (r) { toast("Lançamento corrigido."); depoisDeMudar(ativo); }
      });
      const apagar = document.createElement("button");
      apagar.type = "button"; apagar.className = "btn sm q"; apagar.textContent = "Apagar";
      apagar.addEventListener("click", async () => {
        // Apaga na hora e oferece desfazer (refaz o mesmo lançamento), em vez de perguntar antes.
        apagar.disabled = true;
        try {
          const descricao = texto.textContent;
          await api("DELETE", "/api/lancamentos/" + l.id);
          await depoisDeMudar(ativo); // o aviso de desfazer vem depois, para nenhum outro aviso cobri-lo
          // Volta pelo lote: o motor refaz a posição na ordem das datas e guarda a origem de antes.
          toast("Apagado: " + descricao + ".", async () => {
            try { await api("POST", "/api/lancamentos/lote", { lancamentos: [{ ativo: l.ativo, tipo: l.tipo, quantidade: l.quantidade, preco: l.preco, data: l.data, taxas: l.taxas || 0, moeda: l.moeda }], origem: l.origem || "app", carteira: l.carteira || "principal", jaNasUnidadesDeHoje: true }); toast("Lançamento de volta."); depoisDeMudar(ativo); }
            catch (e) { toast("Não consegui desfazer: " + e.message); }
          });
        } catch (e) { apagar.disabled = false; toast("O motor não aceitou: " + e.message); }
      });
      botoes.append(corrigir, apagar);
      linha.append(texto, botoes);
      caixa.append(linha);
    }
    main.append(caixa);
  }
  // ---------- antes de vender: o imposto e o que sobra se vender hoje ----------
  // Simulação no motor, com a mesma conta do quadro do imposto. Nada é vendido nem lançado.
  const simulacoes = new Map(); // ativo -> { q, p, t, r | erro | "carregando" }
  function quadroSimular() {
    if (!usuario || !ST.real || !String(ST.r || "").startsWith("ativo-")) return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-sim")) return;
    const ativo = ST.r.slice(6).toUpperCase();
    const lista = lancamentosDe.get(ativo);
    if (!Array.isArray(lista) || !lista.length) return; // quadroLancamentos busca a lista
    const posicao = Math.round(lista.reduce((s, l) => s + (l.tipo === "compra" ? l.quantidade : -l.quantidade), 0) * 1e8) / 1e8;
    if (!(posicao > 0)) return;
    const moeda = lista[0].moeda, a = A[ativo];
    // Preço de agora, só se a cotação está na mesma moeda dos lançamentos.
    const moedaCot = a && (a.moedaCot || (a.m === "B3" ? "BRL" : "USD"));
    const cotacaoNaMoeda = a && a.real && a.p > 0 && moedaCot === moeda ? a.p : null;
    const est = simulacoes.get(ativo) || { q: posicao, p: cotacaoNaMoeda, t: 0 };
    if (est.q > posicao) est.q = posicao;
    simulacoes.set(ativo, est);
    const caixa = elem("section", { id: "tw-sim", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-sim-t" });
    const nomeMoeda = moeda === "BRL" ? "reais" : "dólares";
    const dicas = {};
    const campo = (rotulo, valor, chave, dica) => {
      const input = elem("input", { id: "tw-sim-i" + chave, inputmode: "decimal", autocomplete: "off", value: valor == null ? "" : fmtQtd(valor), "aria-describedby": dica != null ? "tw-sim-d" + chave : null });
      input.addEventListener("input", () => { est[chave] = input.value.trim() === "" ? (chave === "t" ? 0 : NaN) : num(input.value); atualizarDicas(); agendar(); });
      dicas[chave] = dica != null ? elem("span", { id: "tw-sim-d" + chave, classe: "sub small", texto: dica }) : null;
      return elem("div", { classe: "field", estilo: "margin:0" }, elem("label", { for: "tw-sim-i" + chave, texto: rotulo }), input, dicas[chave]);
    };
    const tem = "Você tem " + fmtQtd(posicao) + (carteiraAtual !== "todas" ? ", somando todas as carteiras (o imposto é por pessoa)" : "");
    const atualizarDicas = () => { if (dicas.p) dicas.p.textContent = cotacaoNaMoeda && est.p === cotacaoNaMoeda ? "Cotação de agora" : "Preço que você escreveu"; };
    const resultado = elem("div", { estilo: "margin-top:14px" });
    caixa.append(
      elem("div", { classe: "hd" }, elem("h2", { id: "tw-sim-t", texto: "Antes de vender" }), elem("span", { classe: "lbl", texto: "simulação" })),
      elem("p", { classe: "sub", estilo: "margin-top:2px", texto: "O imposto e quanto sobra se vender hoje. Nada é vendido nem lançado." }),
      elem("div", { estilo: "display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-top:12px" },
        campo("Quantidade", est.q, "q", tem),
        campo("Preço, em " + nomeMoeda, est.p, "p", cotacaoNaMoeda ? "" : null),
        campo("Taxas, em " + nomeMoeda, est.t, "t")),
      resultado);
    atualizarDicas();
    let espera = null, pedido = 0;
    const agendar = () => { clearTimeout(espera); espera = setTimeout(simular, 450); };
    async function simular() {
      const meu = ++pedido;
      if (!(est.q > 0) || !(est.p > 0)) { resultado.replaceChildren(elem("p", { classe: "sub small", role: "status", texto: "Escreva a quantidade e o preço para simular." })); return; }
      if (est.q > posicao + 1e-9) { resultado.replaceChildren(elem("p", { classe: "small dn", role: "status", texto: tem + "." })); return; }
      resultado.setAttribute("aria-busy", "true");
      try {
        const r = await api("POST", "/api/simular-venda", { ativo, quantidade: est.q, preco: est.p, taxas: est.t || 0 });
        if (meu === pedido) { preencherSimulacao(resultado, r); resultado.append(acoesDaSimulacao(r)); }
      } catch (e) { if (meu === pedido) resultado.replaceChildren(elem("p", { classe: "small dn", role: "status", texto: "Não consegui simular: " + e.message })); }
      finally { if (meu === pedido) resultado.removeAttribute("aria-busy"); }
    }
    // Depois de simular: lançar a mesma venda sem digitar de novo, ou simular só o que cabe na isenção.
    const dec = (v) => (+v).toFixed(8).replace(/\.?0+$/, "").replace(".", ",");
    function acoesDaSimulacao(r) {
      const fila = elem("div", { classe: "row", estilo: "gap:8px;flex-wrap:wrap;margin-top:12px" });
      const lancar = elem("button", { classe: "btn sm", type: "button", texto: "Lançar esta venda" });
      lancar.dataset.open = "lanc"; lancar.dataset.t = ativo;
      const frase = "vendi " + dec(est.q) + " " + ativo + " a " + dec(est.p);
      const lida = window.KW && window.KW.parseNL ? window.KW.parseNL(frase) : null;
      if (lida && String(lida.t || "").toUpperCase() === ativo) lancar.dataset.nl = frase; // código que o parser não lê (ex.: "O", "BRK.B"): só o ativo
      // As taxas simuladas entram no campo de taxas, que a frase não leva.
      lancar.addEventListener("click", () => { if (est.t > 0) setTimeout(() => { const ft = document.getElementById("ftaxa"); if (ft && !ft.value) { ft.value = dec(est.t); ft.dispatchEvent(new Event("input", { bubbles: true })); } }, 300); });
      fila.append(lancar);
      const i = r.isencao;
      if (i && i.estoura && i.cabe > 0) {
        const qtd = r.classe === "cripto" ? Math.floor(i.quantidadeQueCabe * 1e6) / 1e6 : Math.floor(i.quantidadeQueCabe);
        if (qtd > 0 && qtd < est.q) fila.append(botao("Simular com " + fmtQtd(qtd), () => {
          est.q = qtd; const inp = document.getElementById("tw-sim-iq"); if (inp) { inp.value = fmtQtd(qtd); inp.focus(); } simular();
        }, "btn sm q", "Simular a venda de " + fmtQtd(qtd) + " " + ativo + ", o que cabe na isenção do mês"));
      }
      return fila;
    }
    const lanc = main.querySelector("#tw-lanc");
    if (lanc) main.insertBefore(caixa, lanc); else main.append(caixa);
    simular();
  }

  function preencherSimulacao(caixa, r) {
    const imposto = r.impostoMensal + r.impostoAnual;
    const ganhoTxt = (r.ganho >= 0 ? "+" : "−") + brl(Math.abs(r.ganho));
    const pctGanho = r.custo > 0 ? " (" + (r.ganho >= 0 ? "+" : "−") + Math.abs((r.ganho / r.custo) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%)" : "";
    const d = r.darfDoMes || {};
    const legendaImposto = r.impostoAnual > 0 ? "na declaração anual"
      : r.impostoMensal > 0.005 && d.depois > 0 && r.vence ? "DARF do mês: " + brl(d.depois) + ", até " + dataBr(r.vence)
      : r.impostoMensal > 0.005 && r.darfAMais === 0 && r.irrfRetido >= r.impostoMensal - 0.005 ? "retido na fonte pela corretora"
      : r.impostoMensal > 0.005 ? "menos de R$ 10: fica para o próximo DARF"
      : r.isencao?.dentro ? "isento neste mês" : null;
    const filhos = [
      // Resumo anunciado ao leitor de tela; o resto do quadro não fala a cada tecla.
      elem("div", { role: "status" },
        elem("p", { classe: "sub small", texto: "Sobra para você" }),
        elem("p", { classe: "mid money", estilo: "margin:2px 0 10px", texto: brl(r.liquido) }),
        elem("span", { classe: "money", estilo: "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)", texto: imposto > 0 ? "Imposto: " + brl(imposto) + "." : "Sem imposto." })),
      numeros([
        ["Você vende", brl(r.bruto), r.taxas > 0 ? "menos " + brl(r.taxas) + " de taxas" : null],
        ["Ganho sobre o preço médio", ganhoTxt, "custo " + brl(r.custo) + pctGanho, r.ganho > 0 ? "money up" : r.ganho < 0 ? "money dn" : "money"],
        ["Imposto", imposto > 0 ? brl(imposto) : "Nada", legendaImposto, imposto > 0 ? "money" : ""],
      ]),
    ];
    const i = r.isencao;
    if (i) {
      const nomeMes = mesNome(r.data.slice(0, 7)), oque = r.classe === "cripto" ? "cripto" : "ações";
      const cheioAntes = Math.min(1, i.antes / i.limite), cheioDepois = Math.min(1, i.depois / i.limite), passou = i.depois > i.limite;
      const cor = passou ? "var(--dn)" : "var(--c2, var(--sig))";
      filhos.push(elem("div", { classe: "lg", estilo: "grid-template-columns:minmax(0,1fr) auto;margin-top:12px" },
        elem("span", { texto: "Vendas de " + oque + " em " + nomeMes + (i.antes > 0 ? ", com esta" : "") }),
        elem("span", { classe: "money" + (passou ? " dn" : ""), estilo: "font-weight:600", texto: brl(i.depois) + " de " + brl(i.limite) }),
        elem("div", { classe: "bar", "aria-hidden": "true", estilo: "grid-column:1/-1;background:var(--s3);border-radius:2px;overflow:hidden" },
          elem("i", { estilo: "width:" + (cheioDepois * 100).toFixed(1) + "%;background:" + cor + ";opacity:.45" }),
          elem("i", { estilo: "width:" + (cheioAntes * 100).toFixed(1) + "%;background:" + cor }))));
      if (i.estoura) {
        const qtd = r.classe === "cripto" ? Math.floor(i.quantidadeQueCabe * 1e6) / 1e6 : Math.floor(i.quantidadeQueCabe);
        filhos.push(elem("div", { classe: "banner sig", estilo: "margin-top:10px;display:block" },
          elem("p", { texto: "Com esta venda, as vendas de " + oque + " de " + nomeMes + " passam de " + brl(i.limite) + " e o mês deixa de ser isento." }),
          i.cabe > 0 ? elem("p", { classe: "small money", estilo: "margin-top:6px", texto: "Até " + brl(i.cabe) + " em vendas de " + oque + " neste mês, o mês continua isento" + (qtd > 0 ? ": cerca de " + fmtQtd(qtd) + " " + r.ativo + " a este preço." : ".") }) : null));
      }
    }
    if (r.proximoMes) filhos.push(nota("Vendendo a partir de " + dataBr(r.proximoMes.data) + ", pelo mesmo preço, o imposto seria " + (r.proximoMes.imposto > 0 ? brl(r.proximoMes.imposto) : "zero") + ", " + brl(r.proximoMes.economia) + " a menos, se você não vender outras " + (r.classe === "cripto" ? "cripto" : "ações") + " naquele mês. O preço até lá pode subir ou cair."));
    if (r.daytrade) filhos.push(nota((r.daytradeQtd < r.quantidade ? fmtQtd(r.daytradeQtd) + " das " + fmtQtd(r.quantidade) + " unidades casam" : "A venda casa") + " com compras de hoje: essa parte é day trade, que paga 20% sobre o ganho, não tem isenção e deixa de ser day trade se a venda for a partir de amanhã."));
    if (r.ganho < -0.005) {
      const perda = -r.ganho, guardado = Math.min(perda, r.prejuizoGerado);
      filhos.push(nota("A venda dá " + brl(perda) + " de prejuízo" + (perda - guardado > 0.005 ? ": " + brl(perda - guardado) + " abatem ganhos deste mês e " + brl(guardado) + " ficam guardados para abater de ganhos futuros do mesmo tipo." : ", que fica guardado para abater de ganhos futuros do mesmo tipo.")));
    }
    if (r.prejuizoUsado > 0) filhos.push(nota("O ganho abate " + brl(r.prejuizoUsado) + " de prejuízo que você tinha de vendas anteriores."));
    if (r.irrfRetido > 0) filhos.push(nota("A corretora retém " + brl(r.irrfRetido) + " de imposto na fonte nesta venda. Ele já está no imposto acima e pode ser abatido do DARF."));
    if (r.impostoAnual > 0) filhos.push(nota("Ativo no exterior: o ganho entra no imposto anual de 15% sobre o lucro do ano, pago na declaração, não por DARF no mês."));
    for (const a of r.avisos || []) filhos.push(nota(a));
    filhos.push(nota("Estimativa com os seus lançamentos e a mesma conta do quadro do imposto. O preço de verdade é o da hora da venda. Não é recomendação para vender nem para manter."));
    for (const n of filhos) if (n && n.classList?.contains("note") && /R\$/.test(n.textContent)) n.classList.add("money");
    caixa.replaceChildren(...filhos);
  }

  // ---------- peso alvo na conta: por classe e, se a pessoa quiser, por ativo com faixa ----------
  // A conta vale. Alvos deste aparelho só sobem se foram feitos por esta mesma pessoa (dono das listas
  // daqui) e a conta ainda não tem nenhum; de outra pessoa, saem da tela.
  const padraoAlvos = () => (window.TW && window.TW.CLS0) || {};
  function aplicarAlvos(r) {
    const CLS = window.TW.CLS;
    if (r && r.classes) { ST.cfg.alvos = { ...r.classes }; for (const c in CLS) CLS[c].alvo = Number(r.classes[c]) || 0; }
    else { ST.cfg.alvos = null; const p = padraoAlvos(); for (const c in CLS) CLS[c].alvo = p[c] ?? CLS[c].alvo; }
    ST.cfg.tol = r && r.ativos && Object.keys(r.ativos).length ? JSON.parse(JSON.stringify(r.ativos)) : null;
    if (window.TW.save) window.TW.save();
  }
  async function lerAlvos() {
    // O dono é lido antes de lerListas(), que o regrava. Sem dono (primeiro login aqui) os alvos do
    // aparelho sobem, como as listas; de outra pessoa, saem.
    const dono = ls.ler(LS_DONO), meus = !!usuario && (!dono || dono === usuario.uid);
    ST.carteiraToda = carteiraAtual === "todas";
    let r;
    try { r = await api("GET", "/api/alvos"); } catch { if (!meus) aplicarAlvos(null); return; }
    if (!r.classes && !Object.keys(r.ativos || {}).length && ST.cfg.alvos && meus) {
      const corpo = { classes: Object.fromEntries(Object.keys(window.TW.CLS).map((c) => [c, Number(ST.cfg.alvos[c]) || 0])), ativos: ST.cfg.tol || {} };
      try { r = await api("PUT", "/api/alvos", corpo); } catch { return; }
    }
    aplicarAlvos(r);
  }
  function lerAlvosDaFolha() {
    const L = (s) => { const v = String(s || "").trim(); return v ? (window.KoiwardBusca ? KoiwardBusca.lerNumero(v) : num(v)) : null; };
    const classes = {};
    for (const i of document.querySelectorAll("[data-alvo]")) {
      const n = L(i.value) ?? 0;
      if (!(n >= 0 && n <= 100)) return { erro: ["", "O alvo de " + i.dataset.alvo + " vai de 0 a 100%."] };
      classes[i.dataset.alvo] = n;
    }
    const soma = Object.values(classes).reduce((a, b) => a + b, 0);
    if (Math.abs(soma - 100) > 0.01) return { erro: ["", "A soma dos alvos por classe precisa dar 100%. Está em " + soma.toLocaleString("pt-BR") + "%."] };
    // Começa do que a conta tem: ativos fora desta carteira (ou sem campo na folha) não perdem o alvo.
    const ativos = ST.cfg.tol ? JSON.parse(JSON.stringify(ST.cfg.tol)) : {};
    for (const i of document.querySelectorAll("[data-tola]")) if (!i.closest("[data-so-exemplo]")) delete ativos[i.dataset.tola];
    for (const i of document.querySelectorAll("[data-tola]")) {
      if (i.closest("[data-so-exemplo]")) continue;
      const t = i.dataset.tola, b = document.querySelector('[data-tolb="' + t + '"]');
      const alvo = L(i.value), tol = L(b && b.value);
      if (alvo == null || alvo === 0) continue; // em branco ou zero: sem alvo
      if (!(alvo > 0 && alvo <= 100)) return { erro: [i, "Use um % entre 0 e 100."] };
      if (tol != null && !(tol >= 0 && tol <= 50)) return { erro: [b, "A faixa vai de 0 a 50 pontos."] };
      ativos[t] = { alvo, tol: tol ?? 2 };
    }
    const somaA = Object.values(ativos).reduce((a, x) => a + x.alvo, 0);
    if (somaA > 100.01) return { erro: ["", "Os alvos por ativo somam " + somaA.toLocaleString("pt-BR") + "%: passam de 100%."] };
    return { classes, ativos };
  }

  function depoisDeMudar(ativo) {
    lancamentosDe.delete(ativo);
    simulacoes.delete(ativo);
    const a = A[ativo];
    if (a) { a.real = 0; a.pede = 0; } // a posição mudou: recota e recalcula
    return carregar();
  }
  // ---------- imposto de renda (estimativa do motor, na página da Carteira) ----------
  let ir = null, irDia = null; // resposta de /api/ir (ou "carregando") e o dia em que chegou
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
      const c = await window.KW.formulario({
        titulo: "Nova carteira ou conta",
        texto: "Separe por objetivo ou por corretora. O imposto e os proventos continuam somando todas.",
        campos: [
          { id: "nome", rotulo: "Nome", tipo: "texto", obrigatorio: true, placeholder: "Aposentadoria", sugestoes: ["Aposentadoria", "Reserva", "Filhos", "Day trade", "Dividendos", "Exterior"], faltou: "Dê um nome à carteira." },
          { id: "instituicao", rotulo: "Corretora ou banco (opcional)", tipo: "texto", sugestoes: ["XP", "Rico", "Clear", "BTG Pactual", "Nubank", "Inter", "Itaú", "Bradesco", "Banco do Brasil", "Caixa", "Santander", "Toro", "Genial", "Ágora", "Avenue", "C6 Bank", "Mercado Pago", "PicPay"] },
        ],
        botao: "Criar carteira", erro: "O motor não aceitou",
        enviar: async (v) => ({ nome: v.nome, ...(await api("POST", "/api/carteiras", { nome: v.nome, instituicao: v.instituicao || undefined })) }),
      });
      if (c) { carteiras = null; mudarCarteira(c.id); toast("Carteira " + c.nome + " criada. O que você lançar agora vai para ela."); }
    });
    rotulo.append(" ", sel);
    caixa.append(rotulo);
    const atual = carteiras.find((c) => c.id === carteiraAtual);
    if (atual && atual.id !== "principal") {
      const ren = document.createElement("button");
      ren.type = "button"; ren.className = "btn sm"; ren.textContent = "Renomear";
      ren.addEventListener("click", async () => {
        const r = await window.KW.formulario({
          titulo: "Renomear a carteira", campos: [{ id: "nome", rotulo: "Nome", tipo: "texto", valor: atual.nome, obrigatorio: true, faltou: "Dê um nome à carteira." }],
          botao: "Salvar", erro: "O motor não aceitou", enviar: (v) => api("PATCH", "/api/carteiras/" + atual.id, { nome: v.nome }),
        });
        if (r) { carteiras = null; render(); }
      });
      caixa.append(ren);
      if (!atual.lancamentos && !atual.proventos) {
        const ap = document.createElement("button");
        ap.type = "button"; ap.className = "btn sm"; ap.textContent = "Apagar";
        ap.addEventListener("click", async () => {
          // Vazia: apaga e oferece desfazer (cria de novo com o mesmo nome).
          if (ap.disabled) return;
          ap.disabled = true;
          try {
            await api("DELETE", "/api/carteiras/" + atual.id); carteiras = null; mudarCarteira("todas");
            toast("Carteira " + atual.nome + " apagada.", async () => {
              try { const c = await api("POST", "/api/carteiras", { nome: atual.nome, instituicao: atual.instituicao || undefined }); carteiras = null; mudarCarteira(c.id); }
              catch (e) { toast("Não consegui desfazer: " + e.message); }
            });
          } catch (e) { ap.disabled = false; toast("O motor não aceitou: " + e.message); }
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
      esquecerResumo();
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
    if (ir && ir !== "carregando" && irDia !== hoje()) ir = null; // "se pagar hoje" muda de um dia para o outro
    if (ir === null) {
      ir = "carregando";
      api("GET", "/api/ir").then((j) => { ir = j; irDia = hoje(); quadroIR(); }).catch(() => { ir = null; });
      return;
    }
    if (ir === "carregando" || (!ir.meses.length && !ir.semClasse.length)) return;
    const caixa = elem("section", { id: "tw-ir", classe: "surf", estilo: "margin-top:14px" });
    preencherIR(caixa);
    main.append(caixa);
  }

  const mesNome = (aaaamm) => NOME_MES[+aaaamm.slice(5, 7) - 1] + "/" + aaaamm.slice(0, 4);
  function preencherIR(caixa) {
    caixa.replaceChildren(cabecalho("Imposto de renda", "estimativa"));
    caixa.querySelector("h2").tabIndex = -1;
    // 1. DARFs a pagar
    const darfs = ir.darfs || [];
    if (darfs.length) {
      const lista = elem("div", { classe: "list" });
      for (const d of darfs) {
        const pago = botao("Já paguei", async (ev) => {
          ev.target.disabled = true;
          try {
            await api("POST", "/api/darf/pago", { mes: d.mes, codigo: d.codigo }); ir = null; calendario = null; render();
            // Desfazer apaga a marcação; se já havia um pagamento antes (só faltava a diferença), não oferece, para não perdê-lo.
            toast("DARF " + d.codigo + " de " + mesNome(d.mes) + " marcado como pago.", d.diferenca ? null : async () => {
              try { await api("POST", "/api/darf/pago", { mes: d.mes, codigo: d.codigo, pago: false }); ir = null; calendario = null; render(); toast("Voltou para a pagar."); }
              catch (e) { toast("Não consegui desfazer: " + e.message); }
            });
          }
          catch (e) { ev.target.disabled = false; toast("O motor não aceitou: " + e.message); }
        }, "btn sm q", "Marcar como pago o DARF " + d.codigo + " de " + mesNome(d.mes));
        const quando = d.vencido ? "venceu em " + dataBr(d.vence) : d.diasAte === 0 ? "vence hoje" : "vence em " + dataBr(d.vence) + (d.diasAte <= 7 ? " (" + d.diasAte + (d.diasAte > 1 ? " dias)" : " dia)") : "");
        // Os campos que o Sicalc pede, prontos para colar (período de apuração = último dia do mês).
        const [ano, mm] = d.mes.split("-").map(Number), fimMes = new Date(Date.UTC(ano, mm, 0)).getUTCDate();
        const h = d.vencido ? d.seForPagoHoje : null; // multa e juros se pagar hoje (conta do motor, com a Selic do Banco Central)
        const pct = (x) => x.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
        const dadosDarf = "Código da receita: " + d.codigo + "\nPeríodo de apuração: " + String(fimMes).padStart(2, "0") + "/" + String(mm).padStart(2, "0") + "/" + ano +
          "\nVencimento: " + dataBr(d.vence) + "\nValor do principal: " + brl(d.valor) +
          (h && h.total != null ? "\nPagamento em: " + dataBr(h.pagamento) + "\nValor da multa: " + brl(h.multa) + "\nValor dos juros: " + brl(h.juros) + "\nValor total: " + brl(h.total) : "");
        const copiar = botao("Copiar dados", async () => {
          try { await navigator.clipboard.writeText(dadosDarf); toast("Dados do DARF " + d.codigo + " copiados: código, período, vencimento e valor" + (h && h.total != null ? ", com multa, juros e total para pagar hoje." : ".")); }
          catch { toast("Não consegui copiar. " + dadosDarf.replace(/\n/g, "; ") + "."); }
        }, "btn sm q", "Copiar os dados do DARF " + d.codigo + " de " + mesNome(d.mes) + " para o Sicalc");
        const acoes = elem("div", { classe: "row", estilo: "gap:4px;flex-wrap:wrap;justify-content:flex-end" }, copiar, pago);
        const l = linha("DARF " + d.codigo + " · " + mesNome(d.mes), d.oQue + " · " + quando, brl(d.valor), d.diferenca ? "falta: o valor do mês subiu depois que você marcou como pago" : null, acoes);
        if (d.vencido) l.querySelector(".sub")?.classList.add("dn");
        if (h) {
          const mesesFaltam = (h.faltam || []).map(mesNome).join(", ");
          const txt = h.total != null
            ? "Se pagar hoje: multa de " + brl(h.multa) + " (" + pct(h.multaPct) + ", " + h.dias + (h.dias > 1 ? " dias" : " dia") + ") e juros de " + brl(h.juros) + " (" + pct(h.jurosPct) + (h.jurosPct ? ", Selic dos meses de atraso e 1% deste mês" : ", pago no mês do vencimento") + "). Total: " + brl(h.total) + "."
            : "Se pagar hoje: multa de " + brl(h.multa) + " (" + pct(h.multaPct) + "). " + (h.semSelic ? "Os juros não saíram agora: faltou a Selic." : "Os juros esperam a Selic de " + (mesesFaltam || "um dos meses") + " fechar na fonte.");
          l.insertBefore(elem("div", { classe: "sub small" + temDinheiro(txt), estilo: "grid-column:1/-1;margin-top:-6px", texto: txt }), l.lastChild);
        }
        lista.append(l);
      }
      caixa.append(lista);
      const vencidos = darfs.filter((d) => d.vencido);
      if (vencidos.length) caixa.append(elem("div", { classe: "banner off", estilo: "flex-direction:column;align-items:stretch" },
        elem("span", { texto: "DARF pago depois do vencimento leva multa (0,33% por dia, até 20%) e juros (Selic). A conta acima é do Koiward, para pagar hoje; o Sicalc, no site da Receita, emite o DARF com o valor oficial." }),
        ir.avisoSelic ? elem("span", { classe: "sub small", texto: ir.avisoSelic }) : null,
        vencidos.length > 1 ? elem("div", {}, botao("Já paguei os " + vencidos.length + " vencidos", async (ev) => {
          if (!(await window.KW.confirmar({ titulo: "Marcar " + vencidos.length + " DARFs vencidos como pagos?", texto: "Só marque se você já pagou. O Koiward não paga nem emite DARF.", botao: "Já paguei os " + vencidos.length }))) return;
          ev.target.disabled = true;
          const feitos = [];
          const desfazer = async () => {
            const volta = feitos.filter((d) => !d.diferenca);
            let n = 0;
            try { for (const d of volta) { await api("POST", "/api/darf/pago", { mes: d.mes, codigo: d.codigo, pago: false }); n++; } toast(n > 1 ? "Voltaram para a pagar." : "Voltou para a pagar."); }
            catch (e) { toast("Desfiz " + n + " de " + volta.length + ". Não consegui o resto: " + e.message); }
            finally { ir = null; calendario = null; render(); }
          };
          try {
            for (const d of vencidos) { await api("POST", "/api/darf/pago", { mes: d.mes, codigo: d.codigo }); feitos.push(d); }
            ir = null; calendario = null; render();
            toast(feitos.length + " DARFs marcados como pagos.", feitos.some((d) => !d.diferenca) ? desfazer : null);
          }
          catch (e) {
            ir = null; calendario = null; render();
            toast((feitos.length ? feitos.length + " de " + vencidos.length + " marcados; o resto o motor não aceitou: " : "O motor não aceitou: ") + e.message, feitos.some((d) => !d.diferenca) ? desfazer : null);
          }
        }, "btn sm")) : null));
      if (darfs.some((d) => !d.vencido)) caixa.append(nota("Os que ainda vão vencer ganham aviso no celular 3 dias antes e no dia, às 10h, se os avisos estiverem ligados. O Koiward não emite nem paga DARF."));
    } else caixa.append(elem("p", { classe: "sub", texto: "Nenhum DARF a pagar pelos seus lançamentos." }));
    // 2. Isenção do mês
    const i = ir.isencaoDoMes;
    if (i) {
      caixa.append(elem("h3", { estilo: "margin-top:18px", texto: "Vendas de " + mesNome(i.mes) }));
      const barra = (rotulo, x) => {
        const cheio = Math.min(1, x.vendido / x.limite), passou = x.vendido > x.limite;
        return elem("div", { classe: "lg", estilo: "grid-template-columns:minmax(0,1fr) auto" },
          elem("span", { texto: rotulo }),
          elem("span", { classe: "money" + (passou ? " dn" : ""), estilo: "font-weight:600", texto: brl(x.vendido) + " de " + brl(x.limite) }),
          elem("div", { classe: "bar", role: "img", "aria-label": Math.round((x.vendido / x.limite) * 100) + "% do limite de isenção", estilo: "grid-column:1/-1;background:var(--s3);border-radius:2px;overflow:hidden" },
            elem("i", { estilo: "display:block;height:100%;width:" + (cheio * 100).toFixed(1) + "%;background:" + (passou ? "var(--dn)" : "var(--c2, var(--sig))") })),
          passou ? elem("span", { classe: "small dn", estilo: "grid-column:1/-1", texto: "Passou do limite: o ganho deste mês paga imposto." }) : null);
      };
      caixa.append(barra("Ações", i.acoes), barra("Cripto", i.cripto));
      caixa.append(nota("Se as vendas de ações do mês somam até R$ 20 mil, o ganho delas é isento; em cripto, até R$ 35 mil. ETF, FII e day trade pagam sempre."));
    }
    // 3. Classe que falta
    for (const ativo of ir.semClasse) {
      const escolher = (classe) => async () => {
        try { await api("POST", "/api/ir/classe", { ativo, classe }); ir = null; calendario = null; render(); } catch (e) { toast("O motor não aceitou: " + e.message); }
      };
      // A lista da CVM costuma saber: o app sugere e a pessoa confirma com um toque.
      const sabido = { FII: "fii", ETF: "etf", Unit: "unit" }[window.KW && window.KW.classeDe ? window.KW.classeDe(ativo) : ""];
      const nomes = { fii: "um fundo imobiliário (FII)", etf: "um ETF", unit: "uma unit" };
      caixa.append(elem("div", { classe: "banner sig", estilo: "flex-direction:column;align-items:stretch;margin-top:14px" },
        elem("span", { texto: sabido ? "Pela lista da CVM, " + ativo + " é " + nomes[sabido] + ". Sem confirmar, ele fica fora da conta do imposto." : ativo + " termina em 11 e pode ser FII, ETF ou unit. Sem saber, ele fica fora da conta. O que é?" }),
        sabido ? elem("button", { type: "button", classe: "btn sm pri", estilo: "align-self:flex-start", texto: "Confirmar: é " + { fii: "FII", etf: "ETF", unit: "unit" }[sabido], onclick: escolher(sabido) }) : null,
        elem("div", { classe: "seg", role: "group", "aria-label": "Classe de " + ativo, estilo: "align-self:flex-start" },
          elem("button", { type: "button", texto: "FII", onclick: escolher("fii") }), elem("button", { type: "button", texto: "ETF", onclick: escolher("etf") }), elem("button", { type: "button", texto: "Unit", onclick: escolher("unit") }))));
    }
    // 4. Mês a mês
    const meses = ir.meses.filter((m) => m.acoes.vendas || m.daytrade.ganho || m.fii.ganho || m.cripto.vendas).slice(-12).reverse();
    if (meses.length) {
      caixa.append(elem("h3", { estilo: "margin-top:18px", texto: "Mês a mês" }));
      const lista = elem("div", { classe: "list" });
      for (const m of meses) {
        const partes = [];
        if (m.acoes.vendas) partes.push("ações " + brl(m.acoes.vendas) + (m.acoes.isento ? ", isento" : ""));
        if (m.daytrade.ganho) partes.push("day trade " + brl(m.daytrade.ganho));
        if (m.fii.ganho) partes.push("FII " + brl(m.fii.ganho));
        if (m.cripto.vendas) partes.push("cripto " + brl(m.cripto.vendas) + (m.cripto.isento ? ", isento" : ""));
        const total = (m.darf6015.valor || 0) + (m.cripto.darf4600.valor || 0);
        lista.append(linha(mesNome(m.mes), "vendas: " + partes.join(" · "), total ? brl(total) : "sem DARF",
          total ? "até " + dataBr(m.darf6015.vence) : m.darf6015.acumulaParaOProximo ? brl(m.darf6015.acumulaParaOProximo) + " vai para o mês seguinte" : null));
      }
      caixa.append(lista);
    }
    const pr = ir.prejuizos;
    if (pr.comum || pr.daytrade || pr.fii) caixa.append(elem("h3", { estilo: "margin-top:18px", texto: "Prejuízo para abater" }),
      numeros([pr.comum ? ["Operações comuns", brl(pr.comum)] : null, pr.daytrade ? ["Day trade", brl(pr.daytrade)] : null, pr.fii ? ["FII", brl(pr.fii)] : null]));
    for (const e of ir.exterior) caixa.append(elem("p", { classe: "small money", estilo: "margin-top:10px", texto: "Exterior em " + e.ano + ": ganho de " + brl(e.ganho) + ", cerca de " + brl(e.imposto15) + " de imposto na declaração anual (15%)." }));
    caixa.append(nota([...ir.avisos, ir.aviso, "Regras: Lei 11.033/2004, IN RFB 1.585/2015 e páginas de renda variável da Receita."].join(" ")));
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
      " Os que já estiverem no Koiward não entram de novo.";
    if (!(await window.KW.confirmar({ titulo: "Importar " + lista.length + " proventos?", texto: msg, botao: "Importar " + lista.length }))) return;
    const r = await api("POST", "/api/proventos/lote", { proventos: lista, origem: "b3", carteira: carteiraDeLancar() });
    toast(r.importados + " proventos importados" + (r.repetidos ? ", " + r.repetidos + " já estavam aqui" : "") + ".", desfazerProventos(r.ids));
    proventos = null; historico = null; esquecerResumo();
    render();
  }

  /** Desfazer de proventos lançados juntos: uma ida só ao motor, com os ids que o lote devolveu. */
  const desfazerProventos = (ids) => (ids && ids.length ? async () => {
    try {
      const r = await api("POST", "/api/proventos/apagar", { ids });
      const n = r.apagados || 0;
      toast((n > 1 ? "Desfeito: " + n + " proventos saíram." : n ? "Desfeito: o provento saiu." : "Nada a desfazer: esses proventos já tinham saído.") + (n && r.jaTinhamSaido ? " " + r.jaTinhamSaido + " já tinham saído antes." : ""));
    } catch (e) { toast("Não consegui desfazer: " + e.message); }
    finally { agendaProv = null; proventos = null; historico = null; esquecerResumo(); render(); }
  } : null);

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
        b.disabled = true;
        try {
          await api("DELETE", "/api/proventos/" + x.id); proventos = null; historico = null; esquecerResumo(); render();
          toast("Provento de " + x.ativo + " de " + dataBr(x.data) + " apagado.", async () => {
            try { await api("POST", "/api/proventos/lote", { proventos: [{ ativo: x.ativo, tipo: x.tipo, data: x.data, valor: x.valor, moeda: x.moeda || "BRL", ...(x.quantidade ? { quantidade: x.quantidade } : {}) }], origem: x.origem || "app", carteira: x.carteira || "principal" }); proventos = null; historico = null; esquecerResumo(); render(); toast("Provento de volta."); }
            catch (e) { toast("Não consegui desfazer: " + e.message); }
          });
        } catch (e) { b.disabled = false; toast("O motor não aceitou: " + e.message); }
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
    // FII paga "rendimento"; o resto começa em dividendo. O tipo muda sozinho ao escolher o ativo.
    const tipoDe = (it) => (it.k === "FII" ? "rendimento" : "dividendo");
    const moedaDoAtivo = (t) => (mercado(t) === "B3" ? "BRL" : "USD");
    const marcar = (tipo) => window.KW.marcarEscolha && window.KW.marcarEscolha("tipo", tipo);
    const r = await window.KW.formulario({
      titulo: "Lançar provento",
      texto: "Valor como caiu na conta. O JCP já vem com o imposto retido (17,5% desde 2026).",
      campos: [
        { id: "ativo", rotulo: "Ativo", tipo: "ativo", obrigatorio: true, placeholder: "ITUB4, HGLG11…", faltou: "Escolha o ativo que pagou.", aoEscolher: (it) => marcar(tipoDe(it)) },
        { id: "tipo", rotulo: "Tipo", tipo: "escolha", valor: "dividendo", opcoes: [["dividendo", "Dividendo"], ["jcp", "JCP"], ["rendimento", "Rendimento"], ["juros", "Juros"]] },
        { id: "data", rotulo: "Data do pagamento", tipo: "data", valor: hoje(), obrigatorio: true, dica: "Data futura entra em \"A receber\"." },
        { id: "valor", rotulo: "Valor recebido", tipo: "dinheiro", obrigatorio: true, placeholder: "0,00", validar: (v) => (v > 0 ? "" : "O valor precisa ser maior que zero.") },
      ],
      botao: "Lançar provento", erro: "O motor não aceitou",
      enviar: async (v) => ({ ...v, moeda: moedaDoAtivo(v.ativo), res: await api("POST", "/api/proventos", { ativo: v.ativo, tipo: v.tipo, data: v.data, valor: v.valor, moeda: moedaDoAtivo(v.ativo), carteira: carteiraDeLancar() }) }),
    });
    if (!r) return;
    proventos = null; historico = null; esquecerResumo(); render();
    const valorTxt = (r.moeda === "BRL" ? brl(r.valor) : "US$ " + Number(r.valor).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    const id = r.res && r.res.ids && r.res.ids[0];
    if (!id) { toast("Esse provento de " + r.ativo + " já estava lançado."); return; }
    toast("Provento lançado: " + r.ativo + ", " + valorTxt + " em " + dataBr(r.data) + ".", async () => {
      try { await api("DELETE", "/api/proventos/" + id); proventos = null; historico = null; esquecerResumo(); render(); toast("Provento desfeito."); }
      catch (e) { toast("Não consegui desfazer: " + e.message); }
    });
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
      if (arq) await importarArquivoB3(arq);
    });
    // Nota de corretagem em PDF: lida neste aparelho, na folha de lançar (dá para conferir antes de lançar).
    const notaPdf = window.KoiwardNotaPdf ? elem("div", { estilo: "margin-top:14px;padding-top:12px;border-top:1px solid var(--line)" },
      elem("h3", { estilo: "margin:0 0 4px", texto: "Nota de corretagem em PDF" }),
      elem("p", { classe: "sub small", texto: "A nota que a corretora manda (padrão Sinacor), uma ou várias de uma vez. No celular, também pelo Compartilhar > Koiward. Os PDFs e a senha ficam neste aparelho; você confere as operações e as taxas antes de lançar." }),
      botao("Ler notas em PDF", () => { if (window.KW?.abrirLancamento) window.KW.abrirLancamento(); else window.TW.sheet("lanc"); setTimeout(() => { if (!window.KW?.lerNotaPdf?.()) toast("Abra Lançar operação e toque em Ler notas em PDF."); }, 0); }, "btn sm")) : null;
    caixa.append(h, p, entrada);
    if (notaPdf) caixa.append(notaPdf);
    main.append(caixa);
  }
  // O primeiro uso também importa o extrato, sem precisar ir à Carteira.
  document.addEventListener("change", async (ev) => {
    const entrada = ev.target;
    if (!(entrada instanceof HTMLInputElement) || !("kwB3" in entrada.dataset)) return;
    const arq = entrada.files && entrada.files[0];
    entrada.value = "";
    if (arq) await importarArquivoB3(arq);
  });
  // Extrato recebido pelo "Compartilhar" do celular: o sw.js guarda o arquivo e abre /?compartilhado=1.
  // Aqui, já com a conta, ele sai da guarda e vira a mesma prévia de sempre; nada entra sem o toque em Importar.
  // Link do convite de guardião (?guardiao=KG-...): leva a Dados > Modo guardião com o código já no campo.
  // Não aceita sozinho: a pessoa confere o nome e toca em Aceitar. O endereço é limpo na hora.
  let codigoDoLink = null, conviteAvisado = false; // o código fica até o aceite ou até a pessoa mexer no campo
  function abrirConviteDoLink() {
    const q = new URLSearchParams(location.search);
    if (!q.has("guardiao")) return;
    const m = String(q.get("guardiao") || "").match(/^kg-([a-hjkmnp-z2-9]{4})-([a-hjkmnp-z2-9]{4})-([a-hjkmnp-z2-9]{4})$/i);
    q.delete("guardiao");
    history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : "") + "#dados");
    if (!m) { toast("O link do convite está incompleto. Peça o código a quem convidou."); return; }
    codigoDoLink = m[0].toUpperCase(); conviteAvisado = false;
    // O replaceState já pôs #dados no endereço: trocar o hash de novo não dispara a troca de tela.
    if (ST.r !== "dados") window.dispatchEvent(new HashChangeEvent("hashchange")); else render();
  }
  let lendoCompartilhado = false;
  async function abrirCompartilhado() {
    if (lendoCompartilhado || !usuario || !ST.real || !("caches" in window)) return;
    if (!new URLSearchParams(location.search).has("compartilhado")) return;
    lendoCompartilhado = true;
    try {
      const c = await caches.open("koiward-compartilhado");
      const r = await c.match("/compartilhado");
      // Notas em PDF compartilhadas: lidas antes de apagar a guarda.
      const nPdfs = r ? Number(r.headers.get("x-pdfs") || 0) : 0;
      const pdfs = [];
      for (let i = 0; i < Math.min(nPdfs, 20); i++) {
        const x = await c.match("/compartilhado/pdf/" + i);
        if (x) pdfs.push(new File([await x.blob()], decodeURIComponent(x.headers.get("x-nome") || "nota.pdf"), { type: "application/pdf" }));
      }
      const corpoGuardado = r && !r.headers.has("x-pdfs") ? await r.blob() : null; // lido antes de apagar a guarda
      await caches.delete("koiward-compartilhado");
      history.replaceState(null, "", location.pathname + (location.hash || "#carteira"));
      // Só o que acabou de chegar (até 30 min): um arquivo antigo nunca aparece como se fosse novo.
      if (!r || !(Date.now() - Number(r.headers.get("x-quando") || 0) < 30 * 60 * 1000)) { toast("O arquivo compartilhado não chegou. Tente de novo ou escolha o extrato na Carteira."); return; }
      if (r.headers.has("x-pdfs")) {
        const fora = Number(r.headers.get("x-fora") || 0);
        if (!pdfs.length) { toast(fora ? "As notas compartilhadas passam do tamanho que leio (15 MB cada, 60 MB juntas)." : "As notas compartilhadas não chegaram. Tente de novo ou toque em Ler notas em PDF."); return; }
        if (fora) toast(fora + (fora > 1 ? " arquivos ficaram" : " arquivo ficou") + " de fora: até 20 notas, 15 MB cada e 60 MB juntas.");
        if (!window.KW?.lerPdfsRecebidos || !window.KoiwardNotaPdf || !(await window.KW.lerPdfsRecebidos(pdfs))) toast("Não consegui abrir a folha de lançar. Toque em Lançar operação e depois em Ler notas em PDF.");
        return;
      }
      if (r.headers.get("x-grande")) { toast("O arquivo compartilhado passa de 10 MB. O extrato da B3 costuma ter bem menos: confira se é o arquivo certo."); return; }
      const nome = decodeURIComponent(r.headers.get("x-nome") || "extrato.xlsx");
      const corpo = corpoGuardado;
      const cabeca = new Uint8Array(await corpo.slice(0, 4).arrayBuffer());
      const ehXlsx = /\.xlsx$/i.test(nome) || /spreadsheetml/.test(r.headers.get("x-tipo") || "") || (cabeca[0] === 0x50 && cabeca[1] === 0x4b && cabeca[2] === 3 && cabeca[3] === 4);
      if (!ehXlsx) { toast("Recebi " + nome + ", mas só leio o extrato da B3 em Excel (.xlsx)."); return; }
      await importarArquivoB3(new File([corpo], /\.xlsx$/i.test(nome) ? nome : nome + ".xlsx"));
    } catch (e) { toast("Não consegui abrir o arquivo compartilhado: " + e.message); }
    finally { lendoCompartilhado = false; }
  }

  async function importarArquivoB3(arq) {
    {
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
          " O extrato não traz corretagem; as que já estiverem no Koiward não entram de novo.";
        const insts = [...new Set(lancamentos.map((l) => l.instituicao).filter(Boolean))];
        // Prévia: as operações mais novas, como vão entrar, e quem é novo na carteira.
        const esc = window.TW.esc;
        const fmtQ = (q) => Number(q).toLocaleString("pt-BR", { maximumFractionDigits: 6 });
        const fmtR = (v) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
        const recentes = lancamentos.slice().sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
        const novos = [...new Set(lancamentos.map((l) => l.ativo))].filter((t) => !POS[t]);
        const html = '<table class="cmp money" style="margin:0 0 6px"><thead><tr><th>Operação</th><th>Data</th><th>Qtd.</th><th>Preço</th></tr></thead><tbody>' +
          recentes.slice(0, 6).map((l) => "<tr><td>" + (l.tipo === "compra" ? "Compra" : "Venda") + " <b>" + esc(l.ativo) + "</b></td><td>" + esc(dataBr(l.data)) + "</td><td>" + esc(fmtQ(l.quantidade)) + "</td><td>" + esc(fmtR(l.preco)) + "</td></tr>").join("") +
          "</tbody></table>" + (recentes.length > 6 ? '<p class="note" style="margin:0 0 10px">E mais ' + (recentes.length - 6) + " operações, até " + esc(dataBr(datas[0])) + ".</p>" : "") +
          (novos.length ? '<p class="note" style="margin:0 0 14px">Entram na carteira: ' + esc(novos.slice(0, 8).join(", ")) + (novos.length > 8 ? " e mais " + (novos.length - 8) : "") + ".</p>" : '<p class="note" style="margin:0 0 14px">Nenhum ativo novo: todos já estão na carteira.</p>');
        // Uma pergunta só: importar e, se houver várias corretoras, como separar.
        const resp = await window.KW.confirmar(insts.length > 1
          ? { titulo: "Importar " + lancamentos.length + " operações?", texto: resumo + "\n\nO extrato tem " + insts.length + " corretoras: " + insts.join(", ") + ".", html, botao: "Uma carteira por corretora", outro: "Tudo em " + nomeDaCarteira(carteiraDeLancar()) }
          : { titulo: "Importar " + lancamentos.length + " operações?", texto: resumo, html, botao: "Importar " + lancamentos.length });
        if (!resp) return;
        const porInstituicao = insts.length > 1 && resp === "ok";
        const r = await api("POST", "/api/lancamentos/lote", { lancamentos, origem: "b3", carteira: carteiraDeLancar(), porInstituicao });
        const ids = r.ids || [];
        lancamentosDe.clear();
        // Carrega antes do aviso: um aviso do carregar (ex.: venda maior que as compras) não cobre o Desfazer.
        try { await carregar(); } catch { /* o aviso sai mesmo assim */ }
        toast(r.importados + (r.importados === 1 ? " operação importada" : " operações importadas") + (r.repetidos ? ", " + r.repetidos + " já estavam aqui" : "") + ".", ids.length ? async () => {
          try { const d = await api("POST", "/api/lancamentos/desfazer-lote", { ids, carteiras: r.carteirasNovas || [] }); toast("Importação desfeita: " + d.apagados + (d.apagados === 1 ? " operação saiu." : " operações saíram.") + (d.carteiras && d.carteiras.length ? " As carteiras criadas por ela também." : "")); lancamentosDe.clear(); carregar(); }
          catch (e) { toast("Não consegui desfazer: " + e.message); }
        } : null);
      } catch (e) { toast("Não consegui importar: " + e.message); }
    }
  }

  // ---------- importar planilha de outro app (CSV ou .xlsx) ----------
  // Lida neste aparelho (app/planilha.js). Prévia com as colunas que o Koiward achou, que a pessoa pode trocar,
  // e as primeiras operações já convertidas; nada vai para o motor antes do toque em Importar.
  let previa = null; // { nome, abas?, aba, linhas, det, mapa, formato, decimal, sepCampo, brasileiro, moedaFixa, entendiSemTipo }
  let lendoPlanilha = false;
  const NOME_CAMPO = { data: "Data", ativo: "Ativo", tipo: "Compra ou venda", quantidade: "Quantidade", preco: "Preço unitário", total: "Valor total", taxas: "Taxas", moeda: "Moeda", instituicao: "Corretora" };
  // Moeda quando a planilha não diz: num arquivo brasileiro, cripto e códigos que terminam em número são em reais.
  const moedaDaPrevia = (cod) => {
    if (previa.moedaFixa) return previa.moedaFixa;
    if (previa.brasileiro && (mercado(cod) === "Cripto" || /\d{1,2}$/.test(cod))) return "BRL";
    return mercado(cod) === "B3" ? "BRL" : "USD";
  };
  function quadroPlanilha() {
    if (!usuario || !ST.real || ST.r !== "carteira" || !window.KoiwardPlanilha) return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-planilha")) return;
    const caixa = elem("section", { id: "tw-planilha", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-planilha-t" });
    main.append(caixa);
    preencherPlanilha(caixa);
  }
  /** Recalcula o que depende das colunas escolhidas: formato das datas e separador decimal. */
  function reavaliar() {
    const P = window.KoiwardPlanilha;
    const corpo = previa.linhas.slice(previa.det.linhaCabecalho + 1);
    previa.formatoAchado = previa.mapa.data == null ? "iso" : P.formatoDasDatas(corpo.map((l) => l[previa.mapa.data]));
    // A resposta da pessoa fica guardada à parte: trocar uma coluna e voltar não a substitui pelo que outra coluna sugeriu.
    previa.formato = previa.formatoAchado ? (previa.formatoAchado === "mdy" ? "mdy" : "dmy") : previa.formatoEscolhido ?? null;
    previa.decimalAchado = P.separadorDecimal(previa.linhas, { linhaCabecalho: previa.det.linhaCabecalho, mapa: previa.mapa }, previa.sepCampo);
    previa.decimal = previa.decimalAchado || previa.decimalEscolhido || null;
  }
  /** "linhas 2, 3 e 4: motivo; linha 7: outro motivo." Linhas com o mesmo motivo andam juntas. */
  function motivosAgrupados(fora) {
    const grupos = new Map();
    for (const x of fora) grupos.set(x.motivo, [...(grupos.get(x.motivo) || []), x.linha]);
    const nums = (ls) => ls.length === 1 ? "linha " + ls[0] : "linhas " + (ls.length > 6 ? ls.slice(0, 5).join(", ") + " e mais " + (ls.length - 5) : ls.slice(0, -1).join(", ") + " e " + ls.at(-1));
    const g = [...grupos].map(([motivo, ls]) => nums(ls) + ": " + motivo);
    return g.slice(0, 4).join("; ") + (g.length > 4 ? "; e outros " + (g.length - 4) + " motivos" : "") + ".";
  }
  function preencherPlanilha(caixa, focoDepois) {
    const P = window.KoiwardPlanilha;
    const entrada = elem("input", { type: "file", accept: ".csv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", hidden: true, "aria-hidden": "true" });
    entrada.addEventListener("change", async () => {
      const arq = entrada.files && entrada.files[0];
      entrada.value = "";
      if (!arq) return;
      lendoPlanilha = true; preencherPlanilha(caixa, "#tw-planilha-estado");
      try { previa = await lerArquivo(arq); }
      catch (e) { previa = null; toast("Não consegui ler o arquivo: " + e.message); }
      lendoPlanilha = false;
      preencherPlanilha(caixa, previa ? "#tw-planilha-resumo" : "#tw-planilha-t");
    });
    const escolher = botao(lendoPlanilha ? "Lendo o arquivo…" : previa ? "Escolher outro arquivo" : "Escolher arquivo", () => entrada.click(), previa ? "btn sm q" : "btn sm");
    escolher.disabled = lendoPlanilha;
    const titulo = elem("h2", { id: "tw-planilha-t", tabindex: "-1", texto: "Importar de outro app" });
    if (!previa) {
      caixa.replaceChildren(titulo,
        elem("p", { classe: "sub small", estilo: "margin-top:6px", texto: "Exporte as suas operações do app que você usa hoje (Kinvo, Investidor10, Status Invest, Yahoo Finance e outros) ou use a sua própria planilha, em CSV ou Excel. O Koiward acha as colunas, mostra o que entendeu e só importa quando você confirmar. O arquivo é lido neste aparelho." }),
        elem("div", { estilo: "margin-top:10px" }, escolher),
        elem("p", { id: "tw-planilha-estado", tabindex: "-1", classe: "sub small", role: "status", estilo: "margin-top:6px", texto: lendoPlanilha ? "Lendo o arquivo neste aparelho…" : "" }), entrada);
      if (focoDepois) focar(caixa, focoDepois);
      return;
    }
    const conv = P.converter(previa.linhas, { linhaCabecalho: previa.det.linhaCabecalho, mapa: previa.mapa, formatoData: previa.formato, decimal: previa.decimal, moedaPadrao: moedaDaPrevia, hoje: hoje() });
    const ls = conv.lancamentos;
    const datas = ls.map((l) => l.data).sort();
    const compras = ls.filter((l) => l.tipo === "compra").length;
    const resumo = ls.length
      ? ls.length + (ls.length > 1 ? " operações" : " operação") + " de " + dataBr(datas[0]) + " a " + dataBr(datas.at(-1)) + ": " + [[compras, " compra", " compras"], [ls.length - compras, " venda", " vendas"]].filter(([n]) => n).map(([n, um, varias]) => n + (n === 1 ? um : varias)).join(" e ") + "."
      : (!previa.decimalAchado && previa.decimal == null) || (!previa.formatoAchado && previa.formato == null) ? "Responda às perguntas abaixo para ver as operações." : "Nenhuma operação reconhecida com estas escolhas.";
    const partes = [titulo, elem("p", { classe: "sub small", estilo: "margin-top:2px", texto: previa.nome + (previa.abas ? ", aba " + previa.aba : "") }),
      elem("p", { id: "tw-planilha-resumo", tabindex: "-1", role: "status", estilo: "margin-top:10px;font-weight:600", texto: resumo })];
    const seletor = (id, rotulo, opcoes, valor, aoMudar) => {
      const sel = elem("select", { id, classe: "inp" }, opcoes.map(([v, t]) => elem("option", { value: v, texto: t })));
      sel.value = valor;
      sel.addEventListener("change", () => aoMudar(sel.value));
      return elem("label", { classe: "field", for: id, estilo: "margin-bottom:0" }, elem("span", { texto: rotulo }), sel);
    };
    // Perguntas que só a pessoa responde: aba, separador decimal, formato das datas, moeda.
    const perguntas = elem("div", { estilo: "display:grid;gap:10px;margin-top:12px" });
    if (previa.abas && previa.abas.length > 1) perguntas.append(seletor("tw-pl-aba", "Aba", previa.abas.map((a) => [a, a]), previa.aba, (v) => { try { previa = montarPrevia(previa.nome, previa.todas, v, previa.sepCampo); } catch (e) { toast("Não consegui ler a aba " + v + ": " + e.message); } preencherPlanilha(caixa, "#tw-pl-aba"); }));
    if (!previa.decimalAchado) perguntas.append(seletor("tw-pl-decimal", "Números como 1.000 são", [["", "Escolha"], [",", "Mil (vírgula é decimal: 38,50)"], [".", "Um (ponto é decimal: 38.50)"]], previa.decimal ?? "", (v) => { previa.decimal = previa.decimalEscolhido = v || null; preencherPlanilha(caixa, "#tw-pl-decimal"); }));
    if (!previa.formatoAchado) perguntas.append(seletor("tw-pl-formato", "As datas estão como", [["", "Escolha"], ["dmy", "Dia/mês/ano (31/01/2026)"], ["mdy", "Mês/dia/ano (01/31/2026)"]], previa.formato ?? "", (v) => { previa.formato = previa.formatoEscolhido = v || null; preencherPlanilha(caixa, "#tw-pl-formato"); }));
    if (previa.mapa.moeda == null) perguntas.append(seletor("tw-pl-moeda", "Moeda (a planilha não diz)", [["", previa.brasileiro ? "Automática (B3 e cripto em reais)" : "Automática (B3 em R$, resto em US$)"], ["BRL", "Tudo em reais"], ["USD", "Tudo em dólar"]], previa.moedaFixa ?? "", (v) => { previa.moedaFixa = v || null; preencherPlanilha(caixa, "#tw-pl-moeda"); }));
    if (perguntas.childElementCount) partes.push(perguntas);
    // Colunas: cada campo com a coluna que o Koiward achou; a pessoa troca se errou.
    const opcoes = [["", "Não tem"], ...previa.det.cabecalho.map((c, i) => [String(i), String(c ?? "").trim() || "Coluna " + (i + 1)])];
    const grade = elem("div", { classe: "two", estilo: "margin-top:10px" });
    for (const campo of ["data", "ativo", "tipo", "quantidade", "preco", "total", "taxas", "moeda"]) {
      const extras = campo === "taxas" && previa.mapa.taxasExtras ? " (+" + previa.mapa.taxasExtras.length + " somadas)" : "";
      grade.append(seletor("tw-pl-" + campo, NOME_CAMPO[campo] + extras, opcoes, previa.mapa[campo] == null ? "" : String(previa.mapa[campo]), (v) => {
        if (v === "") delete previa.mapa[campo]; else previa.mapa[campo] = Number(v);
        if (campo === "taxas") delete previa.mapa.taxasExtras;
        reavaliar();
        preencherPlanilha(caixa, "#tw-pl-" + campo);
      }));
    }
    const det = elem("details", { estilo: "margin-top:12px" }, elem("summary", { texto: "Colunas que o Koiward usou" }), grade);
    if (!ls.length) det.open = true;
    partes.push(det);
    if (ls.length) {
      // Resumo por ativo: o número que a pessoa confere com o app de onde veio.
      const res = P.resumoPorAtivo(ls);
      partes.push(elem("h3", { estilo: "margin-top:14px", texto: "Confira com o app de onde veio" }));
      const lista = elem("div", { classe: "list" });
      const dinheiro = (v, m) => (m === "BRL" ? brl(v) : m + " " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      for (const r of res.slice(0, 8)) lista.append(linha(r.ativo, r.operacoes + (r.operacoes > 1 ? " operações" : " operação") + " · em " + r.moeda,
        fmtQtd(r.quantidade) + (Math.abs(r.quantidade) === 1 ? " unidade" : " unidades") + " no fim", r.comprado ? "comprou " + dinheiro(r.comprado, r.moeda) : null));
      partes.push(lista);
      if (res.length > 8) partes.push(elem("p", { classe: "note", estilo: "margin-top:6px", texto: "E mais " + (res.length - 8) + " ativos." }));
    }
    const fora = [...conv.problemas, ...conv.ignoradas];
    if (fora.length) {
      partes.push(elem("div", { classe: "banner", estilo: "flex-direction:column;align-items:stretch;margin-top:14px" },
        elem("b", { texto: fora.length + (fora.length > 1 ? " linhas ficam de fora" : " linha fica de fora") }),
        elem("span", { classe: "sub small", texto: motivosAgrupados(fora) })));
    }
    const avisos = [];
    const doTotal = ls.filter((l) => l.precoDoTotal).length;
    if (doTotal) avisos.push("O preço de " + doTotal + (doTotal > 1 ? " operações veio" : " operação veio") + " do valor total dividido pela quantidade.");
    avisos.push("Operações iguais às que já estão no Koiward não entram de novo. Vão para a carteira " + nomeDaCarteira(carteiraDeLancar()) + ".");
    partes.push(nota(avisos.join(" ")));
    let pode = ls.length > 0 && ls.length <= 5000;
    // Pergunta sem resposta trava o botão: importar só a parte que não depende dela deixaria a carteira pela metade.
    const semResposta = (!previa.decimalAchado && previa.decimal == null) || (!previa.formatoAchado && previa.formato == null);
    if (semResposta) { pode = false; partes.push(elem("p", { classe: "small", estilo: "margin-top:8px", texto: "Responda às perguntas do começo para importar." })); }
    if (ls.length > 5000) partes.push(elem("p", { classe: "small", role: "alert", estilo: "color:var(--dn);margin-top:8px", texto: "Cabem até 5.000 operações por vez. Divida a planilha por ano e importe uma parte de cada vez." }));
    // Sem coluna de compra ou venda, tudo com quantidade positiva vira compra: a pessoa precisa saber.
    if (previa.mapa.tipo == null && ls.length) {
      const id = "tw-pl-semtipo";
      const caixinha = elem("input", { type: "checkbox", id, checked: previa.entendiSemTipo || null, estilo: "flex:none;width:20px;height:20px;min-height:0;padding:0;margin:1px 0 0;accent-color:var(--c2)" });
      caixinha.addEventListener("change", () => { previa.entendiSemTipo = caixinha.checked; preencherPlanilha(caixa, "#" + id); });
      partes.push(elem("label", { for: id, classe: "banner sig", estilo: "margin-top:12px;cursor:pointer" }, caixinha,
        elem("span", { texto: "Entendi: a planilha não tem coluna de compra ou venda, então quantidade positiva vira compra e negativa vira venda. Dividendos, bonificações e transferências que estiverem nela entram como compra." })));
      pode = pode && !!previa.entendiSemTipo;
    }
    const rotulo = ls.length ? "Importar " + ls.length + (ls.length > 1 ? " operações" : " operação") : "Importar";
    const importar = botao(rotulo, async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true; b.textContent = "Importando…";
      try {
        const r = await api("POST", "/api/lancamentos/lote", { lancamentos: ls.map(({ instituicao, precoDoTotal, ...l }) => l), origem: "planilha", carteira: carteiraDeLancar() });
        previa = null;
        preencherPlanilha(caixa, "#tw-planilha-t");
        toast(r.importados + (r.importados === 1 ? " operação importada" : " operações importadas") + (r.repetidos ? ", " + r.repetidos + " já estavam aqui" : "") + ".");
        lancamentosDe.clear();
        carregar();
      } catch (e) { b.disabled = false; b.textContent = rotulo; toast("Nada foi importado: " + e.message); }
    }, "btn sm pri");
    importar.disabled = !pode;
    partes.push(elem("div", { estilo: "display:flex;gap:8px;flex-wrap:wrap;margin-top:12px" }, importar,
      botao("Cancelar", () => { previa = null; preencherPlanilha(caixa, "#tw-planilha-t"); }, "btn sm q"), escolher), entrada);
    caixa.replaceChildren(...partes);
    if (focoDepois) focar(caixa, focoDepois);
  }
  /** Monta a prévia de um conjunto de abas (ou de um CSV, como aba única). */
  function montarPrevia(nome, todas, aba, sepCampo) {
    const P = window.KoiwardPlanilha;
    const nomes = Object.keys(todas);
    // Sem aba escolhida: a que tem mais colunas reconhecidas.
    const escolhida = aba ?? nomes.map((n) => [n, Object.keys(P.detectar(todas[n]).mapa).length]).sort((a, b) => b[1] - a[1])[0]?.[0];
    const linhas = (todas[escolhida] ?? []).map((l) => Array.from(l, (c) => (c == null ? "" : c)));
    if (linhas.length < 2) throw new Error("não achei linhas com dados");
    const det = P.detectar(linhas);
    if (Object.keys(det.mapa).length < 2) throw new Error("não reconheci as colunas; a primeira linha precisa ter os títulos (Data, Ativo, Quantidade, Preço…)");
    const cab = det.cabecalho.map((c) => String(c ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()).join(" ");
    const brasileiro = sepCampo === ";" || /data|ativo|quantidade|preco|corretora|operacao/.test(cab);
    previa = { nome, todas, abas: nomes.length > 1 || sepCampo === null ? nomes : null, aba: escolhida, linhas, det, mapa: { ...det.mapa }, sepCampo, brasileiro, formato: null, decimal: null, moedaFixa: null, entendiSemTipo: false };
    reavaliar();
    return previa;
  }
  async function lerArquivo(arq) {
    const P = window.KoiwardPlanilha;
    if (arq.size > 5 * 1024 * 1024) throw new Error("o arquivo passa de 5 MB");
    if (/\.xlsx$/i.test(arq.name)) {
      if (!window.KoiwardXlsx) throw new Error("leitor de Excel indisponível");
      const abas = await window.KoiwardXlsx.lerXlsx(await arq.arrayBuffer());
      return montarPrevia(arq.name, abas, null, null);
    }
    const bytes = new Uint8Array(await arq.arrayBuffer());
    let texto;
    if (bytes[0] === 0xff && bytes[1] === 0xfe) texto = new TextDecoder("utf-16le").decode(bytes); // "Texto Unicode" do Excel
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) texto = new TextDecoder("utf-16be").decode(bytes);
    else {
      texto = new TextDecoder("utf-8").decode(bytes);
      if (texto.includes("�")) texto = new TextDecoder("windows-1252").decode(bytes); // Excel brasileiro salva em ANSI
    }
    return montarPrevia(arq.name, { [arq.name]: P.lerCsv(texto) }, arq.name, P.separadorDeCampo(texto));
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
        // O motor só cria meta com prazo a partir do mês que vem: meta vencida não tem desfazer, então pergunta antes.
        const semVolta = !(String(m.prazo) > mesDeHoje());
        if (semVolta && !(await window.KW.confirmar({ titulo: "Apagar a meta " + m.nome + "?", texto: "O prazo dela já chegou, então não dá para desfazer depois.", botao: "Apagar", perigo: true }))) return;
        apagar.disabled = true;
        try {
          await api("DELETE", "/api/metas/" + m.id); metas = null; render();
          if (semVolta) { toast("Meta " + m.nome + " apagada."); return; }
          toast("Meta " + m.nome + " apagada.", async () => {
            try { await api("POST", "/api/metas", { nome: m.nome, alvo: m.alvo, prazo: m.prazo, aporte: m.aporte || 0, ...(m.inicial != null ? { inicial: m.inicial } : {}) }); metas = null; render(); toast("Meta de volta."); }
            catch (e) { toast("Não consegui desfazer: " + e.message); }
          });
        } catch (e) { apagar.disabled = false; toast("O motor não aceitou: " + e.message); }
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

  // Mês de agora no horário de Brasília (o motor confere o prazo nesse horário).
  function mesDeHoje() { return new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }).slice(0, 7); }

  async function novaMeta() {
    const agora = mesDeHoje();
    const r = await window.KW.formulario({
      titulo: "Nova meta",
      texto: "O app simula no CDI quanto falta e quanto pôr por mês. É conta, não promessa.",
      campos: [
        { id: "nome", rotulo: "Nome", tipo: "texto", obrigatorio: true, placeholder: "Entrada do apartamento", sugestoes: ["Aposentadoria", "Reserva de emergência", "Entrada do apartamento", "Viagem", "Carro", "Estudos dos filhos"], faltou: "Dê um nome à meta." },
        { id: "alvo", rotulo: "Quanto quer juntar", tipo: "dinheiro", obrigatorio: true, placeholder: "100.000", validar: (v) => (v > 0 ? "" : "O valor precisa ser maior que zero.") },
        { id: "prazo", rotulo: "Até quando", tipo: "mes", valor: somarMeses(60), obrigatorio: true, validar: (v) => (v > agora ? "" : "Escolha um mês depois de agora.") },
        { id: "aporte", rotulo: "Quanto vai pôr por mês", tipo: "dinheiro", placeholder: "0,00", dica: "Pode deixar vazio e ver quanto precisaria." },
        { id: "inicial", rotulo: "Quanto já tem para ela (opcional)", tipo: "dinheiro", dica: "Vazio usa o valor da carteira." },
      ],
      botao: "Criar meta", erro: "O motor não aceitou",
      enviar: (v) => api("POST", "/api/metas", { nome: v.nome, alvo: v.alvo, prazo: v.prazo, aporte: v.aporte || 0, ...(v.inicial > 0 || v.inicial === 0 ? { inicial: v.inicial } : {}) }),
    });
    if (r) { metas = null; render(); toast("Meta criada."); }
  }

  // ---------- gráfico de preço na página do ativo ----------
  // Fechamentos diários pela chave da própria pessoa (brapi para B3, CoinGecko para cripto), desenhados aqui.
  // Arrastar o dedo ou o mouse (ou as setas do teclado) mostra o preço de cada dia; a tabela tem todos os números.
  const PERIODOS = [["1m", "1M", "1 mês"], ["3m", "3M", "3 meses"], ["1a", "1A", "1 ano"], ["5a", "5A", "5 anos"]];
  const precosCache = new Map(); // "ATIVO:periodo:moeda" -> resposta do motor | { erro } | "carregando"
  const periodoPor = { brapi: "3m", coingecko: "3m", massive: "3m" }; // por fonte: o 1A do CoinGecko não vira pedido recusado na brapi
  const fonteDe = (ativo) => ({ B3: "brapi", EUA: "massive" })[mercado(ativo)] ?? "coingecko";
  const NOME_FONTE = { brapi: "brapi", coingecko: "CoinGecko", massive: "Massive" };
  const TETO = { brapi: ["3m", "3 meses"], coingecko: ["1a", "1 ano"], massive: ["1a", "1 ano"] }; // maior período do plano grátis que o app oferece
  const moedaPos = {}; // ativo -> moeda dos lançamentos (para a linha do preço médio)
  function quadroPrecos() {
    if (!usuario || !ST.real || !String(ST.r || "").startsWith("ativo-")) return;
    const caixa = document.getElementById("tw-precos");
    if (!caixa || caixa.dataset.pronto) return;
    caixa.dataset.pronto = "1";
    preencherPrecos(caixa);
  }
  function chavePrecos(ativo, periodo) {
    const m = mercado(ativo) === "B3" ? "BRL" : "USD"; // a tela mostra cripto em dólar, como a cotação
    return { k: ativo + ":" + periodo + ":" + m, moeda: m };
  }
  function buscarPrecos(caixa, ativo, periodo) {
    const { k, moeda } = chavePrecos(ativo, periodo);
    precosCache.set(k, "carregando");
    api("GET", "/api/precos?ativo=" + encodeURIComponent(ativo) + "&periodo=" + periodo + "&moeda=" + moeda)
      .then((j) => precosCache.set(k, j))
      .catch((e) => precosCache.set(k, { erro: e.message || "falha", status: e.status }))
      .finally(() => {
        // A tela pode ter sido redesenhada durante a busca: vale o quadro que está na página agora.
        const c = document.getElementById("tw-precos");
        if (c && c.dataset.t === ativo && periodoPor[fonteDe(ativo)] === periodo) preencherPrecos(c, null, true);
        const cc = document.getElementById("tw-comparar");
        if (cc && periodo === periodoComp && [cc.dataset.t, ...(comparaCom[cc.dataset.t] || [])].includes(ativo)) preencherComparar(cc, null, true);
      });
  }
  function preencherPrecos(caixa, focoDepois, chegou) {
    const ativo = caixa.dataset.t, fonteId = fonteDe(ativo);
    let periodoPreco = periodoPor[fonteId];
    // Quem estava com o foco dentro do quadro continua nele depois do redesenho (o mesmo botão, ou o gráfico).
    const focado = caixa.contains(document.activeElement) ? document.activeElement : null;
    if (!focoDepois && focado) focoDepois = focado.dataset?.per ? '[data-per="' + focado.dataset.per + '"]' : focado.tagName === "svg" ? "svg" : '[data-per="' + periodoPreco + '"]';
    const { k, moeda } = chavePrecos(ativo, periodoPreco);
    let r = precosCache.get(k);
    if (r === undefined) { buscarPrecos(caixa, ativo, periodoPreco); r = "carregando"; }
    const nomePeriodo = PERIODOS.find((p) => p[0] === periodoPreco)[2];
    const seg = elem("div", { classe: "seg", role: "group", "aria-label": "Período do gráfico" },
      PERIODOS.map(([id, rot, nome]) => elem("button", { type: "button", "aria-pressed": String(id === periodoPreco), "aria-label": nome, "data-per": id, texto: rot,
        onclick: () => { if (periodoPreco === id) return; periodoPor[fonteId] = id; preencherPrecos(caixa, '[data-per="' + id + '"]'); } })));
    const partes = [];
    const anterior = caixa.querySelector(".tw-precos-graf");
    const fonte = NOME_FONTE[fonteId];
    if (r === "carregando") {
      // Trocando de período: o gráfico de antes fica, apagado, até chegar o novo (sem pular a tela).
      if (anterior) { anterior.style.opacity = ".45"; anterior.setAttribute("aria-busy", "true"); partes.push(anterior); }
      else partes.push(elem("div", { classe: "sk", estilo: "height:210px;border-radius:12px;margin-top:12px", "aria-hidden": "true" }));
      partes.push(elem("p", { classe: "sub small", role: "status", estilo: "margin-top:8px", texto: "Buscando os fechamentos de " + nomePeriodo + "…" }));
    } else if (r.erro) {
      const chave = r.status === 502 && /chave/.test(r.erro);
      partes.push(elem("p", { classe: "sub small", role: "alert", estilo: "margin-top:12px", texto: chave
        ? "A " + fonte + " recusou a sua chave. Confira a chave em Ajustes, Fontes de dados."
        : r.status === 429 ? "O limite do seu plano na " + fonte + " foi atingido por agora. Tente mais tarde." : "Não consegui buscar o histórico agora (" + r.erro + ")." }),
        elem("div", { classe: "row", estilo: "gap:8px;margin-top:8px" },
          botao("Tentar de novo", () => { precosCache.delete(k); preencherPrecos(caixa, '[data-per="' + periodoPreco + '"]'); }, "btn sm"),
          chave ? elem("a", { href: "#dados", classe: "btn sm q", texto: "Abrir Ajustes" }) : null));
    } else if (r.semFonte) {
      partes.push(elem("p", { classe: "sub small", estilo: "margin-top:12px", texto: "Ainda não há fonte grátis de histórico para " + ativo + " no Koiward. Ações e FIIs da B3 vêm pela brapi; ações dos EUA, pelo Massive; cripto, pelo CoinGecko." }));
    } else if (r.semChave) {
      partes.push(elem("p", { classe: "sub small", estilo: "margin-top:12px", texto: {
        brapi: "Com a sua chave grátis da brapi, o gráfico mostra os fechamentos de até 3 meses.",
        massive: "Com a sua chave grátis do Massive, o gráfico mostra os fechamentos de até 2 anos.",
        coingecko: "Com a sua chave grátis do CoinGecko, o gráfico mostra os fechamentos de até 1 ano." }[r.fonte] ?? "" }),
        elem("a", { href: "#dados", classe: "btn sm", estilo: "margin-top:8px;display:inline-flex", texto: "Pôr a chave em Ajustes" }));
    } else if (r.foraDoPlano) {
      const ate = TETO[r.fonte] ?? TETO.coingecko;
      partes.push(elem("p", { classe: "sub small", estilo: "margin-top:12px", texto: { brapi: "O plano grátis da brapi vai até 3 meses de histórico.",
        massive: "O plano grátis do Massive vai até 2 anos de histórico.", coingecko: "O plano grátis do CoinGecko vai até 1 ano de histórico." }[r.fonte] }),
        botao("Ver " + ate[1], () => { periodoPor[fonteId] = ate[0]; preencherPrecos(caixa, '[data-per="' + ate[0] + '"]'); }, "btn sm"));
    } else if (!r.pontos || r.pontos.length < 2) {
      partes.push(elem("p", { classe: "sub small", estilo: "margin-top:12px", texto: "A " + fonte + " não tem fechamentos de " + ativo + " em " + nomePeriodo + "." }));
    } else {
      partes.push(...graficoPreco(r, ativo, moeda, nomePeriodo, caixa.clientWidth));
      vigiarLargura(caixa);
    }
    caixa.replaceChildren(...(r.semFonte || r.semChave ? [] : [seg]), ...partes);
    if (focoDepois) caixa.querySelector(focoDepois)?.focus();
    if (chegou && r !== "carregando" && focado) anunciar(r.erro ? "Falhou a busca do histórico." : "Gráfico de " + nomePeriodo + " pronto.");
  }
  // O desenho usa a largura real (o texto não estica); se a tela muda de largura, redesenha.
  function vigiarLargura(caixa) {
    if (caixa.vigia || typeof ResizeObserver !== "function") return;
    let largura = caixa.clientWidth, espera;
    caixa.vigia = new ResizeObserver(() => {
      clearTimeout(espera);
      espera = setTimeout(() => { if (!caixa.isConnected) return caixa.vigia.disconnect(); if (Math.abs(caixa.clientWidth - largura) > 16) { largura = caixa.clientWidth; preencherPrecos(caixa); } }, 150);
    });
    caixa.vigia.observe(caixa);
  }
  function graficoPreco(r, ativo, moeda, nomePeriodo, largura) {
    const NS = "http://www.w3.org/2000/svg", pts = r.pontos;
    const sim = moeda === "BRL" ? "R$ " : "US$ ";
    const casas = (v) => (v >= 1000 ? 0 : v >= 1 ? 2 : 4);
    const din = (v) => sim + v.toLocaleString("pt-BR", { minimumFractionDigits: casas(v), maximumFractionDigits: casas(v) });
    // No modo privado a linha do preço médio contaria se a posição está no lucro: não desenha.
    const pos = POS[ativo], medio = !document.body.classList.contains("priv") && pos && pos[0] > 0 && (moedaPos[ativo] || moeda) === moeda ? pos[1] : null;
    const vals = pts.map((p) => p[1]);
    let y0 = Math.min(...vals, ...(medio ? [medio] : [])), y1 = Math.max(...vals, ...(medio ? [medio] : []));
    const folga = (y1 - y0) * 0.08 || y1 * 0.02 || 1; y0 -= folga; y1 += folga;
    const W = Math.max(280, Math.round(largura || 640)), H = 210, T = 10, B = 22, D = 58; // D: faixa dos rótulos à direita
    const n = pts.length, X = (i) => (i / (n - 1)) * (W - D - 8) + 4, Y = (v) => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
    const svg = document.createElementNS(NS, "svg");
    const no = (tag, at) => { const e = document.createElementNS(NS, tag); for (const [a, v] of Object.entries(at)) e.setAttribute(a, v); return e; };
    const ini = pts[0][1], fim = pts[n - 1][1], varia = (fim / ini - 1) * 100;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("class", "ch"); svg.setAttribute("tabindex", "0"); svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Fechamentos de " + ativo + " em " + nomePeriodo + ": de " + din(ini) + " em " + dataBr(pts[0][0]) + " a " + din(fim) + " em " + dataBr(pts[n - 1][0]) +
      ". Use as setas para ouvir cada dia.");
    const id = "grPreco" + Math.random().toString(36).slice(2, 7);
    const defs = no("defs", {}), grad = no("linearGradient", { id, x1: 0, x2: 0, y1: 0, y2: 1 });
    grad.append(no("stop", { offset: 0, "stop-color": "var(--ink)", "stop-opacity": ".14" }), no("stop", { offset: 1, "stop-color": "var(--ink)", "stop-opacity": "0" }));
    defs.append(grad); svg.append(defs);
    for (const f of [0.15, 0.5, 0.85]) {
      const v = y0 + (y1 - y0) * f, y = Y(v);
      svg.append(no("line", { x1: 0, x2: W - D, y1: y, y2: y, stroke: "var(--line)", "vector-effect": "non-scaling-stroke" }));
      const t = no("text", { x: W - 2, y: y + 4, "text-anchor": "end", class: "money" }); t.textContent = din(v); svg.append(t);
    }
    const caminho = pts.map((p, i) => X(i).toFixed(1) + "," + Y(p[1]).toFixed(1)).join(" ");
    svg.append(no("polygon", { points: `${X(0).toFixed(1)},${H - B} ${caminho} ${X(n - 1).toFixed(1)},${H - B}`, fill: `url(#${id})` }));
    let rotuloMedio = null, legendaMedio = null; // o rótulo entra depois da curva, por cima dela
    if (medio) {
      const y = Y(medio);
      svg.append(no("line", { x1: 0, x2: W - D, y1: y, y2: y, stroke: "var(--mute)", "stroke-dasharray": "4 4", "vector-effect": "non-scaling-stroke" }));
      // Etiqueta com fundo da cor do cartão, por cima da curva: a curva passa por trás sem cortar o texto.
      // Vai para o canto (esquerda ou direita, acima ou abaixo da linha) por onde a curva não passa; o fundo só cobre se nenhum servir.
      const texto = "seu preço médio " + din(medio), larg = Math.round(texto.length * 6.1) + 10;
      const livre = ([x0, y0]) => y0 > T - 2 && y0 + 16 < H - B && pts.every((p, i) => { const px = X(i), py = Y(p[1]); return px < x0 - 3 || px > x0 + larg + 3 || py < y0 - 3 || py > y0 + 19; });
      const lugares = [[2, y - 19], [2, y + 3], [W - D - larg - 2, y - 19], [W - D - larg - 2, y + 3]];
      const lugar = lugares.find(livre);
      if (lugar) {
        const t = no("text", { x: lugar[0] + 5, y: lugar[1] + 12, class: "money", style: "fill:var(--mute)" }); t.textContent = texto;
        rotuloMedio = t;
      } else { // sem canto livre, o nome vai para baixo do gráfico, com a marca tracejada: nunca por cima da curva
        legendaMedio = elem("div", { classe: "sub small money", estilo: "margin-top:6px;display:flex;align-items:center;gap:6px" },
          elem("span", { "aria-hidden": "true", estilo: "display:inline-block;width:18px;border-top:1.5px dashed var(--mute)" }), texto);
      }
    }
    svg.append(no("polyline", { points: caminho, fill: "none", stroke: "var(--ink)", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round", "vector-effect": "non-scaling-stroke" }));
    if (rotuloMedio) svg.append(rotuloMedio);
    // Marca do dia escolhido: linha vertical e ponto.
    const mira = no("line", { y1: T, y2: H - B, stroke: "var(--faint)", "vector-effect": "non-scaling-stroke", visibility: "hidden" });
    const ponto = no("circle", { r: 4.5, fill: "var(--ink)", stroke: "var(--s1)", "stroke-width": 2, visibility: "hidden" });
    svg.append(mira, ponto);
    const leitura = elem("p", { classe: "money", "aria-live": "polite", estilo: "font-variant-numeric:tabular-nums;margin-top:10px;min-height:1.4em" });
    const cls = varia > 0.005 ? "up" : varia < -0.005 ? "dn" : "";
    const padrao = () => {
      leitura.replaceChildren(elem("b", { texto: din(fim) }), " em " + dataBr(pts[n - 1][0]) + " · ",
        elem("span", { classe: cls, texto: (varia > 0 ? "subiu " : varia < 0 ? "caiu " : "ficou em ") + Math.abs(varia).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "% em " + nomePeriodo }));
    };
    let atual = -1;
    const mostrar = (i) => {
      atual = Math.max(0, Math.min(n - 1, i));
      const [d, v] = pts[atual], x = X(atual);
      for (const [a, b] of [["x1", x], ["x2", x]]) mira.setAttribute(a, b);
      ponto.setAttribute("cx", x); ponto.setAttribute("cy", Y(v));
      mira.setAttribute("visibility", "visible"); ponto.setAttribute("visibility", "visible");
      const desde = (v / ini - 1) * 100;
      leitura.replaceChildren(elem("b", { texto: din(v) }), " em " + dataBr(d) + " · " + (desde >= 0 ? "+" : "−") +
        Math.abs(desde).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "% desde " + dataBr(pts[0][0]));
    };
    const esconder = () => { atual = -1; mira.setAttribute("visibility", "hidden"); ponto.setAttribute("visibility", "hidden"); padrao(); };
    const indice = (ev) => { const b = svg.getBoundingClientRect(); const x = ((ev.clientX - b.left) / (b.width || W)) * W; return Math.round(((x - 4) / (W - D - 8)) * (n - 1)); };
    svg.addEventListener("pointermove", (ev) => mostrar(indice(ev)));
    svg.addEventListener("pointerdown", (ev) => mostrar(indice(ev)));
    svg.addEventListener("pointerleave", esconder);
    svg.addEventListener("blur", esconder);
    svg.addEventListener("keydown", (ev) => {
      const passo = { ArrowLeft: -1, ArrowRight: 1, PageUp: -5, PageDown: 5 }[ev.key];
      if (passo) { ev.preventDefault(); mostrar(atual < 0 ? (passo < 0 ? n - 1 : 0) : atual + passo); }
      else if (ev.key === "Home") { ev.preventDefault(); mostrar(0); }
      else if (ev.key === "End") { ev.preventDefault(); mostrar(n - 1); }
      else if (ev.key === "Escape") esconder();
    });
    padrao();
    const eixo = elem("div", { classe: "sub small", estilo: "display:flex;justify-content:space-between;margin-top:2px;padding-right:58px" },
      elem("span", { texto: dataBr(pts[0][0]) }), elem("span", { texto: dataBr(pts[Math.floor((n - 1) / 2)][0]) }), elem("span", { texto: dataBr(pts[n - 1][0]) }));
    const tabela = elem("table", { classe: "money", estilo: "width:100%;font-size:13px;font-variant-numeric:tabular-nums;border-collapse:collapse" },
      elem("thead", {}, elem("tr", {}, elem("th", { estilo: "text-align:left;font-weight:500", texto: "Dia" }), elem("th", { estilo: "text-align:right;font-weight:500", texto: "Fechamento" }))),
      elem("tbody", {}, [...pts].reverse().map(([d, v]) => elem("tr", {}, elem("td", { texto: dataBr(d) }), elem("td", { estilo: "text-align:right", texto: din(v) })))));
    const numerosDet = elem("details", { estilo: "margin-top:10px" }, elem("summary", { classe: "sub small", texto: "Ver os " + n + " fechamentos" }),
      elem("div", { estilo: "max-height:240px;overflow:auto;overscroll-behavior:contain;margin-top:6px" }, tabela));
    const origem = elem("p", { classe: "note", estilo: "margin-top:8px", texto: "Fechamentos diários " + ({ brapi: "da brapi, sem ajuste por proventos e desdobramentos", massive: "do Massive, em dólar, sem ajuste por proventos e desdobramentos" }[r.fonte] ?? "do CoinGecko, em dólar") +
      ", pela sua chave. Atualiza a cada 6 horas." + (r.atribuicao ? " " + r.atribuicao + "." : "") });
    return [elem("div", { classe: "tw-precos-graf" }, leitura, svg, eixo, legendaMedio), numerosDet, origem];
  }

  // ---------- carteira simulada ----------
  // Compras de mentira para acompanhar uma ideia. O motor guarda em separado: não entram no total,
  // no imposto, nas metas, no histórico, na parte social nem no que o guardião vê.
  let editarSim = null; // id da carteira simulada com os botões de tirar à mostra
  let simuladas = null; // null | "carregando" | { erro } | [ { id, nome, itens } ]
  function quadroSimuladas() {
    if (!usuario || !ST.real || ST.r !== "carteira") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-simuladas")) return;
    const caixa = elem("section", { id: "tw-simuladas", classe: "surf", estilo: "margin-top:14px" });
    main.append(caixa);
    if (simuladas === null) lerSimuladas();
    preencherSimuladas(caixa);
  }
  let geracaoSim = 0;
  function lerSimuladas(focoDepois) {
    simuladas = "carregando";
    const minha = ++geracaoSim; // resposta de antes de sair da conta (ou de uma leitura mais nova) não vale
    return api("GET", "/api/simuladas")
      .then((j) => { if (minha === geracaoSim) simuladas = j.simuladas || []; })
      .catch((e) => { if (minha === geracaoSim) simuladas = { erro: e.message }; })
      .finally(() => {
        if (minha !== geracaoSim) return;
        const c = document.getElementById("tw-simuladas");
        if (c) preencherSimuladas(c, focoDepois);
        // Cotação de agora dos ativos que ainda não têm (busca uma vez; o desenho refaz quando chega).
        if (Array.isArray(simuladas)) {
          const falta = [...new Set(simuladas.flatMap((s) => s.itens.map((i) => i.ativo)))].filter((t) => !(A[t] && A[t].real) && !cotandoSim.has(t));
          if (falta.length) {
            falta.forEach((t) => cotandoSim.add(t));
            cotar(falta).finally(() => {
              falta.forEach((t) => cotandoSim.delete(t));
              // Código só da simulação não entra no aviso "Sem cotação agora" do topo, que é da carteira e das listas.
              const nasListas = (t) => (window.TW.LISTS?.() || []).some((l) => (l.itens || []).includes(t));
              let mudou = false;
              for (const t of falta) if (!POS[t] && !nasListas(t) && semPreco.delete(t)) mudou = true;
              if (mudou) atualizarFaixa();
              const c2 = document.getElementById("tw-simuladas");
              if (!c2 || !Array.isArray(simuladas)) return;
              const id = c2.contains(document.activeElement) ? document.activeElement.id : "";
              preencherSimuladas(c2, id ? "#" + CSS.escape(id) : null);
            });
          }
        }
      });
  }
  const cotandoSim = new Set();
  const dinSim = (v, moeda) => (moeda === "BRL" ? brl(v) : "US$ " + Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: v >= 1 ? 2 : 6 }));
  // Preço de agora na moeda da compra (cripto e EUA em dólar, B3 em reais); sem cotação, null.
  function precoAgoraSim(item) {
    const a = A[item.ativo];
    if (!(a && a.real && a.p > 0)) return null;
    const moedaCot = a.moedaCot || (a.m === "B3" ? "BRL" : "USD");
    return moedaCot === item.moeda ? a.p : null;
  }
  /** Resultado de uma carteira simulada, por moeda (sem converter: o câmbio mudaria a pergunta). */
  function contaSimulada(itens, precoDe) {
    const por = {};
    for (const i of itens) {
      const m = (por[i.moeda] ||= { custo: 0, agora: 0, semPreco: 0, n: 0 });
      const p = precoDe(i);
      m.n++;
      if (p == null) { m.semPreco++; continue; }
      m.custo += i.quantidade * i.preco; m.agora += i.quantidade * p;
    }
    return por;
  }
  // fim de contaSimulada
  function preencherSimuladas(caixa, focoDepois) {
    if (simuladas === "carregando" || simuladas === null) return carregando(caixa, "Carteira simulada");
    caixa.replaceChildren(cabecalho("Carteira simulada", Array.isArray(simuladas) && simuladas.length > 1 ? simuladas.length + " carteiras" : null));
    caixa.querySelector("h2").tabIndex = -1;
    if (simuladas.erro) {
      caixa.append(elem("div", { classe: "banner off", role: "alert", estilo: "align-items:center;justify-content:space-between;flex-wrap:wrap" },
        elem("span", { texto: "Não deu para carregar as carteiras simuladas agora." }),
        elem("button", { type: "button", id: "sim-tentar", classe: "btn sm", texto: "Tentar de novo", onclick: () => lerSimuladas("#sim-tentar") })));
      if (focoDepois) focar(caixa, "#sim-tentar");
      return;
    }
    caixa.append(elem("p", { classe: "sub small", texto: "Compras de mentira para acompanhar uma ideia sem pôr dinheiro. Ficam fora do total, do imposto, das metas e do que você compartilha." }));
    for (const s of simuladas) {
      const bloco = elem("div", { estilo: "margin-top:16px;padding-top:14px;border-top:1px solid var(--line)" });
      const conta = contaSimulada(s.itens, precoAgoraSim);
      bloco.append(elem("div", { classe: "row", estilo: "justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap" },
        elem("h3", { id: "sim-t-" + s.id, tabIndex: -1, estilo: "margin:0", texto: s.nome }),
        elem("div", { classe: "row", estilo: "gap:4px" },
          botao("Renomear", () => renomearSimulada(s), "btn sm q", "Renomear " + s.nome),
          botao("Apagar", () => apagarSimulada(s), "btn sm q", "Apagar " + s.nome))));
      const moedas = Object.keys(conta);
      if (moedas.length) bloco.append(numeros(moedas.map((m) => {
        const c = conta[m];
        if (!c.custo) return ["Em " + (m === "BRL" ? "reais" : "dólar"), "sem cotação", c.n + (c.n > 1 ? " compras" : " compra")];
        const r = c.agora - c.custo, pct = (c.agora / c.custo - 1) * 100;
        return ["Resultado em " + (m === "BRL" ? "reais" : "dólar") + (c.semPreco ? " (" + (c.n - c.semPreco) + " de " + c.n + ")" : ""),
          (r >= 0 ? "+" : "−") + dinSim(Math.abs(r), m),
          (pct >= 0 ? "+" : "−") + Math.abs(pct).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "% · vale " + dinSim(c.agora, m), r > 0.005 ? "money up" : r < -0.005 ? "money dn" : "money"];
      })));
      if (s.itens.length) {
        const lista = elem("div", { classe: "list", estilo: "margin-top:8px" });
        for (const i of s.itens) {
          const p = precoAgoraSim(i), qtd = i.quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 8 });
          const pct = p != null ? (p / i.preco - 1) * 100 : null;
          lista.append(linha(i.ativo, qtd + " × " + dinSim(i.preco, i.moeda) + " em " + dataBr(i.data),
            p != null ? dinSim(i.quantidade * p, i.moeda) : "–",
            pct != null ? (pct >= 0 ? "+" : "−") + Math.abs(pct).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "% desde a compra" : cotandoSim.has(i.ativo) && !(A[i.ativo] && A[i.ativo].real) ? "buscando a cotação…" : "sem a cotação de agora",
            editarSim === s.id ? botao("Tirar", () => tirarItemSim(s, i), "btn sm q", "Tirar " + i.ativo + " de " + s.nome) : null));
        }
        bloco.append(lista);
      } else bloco.append(elem("p", { classe: "sub small", estilo: "margin-top:8px", texto: "Ainda sem compras. Simule a primeira para acompanhar daqui para a frente." }));
      bloco.append(elem("div", { classe: "row", estilo: "margin-top:10px;gap:8px" },
        elem("button", { type: "button", id: "sim-comprar-" + s.id, classe: "btn sm", texto: "Simular compra", onclick: () => simularCompraSim(s) }),
        s.itens.length ? elem("button", { type: "button", id: "sim-editar-" + s.id, classe: "btn sm q", "aria-pressed": String(editarSim === s.id), texto: editarSim === s.id ? "Pronto" : "Editar",
          onclick: () => { editarSim = editarSim === s.id ? null : s.id; preencherSimuladas(caixa, "#sim-editar-" + s.id); } }) : null));
      caixa.append(bloco);
    }
    caixa.append(elem("div", { classe: "row", estilo: "margin-top:14px" },
      elem("button", { type: "button", id: "sim-nova", classe: simuladas.length ? "btn sm q" : "btn sm pri", texto: simuladas.length ? "Nova carteira simulada" : "Criar carteira simulada", onclick: novaSimulada })));
    if (simuladas.some((s) => s.itens.some((i) => A[i.ativo] && A[i.ativo].real && precoAgoraSim(i) == null)))
      caixa.append(nota("Compra feita numa moeda e cotada em outra (por exemplo, cripto lançada em reais) fica sem resultado: o Koiward não mistura moedas."));
    if (focoDepois) focar(caixa, focoDepois);
  }
  async function novaSimulada() {
    const r = await window.KW.formulario({ titulo: "Nova carteira simulada", texto: "Dê um nome à ideia. As compras de mentira ficam separadas da sua carteira.",
      campos: [{ id: "nome", rotulo: "Nome", tipo: "texto", obrigatorio: true, placeholder: "Ex.: Só dividendos", faltou: "Dê um nome à carteira simulada.",
        validar: (v) => (v.length > 40 ? "Use até 40 letras." : "") }],
      botao: "Criar", erro: "O motor não aceitou", enviar: (v) => api("POST", "/api/simuladas", { nome: v.nome }) });
    if (r && r.id) { await lerSimuladas("#sim-comprar-" + r.id); toast("Carteira simulada criada."); }
  }
  async function renomearSimulada(s) {
    const r = await window.KW.formulario({ titulo: "Renomear " + s.nome, campos: [{ id: "nome", rotulo: "Nome", tipo: "texto", valor: s.nome, obrigatorio: true, faltou: "Dê um nome à carteira simulada.", validar: (v) => (v.length > 40 ? "Use até 40 letras." : "") }],
      botao: "Salvar", erro: "O motor não aceitou", enviar: (v) => api("PATCH", "/api/simuladas/" + s.id, { nome: v.nome }) });
    if (r) await lerSimuladas("#sim-t-" + s.id);
  }
  async function apagarSimulada(s) {
    try { await api("DELETE", "/api/simuladas/" + s.id); }
    catch (e) { toast("O motor não aceitou: " + e.message); return; }
    await lerSimuladas("h2");
    // Desfazer recria com as mesmas compras (a carteira volta com outro número, o que não aparece na tela).
    toast(s.nome + " apagada.", async () => {
      try { const r = await api("POST", "/api/simuladas", { nome: s.nome, itens: s.itens.map(({ id, ...i }) => i) }); await lerSimuladas("#sim-t-" + r.id); toast(s.nome + " voltou."); }
      catch (e) { toast("Não consegui desfazer: " + e.message); }
    });
  }
  async function tirarItemSim(s, i) {
    try { await api("DELETE", "/api/simuladas/" + s.id + "/itens/" + i.id); }
    catch (e) { toast("O motor não aceitou: " + e.message); return; }
    await lerSimuladas("#sim-comprar-" + s.id);
    toast(i.ativo + " saiu de " + s.nome + ".", async () => {
      try { await api("POST", "/api/simuladas/" + s.id + "/itens", { ativo: i.ativo, quantidade: i.quantidade, preco: i.preco, moeda: i.moeda, data: i.data }); await lerSimuladas("#sim-comprar-" + s.id); toast(i.ativo + " voltou."); }
      catch (e) { toast("Não consegui desfazer: " + e.message); }
    });
  }
  async function simularCompraSim(s) {
    let precoPosto = null, textoPosto = null, escolha = 0; // o preço de agora que o app pôs no campo
    const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    const r = await window.KW.formulario({ titulo: "Simular compra em " + s.nome, texto: "Nada é comprado de verdade. Serve para acompanhar a ideia daqui para a frente.",
      campos: [
        { id: "ativo", rotulo: "Ativo", tipo: "ativo", obrigatorio: true, placeholder: "Ex.: TAEE11, AAPL, BTC", faltou: "Escolha o ativo.",
          aoEscolher: async (it) => { // o preço de agora já entra; a pessoa troca se quiser outro
            const f = window.KW.formularioAberto, meu = ++escolha;
            if (!f) return;
            const campoPreco = () => f.texto("preco");
            const doApp = () => textoPosto != null && campoPreco() === textoPosto;
            if (doApp()) f.definir("preco", ""); // o preço que o app pôs para o ativo anterior sai
            if (campoPreco().trim() && !doApp()) { precoPosto = textoPosto = null; return; } // a pessoa escreveu um preço: fica
            precoPosto = textoPosto = null;
            const t = String(it.t).toUpperCase().replace(/-USD$/, "");
            if (!(A[t] && A[t].real)) { try { await cotar([t]); } catch { /* fica vazio */ } }
            if (meu !== escolha || window.KW.formularioAberto !== f || String(campoPreco()).trim()) return; // outra escolha, outra folha ou a pessoa digitou
            const a = A[t];
            if (a && a.real && a.p > 0) {
              textoPosto = a.p.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: a.p < 1 ? 8 : 2 });
              f.definir("preco", textoPosto);
              precoPosto = window.KoiwardBusca ? KoiwardBusca.lerNumero(textoPosto) : num(textoPosto); // o número que o campo devolve
            }
          } },
        { id: "quantidade", rotulo: "Quantidade", tipo: "numero", obrigatorio: true, placeholder: "100", validar: (v) => (v > 0 ? "" : "A quantidade precisa ser maior que zero.") },
        { id: "preco", rotulo: "Preço por unidade", tipo: "dinheiro", dica: "Vem com o preço de agora. Para uma data passada, escreva o preço daquele dia. Na moeda da cotação: B3 em reais; EUA e cripto em dólar." },
        { id: "data", rotulo: "Data", tipo: "data", valor: hoje, obrigatorio: true, validar: (v) => (v > hoje ? "A data não pode ser no futuro." : "") },
      ],
      botao: "Simular", erro: "O motor não aceitou",
      enviar: async (v) => {
        const ativo = v.ativo.trim().toUpperCase().replace(/-USD$/, "");
        let preco = v.preco;
        // Data passada com o preço de hoje que o app pôs: pede o preço daquele dia.
        if (v.data < hoje && precoPosto != null && Math.abs(preco - precoPosto) < 1e-9) throw new Error("o preço no campo é o de agora; para uma compra em " + dataBr(v.data) + ", escreva o preço daquele dia");
        if (!(preco > 0) && v.data < hoje) throw new Error("para uma compra em " + dataBr(v.data) + ", escreva o preço daquele dia (o vazio usa o preço de agora)");
        // A moeda da compra é a da cotação, para o resultado sair: B3 e câmbio em reais; EUA e cripto em dólar.
        if (!(A[ativo] && A[ativo].real)) await cotar([ativo]);
        const a = A[ativo], mkt = mercado(ativo);
        const moeda = a && a.real && a.moedaCot ? a.moedaCot : mkt === "B3" || mkt === "Câmbio" ? "BRL" : "USD";
        if (!(preco > 0)) {
          if (!(a && a.real && a.p > 0)) throw new Error("não achei o preço de agora de " + ativo + "; escreva o preço");
          preco = a.p;
        }
        return api("POST", "/api/simuladas/" + s.id + "/itens", { ativo, quantidade: v.quantidade, preco, moeda, data: v.data });
      },
    });
    if (r) { await lerSimuladas("#sim-comprar-" + s.id); toast("Compra simulada em " + s.nome + "."); }
  }

  // ---------- resumo da semana e do mês (no Início) ----------
  // Pelas fotos diárias da carteira: variação de mercado separada do dinheiro que entrou ou saiu.
  let resumoPeriodo = "semana";
  const resumoCache = {}; // periodo -> resposta | "carregando" | { erro }
  function quadroResumo() {
    if (!usuario || !ST.real || ST.r !== "inicio") return;
    const main = document.getElementById("main");
    const grade = main?.querySelector(".homegrid");
    if (!main || !grade || main.querySelector("#tw-resumo")) return;
    const caixa = elem("section", { id: "tw-resumo", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-resumo-t" });
    grade.after(caixa);
    preencherResumo(caixa);
  }
  function lerResumo(periodo) {
    resumoCache[periodo] = "carregando";
    api("GET", "/api/resumo?periodo=" + periodo)
      .then((j) => { resumoCache[periodo] = j; })
      .catch((e) => { resumoCache[periodo] = { erro: e.message }; })
      .finally(() => { const c = document.getElementById("tw-resumo"); if (c && resumoPeriodo === periodo) { const f = c.contains(document.activeElement) && document.activeElement.id ? "#" + CSS.escape(document.activeElement.id) : null; preencherResumo(c, f, true); } });
  }
  // Foto nova ou provento mudou: o resumo pede de novo (e redesenha se estiver na tela).
  function esquecerResumo() {
    for (const k of Object.keys(resumoCache)) delete resumoCache[k];
    const c = document.getElementById("tw-resumo");
    if (c) preencherResumo(c, c.contains(document.activeElement) && document.activeElement.id ? "#" + CSS.escape(document.activeElement.id) : null);
  }
  const sinalBrl = (v) => (v > 0.004 ? "+" : v < -0.004 ? "−" : "") + brl(Math.abs(v));
  let geracaoAvisoResumo = 0; // cada desenho do resumo invalida uma escolha de aviso ainda em andamento
  function preencherResumo(caixa, foco, chegou) {
    geracaoAvisoResumo++;
    const r = resumoCache[resumoPeriodo];
    if (r === undefined) { lerResumo(resumoPeriodo); return preencherResumo(caixa, foco); }
    const titulo = elem("h2", { id: "tw-resumo-t", tabindex: "-1", texto: resumoPeriodo === "semana" ? "Resumo dos últimos 7 dias" : "Resumo dos últimos 30 dias" });
    const seg = elem("div", { classe: "seg", role: "group", "aria-label": "Período do resumo", estilo: "margin-top:10px" },
      [["semana", "7 dias"], ["mes", "30 dias"]].map(([id, rot]) => elem("button", { type: "button", id: "tw-resumo-" + id, "aria-pressed": String(id === resumoPeriodo), texto: rot,
        onclick: () => { if (resumoPeriodo === id) return; resumoPeriodo = id; preencherResumo(caixa, "#tw-resumo-" + id); } })));
    const partes = [elem("div", { classe: "hd" }, titulo), seg];
    if (r === "carregando") partes.push(elem("p", { classe: "sub small", role: "status", estilo: "margin-top:12px", texto: "Carregando o resumo…" }));
    else if (r.erro) partes.push(elem("div", { classe: "banner off", role: "alert", estilo: "margin-top:12px;align-items:center;justify-content:space-between;flex-wrap:wrap" },
      elem("span", { texto: "Não deu para carregar o resumo agora." }),
      elem("button", { type: "button", id: "tw-resumo-tentar", classe: "btn sm", texto: "Tentar de novo", onclick: () => { delete resumoCache[resumoPeriodo]; preencherResumo(caixa, "#tw-resumo-tentar"); } })));
    else {
      if (r.semFotos) partes.push(elem("p", { classe: "sub", estilo: "margin-top:12px", texto: "O resumo compara as fotos diárias da carteira, tiradas quando você abre o app. Com a foto de outro dia, ele mostra quanto foi mercado e quanto foi dinheiro que você pôs ou tirou." }));
      else {
        const pct = r.pct == null ? "" : " (" + (r.pct > 0 ? "+" : r.pct < 0 ? "−" : "") + Math.abs(r.pct).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%)";
        partes.push(numeros([
          ["Variação de mercado", sinalBrl(r.mercado), (pct ? pct.slice(2, -1) + " · " : "") + dataBr(r.de).slice(0, 5) + " a " + dataBr(r.ate).slice(0, 5), r.mercado > 0.004 ? "money up" : r.mercado < -0.004 ? "money dn" : "money"],
          [r.aportes >= 0 ? "Você pôs" : "Você tirou", brl(Math.abs(r.aportes)), "compras menos vendas, pelo preço de cada uma"],
          ["Carteira", brl(r.valorFim), "era " + brl(r.valorInicio)],
        ]));
        if (r.comecoDepois) partes.push(nota("A primeira foto do período é de " + dataBr(r.de) + ": o resumo conta a partir dela."));
        if (r.semDolar) partes.push(nota(r.semDolar + (r.semDolar > 1 ? " operações em dólar ficaram" : " operação em dólar ficou") + " fora da conta: faltou a cotação do dólar do dia."));
      }
      const prov = Object.entries(r.proventos || {}).map(([m, v]) => (m === "BRL" ? brl(v) : "US$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })));
      const fatos = [prov.length ? "Proventos recebidos: " + prov.join(" e ") : null,
        r.operacoes ? r.operacoes + (r.operacoes > 1 ? " operações lançadas" : " operação lançada") : null,
        r.alertas ? r.alertas + (r.alertas > 1 ? " alertas disparados" : " alerta disparado") : null].filter(Boolean);
      if (fatos.length) partes.push(elem("p", { classe: "sub small" + temDinheiro(fatos.join(" ")), estilo: "margin-top:10px", texto: fatos.join(" · ") + "." }));
      // Aviso no celular: escolha da pessoa, guardada no motor (vale para todos os aparelhos dela).
      const freq = r.aviso?.frequencia || "desligado";
      partes.push(elem("div", { classe: "field", estilo: "margin-top:14px" },
        elem("span", { id: "tw-resumo-av-l", texto: "Avisar quando o resumo estiver pronto" }),
        elem("div", { classe: "seg", role: "group", "aria-labelledby": "tw-resumo-av-l" },
          [["desligado", "Não"], ["semanal", "Toda segunda"], ["mensal", "Todo dia 1"]].map(([id, rot]) => elem("button", { type: "button", id: "tw-resumo-av-" + id, "aria-pressed": String(id === freq), texto: rot,
            onclick: async (ev) => {
              if (id === freq) return;
              const grupo = ev.currentTarget.parentElement;
              for (const b of grupo.querySelectorAll("button")) b.disabled = true; // uma escolha por vez
              const g = ++geracaoAvisoResumo;
              // Primeiro o aparelho (o pedido de permissão precisa vir do toque), depois a escolha no motor.
              const push = id === "desligado" ? "ok" : await garantirPush();
              if (g !== geracaoAvisoResumo) { toast("O resumo foi atualizado no meio. Toque de novo na escolha do aviso."); return; } // não grava uma escolha velha
              try {
                await api("POST", "/api/resumo/aviso", { frequencia: id });
                if (push === "pendente") toast("Guardei a escolha. Para receber neste aparelho, aceite os avisos quando o navegador perguntar.");
                else if (push === "negado") toast("Guardei a escolha, mas os avisos estão bloqueados neste navegador. Libere nas permissões do site para receber aqui.");
                else if (push === "sem") toast("Guardei a escolha. Este navegador não recebe avisos; eles chegam nos aparelhos em que você ligou.");
                else if (push === "erro") toast("Guardei a escolha, mas não consegui ligar os avisos neste aparelho agora.");
                for (const k of Object.keys(resumoCache)) if (resumoCache[k] && resumoCache[k].aviso) resumoCache[k].aviso = { frequencia: id };
                preencherResumo(caixa, "#tw-resumo-av-" + id);
                anunciar(id === "desligado" ? "Aviso do resumo desligado." : id === "semanal" ? "O aviso chega toda segunda às 8h." : "O aviso chega todo dia 1 às 8h.");
              } catch (e) { toast("O motor não aceitou: " + e.message); preencherResumo(caixa, "#tw-resumo-av-" + freq); }
            } })))));
      partes.push(nota(freq === "desligado" ? "O aviso diz só que o resumo está pronto, sem valores, porque aparece na tela travada."
        : "Às 8h de Brasília, nos aparelhos em que você aceitou avisos do Koiward. Diz só que o resumo está pronto, sem valores."));
    }
    caixa.replaceChildren(...partes);
    if (foco) focar(caixa, foco);
    if (chegou && foco) anunciar(r && r.erro ? "Falhou o resumo." : "Resumo pronto.");
  }

  // ---------- números da empresa e fatos relevantes (dados abertos da CVM) ----------
  // Base pública (app/fundamentos.json e app/fatos.json, montadas por scripts/montar-fundamentos.mjs).
  // Não pede login nem chave: é o que a empresa declarou à CVM. P/L e P/VP usam a cotação da tela.
  let fundBase = null, fatosBase = null, euaBase = null; // null | "carregando" | objeto | { erro }
  function lerBaseFund(qual) {
    const atual = qual === "fatos" ? fatosBase : qual === "eua" ? euaBase : fundBase;
    if (atual) return;
    const marcar = (v) => { if (qual === "fatos") fatosBase = v; else if (qual === "eua") euaBase = v; else fundBase = v; };
    marcar("carregando");
    fetch(qual === "fatos" ? "/fatos.json" : qual === "eua" ? "/fundamentos-eua.json" : "/fundamentos.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("status " + r.status))))
      .then((j) => marcar(j))
      .catch((e) => marcar({ erro: e.message || "falha" }))
      .finally(() => {
        const c = document.getElementById("tw-fund");
        if (c) preencherFund(c);
        const cp = document.getElementById("tw-comparar");
        if (cp && cp.dataset.pronto && qual === "fund") preencherComparar(cp);
        const f = document.getElementById("tw-filtro");
        if (f && qual === "fund") preencherFiltro(f);
        const se = document.getElementById("tw-setor");
        if (se && qual !== "fatos") preencherSetor(se); // preencherSetor devolve o foco que estava dentro
        const ci = document.getElementById("tw-comp-ind");
        if (ci && qual !== "fatos") preencherIndComp(ci);
        const cal = document.getElementById("tw-cal");
        if (cal && qual === "fund" && calendario && calendario !== "carregando") preencherCalendario(cal);
      });
  }
  function quadroFund() {
    if (!ST.real || !String(ST.r || "").startsWith("ativo-")) return;
    const caixa = document.getElementById("tw-fund");
    if (!caixa || caixa.dataset.pronto) return;
    caixa.dataset.pronto = "1";
    preencherFund(caixa);
  }
  // Só links do sistema da CVM e do arquivo de relatórios da SEC viram link; qualquer outro endereço fica como texto.
  const ehLinkCvm = (url) => /^https:\/\/www\.rad\.cvm\.gov\.br\//.test(String(url || "")) || /^https:\/\/www\.sec\.gov\/cgi-bin\/browse-edgar\?action=getcompany&CIK=\d{1,10}&type=10-K$/.test(String(url || ""));
  const linkCvm = (url, texto, rotulo) => (ehLinkCvm(url) ? elem("a", { href: url, target: "_blank", rel: "noopener noreferrer", texto, "aria-label": rotulo }) : elem("span", { texto }));
  function preencherFund(caixa) {
    // Redesenhar troca os nós: guarda o que tinha foco para devolver ao equivalente (ou à caixa).
    const ativo = caixa.contains(document.activeElement) ? document.activeElement : null;
    const foco = ativo ? { tag: ativo.tagName, texto: ativo.textContent } : null;
    desenharFund(caixa);
    if (foco) {
      const igual = [...caixa.querySelectorAll(foco.tag)].find((x) => x.textContent === foco.texto);
      (igual || caixa.querySelector("a,button") || caixa).focus({ preventScroll: true });
    }
  }
  function desenharFund(caixa) {
    const t = caixa.dataset.t;
    const K = window.KoiwardFund;
    if (!K) { caixa.replaceChildren(elem("p", { classe: "sub small", texto: "Os números da empresa não carregaram. Recarregue a página." })); return; }
    const eua = A[t] && A[t].m === "EUA";
    if (A[t] && A[t].m && A[t].m !== "B3" && !eua) { caixa.closest("[data-fund]")?.setAttribute("hidden", ""); caixa.replaceChildren(); return; }
    const orgao = eua ? "SEC" : "CVM";
    if (eua) lerBaseFund("eua"); else { lerBaseFund("fund"); lerBaseFund("fatos"); }
    const base = eua ? euaBase : fundBase;
    if (base === "carregando") { caixa.replaceChildren(elem("p", { classe: "sub small", role: "status", texto: "Carregando os números que a empresa declarou à " + orgao + "…" })); return; }
    if (base.erro) {
      caixa.replaceChildren(elem("p", { classe: "sub small", texto: "Não consegui abrir os números das empresas agora. " }), botao("Tentar de novo", () => { if (eua) euaBase = null; else { fundBase = null; if (fatosBase && fatosBase.erro) fatosBase = null; } preencherFund(caixa); }));
      return;
    }
    const cnpj = eua ? null : fundBase.t?.[t];
    const e = eua ? K.daEua(euaBase, t) : cnpj && fundBase.e[cnpj];
    if (!e) {
      caixa.replaceChildren(elem("p", { classe: "sub small", texto: eua
        ? "Sem números de " + t + " nos dados da SEC. ETFs, fundos e empresas de fora que entregam outro formulário não entram."
        : "Sem números de " + t + " na base da CVM. Fundos imobiliários, ETFs e BDRs não entregam esses demonstrativos." }));
      return;
    }
    const moeda = eua ? "USD" : "BRL";
    const G = (v) => K.grande(v, moeda);
    const a = A[t];
    const preco = a && a.real && a.p > 0 && (a.moedaCot || (eua ? "USD" : "BRL")) === moeda ? a.p : null;
    const i = K.indicadores(e, preco, t);
    const partes = [];
    partes.push(elem("p", { classe: "sub small", texto: e.n + (e.s ? " · " + e.s : "") }));
    partes.push(elem("h3", { classe: "lbl", estilo: "margin-top:12px", texto: "Resultado, " + K.periodo(e) }));
    partes.push(numeros([
      ["Receita", G(e.rec), null, ""],
      ["Lucro", G(e.luc), e.luc != null && e.luc < 0 ? "prejuízo" : null, ""],
      ["Margem líquida", K.pct(i.margem), null, ""],
      e.fin ? null : ["Margem operacional", K.pct(i.margemEbit), "antes de juros e impostos", ""],
      ["ROE", K.pct(i.roe), "lucro sobre o patrimônio", ""],
    ]));
    partes.push(elem("h3", { classe: "lbl", estilo: "margin-top:14px", texto: e.ref ? "Balanço em " + dataBr(e.ref) : "Balanço" }));
    partes.push(numeros([
      ["Patrimônio", G(e.pl), "dos donos da empresa", ""],
      e.fin || e.div == null ? null : ["Dívida líquida", G(i.divLiq), "empréstimos menos caixa", ""],
      e.fin || e.div == null ? null : ["Dívida líquida / patrimônio", i.divLiqPl == null ? "sem dado" : K.vezes(i.divLiqPl), null, ""],
      ["Ativo total", G(e.at), null, ""],
    ]));
    if (K.ehUnit(t)) partes.push(nota(t + " é uma unit (junta ações de classes diferentes num papel só), então LPA, P/L e P/VP por papel não valem aqui."));
    else if (i.lpa != null) {
      partes.push(elem("h3", { classe: "lbl", estilo: "margin-top:14px", texto: "Por ação" }));
      partes.push(numeros([
        ["LPA", i.lpa.toLocaleString("pt-BR", { style: "currency", currency: moeda }), "lucro por ação", ""],
        ["VPA", i.vpa == null ? "sem dado" : i.vpa.toLocaleString("pt-BR", { style: "currency", currency: moeda }), "patrimônio por ação", ""],
        ["P/L", i.pl != null ? K.vezes(i.pl) : i.plNegativo ? "lucro negativo" : "sem cotação", preco ? "preço " + preco.toLocaleString("pt-BR", { style: "currency", currency: moeda }) : null, ""],
        ["P/VP", i.pvp != null ? K.vezes(i.pvp) : preco ? "sem dado" : "sem cotação", null, ""],
      ]));
      partes.push(nota(eua ? "Por ação divide o total pela média de " + e.acoes.toLocaleString("pt-BR") + " ações do ano (" + (e.acoesDiluidas ? "diluída, " : "") + "todas as classes juntas)." : "Por ação divide o total pelas " + e.acoes.toLocaleString("pt-BR") + " ações da empresa (sem as da tesouraria), todas as classes juntas."));
    }
    if (e.cresc && (e.cresc.rec != null || e.cresc.luc != null)) {
      partes.push(elem("h3", { classe: "lbl", estilo: "margin-top:14px", texto: "Crescimento, " + K.periodoCresc(e.cresc) }));
      partes.push(numeros([
        ["Receita", K.pctSinal(e.cresc.rec), null, ""],
        ["Lucro", K.crescLucroTexto(e.cresc), e.cresc.luc == null && !e.cresc.lucSinal ? "sem dado de um dos períodos" : null, ""],
      ]));
    }
    const comLink = e.doc && ehLinkCvm(e.doc.url);
    const fonte = elem("p", { classe: "note", estilo: "margin-top:12px" },
      "Números que a empresa declarou à " + orgao + (eua ? "" : e.doc ? " (" + (e.doc.tipo === "ITR" ? "formulário trimestral" : "demonstrações anuais") + " entregue em " + dataBr(e.doc.data) + ")" : "") + ". ",
      comLink ? linkCvm(e.doc.url, eua ? "Ver os relatórios anuais na SEC" : "Ver o documento na CVM", (eua ? "Ver os relatórios anuais de " : "Ver o documento de ") + e.n + " no site da " + orgao) : null, comLink ? ". " : null,
      (eua ? "Dados da SEC, domínio público." : "Base de dados aberta da CVM, licença ODbL.") + " Não é recomendação de compra ou venda.");
    if (!eua && K.proximoResultado) {
      const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); // dia de Brasília
      const r = K.proximoResultado(e, hoje, fundBase.gerado);
      if (r) {
        const qual = K.nomeResultado(r);
        partes.push(elem("h3", { classe: "lbl", estilo: "margin-top:14px", texto: "Próximo resultado" }));
        partes.push(elem("p", { classe: "sub small", estilo: "margin-top:2px", texto:
          r.estado === "previsto" ? "O " + qual + " tem prazo da CVM até " + dataBr(r.prazo) + ". A empresa pode entregar antes."
          : r.estado === "talvez" ? "O prazo da CVM para o " + qual + " foi " + dataBr(r.prazo) + ". Esta base é de " + dataBr(fundBase.gerado) + ", então ele pode já ter saído."
          : "O prazo da CVM para o " + qual + " foi " + dataBr(r.prazo) + ", e ele não estava na base de " + dataBr(fundBase.gerado) + "." }));
        // As datas que a própria empresa marcou para o ano do prazo (Calendário de Eventos Corporativos).
        const anoCal = r.prazo.slice(0, 4);
        const cal = fatosBase && fatosBase.cal && fatosBase.cal[cnpj] && fatosBase.cal[cnpj][anoCal];
        if (cal && ehLinkCvm(cal[1])) partes.push(elem("p", { classe: "sub small", estilo: "margin-top:4px" },
          linkCvm(cal[1], "Ver as datas que a empresa marcou para " + anoCal, "Ver as datas que a empresa marcou para " + anoCal + ": calendário de eventos de " + e.n + " no site da CVM"),
          " (calendário entregue à CVM em " + dataBr(cal[0]) + ")."));
      }
    }
    partes.push(fonte);
    if (eua) { caixa.replaceChildren(...partes); return; }
    // Fatos relevantes
    const fs = fatosBase && fatosBase.f ? fatosBase.f[cnpj] || [] : null;
    const fatos = elem("div", { id: "tw-fatos", estilo: "margin-top:18px" }, elem("h3", { classe: "lbl", texto: "Fatos relevantes" }));
    if (fatosBase === "carregando") fatos.append(elem("p", { classe: "sub small", role: "status", texto: "Carregando…" }));
    else if (!fs) fatos.append(elem("p", { classe: "sub small", texto: "Não consegui abrir os fatos relevantes agora. " }), botao("Tentar de novo", () => { fatosBase = null; preencherFund(caixa); }, "btn sm q"));
    else if (!fs.length) fatos.append(elem("p", { classe: "sub small", texto: "Nenhum fato relevante desde " + dataBr(fatosBase.desde) + "." }));
    else {
      const todos = caixa.dataset.fatosTodos === "1";
      const lista = elem("ul", { estilo: "list-style:none;padding:0;margin:6px 0 0" },
        fs.slice(0, todos ? fs.length : 4).map(([d, assunto, url]) => elem("li", { estilo: "padding:8px 0;border-bottom:1px solid var(--line)" },
          elem("div", { classe: "sub small", texto: dataBr(d) }),
          linkCvm(url, assunto, assunto + ", " + dataBr(d) + ", abre o documento na CVM"))));
      fatos.append(lista);
      if (fs.length > 4 && !todos) fatos.append(botao("Ver os " + fs.length + " desde " + dataBr(fatosBase.desde), () => { caixa.dataset.fatosTodos = "1"; preencherFund(caixa); caixa.querySelector("#tw-fatos li:nth-child(5) a")?.focus(); }, "btn sm q"));
      fatos.append(nota("Cada link abre o documento original no sistema da CVM. Lista atualizada em " + dataBr(fatosBase.gerado) + "."));
    }
    partes.push(fatos);
    caixa.replaceChildren(...partes);
  }

  // ---------- filtro de empresas por números (Listas) ----------
  // Os campos são montados uma vez; digitar só troca a lista, a contagem e o "Limpar" (redesenhar
  // tudo fecharia o teclado do celular e apagaria um "-" ou "0," ainda pela metade).
  const FILTRO_PADRAO = { roe: "", margem: "", crescLuc: "", divLiqPl: "", setor: "", ordem: "receita", lucroPositivo: false };
  let filtroCrit = (() => { try { return { ...FILTRO_PADRAO, ...JSON.parse(localStorage.getItem("kw-filtro") || "{}") }; } catch { return { ...FILTRO_PADRAO }; } })();
  let filtroMostrar = 20;
  let filtroComparar = []; // códigos marcados na lista do filtro para comparar (até 3)
  let focoFiltro = null; // onde pôr o foco quando o filtro for desenhado de novo
  /** Código para abrir a empresa: o primeiro que não é unit (a unit desliga os números por ação). */
  const codigoDaEmpresa = (e) => e.c.find((c) => !/11$/.test(c)) || e.c[0];
  function quadroFiltro() {
    if (!ST.real || ST.r !== "listas") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-filtro")) return;
    const caixa = elem("section", { id: "tw-filtro", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-filtro-t", tabindex: "-1" });
    main.append(caixa);
    preencherFiltro(caixa);
  }
  function preencherFiltro(caixa) {
    const K = window.KoiwardFund;
    lerBaseFund("fund");
    const titulo = elem("div", { classe: "hd" }, elem("h2", { id: "tw-filtro-t", texto: "Filtrar empresas da B3 por números" }));
    const tinhaFoco = caixa.contains(document.activeElement);
    if (!K || fundBase === "carregando" || !fundBase) { delete caixa.dataset.montado; caixa.replaceChildren(titulo, elem("p", { classe: "sub small", role: "status", texto: "Carregando a base da CVM…" })); if (tinhaFoco) caixa.focus(); return; }
    if (fundBase.erro) {
      delete caixa.dataset.montado;
      caixa.replaceChildren(titulo, elem("p", { classe: "sub small", texto: "Não consegui abrir a base agora. " }), botao("Tentar de novo", () => { fundBase = null; preencherFiltro(caixa); }));
      if (tinhaFoco) caixa.querySelector("button")?.focus();
      return;
    }
    if (caixa.dataset.montado) { atualizarFiltro(caixa); return; }
    caixa.dataset.montado = "1";
    const salvar = () => { try { localStorage.setItem("kw-filtro", JSON.stringify(filtroCrit)); } catch { /* sem espaço: segue só na sessão */ } };
    let espera = null;
    const mudou = () => { salvar(); filtroMostrar = 20; clearTimeout(espera); espera = setTimeout(() => atualizarFiltro(caixa), 250); };
    const campos = {};
    const campo = (k, rotulo, dica, passo) => {
      const id = "tw-filtro-" + k;
      const inp = elem("input", { id, type: "text", inputmode: "decimal", enterkeyhint: "done", value: filtroCrit[k], placeholder: "qualquer", autocomplete: "off", estilo: "width:100%", "aria-describedby": dica ? id + "-d" : null });
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); inp.blur(); } });
      inp.addEventListener("input", () => {
        // Aceita vírgula ou ponto e o "%" no fim; o que ainda não é número ("-", "0,") fica no campo e não filtra.
        const v = inp.value.trim().replace(/\s*%$/, "").replace(",", ".");
        filtroCrit[k] = v === "" || isNaN(+v) ? "" : String(+v);
        const parcial = /^-?$|^-?\d+[.]$/.test(v);
        if (v !== "" && isNaN(+v) && !parcial) inp.setAttribute("aria-invalid", "true"); else inp.removeAttribute("aria-invalid");
        mudou();
      });
      campos[k] = inp;
      return elem("label", { for: id, estilo: "display:grid;gap:4px;align-content:start" }, elem("span", { classe: "small", texto: rotulo }), inp, dica ? elem("span", { id: id + "-d", classe: "sub small", texto: dica }) : null);
    };
    const setor = elem("select", { id: "tw-filtro-setor", estilo: "width:100%" },
      elem("option", { value: "", texto: "Todos os setores" }), ...K.setores(fundBase).map((s) => elem("option", { value: s, texto: s, selected: filtroCrit.setor === s ? "" : null })));
    setor.addEventListener("change", () => { filtroCrit.setor = setor.value; salvar(); filtroMostrar = 20; atualizarFiltro(caixa); });
    const ordem = elem("select", { id: "tw-filtro-ordem", estilo: "width:100%" },
      [["receita", "Maior receita"], ["roe", "Maior ROE"], ["margem", "Maior margem líquida"], ["crescLuc", "Lucro que mais cresceu"], ["divLiqPl", "Menor dívida líquida / patrimônio"]]
        .map(([v, n]) => elem("option", { value: v, texto: n, selected: filtroCrit.ordem === v ? "" : null })));
    ordem.addEventListener("change", () => { filtroCrit.ordem = ordem.value; salvar(); atualizarFiltro(caixa); });
    const lucroPos = elem("input", { id: "tw-filtro-lucro", type: "checkbox", checked: filtroCrit.lucroPositivo ? "" : null });
    lucroPos.addEventListener("change", () => { filtroCrit.lucroPositivo = lucroPos.checked; salvar(); filtroMostrar = 20; atualizarFiltro(caixa); });
    const grade = elem("div", { estilo: "display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:8px;align-items:start" },
      campo("roe", "ROE mínimo (%)"), campo("margem", "Margem líquida mínima (%)"), campo("crescLuc", "Lucro cresceu ao menos (%)", "quem saiu do prejuízo entra"), campo("divLiqPl", "Dívida líquida / patrimônio até", "ex.: 1 = dívida igual ao patrimônio"),
      elem("label", { for: "tw-filtro-setor", estilo: "display:grid;gap:4px" }, elem("span", { classe: "small", texto: "Setor" }), setor),
      elem("label", { for: "tw-filtro-ordem", estilo: "display:grid;gap:4px" }, elem("span", { classe: "small", texto: "Ordenar por" }), ordem));
    // Atalhos: só preenchem os campos com números redondos (o nome diz o critério, não o que comprar).
    const ATALHOS = [
      ["ROE de 15% ou mais", { roe: "15", lucroPositivo: true }],
      ["Margem de 10% ou mais", { margem: "10", lucroPositivo: true }],
      ["Lucro cresceu 10% ou mais", { crescLuc: "10" }],
      ["Dívida até metade do patrimônio", { divLiqPl: "0.5" }],
    ];
    const atalhos = elem("div", { classe: "row", role: "group", "aria-label": "Preencher com um critério pronto", estilo: "gap:6px;flex-wrap:wrap;margin-top:10px" },
      ...ATALHOS.map(([nome, crit]) => botao(nome, () => {
        filtroCrit = { ...filtroCrit, ...crit }; salvar(); filtroMostrar = 20;
        for (const [k, inp] of Object.entries(campos)) { inp.value = filtroCrit[k] === "" ? "" : String(filtroCrit[k]).replace(".", ","); inp.removeAttribute("aria-invalid"); }
        lucroPos.checked = !!filtroCrit.lucroPositivo;
        atualizarFiltro(caixa);
      }, "btn sm")));
    const contagem = elem("p", { classe: "sub small", role: "status", "aria-live": "polite", estilo: "margin:0" });
    const limpar = botao("Limpar filtros", () => {
      filtroCrit = { ...FILTRO_PADRAO, ordem: filtroCrit.ordem }; salvar(); filtroMostrar = 20;
      for (const inp of Object.values(campos)) inp.value = "";
      setor.value = ""; lucroPos.checked = false;
      atualizarFiltro(caixa); campos.roe.focus();
    }, "btn sm q");
    const lista = elem("ul", { "aria-label": "Empresas que atendem ao filtro", estilo: "list-style:none;padding:0;margin:6px 0 0" });
    const mais = elem("div");
    const comparar = elem("div", { "aria-live": "polite" });
    caixa._filtro = { contagem, limpar, lista, mais, comparar };
    caixa.replaceChildren(titulo,
      elem("p", { classe: "sub small", texto: "Só com o que as empresas declararam à CVM (na lista, receita dos últimos 12 meses ou do último ano). Sem preço: P/L e P/VP ficam na página de cada ativo, com a sua cotação." }),
      atalhos, grade,
      elem("label", { for: "tw-filtro-lucro", classe: "row", estilo: "gap:8px;margin-top:10px" }, lucroPos, elem("span", { classe: "small", texto: "Só empresas com lucro" })),
      elem("div", { classe: "row", estilo: "justify-content:space-between;align-items:center;margin-top:10px;min-height:32px" }, contagem, limpar),
      comparar, lista, mais,
      nota("Os números servem para comparar, não dizem o que comprar. Base aberta da CVM (licença ODbL), atualizada em " + dataBr(fundBase.gerado) + "."));
    atualizarFiltro(caixa);
    if (focoFiltro) { const alvo = caixa.querySelector(focoFiltro); focoFiltro = null; if (alvo) { alvo.focus(); return; } }
    if (tinhaFoco) campos.roe.focus();
  }
  function atualizarFiltro(caixa) {
    const K = window.KoiwardFund, f = caixa._filtro;
    if (!f || !K || !fundBase || !fundBase.e) return;
    const res = K.filtrar(fundBase, filtroCrit);
    const algum = ["roe", "margem", "crescLuc", "divLiqPl", "setor"].some((k) => filtroCrit[k] !== "") || filtroCrit.lucroPositivo;
    f.contagem.textContent = res.length + (res.length === 1 ? " empresa" : " empresas") + (algum ? (res.length === 1 ? " atende" : " atendem") : " na base");
    f.limpar.hidden = !algum;
    f.lista.replaceChildren(...res.slice(0, filtroMostrar).map(({ e, i }) => {
      const cod = codigoDaEmpresa(e);
      const det = ["ROE " + K.pct(i.roe), "margem " + K.pct(i.margem), "lucro " + K.crescLucroTexto(e.cresc), e.fin ? null : "dív./patr. " + (i.divLiqPl == null ? "sem dado" : K.vezes(i.divLiqPl))].filter(Boolean).join(" · ");
      // Ações na própria linha: guardar nas Favoritas (o mesmo toque das listas, com Desfazer) e marcar para comparar.
      const fav = window.TW.LISTS ? window.TW.LISTS().find((l) => l.id === "fav") : null;
      const naFav = !!(fav && fav.itens.includes(cod)), marcado = filtroComparar.includes(cod);
      const acoesLinha = elem("div", { classe: "row", estilo: "gap:4px;flex-wrap:wrap;margin:-2px 0 6px -10px" },
        // O clique segue para o index.html (data-tg, com Desfazer); o redesenho recria a lista, então o foco volta por aqui.
        fav ? elem("button", { type: "button", classe: "btn sm q", "data-tg": "fav:" + cod, "aria-pressed": String(naFav), "aria-label": "Favorita: " + cod, texto: naFav ? "★ Favorita" : "☆ Favorita",
          onclick: () => { focoFiltro = '[data-tg="fav:' + cod + '"]'; } }) : null,
        elem("button", { type: "button", classe: "btn sm q", "aria-pressed": String(marcado), "aria-label": (marcado ? "Desmarcar " : "Marcar ") + cod + " para comparar", texto: marcado ? "✓ Comparar" : "Comparar",
          onclick: () => {
            if (marcado) filtroComparar = filtroComparar.filter((x) => x !== cod);
            else if (filtroComparar.length >= 3) { toast("Dá para comparar até 3 de uma vez."); return; }
            else filtroComparar = [...filtroComparar, cod];
            atualizarFiltro(caixa);
            caixa.querySelector('[aria-label$="' + cod + ' para comparar"]')?.focus();
          } }));
      return elem("li", { estilo: "border-bottom:1px solid var(--line)" }, elem("button", { type: "button", estilo: "display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;width:100%;text-align:left;background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:10px 0",
        "aria-label": "Abrir " + cod + ", " + e.n + ". " + det,
        onclick: () => {
          const a = garantirAtivo(cod, "BRL");
          if (e.n && (!a.n || a.n === cod)) a.n = e.n;
          cotar([cod]).then(() => render());
          location.hash = "ativo-" + cod.toLowerCase();
        } },
        elem("span", { classe: "tk", texto: e.c.join(" · ") }), elem("span", { estilo: "font-weight:600;text-align:right", texto: K.grande(e.rec) }),
        elem("span", { classe: "sub small", estilo: "grid-column:1/-1", texto: e.n }),
        elem("span", { classe: "sub small", estilo: "grid-column:1/-1", texto: det })), acoesLinha);
    }));
    // Marcadas para comparar: o primeiro abre a página dele já com os outros na comparação.
    f.comparar.replaceChildren(...(filtroComparar.length >= 2 ? [elem("div", { classe: "banner", estilo: "align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:8px" },
      elem("span", { texto: "Comparar " + filtroComparar.join(", ") + " no mesmo gráfico." }),
      elem("div", { classe: "row", estilo: "gap:6px" },
        botao("Limpar", () => { filtroComparar = []; atualizarFiltro(caixa); caixa.querySelector("li button[aria-pressed]:not([data-tg])")?.focus(); }, "btn sm q"),
        botao("Comparar " + filtroComparar.length, () => {
          const [primeiro, ...outros] = filtroComparar;
          const antes = (comparaCom[primeiro] || []).join(", ");
          comparaCom[primeiro] = outros.slice(0, 2); salvarComparacao();
          if (antes && antes !== outros.slice(0, 2).join(", ")) toast("A comparação de " + primeiro + " com " + antes + " deu lugar a esta.");
          for (const c of filtroComparar) garantirAtivo(c, "BRL");
          filtroComparar = [];
          cotar([primeiro]).then(() => render());
          location.hash = "ativo-" + primeiro.toLowerCase();
        }, "btn sm pri")))] : filtroComparar.length === 1 ? [elem("p", { classe: "sub small", estilo: "margin-top:8px", texto: filtroComparar[0] + " marcada. Marque mais uma ou duas para comparar." })] : []));
    f.mais.replaceChildren(res.length > filtroMostrar ? botao("Mostrar mais " + Math.min(20, res.length - filtroMostrar), () => {
      const de = filtroMostrar; filtroMostrar += 20; atualizarFiltro(caixa);
      f.lista.querySelectorAll("li > button")[de]?.focus();
    }, "btn sm q") : "");
  }

  // ---------- comparar ativos na página do ativo ----------
  // Até 3 linhas (o ativo da página e mais 2), em % desde o primeiro dia que todas têm, cada uma na própria moeda.
  // Cores: as 3 primeiras do conjunto categórico validado (azul, laranja, verde-água), sempre nessa ordem;
  // o nome de cada linha fica no fim dela e a tabela tem todos os números, para não depender da cor.
  const COR_COMP = ["light-dark(#257de0,#338ced)", "light-dark(#f47230,#e76624)", "light-dark(#00b894,#00a888)"];
  const comparaCom = {}; // ativo -> [até 2 outros]
  let periodoComp = "3m";
  const rascunhos = new Map(); // código meio escrito, por ativo da página
  // O motor aceita até 12 letras, números e ponto; tira o -USD da cripto e o F do fracionário (o motor também tira).
  const CODIGO_COMP = /^[A-Z0-9.]{1,12}$/;
  const codigoComp = (t) => { t = String(t || "").trim().toUpperCase().replace(/\s+/g, "").replace(/-USD$/, ""); return /^[A-Z]{4}\d{1,2}F$/.test(t) ? t.slice(0, -1) : t; };
  try { const g = JSON.parse(localStorage.getItem("kw-comparar") || "{}"); if (g && typeof g === "object") for (const [k, v] of Object.entries(g)) if (Array.isArray(v)) comparaCom[k] = v.filter((x) => typeof x === "string" && CODIGO_COMP.test(x)).slice(0, 2); } catch {}
  function salvarComparacao() { try { localStorage.setItem("kw-comparar", JSON.stringify(comparaCom)); } catch {} }
  const ORDEM_PERIODO = PERIODOS.map((p) => p[0]);
  // Períodos que cabem no plano grátis de todas as fontes da comparação.
  function periodosDaComparacao(ativos) {
    let teto = ORDEM_PERIODO.length - 1;
    for (const a of ativos) { const t = TETO[fonteDe(a)]; if (t) teto = Math.min(teto, ORDEM_PERIODO.indexOf(t[0])); }
    return PERIODOS.slice(0, teto + 1);
  }
  function quadroComparar() {
    if (!usuario || !ST.real || !String(ST.r || "").startsWith("ativo-")) return;
    const caixa = document.getElementById("tw-comparar");
    if (!caixa || caixa.dataset.pronto) return;
    caixa.dataset.pronto = "1";
    preencherComparar(caixa);
  }
  function buscarComp(ativo, periodo) {
    const { k, moeda } = chavePrecos(ativo, periodo);
    if (precosCache.has(k)) return;
    precosCache.set(k, "carregando");
    api("GET", "/api/precos?ativo=" + encodeURIComponent(ativo) + "&periodo=" + periodo + "&moeda=" + moeda)
      .then((j) => precosCache.set(k, j))
      .catch((e) => precosCache.set(k, { erro: e.message || "falha", status: e.status }))
      .finally(() => {
        const c = document.getElementById("tw-comparar");
        if (c && periodo === periodoComp && [c.dataset.t, ...(comparaCom[c.dataset.t] || [])].includes(ativo)) preencherComparar(c, null, true);
        const p = document.getElementById("tw-precos");
        if (p && p.dataset.t === ativo && periodoPor[fonteDe(ativo)] === periodo) preencherPrecos(p, null, true);
      });
  }
  function preencherComparar(caixa, focoDepois, chegou) {
    const ativo = caixa.dataset.t;
    const outros = (comparaCom[ativo] || []).filter((x) => x !== ativo).slice(0, 2);
    const focado = caixa.contains(document.activeElement) ? document.activeElement : null;
    if (!focoDepois && focado && !focado.id && focado.closest("#tw-comp-ind")) focoDepois = "#tw-comp-ind";
    if (!focoDepois && focado) focoDepois = focado.id ? "#" + focado.id : focado.dataset?.cper ? '[data-cper="' + focado.dataset.cper + '"]' : focado.dataset?.ctira ? '[data-ctira="' + focado.dataset.ctira + '"]' : focado.tagName === "svg" ? "svg" : null;
    const partes = [];
    // Quem entra na comparação: chips com o botão de tirar, e o campo para pôr mais um.
    const chips = elem("div", { classe: "row", estilo: "gap:8px;flex-wrap:wrap;align-items:center" },
      [ativo, ...outros].map((t, i) => elem("span", { classe: "chip", estilo: "gap:6px;cursor:default" },
        elem("span", { "aria-hidden": "true", estilo: "display:inline-block;width:14px;height:3px;border-radius:2px;background:" + COR_COMP[i] }),
        t,
        i === 0 ? null : elem("button", { type: "button", classe: "ib", "data-ctira": t, "aria-label": "Tirar " + t + " da comparação", estilo: "width:28px;height:28px;margin:-6px -8px -6px 0", texto: "×",
          onclick: () => { comparaCom[ativo] = outros.filter((x) => x !== t); salvarComparacao(); preencherComparar(caixa, "#tw-comp-campo"); anunciar(t + " saiu da comparação."); } }))));
    partes.push(chips);
    if (outros.length < 2) {
      const erro = elem("p", { id: "tw-comp-erro", classe: "small", role: "alert", estilo: "color:var(--dn);margin-top:6px;min-height:0" });
      const campo = elem("input", { id: "tw-comp-campo", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", enterkeyhint: "go", placeholder: "Ex.: VALE3, AAPL, BTC", "aria-describedby": "tw-comp-erro", value: rascunhos.get(ativo) || "",
        oninput: (ev) => { rascunhos.set(ativo, ev.target.value); erro.textContent = ""; },
        // O autocompletar trata o Enter depois deste ouvinte; se ele escolheu um item, não compara de novo.
        onkeydown: (ev) => { if (ev.key === "Enter" && !ev.isComposing) setTimeout(() => { if (!ev.defaultPrevented) adicionar(); }, 0); } });
      // Acha pelo nome ou pelo código, como as outras buscas; escolher já compara.
      if (window.KW && window.KW.autocompletar) window.KW.autocompletar(campo, { aoEscolher: (it) => { campo.value = it.t; adicionar(); } });
      const adicionar = () => {
        const t = codigoComp(campo.value);
        if (!t) { erro.textContent = "Escreva o código do ativo para comparar."; campo.focus(); return; }
        if (!CODIGO_COMP.test(t)) { erro.textContent = "Esse código não parece de ativo. Use letras e números, como VALE3."; campo.focus(); return; }
        if (t === codigoComp(ativo) || outros.includes(t)) { erro.textContent = t + " já está na comparação."; campo.focus(); return; }
        comparaCom[ativo] = [...outros, t]; rascunhos.delete(ativo); salvarComparacao();
        preencherComparar(caixa, outros.length + 1 < 2 ? "#tw-comp-campo" : "svg");
        anunciar(t + " entrou na comparação.");
      };
      partes.push(elem("div", { estilo: "margin-top:10px" },
        elem("label", { classe: "field", estilo: "margin:0" }, elem("span", { texto: outros.length ? "Comparar com mais um" : "Comparar " + ativo + " com" }),
          elem("div", { classe: "row", estilo: "gap:8px" }, campo, botao("Comparar", adicionar, "btn sm"))), erro));
      // Atalhos: empresas do mesmo setor na base da CVM, as de maior receita primeiro (o setor é o que a empresa declarou).
      if (window.KoiwardFund && /^[A-Z]{4}\d{1,2}$/.test(ativo)) {
        lerBaseFund("fund");
        const base = fundBase && fundBase.e ? Object.values(fundBase.e) : null;
        const eu = base && base.find((e) => e.c.includes(ativo));
        if (eu && eu.s) {
          const ja = new Set([ativo, ...outros]);
          const vizinhos = base.filter((e) => e.s === eu.s && e !== eu && !e.c.some((c) => ja.has(c))).sort((a, b) => (b.rec || 0) - (a.rec || 0)).slice(0, 3);
          if (vizinhos.length) partes.push(elem("div", { classe: "row", role: "group", "aria-label": "Comparar com empresas do mesmo setor", estilo: "gap:6px;flex-wrap:wrap;margin-top:8px;align-items:center" },
            elem("span", { classe: "sub small", texto: "Mesmo setor (" + window.KoiwardFund.setorCurto(eu.s) + "):" }),
            ...vizinhos.map((e) => { const c = codigoDaEmpresa(e); return botao(c, () => { campo.value = c; adicionar(); }, "btn sm q", "Comparar com " + c + ", " + e.n); })));
        }
      }
    }
    if (!outros.length) {
      partes.push(elem("p", { classe: "sub small", estilo: "margin-top:8px", texto: "Mostra a variação em % de até três ativos no mesmo período, cada um na própria moeda. Os dados vêm das suas chaves, como o gráfico acima." }));
      caixa.replaceChildren(...partes);
      if (focoDepois) caixa.querySelector(focoDepois)?.focus();
      return;
    }
    const todos = [ativo, ...outros];
    const periodos = periodosDaComparacao(todos);
    if (!periodos.some((p) => p[0] === periodoComp)) periodoComp = periodos[periodos.length - 1][0];
    const nomePeriodo = PERIODOS.find((p) => p[0] === periodoComp)[2];
    partes.push(elem("div", { classe: "seg", role: "group", "aria-label": "Período da comparação", estilo: "margin-top:12px" },
      periodos.map(([id, rot, nome]) => elem("button", { type: "button", "aria-pressed": String(id === periodoComp), "aria-label": nome, "data-cper": id, texto: rot,
        onclick: () => { if (periodoComp === id) return; periodoComp = id; preencherComparar(caixa, '[data-cper="' + id + '"]'); } }))));
    const respostas = todos.map((t) => { buscarComp(t, periodoComp); return precosCache.get(chavePrecos(t, periodoComp).k); });
    const anterior = caixa.querySelector(".tw-comp-graf");
    if (respostas.some((r) => r === "carregando")) {
      if (anterior) { anterior.style.opacity = ".45"; anterior.setAttribute("aria-busy", "true"); partes.push(anterior); }
      else partes.push(elem("div", { classe: "sk", estilo: "height:220px;border-radius:12px;margin-top:12px", "aria-hidden": "true" }));
      partes.push(elem("p", { classe: "sub small", role: "status", estilo: "margin-top:8px", texto: "Buscando os fechamentos de " + nomePeriodo + "…" }));
    } else {
      const series = [], avisos = [];
      todos.forEach((t, i) => {
        const r = respostas[i], fonte = NOME_FONTE[fonteDe(t)];
        if (r.erro) avisos.push(t + ": " + (r.status === 502 && /chave/.test(r.erro) ? "a " + fonte + " recusou a sua chave." : r.status === 429 ? "o limite do seu plano na " + fonte + " foi atingido por agora." : "não consegui buscar (" + r.erro + ")."));
        else if (r.semFonte) avisos.push(t + ": ainda não há fonte grátis de histórico para esse código.");
        else if (r.semChave) avisos.push(t + ": falta a sua chave grátis da " + (NOME_FONTE[r.fonte] || fonte) + " em Ajustes.");
        else if (r.foraDoPlano) avisos.push(t + ": o plano grátis da " + (NOME_FONTE[r.fonte] || fonte) + " não cobre " + nomePeriodo + ".");
        else if (!r.pontos || r.pontos.length < 2) avisos.push(t + ": a " + fonte + " não tem fechamentos em " + nomePeriodo + ".");
        else series.push({ t, cor: COR_COMP[i], moeda: r.moeda || chavePrecos(t, periodoComp).moeda, fonte: r.fonte, pts: r.pontos });
      });
      if (series.length >= 2) { partes.push(...graficoComparar(series, nomePeriodo, caixa.clientWidth)); vigiarLarguraComp(caixa); }
      else partes.push(elem("p", { classe: "sub small", estilo: "margin-top:12px", texto: "Para comparar, preciso dos fechamentos de pelo menos dois ativos." }));
      if (avisos.length) partes.push(elem("ul", { classe: "sub small", role: chegou ? "alert" : null, estilo: "margin:8px 0 0;padding-left:18px" }, avisos.map((a) => elem("li", { texto: a }))),
        avisos.some((a) => /Ajustes|chave/.test(a)) ? elem("a", { href: "#dados", classe: "btn sm q", estilo: "margin-top:8px;display:inline-flex", texto: "Abrir Ajustes" }) : null,
        respostas.some((r) => r && r.erro) ? botao("Tentar de novo", () => { for (const t of todos) { const k = chavePrecos(t, periodoComp).k; const r = precosCache.get(k); if (r && r.erro) precosCache.delete(k); } preencherComparar(caixa, '[data-cper="' + periodoComp + '"]'); }, "btn sm") : null);
    }
    // Números das empresas lado a lado (CVM e SEC), independentes do gráfico e das chaves.
    const ind = elem("div", { id: "tw-comp-ind", "data-todos": todos.join(","), tabindex: "-1", estilo: "margin-top:18px;outline:none" });
    partes.push(ind);
    caixa.replaceChildren(...partes.filter(Boolean));
    preencherIndComp(ind);
    if (focoDepois) (caixa.querySelector(focoDepois) || caixa.querySelector('[data-cper="' + periodoComp + '"]') || caixa.querySelector("#tw-comp-campo"))?.focus();
    if (chegou && focado && !respostas.some((r) => r === "carregando")) anunciar("Comparação de " + nomePeriodo + " pronta.");
  }
  const SO_LEITOR = "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap"; // só para leitor de tela
  /** Tabela "lado a lado" do comparador, com os números que cada empresa declarou à CVM ou à SEC. */
  function preencherIndComp(caixa) {
    const K = window.KoiwardFund;
    const todos = (caixa.dataset.todos || "").split(",").filter(Boolean);
    if (!K || todos.length < 2) { caixa.replaceChildren(); return; }
    const mercadoDe = (t) => (A[t] && A[t].m) || mercado(t); // reconhece cripto e câmbio antes de supor EUA
    const precisa = new Set(todos.map((t) => (mercadoDe(t) === "B3" ? "fund" : mercadoDe(t) === "EUA" ? "eua" : null)).filter(Boolean));
    for (const q of precisa) lerBaseFund(q);
    const titulo = elem("h3", { classe: "lbl", texto: "Números das empresas, lado a lado" });
    const bases = [...precisa].map((q) => (q === "eua" ? euaBase : fundBase));
    if (bases.some((b) => b === "carregando" || !b)) { caixa.replaceChildren(titulo, elem("p", { classe: "sub small", role: "status", texto: "Carregando os números das empresas…" })); return; }
    if (bases.some((b) => b.erro)) {
      caixa.replaceChildren(titulo, elem("p", { classe: "sub small", texto: "Não consegui abrir os números das empresas agora. " }),
        elem("button", { type: "button", id: "tw-comp-ind-tentar", classe: "btn sm q", texto: "Tentar de novo", onclick: () => { if (fundBase && fundBase.erro) fundBase = null; if (euaBase && euaBase.erro) euaBase = null; preencherIndComp(caixa); caixa.focus(); } }));
      return;
    }
    const entradas = todos.map((t) => {
      const m = mercadoDe(t), a = A[t];
      let e = null;
      if (m === "B3" && fundBase && fundBase.e) { const c = fundBase.t[t]; e = c ? fundBase.e[c] : null; }
      if (m === "EUA" && euaBase && euaBase.l) e = K.daEua(euaBase, t);
      const moeda = m === "EUA" ? "USD" : "BRL";
      const preco = a && a.real && a.p > 0 && (a.moedaCot || moeda) === moeda ? a.p : null;
      return { t, e, preco };
    });
    if (entradas.filter((x) => x.e).length < 2) {
      caixa.replaceChildren(titulo, elem("p", { classe: "sub small", texto: "Os números lado a lado precisam de pelo menos duas empresas com demonstrativos na CVM ou na SEC. Cripto, ETFs, fundos e BDRs não entregam." }));
      return;
    }
    // Só entra coluna de quem tem demonstrativos (cabe melhor no celular); os outros ficam numa nota.
    const comNum = entradas.map((x, i) => ({ ...x, i })).filter((x) => x.e);
    const semNum = entradas.filter((x) => !x.e).map((x) => x.t);
    const linhas = K.linhasComparacao(comNum);
    const tabela = elem("table", { classe: "small", estilo: "width:100%;border-collapse:collapse;margin-top:8px;font-variant-numeric:tabular-nums" },
      elem("caption", { estilo: SO_LEITOR, texto: "Números das empresas comparadas, cada coluna um ativo" }),
      elem("thead", {}, elem("tr", {}, elem("th", { scope: "col", estilo: "text-align:left;padding:6px 8px 6px 0" }, elem("span", { estilo: SO_LEITOR, texto: "Indicador" })),
        ...comNum.map(({ t, i }) => elem("th", { scope: "col", estilo: "text-align:right;padding:6px 0 6px 8px;white-space:nowrap" },
          elem("span", { "aria-hidden": "true", estilo: "display:inline-block;width:10px;height:3px;border-radius:2px;margin-right:6px;vertical-align:middle;background:" + COR_COMP[i] }), t)))),
      elem("tbody", {}, linhas.map((l) => elem("tr", { estilo: "border-top:1px solid var(--line)" },
        elem("th", { scope: "row", estilo: "text-align:left;font-weight:400;padding:6px 8px 6px 0", classe: "sub" }, l.rotulo),
        ...l.valores.map((v) => elem("td", { estilo: "text-align:right;padding:6px 0 6px 8px", texto: v }))))));
    const fontes = [...precisa].map((q) => (q === "eua" ? "SEC (domínio público)" : "CVM (licença ODbL)")).join(" e ");
    caixa.replaceChildren(titulo, elem("div", { estilo: "overflow-x:auto" }, tabela),
      semNum.length ? elem("p", { classe: "sub small", estilo: "margin-top:6px", texto: semNum.join(" e ") + (semNum.length > 1 ? " não têm" : " não tem") + " demonstrativos de empresa (cripto, ETF, fundo ou BDR)." }) : "",
      nota("O que cada empresa declarou à " + fontes + "; P/L e P/VP com a cotação das suas chaves. Os períodos podem ser diferentes, como mostra a primeira linha. Não é recomendação de compra ou venda."));
  }
  function vigiarLarguraComp(caixa) {
    if (caixa.vigia || typeof ResizeObserver !== "function") return;
    let largura = caixa.clientWidth, espera;
    caixa.vigia = new ResizeObserver(() => {
      clearTimeout(espera);
      espera = setTimeout(() => { if (!caixa.isConnected) return caixa.vigia.disconnect(); if (Math.abs(caixa.clientWidth - largura) > 16) { largura = caixa.clientWidth; preencherComparar(caixa); } }, 150);
    });
    caixa.vigia.observe(caixa);
  }
  // Variação em % desde o primeiro dia que todas as séries têm. Exportada para o teste.
  // A base de cada série é o último fechamento até o dia de início (cripto pode começar num sábado,
  // a B3 na sexta antes): todas partem de 0% no mesmo dia.
  function variacoesComuns(series) {
    const inicio = series.reduce((m, s) => (s.pts[0][0] > m ? s.pts[0][0] : m), "");
    return series.map((s) => {
      let base = 0;
      for (const p of s.pts) { if (p[0] <= inicio && p[1] > 0) base = p[1]; else if (p[0] > inicio) break; }
      if (!(base > 0)) { const pr = s.pts.find((p) => p[0] > inicio && p[1] > 0); if (!pr) return { ...s, inicio, var: [] }; return { ...s, inicio: pr[0], var: s.pts.filter((p) => p[0] >= pr[0] && p[1] > 0).map(([d, p]) => [d, (p / pr[1] - 1) * 100]) }; }
      return { ...s, inicio, var: [[inicio, 0], ...s.pts.filter((p) => p[0] > inicio && p[1] > 0).map(([d, p]) => [d, (p / base - 1) * 100])] };
    });
  }
  const pct1 = (v) => { const r = Math.round(v * 10) / 10; return (r > 0 ? "+" : r < 0 ? "−" : "") + Math.abs(r).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%"; };
  function graficoComparar(seriesBrutas, nomePeriodo, largura) {
    const NS = "http://www.w3.org/2000/svg";
    const series = variacoesComuns(seriesBrutas).filter((s) => s.var.length >= 2);
    if (series.length < 2) return [elem("p", { classe: "sub small", estilo: "margin-top:12px", texto: "Os ativos não têm dias em comum em " + nomePeriodo + "." })];
    const inicio = series[0].inicio;
    const dias = [...new Set(series.flatMap((s) => s.var.map((p) => p[0])))].sort();
    const ms = (d) => Date.parse(d + "T12:00:00Z"), t0 = ms(dias[0]), t1 = ms(dias[dias.length - 1]) || t0 + 1;
    const todosV = series.flatMap((s) => s.var.map((p) => p[1]));
    let y0 = Math.min(0, ...todosV), y1 = Math.max(0, ...todosV);
    const folga = (y1 - y0) * 0.08 || 1; y0 -= folga; y1 += folga;
    const W = Math.max(280, Math.round(largura || 640)), H = 220, T = 10, B = 22, D = 96; // D: faixa dos nomes no fim das linhas
    const X = (d) => 4 + ((ms(d) - t0) / (t1 - t0 || 1)) * (W - D - 12), Y = (v) => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
    const no = (tag, at) => { const e = document.createElementNS(NS, tag); for (const [a, v] of Object.entries(at)) e.setAttribute(a, v); return e; };
    const svg = no("svg", { viewBox: `0 0 ${W} ${H}`, class: "ch", tabindex: "0", role: "img" });
    svg.setAttribute("aria-label", "Comparação em " + nomePeriodo + " desde " + dataBr(inicio) + ": " + series.map((s) => s.t + " " + pct1(s.var[s.var.length - 1][1])).join(", ") + ". Use as setas para ouvir cada dia.");
    for (const f of [0.15, 0.5, 0.85]) {
      const v = y0 + (y1 - y0) * f, y = Y(v);
      svg.append(no("line", { x1: 0, x2: W - D, y1: y, y2: y, stroke: "var(--line)", "vector-effect": "non-scaling-stroke" }));
    }
    const yz = Y(0);
    svg.append(no("line", { x1: 0, x2: W - D, y1: yz, y2: yz, stroke: "var(--mute)", "stroke-dasharray": "3 3", "vector-effect": "non-scaling-stroke" }));
    const zero = no("text", { x: W - D + 6, y: yz + 4, class: "money", style: "fill:var(--mute);font-size:11px" }); zero.textContent = "0%";
    // Linhas: a do ativo da página por último, por cima das outras.
    for (const s of [...series].reverse()) {
      svg.append(no("polyline", { points: s.var.map(([d, v]) => X(d).toFixed(1) + "," + Y(v).toFixed(1)).join(" "), fill: "none", style: "stroke:" + s.cor, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round", "vector-effect": "non-scaling-stroke" }));
    }
    // Nome e variação no fim de cada linha, afastados para não se sobreporem (14 px entre eles).
    const fins = series.map((s) => ({ s, y: Y(s.var[s.var.length - 1][1]) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < fins.length; i++) if (fins[i].y - fins[i - 1].y < 14) fins[i].y = fins[i - 1].y + 14;
    // O último não passa do fundo; os de cima sobem só o necessário.
    fins[fins.length - 1].y = Math.min(fins[fins.length - 1].y, H - B + 2);
    for (let i = fins.length - 2; i >= 0; i--) fins[i].y = Math.min(fins[i].y, fins[i + 1].y - 14);
    // "0%" no começo da faixa dos nomes, só se não encostar num nome.
    if (fins.every((f) => Math.abs(f.y - yz) >= 12)) svg.append(zero);
    for (const f of fins) {
      const fim = f.s.var[f.s.var.length - 1];
      const t = no("text", { x: W - D + 6, y: f.y + 4, class: "money", style: "fill:var(--ink);font-size:12px" });
      t.textContent = f.s.t + " " + pct1(fim[1]);
      svg.append(no("circle", { cx: X(fim[0]), cy: Y(fim[1]), r: 3, style: "fill:" + f.s.cor }), t);
    }
    const mira = no("line", { y1: T, y2: H - B, stroke: "var(--faint)", "vector-effect": "non-scaling-stroke", visibility: "hidden" });
    svg.append(mira);
    const pontos = series.map((s) => { const c = no("circle", { r: 4.5, style: "fill:" + s.cor + ";stroke:var(--s1)", "stroke-width": 2, visibility: "hidden" }); svg.append(c); return c; });
    const leitura = elem("p", { classe: "money", "aria-live": "polite", estilo: "font-variant-numeric:tabular-nums;margin-top:10px;min-height:1.4em" });
    // Valor de cada série no dia escolhido (ou no último dia antes dele: cripto tem fim de semana, B3 não).
    const noDia = (s, d) => { let r = null; for (const p of s.var) { if (p[0] <= d) r = p; else break; } return r; };
    const padrao = () => leitura.replaceChildren("Desde " + dataBr(inicio) + ": ",
      ...series.flatMap((s, i) => [i ? " · " : "", elem("b", { texto: s.t }), " " + pct1(s.var[s.var.length - 1][1])]));
    let atual = -1;
    const mostrar = (i) => {
      atual = Math.max(0, Math.min(dias.length - 1, i));
      const d = dias[atual], x = X(d);
      mira.setAttribute("x1", x); mira.setAttribute("x2", x); mira.setAttribute("visibility", "visible");
      const vals = series.map((s, j) => { const p = noDia(s, d); if (p) { pontos[j].setAttribute("cx", X(p[0])); pontos[j].setAttribute("cy", Y(p[1])); pontos[j].setAttribute("visibility", "visible"); } else pontos[j].setAttribute("visibility", "hidden"); return p; });
      leitura.replaceChildren(dataBr(d) + ": ", ...series.flatMap((s, j) => [j ? " · " : "", elem("b", { texto: s.t }), " " + (vals[j] ? pct1(vals[j][1]) : "sem dado")]));
    };
    const esconder = () => { atual = -1; mira.setAttribute("visibility", "hidden"); for (const c of pontos) c.setAttribute("visibility", "hidden"); padrao(); };
    const indice = (ev) => {
      const b = svg.getBoundingClientRect(); const x = ((ev.clientX - b.left) / (b.width || W)) * W;
      const alvo = t0 + ((x - 4) / (W - D - 12)) * (t1 - t0);
      let melhor = 0; for (let i = 1; i < dias.length; i++) if (Math.abs(ms(dias[i]) - alvo) < Math.abs(ms(dias[melhor]) - alvo)) melhor = i;
      return melhor;
    };
    svg.addEventListener("pointermove", (ev) => mostrar(indice(ev)));
    svg.addEventListener("pointerdown", (ev) => mostrar(indice(ev)));
    svg.addEventListener("pointerleave", esconder);
    svg.addEventListener("blur", esconder);
    svg.addEventListener("keydown", (ev) => {
      const passo = { ArrowLeft: -1, ArrowRight: 1, PageUp: -5, PageDown: 5 }[ev.key];
      if (passo) { ev.preventDefault(); mostrar(atual < 0 ? (passo < 0 ? dias.length - 1 : 0) : atual + passo); }
      else if (ev.key === "Home") { ev.preventDefault(); mostrar(0); }
      else if (ev.key === "End") { ev.preventDefault(); mostrar(dias.length - 1); }
      else if (ev.key === "Escape") esconder();
    });
    padrao();
    const eixo = elem("div", { classe: "sub small", estilo: "display:flex;justify-content:space-between;margin-top:2px;padding-right:" + D + "px" },
      elem("span", { texto: dataBr(dias[0]) }), elem("span", { texto: dataBr(dias[dias.length - 1]) }));
    const tabela = elem("table", { classe: "money", estilo: "width:100%;font-size:13px;font-variant-numeric:tabular-nums;border-collapse:collapse" },
      elem("thead", {}, elem("tr", {}, elem("th", { estilo: "text-align:left;font-weight:500", texto: "Dia" }), ...series.map((s) => elem("th", { estilo: "text-align:right;font-weight:500", texto: s.t })))),
      elem("tbody", {}, [...dias].reverse().map((d) => elem("tr", {}, elem("td", { texto: dataBr(d) }),
        ...series.map((s) => { const p = s.var.find((x) => x[0] === d); return elem("td", { estilo: "text-align:right", texto: p ? pct1(p[1]) : "–" }); })))));
    const numeros = elem("details", { estilo: "margin-top:10px" }, elem("summary", { classe: "sub small", texto: "Ver a variação de cada dia" }),
      elem("div", { estilo: "max-height:240px;overflow:auto;overscroll-behavior:contain;margin-top:6px" }, tabela));
    const moedas = [...new Set(series.map((s) => s.moeda))];
    const origem = elem("p", { classe: "note", estilo: "margin-top:8px", texto: "Variação do fechamento desde " + dataBr(inicio) + ", o primeiro dia que todos têm" +
      (moedas.length > 1 ? ", cada um na própria moeda (" + series.map((s) => s.t + " em " + (s.moeda === "BRL" ? "reais" : "dólar")).join(", ") + "). O câmbio não entra na conta" : "") +
      ". Sem ajuste por proventos e desdobramentos. Pelas suas chaves; atualiza a cada 6 horas." });
    return [elem("div", { classe: "tw-comp-graf" }, leitura, svg, eixo), numeros, origem];
  }

  // ---------- conversa e IA da pessoa ----------
  // A conversa roda no motor: perguntas simples são respondidas sem IA; as livres, pela IA que a pessoa ligou,
  // com a chave dela. Todo número da resposta vem com a fonte e a hora. Nada é recomendação de compra ou venda.
  const PROVEDORES_IA = [
    ["gemini", "Gemini (Google)", "Tem plano grátis no Google AI Studio. No grátis, o Google pode usar o que você manda para melhorar os produtos dele."],
    ["anthropic", "Claude (Anthropic)", "Cobra pelo uso, na sua conta da Anthropic.", "claude-haiku-5-5"],
    ["openai", "OpenAI", "Cobra pelo uso, na sua conta da OpenAI."],
    ["groq", "Groq", "Cobra pelo uso acima do limite grátis da Groq."],
    ["xai", "xAI (Grok)", "Cobra pelo uso, na sua conta da xAI."],
    ["perplexity", "Perplexity", "Cobra pelo uso, na sua conta da Perplexity."],
  ];
  const nomeIA = (id) => (PROVEDORES_IA.find((p) => p[0] === id) || [id, id])[1];
  const curtoIA = (id) => nomeIA(id).replace(/\s*\(.*\)$/, ""); // "Gemini (Google)" -> "Gemini", para caber no celular
  const paraIA = (id) => ({ gemini: "o Gemini", anthropic: "a Anthropic", openai: "a OpenAI", groq: "a Groq", xai: "a xAI", perplexity: "a Perplexity" })[id] || id;
  let estadoIA = null; // { ia, reserva } | "carregando" | "erro"
  function lerIA() {
    estadoIA = "carregando";
    api("GET", "/api/ia").then((j) => { estadoIA = j; }).catch(() => { estadoIA = "erro"; }).finally(() => {
      // Repinta os dois quadros, onde estiverem: a leitura pode ter começado no Início e terminado em Ajustes.
      const a = document.getElementById("tw-ia"); if (a) preencherIA(a);
      const c = document.getElementById("tw-conversa"); if (c) preencherConversa(c);
    });
  }

  // Ajustes > IA da conversa
  let iaAberta = false;
  // Rascunho do formulário (provedor, modelo por provedor e a chave colada), só na memória desta aba:
  // a tela é redesenhada (por exemplo, ao voltar de outra aba) e o que a pessoa escreveu não pode sumir.
  let rascunhoIA = null, focoIA = null;
  function quadroIA() {
    if (!usuario || !ST.real || ST.r !== "dados") return;
    const caixa = document.getElementById("tw-ia");
    if (!caixa || caixa.dataset.cheio) return;
    caixa.dataset.cheio = "1";
    if (estadoIA === null || estadoIA === "erro") lerIA();
    preencherIA(caixa, focoIA ? "#" + focoIA : null);
  }
  function preencherIA(caixa, foco) {
    if (estadoIA === "carregando" || estadoIA === null) { caixa.replaceChildren(elem("p", { classe: "sub small", role: "status", estilo: "padding:4px 0 14px", texto: "Carregando…" })); return; }
    if (estadoIA === "erro") {
      caixa.replaceChildren(elem("p", { classe: "sub small", estilo: "padding:4px 0 6px", texto: "Não consegui ler a sua IA agora." }),
        botao("Tentar de novo", () => { lerIA(); preencherIA(caixa); }, "btn sm"));
      return;
    }
    const ia = estadoIA.ia;
    const abrirIA = botao(ia ? "Trocar a IA" : "Ligar uma IA", () => { iaAberta = true; preencherIA(caixa, "#tw-ia-prov"); }, ia ? "btn sm q" : "btn sm pri");
    abrirIA.dataset.acao = "ia-abrir";
    const linhas = [elem("div", { classe: "sw", estilo: "display:block" },
      elem("h3", { classe: "t", estilo: "font-size:inherit;margin:0" }, elem("span", { classe: "hl " + (ia ? "ok" : "idle"), "aria-hidden": "true" }), ia ? nomeIA(ia.provedor) : "Sem IA"),
      elem("div", { classe: "d", texto: ia ? "Modelo " + ia.modelo + ". Responde às perguntas livres no Início, com a sua chave."
        : estadoIA.reserva ? "Sem uma IA sua, as perguntas livres do Início usam uma IA de reserva da Cloudflare, com poucas perguntas por dia. Com a sua chave, não há esse limite."
        : "Sem IA, a conversa do Início entende perguntas simples: o preço de um ativo, a sua carteira, os seus alertas. Para perguntas livres, ligue uma IA com a sua chave." }),
      iaAberta ? null : elem("div", { estilo: "display:flex;gap:8px;flex-wrap:wrap;margin-top:10px" }, abrirIA))];
    if (iaAberta) linhas.push(formularioIA(caixa, ia));
    linhas.push(elem("p", { classe: "note", estilo: "padding:10px 0 14px", texto: "A chave fica cifrada no seu perfil e nunca volta para a tela. Quem cobra é o provedor, na sua conta: o Koiward não paga nem vê a fatura." }));
    caixa.replaceChildren(...linhas);
    if (foco) focar(caixa, foco);
  }
  function formularioIA(caixa, ia) {
    const prov = elem("select", { id: "tw-ia-prov", classe: "inp" }, PROVEDORES_IA.map(([id, nome]) => elem("option", { value: id, texto: nome })));
    rascunhoIA ??= { prov: ia?.provedor || "gemini", modelos: ia ? { [ia.provedor]: ia.modelo } : {}, chave: "" };
    prov.value = rascunhoIA.prov;
    const modelo = elem("input", { id: "tw-ia-modelo", classe: "inp", autocomplete: "off", spellcheck: "false", autocapitalize: "off", maxlength: "80", "aria-describedby": "tw-ia-nota tw-ia-erro" });
    const chave = elem("input", { id: "tw-ia-chave", type: "password", classe: "inp", autocomplete: "off", spellcheck: "false", autocapitalize: "off", placeholder: ia ? "Nova chave" : "Cole a chave aqui", "aria-describedby": "tw-ia-erro" });
    const nota = elem("p", { id: "tw-ia-nota", classe: "d", estilo: "margin-top:6px" });
    const erro = elem("p", { id: "tw-ia-erro", classe: "small", role: "alert", estilo: "color:var(--dn);margin:6px 0 0" });
    const ajustar = () => {
      const p = PROVEDORES_IA.find((x) => x[0] === prov.value);
      rascunhoIA.prov = prov.value;
      nota.textContent = p[2];
      modelo.placeholder = p[3] ? "por exemplo, " + p[3] : "o nome do modelo, como está no site do provedor";
      modelo.value = rascunhoIA.modelos[prov.value] ?? p[3] ?? ""; // cada provedor lembra o modelo que a pessoa escreveu
    };
    prov.addEventListener("change", ajustar);
    modelo.addEventListener("input", () => { rascunhoIA.modelos[prov.value] = modelo.value; });
    chave.value = rascunhoIA.chave;
    chave.addEventListener("input", () => { rascunhoIA.chave = chave.value; });
    ajustar();
    const guardar = botao(ia ? "Trocar" : "Guardar", async (ev) => {
      const b = ev.currentTarget;
      erro.textContent = "";
      for (const c of [modelo, chave]) c.removeAttribute("aria-invalid");
      if (!/^[A-Za-z0-9._:/-]{1,80}$/.test(modelo.value.trim())) { erro.textContent = "Escreva o nome do modelo, sem espaços, como está no site do provedor."; modelo.setAttribute("aria-invalid", "true"); modelo.focus(); return; }
      if (!/^\S{8,400}$/.test(chave.value.trim())) { erro.textContent = "Cole a chave inteira, sem espaços."; chave.setAttribute("aria-invalid", "true"); chave.focus(); return; }
      b.disabled = true; b.textContent = "Guardando…";
      const novo = { provedor: prov.value, modelo: modelo.value.trim() };
      try { await api("POST", "/api/ia", { ...novo, chave: chave.value.trim() }); }
      catch (e) {
        b.disabled = false; b.textContent = ia ? "Trocar" : "Guardar";
        const c = document.getElementById("tw-ia");
        if (c && !c.contains(erro)) { preencherIA(c); c.querySelector("#tw-ia-erro").textContent = "O motor não guardou: " + e.message; }
        else erro.textContent = "O motor não guardou: " + e.message;
        return;
      }
      chave.value = ""; rascunhoIA = null; focoIA = null;
      estadoIA = { ...(estadoIA && typeof estadoIA === "object" ? estadoIA : {}), ia: novo };
      iaAberta = false;
      const c = document.getElementById("tw-ia"); if (c) preencherIA(c, "[data-acao='ia-abrir']"); // o quadro pode ter sido refeito durante a espera
      anunciar(nomeIA(prov.value) + " ligada. Faça uma pergunta no Início para testar.");
      toast(nomeIA(prov.value) + " ligada. Faça uma pergunta no Início para testar.");
    }, "btn sm pri");
    chave.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); guardar.click(); } });
    const botoes = elem("div", { estilo: "display:flex;gap:8px;flex-wrap:wrap;margin-top:10px" }, guardar,
      botao("Cancelar", () => { iaAberta = false; rascunhoIA = null; focoIA = null; preencherIA(caixa, "[data-acao='ia-abrir']"); }, "btn sm q"));
    if (ia) {
      const tirar = botao("Tirar a IA", async (ev) => {
        const b = ev.currentTarget;
        if (!(await window.KW.confirmar({ titulo: "Tirar a IA da conversa?", texto: "A chave é apagada do cofre. A conversa volta a entender só perguntas simples.", botao: "Tirar a IA", perigo: true }))) return;
        b.disabled = true;
        try { await api("DELETE", "/api/ia"); } catch (e) { b.disabled = false; toast("Não consegui tirar: " + e.message); return; }
        estadoIA = { ...estadoIA, ia: null }; iaAberta = false; rascunhoIA = null; focoIA = null;
        const c = document.getElementById("tw-ia"); if (c) preencherIA(c, "[data-acao='ia-abrir']");
        anunciar("IA tirada.");
      }, "btn sm q");
      tirar.style.color = "var(--dn)";
      botoes.append(tirar);
    }
    const form = elem("div", { classe: "sw", estilo: "display:block" },
      elem("label", { classe: "field", for: "tw-ia-prov", estilo: "margin-bottom:10px" }, elem("span", { texto: "Provedor" }), prov),
      elem("label", { classe: "field", for: "tw-ia-modelo", estilo: "margin-bottom:10px" }, elem("span", { texto: "Modelo" }), modelo),
      elem("label", { classe: "field", for: "tw-ia-chave", estilo: "margin-bottom:0" }, elem("span", { texto: "Chave" }), chave),
      nota, erro, botoes);
    // Lembra qual campo tinha o foco, para devolver quando a tela for refeita.
    form.addEventListener("focusin", (ev) => { focoIA = ev.target.id || null; });
    return form;
  }

  // Início > Pergunte sobre a sua carteira
  const conversaHist = []; // { pergunta, texto, via } | { pergunta, erro } | { pergunta, pensando: true }, só nesta visita
  let rascunhoPergunta = "", focoPergunta = false; // sobrevivem quando a tela é refeita
  // Onde está o foco, visto pelo documento: tirar o campo da página (a tela refeita) não conta como sair dele.
  document.addEventListener("focusin", (ev) => {
    focoPergunta = ev.target?.id === "tw-conversa-campo";
    if (!ev.target?.closest?.("#tw-ia")) focoIA = null;
  });
  const VIA = (via) => via === "reconhecedor" ? "Respondido sem IA, com os dados do Koiward."
    : via === "dados" ? "A IA não respondeu direito; mostro só os números das fontes."
    : via === "nenhum" ? "" : via === "workers-ai" ? "Respondido pela IA de reserva da Cloudflare, com os dados do Koiward."
    : "Respondido por " + nomeIA(via) + ", com os dados do Koiward.";
  function quadroConversa() {
    if (!usuario || !ST.real || ST.r !== "inicio") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-conversa") || !main.querySelector(".homegrid")) return; // sem carteira, o Início é o começo
    const caixa = elem("section", { id: "tw-conversa", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-conversa-t" });
    main.append(caixa);
    if (estadoIA === null || estadoIA === "erro") lerIA();
    preencherConversa(caixa, focoPergunta ? "#tw-conversa-campo" : null);
  }
  function preencherConversa(caixa, foco) {
    const campoAntes = caixa.querySelector("#tw-conversa-campo");
    const tinhaFoco = campoAntes && document.activeElement === campoAntes;
    const ia = estadoIA && typeof estadoIA === "object" ? estadoIA.ia : null;
    const reserva = !ia && estadoIA && typeof estadoIA === "object" && estadoIA.reserva;
    const pensando = conversaHist.some((x) => x.pensando);
    const titulo = elem("div", { classe: "hd" }, elem("h2", { id: "tw-conversa-t", texto: "Pergunte sobre a sua carteira" }),
      elem("span", { classe: "lbl", texto: ia ? curtoIA(ia.provedor) : reserva ? "IA de reserva" : estadoIA === "carregando" ? "" : "sem IA" }));
    const lista = elem("div", { estilo: "display:grid;gap:12px;margin-top:6px" }); // os anúncios vão por anunciar(), numa região fixa
    for (const x of conversaHist.slice(-6)) {
      const r = x.pensando ? elem("p", { classe: "sub small", texto: "Pensando…" })
        : x.erro ? elem("p", { classe: "small", estilo: "color:var(--dn)", texto: "Não consegui responder: " + x.erro })
        : elem("div", {}, elem("p", { classe: "money", estilo: "white-space:pre-wrap;margin:0", texto: x.texto }),
          elem("p", { classe: "sub small", estilo: "margin-top:4px", texto: VIA(x.via) }));
      lista.append(elem("div", { estilo: "display:grid;gap:4px" }, elem("p", { estilo: "margin:0;font-weight:600", texto: x.pergunta }), r));
    }
    const campo = elem("input", { id: "tw-conversa-campo", type: "text", classe: "inp", maxlength: "2000", "aria-label": "Sua pergunta", enterkeyhint: "send", autocomplete: "off",
      placeholder: ia ? "Pergunte sobre a carteira" : "Ex.: quanto está PETR4?" });
    campo.value = rascunhoPergunta;
    campo.addEventListener("input", () => { rascunhoPergunta = campo.value; });

    const enviar = botao(pensando ? "Pensando…" : "Perguntar", () => perguntar(caixa, campo.value), "btn sm pri");
    enviar.disabled = pensando;
    enviar.dataset.acao = "perguntar";
    campo.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); if (!pensando) enviar.click(); } });
    const linhaCampo = elem("div", { estilo: "display:flex;gap:8px;align-items:center;margin-top:12px" }, elem("div", { estilo: "flex:1;min-width:0" }, campo), enviar);
    const partes = [titulo, lista];
    if (!conversaHist.length) {
      const primeiro = Object.keys(POS)[0];
      const ideias = ["Minha carteira", "Meus alertas", ...(primeiro ? ["Quanto está " + primeiro + "?"] : [])];
      partes.push(elem("div", { classe: "chips w", estilo: "margin-top:6px" }, ideias.map((t) => elem("button", { type: "button", classe: "chip", texto: t, onclick: () => perguntar(caixa, t) }))));
    }
    partes.push(linhaCampo, elem("p", { classe: "note", estilo: "margin-top:10px" }, ia
      ? "Cada número vem com a fonte e a hora. O Koiward não recomenda comprar nem vender. A pergunta e os dados que ela usa vão para " + paraIA(ia.provedor) + "."
      : reserva ? "Perguntas simples são respondidas sem IA. As livres vão, com os dados que usam, para uma IA de reserva da Cloudflare, com poucas por dia. Para ter a sua, ligue em "
      : "Sem IA, entendo perguntas simples. Para perguntas livres, ligue uma IA em ", ia ? null : elem("a", { href: "#dados", texto: "Ajustes" }), ia ? null : "."));
    caixa.replaceChildren(...partes);
    if (foco) focar(caixa, foco); else if (tinhaFoco) caixa.querySelector("#tw-conversa-campo")?.focus();
  }
  async function perguntar(caixa, texto) {
    const pergunta = String(texto || "").trim().slice(0, 2000);
    if (!pergunta || conversaHist.some((x) => x.pensando)) return;
    const item = { pergunta, pensando: true };
    conversaHist.push(item);
    rascunhoPergunta = "";
    const c0 = document.getElementById("tw-conversa");
    if (c0) preencherConversa(c0, "#tw-conversa-campo");
    anunciar("Pensando…");
    try {
      const r = await api("POST", "/api/conversa", { pergunta, idioma: "pt-BR" });
      Object.assign(item, { pensando: false, texto: r.texto || "", via: r.via });
    } catch (e) { Object.assign(item, { pensando: false, erro: e.message || "falha" }); }
    const c = document.getElementById("tw-conversa");
    if (c) preencherConversa(c);
    // A região viva do quadro é refeita junto com ele; o anúncio vai pela região fixa do app.
    anunciar(item.erro ? "Não consegui responder: " + item.erro : item.texto);
  }

  // ---------- peças comuns dos quadros da carteira ----------
  // Montam DOM com textContent (nada de HTML vindo de fora) e usam as classes do app (.hd, .kv, .lbl, .banner, .field).
  function elem(tag, props, ...filhos) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "texto") e.textContent = v;
      else if (k === "classe") e.className = v;
      else if (k === "estilo") e.style.cssText = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const f of filhos.flat()) if (f != null && f !== false) e.append(f instanceof Node ? f : document.createTextNode(String(f)));
    return e;
  }
  const cabecalho = (titulo, direita) => elem("div", { classe: "hd" }, elem("h2", { texto: titulo }), direita ? elem("span", { classe: "lbl", texto: direita }) : null);
  const numeros = (itens) => elem("div", { classe: "kv", estilo: "grid-template-columns:repeat(auto-fit,minmax(140px,1fr));margin-top:4px" },
    itens.filter(Boolean).map(([rotulo, valor, legenda, cls]) => elem("div", {}, elem("span", { texto: rotulo }), elem("strong", { texto: valor, classe: cls ?? "money" }), legenda ? elem("span", { texto: legenda, classe: /R\$|US\$/.test(legenda) ? "money" : null }) : null)));
  const temDinheiro = (t) => (/R\$|US\$/.test(t || "") ? " money" : ""); // o modo privado borra o que tem .money
  const nota = (texto) => elem("p", { classe: "note", estilo: "margin-top:12px", texto });
  const linha = (esquerda, sub, direita, subDireita, acao) => elem("div", { classe: "hold", estilo: "grid-template-columns:minmax(0,1fr) auto" },
    elem("div", {}, elem("div", { classe: "tk", texto: esquerda }), sub ? elem("div", { classe: "sub small" + temDinheiro(sub), texto: sub }) : null),
    elem("div", { estilo: "text-align:right" }, elem("div", { classe: "money", estilo: "font-weight:600", texto: direita }), subDireita ? elem("div", { classe: "sub small" + temDinheiro(subDireita), texto: subDireita }) : null),
    acao ? elem("div", { estilo: "grid-column:1/-1;display:flex;gap:6px;margin-top:-4px" }, acao) : null);
  // Botão discreto (.btn.q) encostado na margem do texto: o padding fica para fora.
  const botao = (texto, aoClicar, cls = "btn sm", rotulo) => elem("button", { type: "button", classe: cls, texto, onclick: aoClicar, "aria-label": rotulo, estilo: /\bq\b/.test(cls) ? "margin-left:-11px" : null });
  const carregando = (caixa, titulo) => {
    const aviso = elem("p", { classe: "sub small", role: "status" });
    caixa.replaceChildren(cabecalho(titulo), aviso);
    setTimeout(() => { aviso.textContent = "Carregando…"; }, 50); // texto depois de inserir, para o leitor de tela anunciar
  };
  /** Depois de redesenhar o quadro, devolve o foco ao controle equivalente (ou ao título). */
  const focar = (caixa, seletor) => (caixa.querySelector(seletor) || caixa.querySelector("h2"))?.focus({ preventScroll: true });
  const diaMes = (iso) => iso ? +iso.slice(8, 10) + " " + NOME_MES[+iso.slice(5, 7) - 1] + (iso.slice(0, 4) !== String(new Date().getFullYear()) ? " " + iso.slice(0, 4) : "") : "sem data";

  // ---------- teste de estresse ----------
  // "E se o mercado cair?": choques que a pessoa escolhe sobre a carteira de hoje (conta em /estresse.js).
  // Não usa preço de mercado; os cenários prontos são hipotéticos e dizem os números que usam.
  let estresse = { sel: "tudo10", choques: null };
  const CHOQUES = [["br", "Bolsa no Brasil"], ["eua", "Bolsa lá fora, em dólar"], ["cripto", "Cripto, em dólar"], ["dolar", "Dólar frente ao real"]];
  let estresseAnuncio = null;
  function quadroEstresse() {
    if (!usuario || !ST.real || ST.r !== "carteira" || carteiraAtual !== "todas" || !window.KoiwardEstresse) return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-estresse")) return;
    const caixa = elem("section", { id: "tw-estresse", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-estresse-t" });
    main.append(caixa);
    preencherEstresse(caixa);
  }
  function dadosEstresse() {
    const T = window.TW.totais();
    return { linhas: T.r.filter((x) => !x.ign).map((x) => ({ t: x.t, v: x.v, m: A[x.t]?.m, moeda: A[x.t]?.moedaCot })), caixa: T.byc?.Caixa || 0, rendaFixa: window.KoiwardRF?.valor || 0 };
  }
  function preencherEstresse(caixa) {
    const E = window.KoiwardEstresse;
    // O cenário fica lembrado neste aparelho, só para a mesma conta (números de um "e se", nada da carteira).
    const guardado = ST.cfg && ST.cfg.estresse;
    if (!estresse.choques && guardado && guardado.dono === usuario.uid && guardado.choques && typeof guardado.choques === "object") {
      const base = E.PRONTOS[0].choques, lido = {};
      for (const [k] of CHOQUES) { const v = Number(guardado.choques[k]); lido[k] = Number.isFinite(v) ? Math.min(E.MAX, Math.max(E.MIN, v)) : base[k]; }
      estresse.choques = lido; estresse.sel = typeof guardado.sel === "string" ? guardado.sel : "seu";
    }
    if (!estresse.choques) estresse.choques = { ...E.PRONTOS[0].choques };
    const lembrar = () => { if (!ST.cfg) return; ST.cfg.estresse = { dono: usuario.uid, sel: estresse.sel, choques: { ...estresse.choques } }; if (window.TW.save) window.TW.save(); };
    const base = dadosEstresse();
    if (!base.linhas.some((x) => x.v > 0)) { caixa.hidden = true; return; }
    caixa.hidden = false;
    // O resultado não fala a cada tecla: um resumo curto é anunciado quando a pessoa para de digitar.
    const resultado = elem("div");
    const campos = {};
    const pctSinal = (v) => { const r = Math.round(v * 10) / 10; return (r > 0 ? "+" : r < 0 ? "−" : "") + Math.abs(r).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%"; };
    const brlSinal = (v) => (v > 0.005 ? "+" : v < -0.005 ? "−" : "") + brl(Math.abs(v));
    const desenhar = (falar) => {
      const r = E.cenario({ ...dadosEstresse(), choques: estresse.choques });
      const cls = r.diferenca < -0.005 ? " dn" : r.diferenca > 0.005 ? " up" : "";
      if (falar) { clearTimeout(estresseAnuncio); estresseAnuncio = setTimeout(() => anunciar("A carteira iria para " + brl(r.depois) + ", " + pctSinal(r.pct) + "."), 600); }
      const filhos = [
        elem("p", { classe: "sub small money", estilo: "margin-top:14px", texto: "A carteira iria de " + brl(r.antes) + " para" }),
        elem("p", { classe: "mid money", estilo: "margin:2px 0 0", texto: brl(r.depois) }),
        elem("p", { classe: "small money" + cls, estilo: "margin-bottom:10px", texto: brlSinal(r.diferenca) + " (" + pctSinal(r.pct) + ")" }),
      ];
      for (const g of r.grupos) filhos.push(elem("div", { classe: "lg", estilo: "grid-template-columns:minmax(0,1fr) auto" },
        elem("span", {}, g.nome, elem("span", { classe: "sub small money", estilo: "display:block", texto: brl(g.antes) + " vira " + brl(g.depois) })),
        elem("b", { classe: "money" + (g.diferenca < -0.005 ? " dn" : g.diferenca > 0.005 ? " up" : ""), estilo: "font-variant-numeric:tabular-nums", texto: Math.abs(g.diferenca) < 0.005 ? "igual" : brlSinal(g.diferenca) })));
      if (r.maiores.length) filhos.push(elem("p", { classe: "small money", estilo: "margin-top:10px", texto: "Pesa mais: " + r.maiores.map((a) => a.t + " " + brlSinal(a.diferenca)).join(", ") + "." }));
      if (r.fora.length) filhos.push(nota(r.fora.join(", ") + (r.fora.length === 1 ? " não é" : " não são") + " de nenhuma destas partes e ficou como está."));
      if (r.limitados.length) filhos.push(nota("Cada parte vai de " + E.MIN + "% a +" + E.MAX + "%; onde passou disso, usei o limite."));
      if (window.KoiwardRF == null) filhos.push(nota("A renda fixa ainda não carregou e não entrou no total; ela ficaria igual de qualquer forma."));
      resultado.replaceChildren(...filhos);
    };
    const chips = elem("div", { classe: "seg", role: "group", "aria-label": "Cenário", estilo: "margin-top:12px;flex-wrap:wrap" });
    const marcar = () => { for (const b of chips.children) b.setAttribute("aria-pressed", String(b.dataset.cen === estresse.sel)); };
    for (const p of [...E.PRONTOS, { id: "seu", nome: "Do seu jeito" }]) {
      const b = elem("button", { type: "button", "data-cen": p.id, texto: p.nome });
      b.addEventListener("click", () => {
        estresse.sel = p.id;
        if (p.choques) { estresse.choques = { ...p.choques }; for (const [k] of CHOQUES) { campos[k].value = String(p.choques[k]).replace(".", ","); campos[k].removeAttribute("aria-invalid"); } }
        else campos.br.focus();
        marcar(); desenhar(true); lembrar();
      });
      chips.append(b);
    }
    const grade = elem("div", { estilo: "display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:12px" });
    for (const [k, rotulo] of CHOQUES) {
      const input = elem("input", { id: "tw-estresse-" + k, autocomplete: "off", value: String(estresse.choques[k]).replace(".", ","), "aria-describedby": "tw-estresse-ajuda" });
      input.addEventListener("input", () => {
        // Qualquer traço vale como menos (o iPhone troca o hífen por travessão); "-1.000" lê como mil.
        const v = input.value.trim().replace(/[\u2010-\u2015\u2212\uFE63\uFF0D]/g, "-").replace(/\s/g, "");
        const neg = v.startsWith("-"), n = v === "" || v === "-" ? 0 : num(neg ? v.slice(1) : v.replace(/^\+/, ""));
        const ok = Number.isFinite(n);
        estresse.choques[k] = ok ? (neg ? -n : n) : 0;
        if (ok) input.removeAttribute("aria-invalid"); else input.setAttribute("aria-invalid", "true");
        estresse.sel = "seu"; marcar(); desenhar(true); lembrar();
      });
      campos[k] = input;
      input.setAttribute("enterkeyhint", "done");
      // Teclado numérico do celular nem sempre tem o sinal de menos: um toque troca subida por queda.
      const sinal = elem("button", { type: "button", classe: "btn sm q", texto: "±", "aria-label": "Trocar entre subida e queda em " + rotulo, estilo: "flex:none;min-width:44px" });
      sinal.addEventListener("click", () => {
        const v = input.value.trim().replace(/[\u2010-\u2015\u2212\uFE63\uFF0D]/g, "-");
        input.value = v.startsWith("-") ? v.slice(1) : v === "" || v === "0" ? "-" : "-" + v.replace(/^\+/, "");
        input.dispatchEvent(new Event("input", { bubbles: true })); input.focus();
      });
      grade.append(elem("label", { classe: "field", estilo: "margin:0" }, elem("span", { texto: rotulo + " (%)" }), elem("div", { classe: "row", estilo: "gap:6px" }, input, sinal)));
    }
    caixa.replaceChildren(
      elem("div", { classe: "hd" }, elem("h2", { id: "tw-estresse-t", texto: "E se o mercado cair?" }), elem("span", { classe: "lbl", texto: "cenário hipotético" })),
      elem("p", { classe: "sub small", estilo: "margin-top:2px", texto: "Escolha quanto cada parte sobe ou cai e veja o que acontece com a sua carteira de hoje." }),
      chips, grade,
      elem("p", { id: "tw-estresse-ajuda", classe: "sub small", estilo: "margin-top:6px", texto: "Use número negativo para queda: −30 é uma queda de 30%; no dólar, +20 é o dólar 20% mais caro. A bolsa lá fora e a cripto caem em dólar, e a variação do dólar entra por cima. Campo com texto que não é número conta como zero." }),
      resultado,
      nota("Renda fixa e caixa ficam como estão. Os cenários prontos usam números redondos e não repetem nenhuma crise de verdade. Não é previsão nem recomendação; se um dia acontecer, as razões que você anotou estão na página de cada ativo."));
    marcar(); desenhar(false);
  }

  // ---------- exposição real ao dólar ----------
  // Quanto do patrimônio sobe e desce com o dólar: ações nos EUA, BDRs, cripto (cotada em dólar)
  // e stablecoins. Conta no aparelho, com os valores da Carteira (conta em /dolar.js).
  function quadroDolar() {
    if (!usuario || !ST.real || ST.r !== "carteira" || !window.KoiwardDolar) return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-dolar")) return;
    const caixa = elem("section", { id: "tw-dolar", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-dolar-t", hidden: true });
    main.append(caixa);
    preencherDolar(caixa);
  }

  function preencherDolar(caixa) {
    const T = window.TW.totais();
    const linhas = T.r.filter((x) => !x.ign).map((x) => ({ t: x.t, v: x.v, m: A[x.t]?.m, moeda: A[x.t]?.moedaCot }));
    const rf = window.KoiwardRF?.valor || 0;
    const e = window.KoiwardDolar.exposicao({ linhas, caixa: T.byc?.Caixa || 0, rendaFixa: rf });
    if (!(e.total > 0)) { caixa.hidden = true; return; }
    caixa.hidden = false;
    const pct = (v) => v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? 1 : 0 }) + "%";
    const filhos = [
      elem("div", { classe: "hd" }, elem("h2", { id: "tw-dolar-t", texto: "Quanto anda com o dólar" })),
    ];
    if (!(e.dolar > 0)) {
      filhos.push(elem("p", { classe: "sub", estilo: "margin-top:2px", texto: "Nada do que o Koiward reconhece como dólar está na sua carteira." }));
    } else {
      filhos.push(
        elem("p", { classe: "mid", estilo: "margin:6px 0 2px", texto: pct(e.pct) }),
        elem("p", { classe: "sub small money", texto: "do patrimônio: " + brl(e.dolar) + " de " + brl(e.total) + (rf > 0 ? ", somando a renda fixa (" + brl(rf) + "), que o total do topo não inclui" : "") + "." }),
        elem("div", { classe: "bar", "aria-hidden": "true", estilo: "margin:12px 0 4px;background:var(--s3);overflow:hidden" },
          elem("i", { estilo: "width:" + Math.min(100, e.pct).toFixed(1) + "%;background:var(--c2, var(--sig))" })));
      for (const p of e.partes) {
        const nomes = p.ativos.slice(0, 4).join(", ") + (p.ativos.length > 4 ? " e mais " + (p.ativos.length - 4) : "");
        filhos.push(elem("div", { classe: "lg", estilo: "grid-template-columns:minmax(0,1fr) auto" },
          elem("span", {}, p.nome, elem("span", { classe: "sub small", estilo: "display:block", texto: nomes })),
          elem("span", { estilo: "text-align:right" }, elem("b", { classe: "money", estilo: "font-variant-numeric:tabular-nums", texto: brl(p.valor) }),
            elem("span", { classe: "sub small", estilo: "display:block", texto: pct((p.valor / e.total) * 100) }))));
      }
      filhos.push(elem("p", { classe: "money", estilo: "margin-top:12px", texto: "Se o dólar subir 10% e o resto ficar igual, o patrimônio sobe cerca de " + brl(e.dezPorCento) + ". Se cair 10%, cai o mesmo." }));
    }
    filhos.push(nota("Os ETFs da B3 de índices de fora mais conhecidos (como IVVB11 e HASH11) entram; outros ETFs desse tipo e fundos cambiais também andam com o dólar e ficam de fora, porque o Koiward ainda não sabe quais são. Mostra quanto da carteira depende do câmbio; não é recomendação."));
    caixa.replaceChildren(...filhos);
  }

  // ---------- onde está o dinheiro: por país e por setor ----------
  // Setor das ações da B3 pelo cadastro da CVM (app/fundamentos.json); o resto diz que não tem setor.
  function quadroSetor() {
    if (!usuario || !ST.real || ST.r !== "carteira") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-setor")) return;
    const caixa = elem("section", { id: "tw-setor", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-setor-t", hidden: true });
    main.append(caixa);
    preencherSetor(caixa);
  }
  let abaSetor = "setor";
  function preencherSetor(caixa) {
    const K = window.KoiwardFund;
    if (!K) return;
    const T = window.TW.totais();
    const linhas = T.r.filter((x) => !x.ign).map((x) => ({ t: x.t, v: x.v, m: A[x.t]?.m }));
    if (linhas.some((x) => x.m === "B3")) lerBaseFund("fund");
    const temEua = linhas.some((x) => x.m === "EUA");
    if (temEua) lerBaseFund("eua");
    const baseOk = fundBase && fundBase.e ? fundBase : null;
    const euaOk = euaBase && euaBase.l ? euaBase : null;
    const r = K.alocacao({ linhas, caixa: T.byc?.Caixa || 0, rendaFixa: window.KoiwardRF?.valor || 0, bens: carteiraAtual === "todas" ? window.KoiwardBens?.valor || 0 : 0 }, baseOk, !baseOk, euaOk);
    if (!(r.total > 0)) { caixa.hidden = true; return; }
    caixa.hidden = false;
    const focoDentro = caixa.contains(document.activeElement);
    const focoAba = focoDentro && (document.activeElement.dataset?.aba || "setor"); // botão que sumiu: volta para a aba
    const pct = (v) => (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: v < 0.1 ? 1 : 0 }) + "%";
    const grupos = abaSetor === "pais" ? r.pais : r.setor;
    const abas = elem("div", { classe: "seg", role: "group", "aria-label": "Ver por", estilo: "margin-top:8px" },
      [["setor", "Setor"], ["pais", "País"]].map(([id, rot]) => elem("button", { type: "button", "data-aba": id, "aria-pressed": String(id === abaSetor), texto: rot,
        onclick: () => { if (abaSetor === id) return; abaSetor = id; preencherSetor(caixa); } })));
    const lista = elem("div", { estilo: "margin-top:10px" }, grupos.slice(0, 12).map((g) => {
      const p = g.valor / r.total;
      const nomes = g.ativos.slice(0, 4).join(", ") + (g.ativos.length > 4 ? " e mais " + (g.ativos.length - 4) : "");
      return elem("div", { estilo: "padding:8px 0;border-bottom:1px solid var(--line)" },
        elem("div", { classe: "lg", estilo: "grid-template-columns:minmax(0,1fr) auto;padding:0" },
          elem("span", {}, g.nome, nomes ? elem("span", { classe: "sub small", estilo: "display:block", texto: nomes }) : null),
          elem("span", { estilo: "text-align:right" }, elem("b", { estilo: "font-variant-numeric:tabular-nums", texto: pct(p) }),
            elem("span", { classe: "sub small money", estilo: "display:block", texto: brl(g.valor) }))),
        elem("div", { classe: "bar", "aria-hidden": "true", estilo: "margin-top:6px;height:4px;background:var(--s3);overflow:hidden" },
          elem("i", { estilo: "width:" + Math.max(1, p * 100).toFixed(1) + "%;background:light-dark(#257de0,#338ced)" })));
    }));
    const resto = grupos.length > 12 ? elem("p", { classe: "sub small", estilo: "margin-top:6px", texto: "E mais " + (grupos.length - 12) + " grupos pequenos." }) : null;
    const faltaB3 = linhas.some((x) => x.m === "B3") && !baseOk, faltaEua = temEua && !euaOk;
    const erroB3 = faltaB3 && fundBase && fundBase.erro, erroEua = faltaEua && euaBase && euaBase.erro;
    const de = (b3, eua) => [b3 ? "da CVM" : null, eua ? "da SEC" : null].filter(Boolean).join(" e ");
    const comErro = de(erroB3, erroEua), aCaminho = de(faltaB3 && !erroB3, faltaEua && !erroEua);
    const carregando = abaSetor !== "setor" || (!comErro && !aCaminho) ? null
      : elem("div", {},
        comErro ? elem("p", { classe: "sub small" }, "Não consegui abrir os setores " + comErro + " agora. ", botao("Tentar de novo", () => { if (erroB3) fundBase = null; if (erroEua) euaBase = null; preencherSetor(caixa); caixa.querySelector('[data-aba="setor"]')?.focus(); }, "btn sm q")) : null,
        aCaminho ? elem("p", { classe: "sub small", role: "status", texto: "Carregando os setores " + aCaminho + "…" }) : null);
    caixa.replaceChildren(...[elem("div", { classe: "hd" }, elem("h2", { id: "tw-setor-t", texto: "Onde está o seu dinheiro" })), abas, carregando, lista, resto,
      nota((abaSetor === "setor" ? "Setor das ações da B3 como a empresa informa à CVM e das ações dos EUA pelo código que a SEC dá a cada empresa. ETFs e fundos não têm setor aqui. " : "País de onde vem o que está por baixo do ativo: BDR e ETF da B3 de índice de fora contam como exterior. ") + (window.KoiwardRF == null ? "A renda fixa ainda não carregou e não entrou. " : "Inclui caixa e renda fixa. ") + (carteiraAtual === "todas" && window.KoiwardBens?.valor ? "Inclui os bens fora da bolsa (sem descontar dívidas). " : "") + "Mostra a divisão; não é recomendação.")].filter(Boolean));
    if (focoAba) caixa.querySelector('[data-aba="' + focoAba + '"]')?.focus();
  }

  // ---------- raio-x de taxas ----------
  // O que a pessoa paga de taxa por ano e quanto isso vira em 10 anos (conta no motor).
  let taxas = null;
  function quadroTaxas() {
    if (!usuario || !ST.real || ST.r !== "carteira" || carteiraAtual !== "todas") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-taxas")) return;
    const caixa = elem("section", { id: "tw-taxas", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-taxas-t" });
    main.append(caixa);
    if (taxas === null) buscarTaxas();
    preencherTaxas(caixa);
  }
  let taxasRefeito = false, taxasPedido = 0, taxasFoco = null;
  // Valor de hoje, em reais, de cada ativo que tem taxa anual declarada: o motor não guarda preço.
  const valoresDasTaxas = (anuais) => {
    const com = new Set((anuais || []).map((c) => c.ativo));
    return window.TW.totais().r.filter((x) => com.has(x.t) && !x.ign && x.v > 0 && A[x.t]?.real).map((x) => x.t + ":" + (Math.round(x.v * 100) / 100).toFixed(2)).join(",");
  };
  function buscarTaxas() {
    const pedido = ++taxasPedido; // só a resposta do pedido mais novo é desenhada
    taxas = "carregando";
    const desenhar = () => { const atual = document.getElementById("tw-taxas"); if (atual) preencherTaxas(atual); };
    const pedir = (valores) => api("GET", "/api/taxas" + (valores ? "?valores=" + encodeURIComponent(valores) : ""));
    pedir("").then(async (j) => {
      // Só pede de novo, com os valores, se houver ativo com taxa anual e valor na tela.
      const valores = valoresDasTaxas(j.anuais);
      return valores ? pedir(valores) : j;
    }).then((j) => { if (pedido === taxasPedido) { taxas = j; desenhar(); } })
      .catch((e) => { if (pedido === taxasPedido) { taxas = { erro: e.message }; desenhar(); } });
    desenhar();
  }

  function preencherTaxas(caixa) {
    // A cotação de um ativo com taxa anual chegou depois da busca: busca de novo, uma vez.
    if (taxas && taxas.anuais && !taxasRefeito && taxas.anuais.some((c) => c.valor == null && A[c.ativo]?.real)) { taxasRefeito = true; buscarTaxas(); }
    const t = taxas;
    if (t === "carregando" || t === null) { carregando(caixa, "Raio-X de taxas"); caixa.querySelector("h2").id = "tw-taxas-t"; return; }
    const titulo = elem("div", { classe: "hd" }, elem("h2", { id: "tw-taxas-t", texto: "Raio-X de taxas", tabindex: "-1" }));
    if (t.erro) {
      caixa.replaceChildren(titulo, elem("div", { classe: "banner off", role: "alert", estilo: "align-items:center;justify-content:space-between;flex-wrap:wrap" },
        elem("span", { texto: "Não consegui montar o raio-x: " + t.erro }), botao("Tentar de novo", () => { taxas = null; render(); })));
      return;
    }
    // Porcentagem pequena não vira "0%": taxa de ETF tem três casas (0,035%).
    const pctTxt = (v, casas = 2) => (v > 0 && v < 0.01 ? "menos de 0,01%" : v.toLocaleString("pt-BR", { maximumFractionDigits: casas }) + "%");
    const c2 = (v) => Math.round(v * 100) / 100;
    const u = t.pagas.ultimos12;
    const anuaisComValor = t.anuais.filter((c) => c.valor > 0);
    const semCotacao = t.anuais.filter((c) => c.valor == null);
    // Cada linha arredondada a centavos; o total é a soma do que está na tela.
    const linhas = [];
    if (u.taxas > 0) linhas.push(["Taxas das operações", c2(u.taxas), "nos últimos 12 meses: " + u.operacoes + (u.operacoes === 1 ? " operação, " : " operações, ") + pctTxt(u.pct) + " do valor negociado"]);
    if (t.tesouro.anual > 0) linhas.push(["Custódia do Tesouro Direto", c2(t.tesouro.anual), "0,20% ao ano sobre " + brl(t.tesouro.base) + (t.tesouro.selicIsento > 0 ? "; " + brl(t.tesouro.selicIsento) + " do Tesouro Selic são isentos" : "")]);
    for (const c of anuaisComValor) linhas.push([c.ativo, c2((c.valor * c.pct) / 100), pctTxt(c.pct, 3) + " ao ano sobre " + brl(c.valor) + ", como você informou"]);
    const totalAno = c2(linhas.reduce((s2, l) => s2 + l[1], 0));
    const filhos = [titulo];
    const semTaxaLancada = t.pagas.operacoes > 0 && t.pagas.operacoesComTaxa === 0;
    if (!(totalAno > 0)) {
      filhos.push(elem("p", { classe: "sub", estilo: "margin-top:2px", texto: semTaxaLancada
        ? "Nenhum dos seus lançamentos tem taxa. Se a sua corretora cobra corretagem ou emolumentos, lance a taxa junto da operação (em Corrigir, nos lançamentos)."
        : t.pagas.operacoes ? "Nenhuma taxa nos seus lançamentos dos últimos 12 meses."
        : "Quando você lançar operações com taxa, ou disser a taxa anual de um ETF ou fundo, o custo aparece aqui." }));
      if (semCotacao.length) filhos.push(elem("p", { classe: "sub small", texto: "A taxa anual de " + semCotacao.map((c) => c.ativo).join(", ") + " entra quando houver posição com cotação." }));
    } else {
      filhos.push(
        elem("p", { classe: "sub small", texto: "Você paga por ano, hoje" }),
        elem("p", { classe: "mid money", estilo: "margin:2px 0 10px", texto: brl(totalAno) }));
      if (semCotacao.length) filhos.push(elem("p", { classe: "sub small", estilo: "margin:-6px 0 10px", texto: "Sem contar " + semCotacao.map((c) => c.ativo).join(", ") + ", que ainda não tem cotação." }));
      for (const [nome, valor, sub] of linhas) filhos.push(elem("div", { classe: "lg", estilo: "grid-template-columns:minmax(0,1fr) auto" },
        elem("span", {}, nome, elem("span", { classe: "sub small money", estilo: "display:block", texto: sub })),
        elem("b", { classe: "money", estilo: "font-variant-numeric:tabular-nums", texto: brl(valor) })));
      const p = t.projecao;
      if (p.total > 0) {
        filhos.push(elem("p", { classe: "money", estilo: "margin-top:12px", texto: "Em 10 anos, pagando o mesmo e com o dinheiro rendendo " +
          (t.cdiAnual != null ? pctTxt(t.cdiAnual * 100, 1) + " ao ano (o CDI dos últimos 12 meses)" : "nada (sem o CDI agora)") +
          ", essas taxas custam cerca de " + brl(p.total) + ": o que pagaria mais o que esse dinheiro teria rendido." }),
          elem("p", { classe: "sub small", texto: "Os 12 meses que passaram podem ter mais operações que os próximos: montar a carteira costuma custar mais que mantê-la." }));
      }
      if (semTaxaLancada) filhos.push(nota("Nenhum dos seus lançamentos tem taxa. Se a corretora cobra, lance a taxa junto da operação para o raio-x ficar certo."));
    }
    // Taxa anual de ETF ou fundo, dita pela pessoa (está na lâmina do produto).
    const posicoes = window.TW.totais().r.filter((x) => !x.ign && x.v > 0).map((x) => x.t).sort();
    if (posicoes.length || t.anuais.length) {
      filhos.push(elem("h3", { estilo: "margin-top:18px", texto: "Taxa anual de ETF ou fundo" }),
        elem("p", { classe: "sub small", texto: "Só a taxa anual de administração (no exterior, expense ratio), que está na lâmina ou no site do produto. Não inclua taxa de performance nem imposto (come-cotas). O Koiward não tem essa informação." }));
    }
    if (posicoes.length) {
      const sel = elem("select", { id: "tw-taxas-ativo", "aria-label": "Ativo" }, posicoes.map((a) => elem("option", { value: a, texto: a })));
      const pct = elem("input", { id: "tw-taxas-pct", inputmode: "decimal", autocomplete: "off", placeholder: "0,23", "aria-label": "Taxa anual, em % ao ano" });
      const guardar = botao("Guardar", async () => {
        const v = num(pct.value);
        if (!(v >= 0 && v <= 5)) { toast("A taxa anual vai de 0% a 5% ao ano."); pct.focus(); return; }
        try { await api("POST", "/api/taxas/anual", { ativo: sel.value, pct: v }); taxasFoco = "#tw-taxas-pct"; taxas = null; render(); toast(v ? "Taxa anual guardada." : "Taxa anual tirada."); }
        catch (e) { toast("O motor não aceitou: " + e.message); }
      }, "btn sm");
      filhos.push(elem("div", { estilo: "display:grid;grid-template-columns:minmax(0,1fr) 110px auto;gap:8px;align-items:end;margin-top:8px" },
        elem("label", { classe: "field", estilo: "margin:0" }, elem("span", { texto: "Ativo" }), sel),
        elem("label", { classe: "field", estilo: "margin:0" }, elem("span", { texto: "% ao ano" }), pct),
        guardar));
    }
    for (const c of t.anuais) filhos.push(elem("div", { classe: "row between", estilo: "margin-top:8px" },
      elem("span", { classe: "small", texto: c.ativo + ": " + pctTxt(c.pct, 3) + " ao ano" + (c.valor == null ? " (sem posição com cotação agora)" : "") }),
      botao("Tirar", async () => { try { await api("POST", "/api/taxas/anual", { ativo: c.ativo, pct: 0 }); taxasFoco = "#tw-taxas-pct"; taxas = null; render(); } catch (e) { toast("O motor não aceitou: " + e.message); } }, "btn sm q", "Tirar a taxa anual de " + c.ativo)));
    if (t.pagas.porAno.length > 1 || (t.pagas.porAno.length === 1 && t.pagas.porAno[0].taxas > 0)) {
      const det = elem("details", { estilo: "margin-top:14px" }, elem("summary", { classe: "sub small", texto: "Taxas das operações, ano a ano" }));
      for (const a of t.pagas.porAno) det.append(elem("div", { classe: "row between small", estilo: "margin-top:6px" },
        elem("span", { texto: a.ano + ": " + a.operacoes + (a.operacoes === 1 ? " operação" : " operações") }),
        elem("span", { classe: "money", texto: brl(a.taxas) + " (" + pctTxt(a.pct) + ")" })));
      filhos.push(det);
    }
    for (const a of t.avisos || []) filhos.push(nota(a));
    filhos.push(nota("Taxas das operações como você lançou; custódia do Tesouro pela tarifa da B3 (Tesouro Renda+ e Educa+ têm regra própria e ficam fora). Mostra o custo; não é recomendação de trocar de corretora nem de produto."));
    caixa.replaceChildren(...filhos);
    if (taxasFoco) { const f = taxasFoco; taxasFoco = null; focar(caixa, f); }
  }

  // ---------- razões e freio anti-pânico ----------
  // O "Por quê?" de cada lançamento (e o que a pessoa anotar na página do ativo) volta para ela:
  // na venda abaixo do preço médio, na revisão de 90 dias e na página do ativo. Nunca diz o que fazer.
  let notas = null; // todas as razões da pessoa, "carregando" ou { erro }
  let notasPedido = 0, notasPromessa = null;
  const LIMITE_QUEDA = -10; // % abaixo do preço médio que liga o freio da venda
  function resetNotas() { notasPedido++; notas = null; notasPromessa = null; }
  /** Uma busca só para todos os quadros; quando volta, redesenha os que estão na tela. */
  function buscarNotas() {
    if (notasPromessa) return notasPromessa;
    const pedido = ++notasPedido;
    notas = "carregando";
    notasPromessa = api("GET", "/api/notas").then((j) => { if (pedido === notasPedido) notas = j.notas || []; })
      .catch((e) => { if (pedido === notasPedido) notas = { erro: e.message }; })
      .then(() => { if (pedido === notasPedido) { notasPromessa = null; notasProntas(); } });
    return notasPromessa;
  }
  function notasProntas() {
    const r = document.getElementById("tw-razoes");
    if (r) preencherRazoes(r, r.dataset.ativo);
    if (document.getElementById("prev-freio") && window.TW) window.TW.prevLanc();
    if (ST.r === "carteira" && (document.getElementById("tw-rever") || razoesVencidas().length)) render();
  }
  const dasRazoes = () => (Array.isArray(notas) ? notas : []);
  // Razões da pessoa sobre ter o ativo: escritas no app (não por um app conectado) e que não são de venda.
  const razoesDe = (ativo) => dasRazoes().filter((n) => n.ativo === ativo && n.origem === "app" && n.tipo !== "venda");
  const hojeBrApp = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); // a mesma data do motor (Brasília)
  function razoesVencidas() {
    if (!ST.bias.tese) return [];
    const limite = new Date(Date.parse(hojeBrApp() + "T12:00:00Z") - 90 * 86400000).toISOString().slice(0, 10);
    return dasRazoes().filter((n) => n.origem === "app" && n.tipo !== "venda" && n.estado !== "mudou"
      && POS[n.ativo] && POS[n.ativo][0] > 0 && (n.revista || n.anotadaEm || "9999") <= limite);
  }
  const quando = (n) => {
    const op = n.data && n.tipo ? (n.tipo === "venda" ? "na venda de " : "na compra de ") + dataBr(n.data) : null;
    return "Anotada em " + dataBr(n.anotadaEm) + (op && n.data !== n.anotadaEm ? ", " + op : "")
      + (n.revista && n.estado !== "mudou" ? "; confirmada em " + dataBr(n.revista) : "")
      + (n.origem === "app conectado" ? ", por um app conectado" : "");
  };
  const citacao = (n) => elem("blockquote", { estilo: "margin:6px 0 0;padding:0 0 0 10px;border-left:2px solid var(--line)" },
    elem("p", { texto: "“" + n.texto + "”" }),
    elem("p", { classe: "sub small", texto: quando(n) }));
  const moedaCotDe = (t) => A[t]?.moedaCot || (A[t]?.m === "B3" ? "BRL" : "USD");
  // Converte o pedido de alerta nos preços que o motor vigia: "subir ou cair X%" vira dois
  // alertas contados do preço de agora; "X% abaixo do preço médio" vira um alerta abaixo.
  // Devolve { erro } com o texto para a pessoa, ou { pedidos: [[lado, limite], ...] }.
  // A prévia da folha usa esta mesma conta, para mostrar exatamente o número que vai disparar.
  function pedidosDoAlerta({ lado, valor, ativo, preco, pos, moedaLanc, moedaAlerta }) {
    // Acima de 1, centavos; abaixo de 1, 4 algarismos significativos (cripto de frações de centavo).
    const arred = (v) => (v >= 1 ? Math.round(v * 100) / 100 : Number(v.toPrecision(4)));
    if (lado === "abaixo" || lado === "acima") {
      if (!(valor > 0)) return { erro: "Diga o preço do aviso, maior que zero." };
      // Preço digitado: centavos acima de 1; abaixo de 1, até 6 algarismos, como a pessoa escreveu.
      return { pedidos: [[lado, valor >= 1 ? Math.round(valor * 100) / 100 : Number(valor.toPrecision(6))]] };
    }
    if (lado !== "var" && lado !== "pm") return { erro: "Por enquanto, o motor avisa acima ou abaixo de um preço, por variação desde agora ou abaixo do preço médio." };
    if (ativo === "USDBRL") return { erro: "Para o dólar, escolha ficar abaixo ou acima de um valor." };
    if (!(valor > 0 && valor < 100)) return { erro: lado === "var" ? "Diga a variação em %, entre 0 e 100." : "Diga a distância em %, entre 0 e 100." };
    if (lado === "var") {
      if (!(preco > 0)) return { erro: "Não consegui a cotação de agora de " + ativo + ", então não dá para contar a variação. Use um alerta de preço ou tente de novo daqui a pouco." };
      const acima = arred(preco * (1 + valor / 100)), abaixo = arred(preco * (1 - valor / 100));
      // Variação tão pequena que, arredondada, cai no preço de agora: os dois avisos disparariam na hora.
      if (!(abaixo > 0) || acima <= preco || abaixo >= preco) return { erro: "Variação pequena demais para este preço. Use pelo menos " + minimaVar(preco) + "%." };
      return { pedidos: [["acima", acima], ["abaixo", abaixo]] };
    }
    if (!(pos && pos[0] > 0 && pos[1] > 0)) return { erro: "Você não tem " + ativo + " na carteira, então não há preço médio." };
    // O motor compara o limite com a cotação: o preço médio precisa estar na mesma moeda.
    if (!moedaAlerta) return { erro: "Não consegui a cotação de agora de " + ativo + " para conferir a moeda. Use um alerta de preço ou tente de novo daqui a pouco." };
    if (moedaLanc !== moedaAlerta) return { erro: "Seus lançamentos de " + ativo + " estão em " + nomeMoeda(moedaLanc) + " e a cotação vem em " + nomeMoeda(moedaAlerta) + ". Use um alerta de preço." };
    const limite = arred(pos[1] * (1 - valor / 100));
    if (!(limite > 0)) return { erro: "Diga a distância em %, entre 0 e 100." };
    // Já está abaixo: o aviso dispararia na hora.
    if (preco > 0 && preco <= limite) return { erro: ativo + " já está mais de " + valor.toLocaleString("pt-BR") + "% abaixo do seu preço médio. Escolha uma distância maior ou um alerta de preço." };
    return { pedidos: [["abaixo", limite]] };
  }
  function minimaVar(preco) {
    const passo = preco >= 1 ? 0.01 : Math.pow(10, Math.floor(Math.log10(preco)) - 3);
    return Math.max(0.01, Math.ceil((passo / preco) * 100 * 100) / 100).toLocaleString("pt-BR");
  }
  function nomeMoeda(m) { return m === "BRL" ? "reais" : m === "USD" ? "dólares" : m || "outra moeda"; }
  // Preço do alerta escrito como a folha e o aviso mostram.
  function precoAlerta(v) { return v >= 1 ? v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v.toLocaleString("pt-BR", { maximumSignificantDigits: 6 }); }
  // fim de pedidosDoAlerta

  const moedaPosDeAtivo = (t) => A[t]?.moedaPos || (A[t]?.m === "B3" ? "BRL" : "USD");
  // A conta do alerta com os dados da tela; a prévia da folha (index.html) usa a mesma.
  function contaDoAlerta(ativo, lado, valor) {
    const a = A[ativo];
    // Cripto é vigiada como -USD, sempre em dólar; o resto, na moeda da cotação de agora (sem cotação, não dá para conferir).
    const moedaAlerta = a && a.m === "Cripto" ? "USD" : a && a.real ? moedaCotDe(ativo) : null;
    return pedidosDoAlerta({ lado, valor, ativo, preco: a && a.real ? a.p : 0, pos: POS[ativo], moedaLanc: moedaPos[ativo] || moedaPosDeAtivo(ativo), moedaAlerta });
  }
  const pedindoCotacao = new Set();
  window.KoiwardAlerta = {
    conta: contaDoAlerta,
    preco: precoAlerta,
    // A prévia pede a cotação uma vez quando o código, já conhecido do app, ainda não tem preço na tela.
    // Código só digitado não é buscado a cada tecla: a busca fica para a hora de criar.
    semCotacao(t) {
      if (!ST.real || !t || !A[t] || A[t].real || pedindoCotacao.has(t)) return false;
      pedindoCotacao.add(t);
      cotar([t]).finally(() => { window.TW.alPrev(); setTimeout(() => pedindoCotacao.delete(t), 60000); });
      return true;
    },
  };
  // Preço contra o preço médio, só quando estão na mesma moeda.
  const abaixoDoMedio = (t, preco) => {
    const pos = POS[t];
    if (!pos || !(pos[0] > 0) || !(pos[1] > 0) || !(preco > 0) || moedaCotDe(t) !== moedaPosDeAtivo(t)) return null;
    return (preco / pos[1] - 1) * 100;
  };
  const pctBr = (v) => Math.abs(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 }) + "%";

  let previaPedido = 0, previaTimer = null;
  /** Prévia da venda na folha de lançar, no modo real: freios com os dados da pessoa e o imposto do simulador. */
  function previaVenda({ t, q, p, res }) {
    const caixaFreio = document.getElementById("prev-freio"), caixaIr = document.getElementById("prev-ir");
    if (!caixaFreio || !caixaIr) return;
    if (notas === null) buscarNotas();
    const prontas = Array.isArray(notas); // carregando ou erro: nenhum freio fala de razão
    const freios = [];
    const freio = (chave, titulo, ...corpo) => elem("div", { classe: "freio" },
      elem("div", {}, elem("b", { texto: titulo }), ...corpo),
      elem("div", { classe: "row wrap", estilo: "gap:6px;margin-top:8px" },
        elem("button", { type: "button", classe: "btn sm q", "data-biasoff": chave, texto: "Não mostrar mais" })));
    const queda = abaixoDoMedio(t, p);
    if (ST.bias.pausa && prontas && queda != null && queda <= LIMITE_QUEDA) {
      const todas = razoesDe(t), valendo = todas.filter((n) => n.estado !== "mudou");
      const abaixo = "Esta venda sai " + pctBr(queda) + " abaixo do seu preço médio.";
      if (valendo.length) freios.push(freio("pausa", "Por que você comprou " + t,
        ...valendo.slice(0, 2).map(citacao),
        elem("p", { classe: "sub small", estilo: "margin-top:6px", texto: abaixo + " A razão mudou, ou só o preço?" })));
      else if (todas.length) freios.push(freio("pausa", "Venda " + pctBr(queda) + " abaixo do seu preço médio",
        elem("p", { classe: "sub small", estilo: "margin-top:2px", texto: "Você marcou que a razão de ter " + t + " mudou" + (todas[0].revista ? " em " + dataBr(todas[0].revista) : "") + "." })));
      else freios.push(freio("pausa", "Venda " + pctBr(queda) + " abaixo do seu preço médio",
        elem("p", { classe: "sub small", estilo: "margin-top:2px", texto: "Você não anotou por que comprou " + t + ". Se for vender, escreva o motivo no campo “Por quê?” abaixo: ele fica guardado na página de " + t + "." })));
    }
    if (ST.bias.disp && res > 0) {
      const perdendo = Object.keys(POS).filter((x) => x !== t && A[x]?.real).map((x) => ({ t: x, rp: abaixoDoMedio(x, A[x].p) }))
        .filter((x) => x.rp != null && x.rp <= LIMITE_QUEDA).sort((a, b) => a.rp - b.rp);
      if (perdendo.length) {
        const r = razoesDe(perdendo[0].t).filter((n) => n.estado !== "mudou");
        freios.push(freio("disp", "Para comparar: " + perdendo.slice(0, 3).map((x) => x.t + " −" + pctBr(x.rp)).join(", "),
          elem("p", { classe: "sub small", estilo: "margin-top:2px", texto: "Você vende " + t + " no lucro e mantém " + (perdendo.length === 1 ? "esta" : "estas") + " abaixo do preço médio." + (r.length ? " O que você anotou de " + perdendo[0].t + ":" : "") }),
          r.length ? citacao(r[0]) : null));
      }
    }
    caixaFreio.replaceChildren(...freios);
    // Imposto: a mesma conta do simulador da página do ativo, com espera curta entre teclas.
    clearTimeout(previaTimer);
    const pedido = ++previaPedido;
    const dataVenda = document.getElementById("fdt")?.value;
    if (!(q > 0) || !(p > 0)) { caixaIr.replaceChildren(); return; }
    if (dataVenda && dataVenda !== hojeBrApp()) { caixaIr.replaceChildren(nota("Venda com outra data: o imposto daquele mês é refeito quando você lançar, no quadro do imposto da Carteira.")); return; }
    if (!caixaIr.querySelector("[data-sim]")) caixaIr.replaceChildren(elem("p", { classe: "sub small", role: "status", estilo: "margin-top:10px", texto: "Calculando o imposto desta venda…" }));
    const taxaTxt = document.getElementById("ftaxa")?.value || "";
    const taxas = taxaTxt.trim() ? num(taxaTxt) : 0;
    previaTimer = setTimeout(() => {
      api("POST", "/api/simular-venda", { ativo: t, quantidade: q, preco: p, taxas: taxas >= 0 ? taxas : 0 }).then((r) => {
        const atual = document.getElementById("prev-ir");
        if (pedido !== previaPedido || !atual) return;
        const dentro = elem("div", { estilo: "margin-top:10px", "data-sim": "1" });
        preencherSimulacao(dentro, r);
        atual.replaceChildren(dentro);
      }).catch((e) => {
        const atual = document.getElementById("prev-ir");
        if (pedido === previaPedido && atual) atual.replaceChildren(nota("Não consegui calcular o imposto desta venda: " + e.message));
      });
    }, 400);
  }
  if (window.TW) window.TW.previaVenda = previaVenda; // a vitrine carrega este trecho sem o protótipo

  // Página do ativo: as razões dele, para rever, anotar ou apagar.
  function quadroRazoes() {
    if (!usuario || !ST.real || !String(ST.r || "").startsWith("ativo-")) return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-razoes")) return;
    const ativo = ST.r.slice(6).toUpperCase();
    const caixa = elem("section", { id: "tw-razoes", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-razoes-t", "data-ativo": ativo });
    main.append(caixa);
    if (notas === null) buscarNotas();
    preencherRazoes(caixa, ativo);
  }
  let razoesFoco = null;
  /** Grava, relê as razões e redesenha; o botão fica desligado enquanto o motor responde. */
  async function mudarNota(botaoUsado, fazer, foco) {
    if (botaoUsado) botaoUsado.disabled = true;
    try { await fazer(); razoesFoco = foco; resetNotas(); await buscarNotas(); }
    catch (e) { toast("O motor não aceitou: " + e.message); if (botaoUsado && botaoUsado.isConnected) botaoUsado.disabled = false; }
  }
  const qual = (n) => ", anotada em " + dataBr(n.anotadaEm);
  const botoesRevisao = (n, foco) => {
    const sim = botao("Continua valendo", () => mudarNota(sim, () => api("PATCH", "/api/notas/" + n.id, { estado: "ativa" }), foco), "btn sm", "A razão de " + n.ativo + qual(n) + ", continua valendo");
    const mudou = botao("Mudou", () => mudarNota(mudou, () => api("PATCH", "/api/notas/" + n.id, { estado: "mudou" }), foco), "btn sm q", "A razão de " + n.ativo + qual(n) + ", mudou");
    return [sim, mudou];
  };
  function preencherRazoes(caixa, ativo) {
    const nomeTitulo = "Por que você tem " + ativo;
    if (notas === "carregando" || notas === null) { carregando(caixa, nomeTitulo); caixa.querySelector("h2").id = "tw-razoes-t"; return; }
    const titulo = elem("div", { classe: "hd" }, elem("h2", { id: "tw-razoes-t", texto: nomeTitulo, tabindex: "-1" }));
    if (notas.erro) {
      caixa.replaceChildren(titulo, elem("div", { classe: "banner off", role: "alert", estilo: "align-items:center;justify-content:space-between;flex-wrap:wrap" },
        elem("span", { texto: "Não consegui ler as suas razões: " + notas.erro }), botao("Tentar de novo", () => { resetNotas(); buscarNotas(); preencherRazoes(caixa, ativo); })));
      return;
    }
    const lista = dasRazoes().filter((n) => n.ativo === ativo), filhos = [titulo];
    if (!lista.length) filhos.push(elem("p", { classe: "sub", estilo: "margin-top:2px", texto: "Você ainda não anotou por que tem " + ativo + ". Uma frase basta; ela volta para você numa venda abaixo do preço médio" + (ST.bias.tese ? " e daqui a 90 dias." : ".") }));
    for (const n of lista.slice(0, 10)) {
      const mudou = n.estado === "mudou", revisavel = !mudou && n.origem === "app" && n.tipo !== "venda";
      const apagar = botao("Apagar", async () => {
        const ok = !(window.KW && window.KW.confirmar) || await window.KW.confirmar({ titulo: "Apagar esta razão?", texto: "“" + n.texto + "”", botao: "Apagar", perigo: true });
        if (ok) mudarNota(apagar, () => api("DELETE", "/api/notas/" + n.id), "#tw-razoes-i");
      }, "btn sm q", "Apagar a razão de " + ativo + qual(n));
      filhos.push(elem("div", { estilo: "padding:10px 0;border-bottom:1px solid var(--line)" + (mudou ? ";opacity:.7" : "") },
        citacao(n),
        mudou ? elem("p", { classe: "sub small", texto: "Você marcou que mudou" + (n.revista ? " em " + dataBr(n.revista) : "") + "." }) : null,
        elem("div", { classe: "row wrap", estilo: "gap:6px;margin-top:8px" }, ...(revisavel ? botoesRevisao(n, "#tw-razoes-t") : []), apagar)));
    }
    if (lista.length > 10) filhos.push(nota("As " + (lista.length - 10) + " razões mais antigas estão na planilha exportada."));
    const campoTexto = elem("input", { id: "tw-razoes-i", maxlength: "280", autocomplete: "off", placeholder: "Ex.: empresa sem dívida que cresce todo ano" });
    const anotar = botao("Anotar", () => {
      const texto = campoTexto.value.trim();
      if (!texto) { toast("Escreva a razão em uma frase."); campoTexto.focus(); return; }
      mudarNota(anotar, () => api("POST", "/api/notas", { ativo, texto }), "#tw-razoes-i");
    }, "btn sm");
    campoTexto.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); if (!anotar.disabled) anotar.click(); } });
    filhos.push(elem("div", { estilo: "display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:end;margin-top:12px" },
      elem("label", { classe: "field", estilo: "margin:0" }, elem("span", { texto: "Anotar uma razão (até 280 letras)" }), campoTexto), anotar));
    filhos.push(nota("Só você vê o que anotar aqui. O Koiward não sugere comprar nem vender."));
    caixa.replaceChildren(...filhos);
    if (razoesFoco) { const f = razoesFoco; razoesFoco = null; focar(caixa, f); }
  }

  // Carteira: as razões com mais de 90 dias sem revisão, dos ativos que a pessoa ainda tem.
  function quadroRever() {
    if (!usuario || !ST.real || ST.r !== "carteira" || carteiraAtual !== "todas" || !ST.bias.tese) return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-rever")) return;
    if (notas === null) { buscarNotas(); return; } // quando voltar, notasProntas redesenha se houver o que rever
    const devidas = razoesVencidas();
    if (!devidas.length) { if (razoesFoco === "#tw-rever-t") razoesFoco = null; return; }
    const caixa = elem("section", { id: "tw-rever", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-rever-t" },
      elem("div", { classe: "hd" }, elem("h2", { id: "tw-rever-t", texto: "Razões para rever", tabindex: "-1" }), elem("span", { classe: "lbl", texto: devidas.length + (devidas.length === 1 ? " razão" : " razões") })),
      elem("p", { classe: "sub small", estilo: "margin-top:2px", texto: "Você anotou " + (devidas.length === 1 ? "esta razão" : "estas razões") + " há mais de 90 dias. Continua" + (devidas.length === 1 ? "" : "m") + " valendo?" }));
    for (const n of devidas.slice(0, 3)) caixa.append(elem("div", { estilo: "padding:10px 0;border-bottom:1px solid var(--line)" },
      elem("b", { texto: n.ativo }), citacao(n),
      elem("div", { classe: "row wrap", estilo: "gap:6px;margin-top:8px" }, ...botoesRevisao(n, "#tw-rever-t"))));
    if (devidas.length > 3) caixa.append(nota("As outras " + (devidas.length - 3) + " aparecem aqui conforme você revê estas."));
    main.append(caixa);
    if (razoesFoco === "#tw-rever-t") { razoesFoco = null; focar(caixa, "h2"); }
  }

  // ---------- calendário único ----------
  // DARF, vencimentos da renda fixa, datas-com e pagamentos de proventos e o prazo da declaração,
  // nos próximos 120 dias, num lugar só. O .ics leva as datas para o calendário do celular.
  let calendario = null, calendarioTodos = false;
  const ROTULO_CAL = { darf: "Imposto", "renda-fixa": "Renda fixa", "data-com": "Data-com", provento: "Provento", declaracao: "Declaração", resultado: "Resultado" };
  /** Códigos da B3 que a pessoa tem agora (para os prazos de resultado das empresas). */
  const codigosB3 = () => { try { return window.TW.totais().r.filter((x) => !x.ign && A[x.t]?.m === "B3").map((x) => x.t); } catch { return []; } };
  const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const NOME_MES_LONGO = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  function quadroCalendario() {
    if (!usuario || !ST.real || ST.r !== "carteira" || carteiraAtual !== "todas") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-cal")) return;
    const caixa = elem("section", { id: "tw-cal", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-cal-t" });
    main.append(caixa);
    // A página pode ter sido redesenhada durante a busca: desenha na caixa que está na tela agora.
    const desenhar = () => { const atual = document.getElementById("tw-cal"); if (atual) preencherCalendario(atual); };
    if (codigosB3().length) lerBaseFund("fund");
    if (calendario === null) {
      calendario = "carregando";
      api("GET", "/api/calendario").then((j) => { calendario = j; desenhar(); }).catch((e) => { calendario = { erro: e.message }; desenhar(); });
    }
    desenhar();
  }

  // Cada data leva ao lugar onde se age sobre ela: o ativo, o quadro do imposto, da renda fixa ou da declaração.
  const QUADRO_CAL = { darf: ["tw-ir", "Ver o DARF"], "renda-fixa": ["tw-rf", "Ver a renda fixa"], declaracao: ["tw-decl", "Ver a declaração"] };
  function acaoDoEvento(e) {
    let rotulo, ir;
    if (e.ativo && /^[A-Z0-9.]{1,12}$/.test(e.ativo)) { rotulo = "Abrir " + e.ativo; ir = () => { location.hash = "ativo-" + e.ativo.toLowerCase(); }; }
    else if (QUADRO_CAL[e.tipo]) {
      const [id, r] = QUADRO_CAL[e.tipo]; rotulo = r;
      ir = () => { const q = document.getElementById(id); if (!q) { toast("Esse quadro ainda está carregando. Tente de novo num instante."); return; } q.scrollIntoView({ block: "start" }); const h = q.querySelector("h2"); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } };
    } else return null;
    return elem("div", { estilo: "grid-column:2/-1;margin-top:-4px" }, botao(rotulo, ir, "btn sm q", rotulo + ": " + e.titulo));
  }
  function preencherCalendario(caixa) {
    const c = calendario;
    const titulo = elem("div", { classe: "hd" }, elem("h2", { id: "tw-cal-t", texto: "Calendário", tabindex: "-1" }), elem("span", { classe: "lbl", texto: "próximos 120 dias" }));
    if (c === "carregando" || c === null) { carregando(caixa, "Calendário"); caixa.querySelector("h2").id = "tw-cal-t"; return; }
    if (c.erro) {
      caixa.replaceChildren(titulo, elem("div", { classe: "banner off", role: "alert", estilo: "align-items:center;justify-content:space-between;flex-wrap:wrap" },
        elem("span", { texto: "Não consegui montar o calendário: " + c.erro }), botao("Tentar de novo", () => { calendario = null; render(); })));
      return;
    }
    const filhos = [titulo];
    // Prazos de resultado das empresas da B3 que a pessoa tem: contas no aparelho, sobre a base da CVM.
    const K = window.KoiwardFund;
    const codigos = codigosB3();
    const hoje = new Date(Date.parse(c.ate) - 119 * 86400000).toISOString().slice(0, 10);
    const extra = K && K.eventosResultado && fundBase && fundBase.e ? K.eventosResultado(fundBase, codigos, hoje, c.ate) : [];
    const ev = K && K.juntarEventos ? K.juntarEventos(c.eventos, extra) : c.eventos || [];
    if (!ev.length) {
      filhos.push(elem("p", { classe: "sub", estilo: "margin-top:2px", texto: "Nada marcado até " + dataBr(c.ate) + ". Aqui aparecem DARFs, vencimentos da renda fixa, datas-com, pagamentos de proventos, o prazo da declaração e o prazo do resultado das empresas da B3 que você tem." }));
    } else {
      const limite = 8, mostrar = calendarioTodos ? ev : ev.slice(0, limite);
      // Uma lista por mês, com o mês como título (os atrasados vêm antes, numa lista própria).
      const grupos = [];
      for (const e of mostrar) {
        const mes = e.atrasado ? "atrasado" : e.data.slice(0, 7);
        if (!grupos.length || grupos.at(-1).mes !== mes) grupos.push({ mes, itens: [] });
        grupos.at(-1).itens.push(e);
      }
      for (const g of grupos) {
        filhos.push(elem("h3", { classe: "lbl", estilo: "margin:14px 0 2px", texto: g.mes === "atrasado" ? "Atrasado" : NOME_MES_LONGO[+g.mes.slice(5) - 1] + (g.mes.slice(0, 4) !== String(new Date().getFullYear()) ? " de " + g.mes.slice(0, 4) : "") }));
        filhos.push(elem("ul", { estilo: "list-style:none;margin:0;padding:0" }, g.itens.map((e) => {
          const d = new Date(e.data + "T12:00:00Z");
          return elem("li", { classe: "hold", estilo: "grid-template-columns:44px minmax(0,1fr) auto;padding:10px 0" },
            elem("div", { estilo: "text-align:center;line-height:1.1", "aria-hidden": "true" },
              elem("div", { estilo: "font-size:19px;font-weight:600;font-variant-numeric:tabular-nums" + (e.atrasado ? ";color:var(--dn)" : ""), texto: String(d.getUTCDate()) }),
              elem("div", { classe: "sub small", texto: e.atrasado ? NOME_MES[d.getUTCMonth()] : SEMANA[d.getUTCDay()] })),
            elem("div", {},
              elem("div", { classe: "tk" }, elem("span", { estilo: "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)", texto: dataBr(e.data) + ": " }), e.titulo),
              elem("div", { classe: "sub small" + temDinheiro(e.detalhe), texto: (e.atrasado ? "Venceu em " + dataBr(e.data) + ". " : "") + e.detalhe })),
            elem("div", { estilo: "text-align:right" },
              e.valor != null ? elem("div", { classe: "money" + (e.atrasado ? " dn" : ""), estilo: "font-weight:600;font-variant-numeric:tabular-nums", texto: brl(e.valor) }) : null,
              elem("div", { classe: "sub small", texto: ROTULO_CAL[e.tipo] || "" })),
            acaoDoEvento(e));
        })));
      }
      if (ev.length > limite) filhos.push(botao(calendarioTodos ? "Mostrar menos" : "Ver todos (" + ev.length + ")", () => { calendarioTodos = !calendarioTodos; preencherCalendario(caixa); focar(caixa, "button.q"); }, "btn sm q"));
      filhos.push(elem("div", { estilo: "display:flex;gap:8px;flex-wrap:wrap;margin-top:12px" },
        botao("Levar para o meu calendário", async () => {
          // No celular, a folha de compartilhar entrega o arquivo ao app de calendário; no computador, baixa.
          const ics = K && K.icsComResultados ? K.icsComResultados(c.ics, extra, undefined, c.sufixo) : c.ics;
          const arquivo = new File([ics], "koiward.ics", { type: "text/calendar" });
          if (navigator.canShare && navigator.canShare({ files: [arquivo] })) {
            try { await navigator.share({ files: [arquivo], title: "Datas do Koiward" }); return; }
            catch (e) { if (e && e.name === "AbortError") return; }
          }
          const url = URL.createObjectURL(arquivo);
          const a = elem("a", { href: url, download: "koiward.ics" });
          document.body.append(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 10000);
        }, "btn sm")));
      filhos.push(nota("O arquivo .ics leva estas datas para o calendário do celular ou do computador, com aviso às 9h de cada dia. Se algo mudar, leve de novo: as datas que mudaram são atualizadas, mas as que saíram daqui (um DARF pago, por exemplo) você apaga no seu calendário. No Google Agenda, o arquivo é importado pelo computador."));
    }
    for (const n of c.notas || []) filhos.push(nota(n));
    if (extra.length) filhos.push(nota("O prazo do resultado é o limite da Resolução CVM 80: 45 dias depois do fim do trimestre e 3 meses depois do fim do ano. A data que a empresa marcou sai no calendário de eventos corporativos dela; quando ele está na base da CVM, o link aparece na página da ação."));
    else if (codigos.length && fundBase && fundBase.erro) filhos.push(nota("Não consegui abrir a base da CVM agora, então os prazos de resultado das suas empresas ficaram de fora."));
    caixa.replaceChildren(...filhos);
  }

  // ---------- agenda de proventos ----------
  // Com a chave da brapi da pessoa: o que vem por aí, o que já caiu e falta lançar, e os últimos 12 meses.
  let agendaProv = null;
  function quadroAgenda() {
    if (!usuario || !ST.real || ST.r !== "carteira" || carteiraAtual !== "todas") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-agenda")) return;
    const caixa = elem("section", { id: "tw-agenda", classe: "surf", estilo: "margin-top:14px", hidden: true });
    main.append(caixa);
    const desenhar = () => { if (caixa.isConnected) preencherAgenda(caixa); };
    if (agendaProv === null) {
      agendaProv = "carregando";
      api("GET", "/api/proventos/agenda").then((j) => { agendaProv = j; desenhar(); }).catch(() => { agendaProv = null; });
    }
    desenhar();
  }

  const NOME_TIPO = { dividendo: "Dividendo", jcp: "JCP", rendimento: "Rendimento", juros: "Juros", outro: "Provento" };
  function preencherAgenda(caixa) {
    const a = agendaProv;
    if (a === "carregando" || a === null) { caixa.hidden = true; return; }
    if (!a.semChave && !a.proximos.length && !a.faltando.length && !a.doze.length && !(a.avisos || []).length) { caixa.hidden = true; return; }
    caixa.hidden = false;
    caixa.replaceChildren(cabecalho("Proventos que vêm aí"));
    if (a.semChave) {
      caixa.append(elem("p", { classe: "sub", estilo: "margin-top:2px", texto: "Com a sua chave grátis da brapi, o Koiward mostra os proventos anunciados das suas ações e FIIs, com a data-com, e acha os que já caíram e você não lançou." }),
        elem("p", { classe: "note", estilo: "margin-top:8px", texto: "A chave entra em Ajustes, em Fontes de dados." }));
      return;
    }
    const soma = (l) => l.reduce((t, x) => t + x.liquido, 0);
    if (a.proximos.length || a.doze.length) {
      const doze = a.doze.reduce((t, x) => t + x.valor, 0);
      caixa.append(numeros([
        a.proximos.length ? ["Anunciados", brl(soma(a.proximos)), a.proximos.length + (a.proximos.length > 1 ? " pagamentos" : " pagamento")] : null,
        a.doze.length ? ["Últimos 12 meses", brl(doze), "com o que você tem hoje"] : null,
      ]));
    }
    if (a.faltando.length) {
      const total = soma(a.faltando);
      const lancar = botao("Lançar " + (a.faltando.length > 1 ? "os " + a.faltando.length : "este"), async (ev) => {
        const alvo = ev.currentTarget || ev.target;
        if (!(await window.KW.confirmar({ titulo: "Lançar " + (a.faltando.length > 1 ? a.faltando.length + " proventos" : "este provento") + ", " + brl(total) + "?", texto: "Valores líquidos, pela quantidade que você tinha em cada data-com. Dá para apagar um por um depois.", botao: "Lançar " + brl(total) }))) return;
        ev = { target: alvo };
        ev.target.disabled = true;
        try {
          // Cada provento vai para a carteira que tinha o ativo; se mais de uma tinha, o valor é dividido pela quantidade de cada.
          const { lancamentos: ls = [] } = await api("GET", "/api/lancamentos");
          const lista = [];
          for (const x of a.faltando) {
            const ate = x.dataCom || x.pagamento;
            const qtd = new Map();
            for (const l of ls) if (l.ativo === x.ativo && l.data <= ate) qtd.set(l.carteira || "principal", (qtd.get(l.carteira || "principal") || 0) + (l.tipo === "compra" ? l.quantidade : -l.quantidade));
            const donas = [...qtd].filter(([, q]) => q > 1e-9);
            const total = donas.reduce((t, [, q]) => t + q, 0);
            const partes = donas.length > 1 && total > 0 ? donas : [[donas[0] ? donas[0][0] : "principal", total || 1]];
            // Partes pelo acumulado: nunca negativas e somam exatamente o total.
            const N = Math.round(x.liquido * 100), T = partes.reduce((t, [, q]) => t + q, 0) || 1;
            let acumulado = 0, antes = 0;
            for (const [c, q] of partes) {
              acumulado += q;
              const ate = Math.round((N * acumulado) / T), centavos = ate - antes;
              antes = ate;
              if (centavos > 0) lista.push({ ativo: x.ativo, tipo: x.tipo, data: x.pagamento, valor: centavos / 100, quantidade: partes.length > 1 ? q : x.quantidade, moeda: "BRL", carteira: c });
            }
          }
          // Um pedido só: ou entram todas as partes, ou nenhuma.
          const r = await api("POST", "/api/proventos/lote", { proventos: lista, origem: "brapi" });
          const varias = new Set(lista.map((x) => x.carteira)).size > 1;
          agendaProv = null; proventos = null; historico = null; esquecerResumo(); render();
          toast("Proventos lançados" + (varias ? ", cada um na carteira que tinha o ativo" : "") + (r.repetidos ? ". " + r.repetidos + (r.repetidos > 1 ? " já estavam lançados" : " já estava lançado") : "") + ".", desfazerProventos(r.ids));
        }
        catch (e) { ev.target.disabled = false; toast("O motor não aceitou: " + e.message); }
      }, "btn sm pri");
      caixa.append(elem("div", { classe: "banner sig", estilo: "flex-direction:column;align-items:stretch;margin-top:14px" },
        elem("div", {}, elem("b", { texto: a.faltando.length + (a.faltando.length > 1 ? " proventos já caíram" : " provento já caiu") + " e não " + (a.faltando.length > 1 ? "estão lançados" : "está lançado") + ": " }), elem("span", { classe: "money", texto: brl(total) })),
        elem("div", { classe: "sub small", texto: a.faltando.slice(0, 4).map((x) => x.ativo + " " + diaMes(x.pagamento)).join(" · ") + (a.faltando.length > 4 ? " e mais " + (a.faltando.length - 4) : "") + ". Pela quantidade que você tinha em cada data-com." }),
        elem("div", { estilo: "margin-top:4px" }, lancar)));
    }
    if (a.proximos.length) {
      caixa.append(elem("h3", { estilo: "margin-top:16px", texto: "Próximos pagamentos" }));
      const lista = elem("div", { classe: "list" });
      const porCota = (v) => "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
      for (const x of a.proximos) lista.append(linha(x.ativo + " · " + (NOME_TIPO[x.tipo] ?? "Provento"),
        "data-com " + diaMes(x.dataCom) + " · " + (x.pagamento ? "paga " + diaMes(x.pagamento) : "sem data de pagamento") +
          (x.seMantiverAteADataCom ? " · vale se você ainda tiver as " + x.quantidade.toLocaleString("pt-BR") + " no fim da data-com" : ""),
        brl(x.liquido), x.tipo === "jcp" ? brl(x.bruto) + " antes do imposto" : x.quantidade.toLocaleString("pt-BR") + " × " + porCota(x.valorPorUnidade)));
      caixa.append(lista);
    }
    if (a.doze.length) {
      caixa.append(elem("h3", { estilo: "margin-top:16px", texto: "Últimos 12 meses, com a posição de hoje" }));
      const lista = elem("div", { classe: "list" });
      for (const x of [...a.doze].sort((u, v) => v.valor - u.valor).slice(0, 12)) lista.append(linha(x.ativo, null, brl(x.valor), x.sobreCusto != null ? pct(x.sobreCusto) + " do que você pagou" : null));
      caixa.append(lista);
    }
    for (const t of a.avisos || []) caixa.append(elem("p", { classe: "note", estilo: "margin-top:8px", texto: t }));
    caixa.append(nota("Dados da brapi, pela sua chave, guardados por um dia. Os 12 meses são o passado, não previsão. JCP com 17,5% de imposto retido estimado."));
  }

  // ---------- declaração anual ----------
  // Rascunho de Bens e Direitos e dos rendimentos para o IRPF. Só carrega quando a pessoa abre.
  let declaracao = null;
  function quadroDeclaracao() {
    if (!usuario || !ST.real || ST.r !== "carteira" || carteiraAtual !== "todas") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-decl")) return;
    const caixa = elem("section", { id: "tw-decl", classe: "surf", estilo: "margin-top:14px" });
    main.append(caixa);
    preencherDeclaracao(caixa);
  }

  function preencherDeclaracao(caixa) {
    const abrir = (ano, foco) => {
      declaracao = "carregando"; preencherDeclaracao(caixa);
      api("GET", "/api/declaracao" + (ano ? "?ano=" + ano : "")).then((j) => { declaracao = j; if (caixa.isConnected) { preencherDeclaracao(caixa); if (foco) focar(caixa, `[data-ano="${j.ano}"]`); } })
        .catch((e) => { declaracao = { erro: e.message }; if (caixa.isConnected) preencherDeclaracao(caixa); });
    };
    if (declaracao === "carregando") return carregando(caixa, "Declaração do imposto de renda");
    caixa.replaceChildren(cabecalho("Declaração do imposto de renda", declaracao && !declaracao.erro ? "rascunho" : null));
    if (declaracao === null || declaracao.erro) {
      caixa.append(elem("p", { classe: "sub", texto: "Bens e Direitos com o custo em 31/12, proventos separados pela ficha certa e a renda fixa, prontos para copiar no programa da Receita." }));
      if (declaracao?.erro) caixa.append(elem("div", { classe: "banner off", role: "alert", texto: "Não deu para montar agora: " + declaracao.erro }));
      caixa.append(elem("div", { estilo: "margin-top:12px" }, botao("Montar o rascunho", () => abrir(null), "btn sm pri")));
      return;
    }
    const d = declaracao;
    const anos = [...new Set([...d.anosComLancamentos, d.ano])].sort();
    if (anos.length > 1) caixa.append(elem("div", { classe: "seg", role: "group", "aria-label": "Ano-base", estilo: "margin:2px 0 10px" },
      anos.map((a) => elem("button", { type: "button", texto: String(a), "data-ano": a, "aria-pressed": String(a === d.ano), onclick: () => a !== d.ano && abrir(a, true) }))));
    caixa.append(elem("p", { classe: "sub small", texto: "Ano-base " + d.ano + ", para a declaração de " + d.declaracaoDe + "." + (d.previa ? " O ano ainda não acabou: é uma prévia." : "") }));
    const anuncio = elem("span", { role: "status", estilo: "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)" });
    const copiar = (texto, b, nome) => navigator.clipboard?.writeText(texto).then(() => {
      b.textContent = "Copiado"; anuncio.textContent = "Discriminação de " + nome + " copiada.";
      setTimeout(() => { b.textContent = "Copiar discriminação"; }, 1600);
    }, () => toast("Não deu para copiar."));
    caixa.append(anuncio);
    const bem = (titulo, codigo, x) => {
      const b = botao("Copiar discriminação", (ev) => copiar(x.discriminacao, ev.target, titulo), "btn sm q", "Copiar discriminação de " + titulo);
      return elem("div", { classe: "hold", estilo: "grid-template-columns:minmax(0,1fr) auto" },
        elem("div", {}, elem("div", { classe: "tk", texto: titulo }), elem("div", { classe: "sub small", texto: codigo })),
        elem("div", { estilo: "text-align:right" }, elem("div", { classe: "money", estilo: "font-weight:600", texto: brl(x.situacaoAtual) }), elem("div", { classe: "sub small money", texto: "31/12/" + (d.ano - 1) + ": " + brl(x.situacaoAnterior) })),
        x.incompleto ? elem("p", { classe: "small dn", estilo: "grid-column:1/-1;margin:0", texto: "Faltou o dólar de alguma data: confira este custo antes de declarar." }) : null,
        elem("p", { classe: "small money", estilo: "grid-column:1/-1;margin:0;color:var(--mute)", texto: x.discriminacao }),
        elem("div", { estilo: "grid-column:1/-1;margin-top:-4px" }, b));
    };
    const secao = (titulo, legenda) => {
      caixa.append(elem("h3", { estilo: "margin-top:18px", texto: titulo }));
      if (legenda) caixa.append(elem("p", { classe: "sub small", texto: legenda }));
      const l = elem("div", { classe: "list" }); caixa.append(l); return l;
    };
    if (d.bens.length) {
      const l = secao("Bens e Direitos", "Situação em 31/12/" + d.ano + " à direita, pelo custo de compra (não pelo preço de hoje).");
      for (const b of d.bens) l.append(bem(b.ativo, b.grupo ? "Grupo " + b.grupo + ", código " + b.codigo + " · " + b.nomeCodigo : "Grupo e código: escolha no programa", b));
    }
    if (d.rendaFixa.length) {
      const l = secao("Renda fixa", "Saldo estimado na curva. Use o do informe do banco, que é o que ele manda à Receita.");
      for (const t of d.rendaFixa) l.append(bem(t.nome + (t.emissor ? " · " + t.emissor : ""), "Grupo " + t.grupo + ", código " + t.codigo, t));
    }
    if (d.rendimentos.length) {
      const l = secao("Proventos de " + d.ano);
      for (const r of d.rendimentos) l.append(linha(r.descricao, r.ficha + (r.codigo ? ", código " + r.codigo : ""), brl(r.total),
        Object.entries(r.porAtivo).slice(0, 4).map(([a, v]) => a + " " + brl(v)).join(" · ") + (Object.keys(r.porAtivo).length > 4 ? "…" : "")));
    }
    if (!d.bens.length && !d.rendaFixa.length && !d.rendimentos.length) caixa.append(elem("p", { classe: "sub", estilo: "margin-top:10px", texto: "Pelos seus lançamentos, não há nada para declarar em " + d.ano + "." }));
    for (const a of d.avisos) caixa.append(elem("p", { classe: "note", estilo: "margin-top:8px", texto: a }));
    caixa.append(nota(d.aviso), elem("div", { estilo: "margin-top:10px" }, botao("Fechar", () => { declaracao = null; preencherDeclaracao(caixa); focar(caixa, "button"); }, "btn sm q")));
  }

  // ---------- renda fixa ----------
  // CDB, LCI, LCA, Tesouro e afins na curva, com imposto estimado e a cobertura do FGC.
  // Fica fora do total e da rentabilidade da carteira, que vêm dos lançamentos de ações e cripto.
  let rendaFixa = null, formRF = false, editarRF = false;
  const TIPOS_RF = { cdb: "CDB", lci: "LCI", lca: "LCA", "tesouro-selic": "Tesouro Selic", "tesouro-ipca": "Tesouro IPCA+", "tesouro-pre": "Tesouro Prefixado",
    "tesouro-renda": "Tesouro Renda+", "tesouro-educa": "Tesouro Educa+",
    poupanca: "Poupança", rdb: "RDB", lc: "Letra de Câmbio", lcd: "LCD", lh: "Letra Hipotecária", debenture: "Debênture", cri: "CRI", cra: "CRA", lf: "Letra Financeira", outro: "Outro" };
  function quadroRendaFixa() {
    if (!usuario || !ST.real || ST.r !== "carteira") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-rf")) return;
    const caixa = elem("section", { id: "tw-rf", classe: "surf", estilo: "margin-top:14px" });
    main.append(caixa);
    const desenhar = () => { if (caixa.isConnected) preencherRendaFixa(caixa); };
    if (rendaFixa === null) {
      rendaFixa = "carregando";
      api("GET", "/api/renda-fixa").then((j) => { rendaFixa = j; desenhar(); }).catch((e) => { rendaFixa = { erro: e.message }; desenhar(); });
    }
    desenhar();
  }

  const taxaTexto = (t) => t.indexador === "cdi" ? String(t.taxa).replace(".", ",") + "% do CDI" : t.indexador === "ipca" ? "IPCA + " + String(t.taxa).replace(".", ",") + "%" : t.indexador === "pre" ? String(t.taxa).replace(".", ",") + "% ao ano" : "poupança";
  const milhar = (v) => (v >= 1e6 ? "R$ " + (v / 1e6).toLocaleString("pt-BR") + " milhão" : "R$ " + (v / 1e3).toLocaleString("pt-BR") + " mil");
  function preencherRendaFixa(caixa) {
    if (rendaFixa === "carregando" || rendaFixa === null) return carregando(caixa, "Renda fixa");
    const visiveis = (rendaFixa.titulos || []).filter((t) => carteiraAtual === "todas" || t.carteira === carteiraAtual);
    const ativos = visiveis.filter((t) => !t.venceu);
    const s = (k) => ativos.reduce((x, t) => x + t[k], 0);
    // O aporte por classe avisa que a renda fixa fica fora dos pesos.
    const antes = window.KoiwardRF?.valor;
    window.KoiwardRF = { titulos: ativos.length, valor: s("bruto") }; // o "Hoje" do quadro da renda fixa
    if (antes !== window.KoiwardRF.valor) {
      window.TW.redesenharAporte?.();
      const d = document.getElementById("tw-dolar"); if (d) preencherDolar(d);
      const se = document.getElementById("tw-setor"); if (se && !se.contains(document.activeElement)) preencherSetor(se);
      const bn = document.getElementById("tw-bens"); if (bn && !bn.contains(document.activeElement)) preencherBens(bn);
      // O teste de estresse soma a renda fixa no total: refaz, sem tirar o foco de quem estiver digitando.
      const e = document.getElementById("tw-estresse");
      if (e && !e.contains(document.activeElement)) preencherEstresse(e);
    }
    caixa.replaceChildren(cabecalho("Renda fixa", ativos.length ? ativos.length + (ativos.length > 1 ? " títulos" : " título") : null));
    caixa.querySelector("h2").tabIndex = -1; // recebe o foco depois de redesenhar, se o botão sumir
    if (rendaFixa.erro) {
      caixa.append(elem("div", { classe: "banner off", role: "alert", estilo: "align-items:center;justify-content:space-between;flex-wrap:wrap" },
        elem("span", { texto: "Não deu para carregar a renda fixa agora." }),
        botao("Tentar de novo", () => { rendaFixa = null; render(); }, "btn sm")));
      return;
    }
    if (!visiveis.length) caixa.append(elem("p", { classe: "sub", texto: "CDB, LCI, LCA e Tesouro entram aqui com o rendimento até hoje, o imposto se resgatasse agora e a garantia do FGC por banco." }));
    if (ativos.length) caixa.append(numeros([
      ["Hoje", brl(s("bruto")), "aplicou " + brl(s("aplicado"))],
      ["Se resgatasse hoje", brl(s("liquido")), "depois de IR e IOF"],
      rendaFixa.fgc && rendaFixa.fgc.grupos.length ? ["Com garantia do FGC", brl(rendaFixa.fgc.garantido), rendaFixa.fgc.grupos.some((g) => g.descoberto > 0) ? "uma parte passa do limite" : "tudo dentro do limite"] : null,
    ]));
    if (visiveis.length) {
      const lista = elem("div", { classe: "list", estilo: "margin-top:10px" });
      for (const t of visiveis) {
        const quem = t.nome + (t.emissor ? " de " + t.emissor : "");
        const sub = [t.emissor, /%/.test(t.nome) ? null : taxaTexto(t), t.venceu ? "venceu " + diaMes(t.vencimento) : t.vencimento ? "vence " + diaMes(t.vencimento) : "sem vencimento"].filter(Boolean).join(" · ");
        const dir2 = t.venceu ? "valor no vencimento" : t.ir || t.iof ? "líquido " + brl(t.liquido) : t.isento ? "isento de IR" : null;
        const apagar = botao("Apagar", async () => {
          if (!(await window.KW.confirmar({ titulo: "Apagar " + quem + "?", texto: "Some da carteira e do histórico. Para voltar, é preciso lançar de novo.", botao: "Apagar", perigo: true }))) return;
          try { await api("DELETE", "/api/renda-fixa/" + t.id); rendaFixa = null; calendario = null; taxas = null; render(); toast(quem + " apagado."); } catch (e) { toast("O motor não aceitou: " + e.message); }
        }, "btn sm q", "Apagar " + quem);
        lista.append(linha(t.nome, sub, brl(t.bruto), dir2, editarRF ? apagar : null));
      }
      caixa.append(lista);
    }
    if (formRF) caixa.append(formularioRF(caixa));
    else caixa.append(elem("div", { classe: "row", estilo: "margin-top:14px;gap:8px" },
      elem("button", { type: "button", id: "rf-adicionar", classe: visiveis.length ? "btn sm" : "btn sm pri", texto: "Adicionar título",
        onclick: () => { formRF = true; editarRF = false; preencherRendaFixa(caixa); focar(caixa, "#rf-tipo"); } }),
      visiveis.length ? elem("button", { type: "button", id: "rf-editar", classe: "btn sm q", "aria-pressed": String(editarRF), texto: editarRF ? "Pronto" : "Editar",
        onclick: () => { editarRF = !editarRF; preencherRendaFixa(caixa); focar(caixa, "#rf-editar"); } }) : null));
    const f = rendaFixa.fgc;
    if (f && f.grupos.length) {
      caixa.append(elem("h3", { estilo: "margin-top:20px", texto: "Garantia do FGC por instituição" }));
      for (const g of f.grupos) {
        const cheio = Math.min(1, g.total / f.limitePorInstituicao), passou = g.descoberto > 0;
        caixa.append(elem("div", { classe: "lg", estilo: "grid-template-columns:minmax(0,1fr) auto" },
          elem("span", { classe: "tk", texto: g.emissor }),
          elem("span", { classe: "money" + (passou ? " dn" : ""), estilo: "font-weight:600", texto: brl(g.total) + " de " + milhar(f.limitePorInstituicao) }),
          elem("div", { classe: "bar", role: "img", "aria-label": Math.round((g.total / f.limitePorInstituicao) * 100) + "% do limite do FGC", estilo: "grid-column:1/-1;background:var(--s3);border-radius:2px;overflow:hidden" },
            elem("i", { estilo: "display:block;height:100%;width:" + (cheio * 100).toFixed(1) + "%;background:" + (passou ? "var(--dn)" : "var(--c2, var(--sig))") })),
          passou ? elem("span", { classe: "small dn money", estilo: "grid-column:1/-1", texto: brl(g.descoberto) + " acima do limite ficam sem garantia se a instituição quebrar." }) : null));
      }
      if (f.passaDoTetoGlobal) caixa.append(elem("div", { classe: "banner off", texto: "O total garantido passa de " + milhar(f.tetoGlobal) + ", o teto do FGC por pessoa a cada 4 anos." }));
      caixa.append(nota("Até " + milhar(f.limitePorInstituicao) + " por CPF em cada instituição ou grupo e " + milhar(f.tetoGlobal) + " no total. Use o mesmo nome para bancos do mesmo grupo. Tesouro, debênture, CRI, CRA e LF não têm FGC."));
    }
    const avisos = (rendaFixa.avisos || []).map((a) => a.charAt(0).toUpperCase() + a.slice(1) + ".");
    if (visiveis.length) caixa.append(nota(["Na curva, pela taxa contratada com o CDI e o IPCA publicados; vender antes do vencimento pode dar mais ou menos. Fica fora do total da carteira lá em cima.", ...avisos].join(" ")));
  }

  /** Formulário no próprio quadro: os campos mudam com o tipo (Tesouro não pede banco; poupança não pede taxa nem vencimento). */
  function formularioRF(caixa) {
    const campo = (rotulo, entrada, ajuda) => {
      const c = elem("label", { classe: "field" }, elem("span", { texto: rotulo }), entrada);
      if (ajuda) { const a = elem("small", { classe: "sub small", id: entrada.name + "-ajuda", texto: ajuda }); entrada.setAttribute("aria-describedby", a.id); c.append(a); }
      return c;
    };
    const tipo = elem("select", { id: "rf-tipo", name: "tipo" }, Object.entries(TIPOS_RF).map(([v, n]) => elem("option", { value: v, texto: n })));
    const emissor = elem("input", { name: "emissor", autocomplete: "off", placeholder: "ex.: Banco Inter" });
    const indexador = elem("select", { name: "indexador" }, elem("option", { value: "cdi", texto: "% do CDI" }), elem("option", { value: "ipca", texto: "IPCA + taxa" }), elem("option", { value: "pre", texto: "Prefixado" }));
    const taxa = elem("input", { name: "taxa", inputmode: "decimal", autocomplete: "off" });
    const aplicado = elem("input", { name: "aplicado", inputmode: "decimal", autocomplete: "off", placeholder: "ex.: 10.000,00" });
    const data = elem("input", { name: "data", type: "date", value: hoje(), max: hoje() });
    const venc = elem("input", { name: "vencimento", type: "date" });
    const erroEl = elem("div", { classe: "banner off", id: "rf-erro", role: "alert", estilo: "display:none" });
    const mostrar = (el, sim) => { el.style.display = sim ? "" : "none"; }; // .field e .banner têm display próprio; hidden não basta
    const cEmissor = campo("Banco ou empresa que emitiu", emissor), cIndex = campo("Como rende", indexador), cTaxa = campo("Taxa", taxa, " "), cVenc = campo("Vencimento", venc, "Deixe vazio se não tiver prazo.");
    const ajudaTaxa = cTaxa.querySelector("small");
    let taxaAutomatica = false; // o 100 do Tesouro Selic, que sai se o tipo mudar
    const ajustar = () => {
      const t = tipo.value, tesouro = t.startsWith("tesouro");
      if (tesouro) indexador.value = { "tesouro-selic": "cdi", "tesouro-ipca": "ipca", "tesouro-pre": "pre", "tesouro-renda": "ipca", "tesouro-educa": "ipca" }[t];
      mostrar(cEmissor, !tesouro); mostrar(cIndex, !tesouro && t !== "poupanca"); mostrar(cTaxa, t !== "poupanca"); mostrar(cVenc, t !== "poupanca");
      const i = indexador.value;
      cTaxa.firstChild.textContent = t === "tesouro-selic" ? "Quanto da Selic" : i === "cdi" ? "Percentual do CDI" : i === "ipca" ? "Juro acima do IPCA (% ao ano)" : "Taxa fixa (% ao ano)";
      ajudaTaxa.textContent = t === "tesouro-selic" ? "O Tesouro Selic rende perto de 100% da Selic; deixe 100." : i === "cdi" ? "110 quer dizer 110% do CDI." : i === "ipca" ? "6,5 quer dizer IPCA + 6,5% ao ano." : "13,2 quer dizer 13,2% ao ano.";
      taxa.placeholder = i === "cdi" ? "ex.: 110" : i === "ipca" ? "ex.: 6,5" : "ex.: 13,2";
      if (t === "tesouro-selic" && !taxa.value) { taxa.value = "100"; taxaAutomatica = true; }
      else if (t !== "tesouro-selic" && taxaAutomatica && taxa.value === "100") { taxa.value = ""; taxaAutomatica = false; }
    };
    taxa.addEventListener("input", () => { taxaAutomatica = false; });
    tipo.addEventListener("change", ajustar); indexador.addEventListener("change", ajustar);
    const form = elem("form", { estilo: "margin-top:16px;padding-top:16px;border-top:1px solid var(--line)", "aria-label": "Adicionar título de renda fixa", novalidate: true },
      elem("h3", { estilo: "margin-bottom:10px", texto: "Novo título" }),
      elem("div", { estilo: "display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:0 12px" },
        campo("Tipo", tipo), cEmissor, cIndex, cTaxa, campo("Quanto aplicou (R$)", aplicado), campo("Data da aplicação", data), cVenc),
      erroEl,
      elem("div", { classe: "row", estilo: "gap:8px" }, elem("button", { type: "submit", classe: "btn pri", texto: "Adicionar" }),
        elem("button", { type: "button", classe: "btn q", texto: "Cancelar", onclick: () => { formRF = false; preencherRendaFixa(caixa); focar(caixa, "#rf-adicionar"); } })));
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      for (const el of form.querySelectorAll("[aria-invalid]")) { el.removeAttribute("aria-invalid"); el.setAttribute("aria-describedby", (el.getAttribute("aria-describedby") || "").replace("rf-erro", "").trim()); }
      const falha = (m, campoEl) => {
        erroEl.textContent = m; mostrar(erroEl, true);
        if (campoEl) { campoEl.setAttribute("aria-invalid", "true"); campoEl.setAttribute("aria-describedby", ((campoEl.getAttribute("aria-describedby") || "") + " rf-erro").trim()); campoEl.focus(); }
      };
      const t = tipo.value, tesouro = t.startsWith("tesouro"), poup = t === "poupanca";
      const idx = poup ? "poupanca" : indexador.value;
      const valor = num(aplicado.value.replace(/R\$|\s/g, ""));
      const tx = poup ? 0 : num(taxa.value.replace(/%|\s/g, ""));
      const vencimento = poup ? "" : venc.value; // campo escondido não vale
      if (!tesouro && !poup && !emissor.value.trim()) return falha("Falta quem emitiu: o FGC conta por instituição.", emissor);
      if (!poup && taxa.value.trim() === "") return falha("Falta a taxa.", taxa);
      if (!poup && (idx === "cdi" ? !(tx > 0 && tx <= 300) : !(tx > -10 && tx <= 100))) return falha(idx === "cdi" ? "Taxa inválida: use o percentual do CDI, entre 1 e 300." : "Taxa inválida: use a taxa ao ano, entre -10 e 100.", taxa);
      if (!(valor > 0)) return falha(aplicado.value.trim() ? "Valor aplicado inválido: escreva só o número, como 10.000,00." : "Falta quanto você aplicou.", aplicado);
      if (!data.value) return falha("Falta a data da aplicação.", data);
      if (vencimento && vencimento <= data.value) return falha("O vencimento tem de ser depois da aplicação.", venc);
      const nome = TIPOS_RF[t] + (!tesouro && idx === "ipca" ? " IPCA+" : !tesouro && idx === "pre" ? " prefixado" : "");
      const enviar = form.querySelector("button[type=submit]");
      enviar.disabled = true; enviar.textContent = "Adicionando…";
      try {
        await api("POST", "/api/renda-fixa", { tipo: t, nome, emissor: tesouro ? "Tesouro Nacional" : poup ? emissor.value.trim() || null : emissor.value.trim(), indexador: idx, taxa: tx, aplicado: valor, data: data.value, vencimento: vencimento || null, carteira: carteiraDeLancar() });
        formRF = false; rendaFixa = null; calendario = null; taxas = null; render(); toast("Título adicionado.");
      } catch (e) { enviar.disabled = false; enviar.textContent = "Adicionar"; falha("O motor não aceitou: " + e.message); }
    });
    ajustar();
    return form;
  }

  // ---------- patrimônio fora da bolsa ----------
  // Conta, imóvel, carro, previdência, FGTS, participação em empresa e dívidas, com o valor que a pessoa
  // informa e a data desse valor. O app não estima preço de nada disso.
  let bens = null, formBem = null, editarBens = false; // formBem: null | "novo" | id do bem em edição
  const TIPOS_BEM = { conta: "Conta e poupança", imovel: "Imóvel", veiculo: "Veículo", previdencia: "Previdência", fgts: "FGTS", negocio: "Participação em empresa", outro: "Outro bem", divida: "Dívida" };
  function quadroBens() {
    if (!usuario || !ST.real || ST.r !== "carteira" || carteiraAtual !== "todas") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-bens")) return;
    const caixa = elem("section", { id: "tw-bens", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-bens-t" });
    main.append(caixa);
    const desenhar = () => { const atual = document.getElementById("tw-bens"); if (atual) preencherBens(atual); };
    if (bens === null) {
      bens = "carregando";
      api("GET", "/api/bens").then((j) => { bens = j; desenhar(); }).catch((e) => { bens = { erro: e.message }; desenhar(); });
    }
    desenhar();
  }
  /** Avisa os quadros que somam o patrimônio quando o total fora da bolsa muda. */
  function publicarBens() {
    const t = bens && bens.totais;
    const antes = window.KoiwardBens?.valor;
    window.KoiwardBens = t ? { valor: t.bens, dividas: t.dividas } : null;
    if (antes !== window.KoiwardBens?.valor) {
      const se = document.getElementById("tw-setor"); if (se && !se.contains(document.activeElement)) preencherSetor(se);
    }
  }
  function preencherBens(caixa) {
    const titulo = elem("div", { classe: "hd" }, elem("h2", { id: "tw-bens-t", texto: "Fora da bolsa", tabindex: "-1" }),
      bens && bens.bens && bens.bens.length ? elem("span", { classe: "lbl", texto: bens.bens.length + (bens.bens.length > 1 ? " itens" : " item") }) : null);
    if (bens === "carregando" || bens === null) { carregando(caixa, "Fora da bolsa"); caixa.querySelector("h2").id = "tw-bens-t"; return; }
    if (bens.erro) {
      caixa.replaceChildren(titulo, elem("div", { classe: "banner off", role: "alert", estilo: "align-items:center;justify-content:space-between;flex-wrap:wrap" },
        elem("span", { texto: "Não deu para carregar o que está fora da bolsa: " + bens.erro }), botao("Tentar de novo", () => { bens = null; render(); }, "btn sm")));
      return;
    }
    publicarBens();
    const lista = bens.bens || [], t = bens.totais || { bens: 0, dividas: 0, liquido: 0, velhos: 0 };
    const filhos = [titulo];
    if (!lista.length) filhos.push(elem("p", { classe: "sub", texto: "Conta, imóvel, carro, previdência, FGTS e dívidas, com o valor que você informar. Assim o patrimônio aparece inteiro, não só o que está na bolsa." }));
    else {
      const T = window.TW.totais();
      const investido = (T.v || 0) + (window.KoiwardRF?.valor || 0);
      filhos.push(numeros([
        ["Bens", brl(t.bens), null],
        t.dividas ? ["Dívidas", "− " + brl(t.dividas), null] : null,
        ["Patrimônio somando tudo", brl(investido + t.liquido), "investimentos " + brl(investido) + (window.KoiwardRF == null ? " (sem a renda fixa, ainda carregando)" : "")],
      ]));
      const umAno = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
      const box = elem("div", { classe: "list", estilo: "margin-top:10px" });
      for (const b of lista) {
        const velho = b.data < umAno;
        const sub = [TIPOS_BEM[b.tipo] && b.nome !== TIPOS_BEM[b.tipo] ? TIPOS_BEM[b.tipo] : null, "valor de " + dataBr(b.data) + (velho ? ", vale atualizar" : "")].filter(Boolean).join(" · ");
        const acoes = editarBens ? elem("span", { classe: "row", estilo: "gap:6px;flex-wrap:wrap;justify-content:flex-end" },
          botao("Atualizar", () => { formBem = b.id; editarBens = false; preencherBens(caixa); focar(caixa, "#bem-valor"); }, "btn sm q", "Atualizar o valor de " + b.nome),
          botao("Apagar", async () => {
            if (!(await window.KW.confirmar({ titulo: "Apagar " + b.nome + "?", texto: "Sai do patrimônio fora da bolsa. Para voltar, é preciso lançar de novo.", botao: "Apagar", perigo: true }))) return;
            try {
              bens = await api("DELETE", "/api/bens/" + b.id);
              if (!bens.bens.length) editarBens = false;
              if (formBem === b.id) formBem = null;
              // A página pode ter sido redesenhada enquanto esperava: desenha na caixa que está na tela.
              const atual = document.getElementById("tw-bens") || caixa;
              preencherBens(atual); focar(atual, formBem != null ? "#bem-valor" : bens.bens.length ? "#bens-editar" : "#bens-adicionar"); toast(b.nome + " apagado.");
            }
            catch (e) { toast("O motor não aceitou: " + e.message); }
          }, "btn sm q", "Apagar " + b.nome)) : null;
        box.append(linha(b.nome, sub, b.tipo === "divida" ? "− " + brl(b.valor) : brl(b.valor), null, acoes));
      }
      filhos.push(box);
    }
    if (formBem != null) filhos.push(formularioBem(caixa));
    else filhos.push(elem("div", { classe: "row", estilo: "margin-top:14px;gap:8px" },
      elem("button", { type: "button", id: "bens-adicionar", classe: lista.length ? "btn sm" : "btn sm pri", texto: "Adicionar",
        onclick: () => { formBem = "novo"; editarBens = false; preencherBens(caixa); focar(caixa, "#bem-tipo"); } }),
      lista.length ? elem("button", { type: "button", id: "bens-editar", classe: "btn sm q", "aria-pressed": String(editarBens), texto: editarBens ? "Pronto" : "Editar",
        onclick: () => { editarBens = !editarBens; preencherBens(caixa); focar(caixa, "#bens-editar"); } }) : null));
    if (lista.length) filhos.push(nota((t.velhos ? (t.velhos === 1 ? "Um valor tem" : t.velhos + " valores têm") + " mais de um ano; vale atualizar. " : "") +
      "Os valores são os que você informou; o app não estima preço de imóvel, carro ou empresa. Ficam fora do total e da rentabilidade da carteira lá em cima."));
    caixa.replaceChildren(...filhos);
  }
  function formularioBem(caixa) {
    const atual = formBem === "novo" ? null : (bens.bens || []).find((b) => b.id === formBem);
    const campo = (rotulo, entrada, ajuda) => {
      const c = elem("label", { classe: "field" }, elem("span", { texto: rotulo }), entrada);
      if (ajuda) { const a = elem("small", { classe: "sub small", id: entrada.id + "-ajuda", texto: ajuda }); entrada.setAttribute("aria-describedby", a.id); c.append(a); }
      return c;
    };
    const tipo = elem("select", { id: "bem-tipo", name: "tipo" }, Object.entries(TIPOS_BEM).map(([v, n]) => elem("option", { value: v, texto: n })));
    if (atual) tipo.value = atual.tipo;
    const nome = elem("input", { id: "bem-nome", name: "nome", autocomplete: "off", maxlength: "60", placeholder: "ex.: Apartamento, Reserva no Nubank", value: atual ? atual.nome : "" });
    const valor = elem("input", { id: "bem-valor", name: "valor", inputmode: "decimal", autocomplete: "off", placeholder: "ex.: 350.000,00", value: atual ? atual.valor.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "" });
    // Ao atualizar, a data começa na do valor antigo e vai para hoje quando o valor muda (dá para trocar).
    const data = elem("input", { id: "bem-data", name: "data", type: "date", value: atual ? atual.data : hoje(), max: hoje() });
    let dataMexida = false;
    data.addEventListener("input", () => { dataMexida = true; });
    if (atual) valor.addEventListener("input", () => { if (!dataMexida) data.value = hoje(); });
    const erroEl = elem("div", { classe: "banner off", id: "bem-erro", role: "alert", estilo: "display:none" });
    const cValor = campo("Valor (R$)", valor, " ");
    const ajuda = cValor.querySelector("small");
    const ajustar = () => { ajuda.textContent = tipo.value === "divida" ? "Quanto falta pagar hoje." : tipo.value === "imovel" || tipo.value === "veiculo" || tipo.value === "negocio" ? "Quanto você acha que vale hoje; o app não busca preço." : "Saldo de hoje."; };
    tipo.addEventListener("change", ajustar);
    const fechar = () => {
      formBem = null;
      const tela = document.getElementById("tw-bens") || caixa; // pode ter sido redesenhada durante o envio
      preencherBens(tela); focar(tela, "#bens-adicionar");
    };
    const form = elem("form", { estilo: "margin-top:16px;padding-top:16px;border-top:1px solid var(--line)", "aria-label": atual ? "Atualizar " + atual.nome : "Adicionar bem ou dívida", novalidate: true },
      elem("h3", { estilo: "margin-bottom:10px", texto: atual ? "Atualizar " + atual.nome : "Novo item" }),
      elem("div", { estilo: "display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:0 12px" },
        campo("Tipo", tipo), campo("Nome", nome), cValor, campo("Valor em", data)),
      erroEl,
      elem("div", { classe: "row", estilo: "gap:8px" }, elem("button", { type: "submit", classe: "btn pri", texto: atual ? "Salvar" : "Adicionar" }),
        elem("button", { type: "button", classe: "btn q", texto: "Cancelar", onclick: fechar })));
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      for (const el of form.querySelectorAll("[aria-invalid]")) {
        el.removeAttribute("aria-invalid");
        const resto = (el.getAttribute("aria-describedby") || "").replace(/\bbem-erro\b/g, "").trim();
        if (resto) el.setAttribute("aria-describedby", resto); else el.removeAttribute("aria-describedby");
      }
      const falha = (m, el) => {
        erroEl.textContent = m; erroEl.style.display = "";
        if (el) { el.setAttribute("aria-invalid", "true"); el.setAttribute("aria-describedby", ((el.getAttribute("aria-describedby") || "") + " bem-erro").trim()); el.focus(); }
      };
      const v = num(valor.value.replace(/R\$|\s/g, ""));
      if (!(v > 0)) return falha(valor.value.trim() ? "Valor inválido: escreva só o número, como 350.000,00." : "Falta o valor.", valor);
      if (!data.value) return falha("Falta a data do valor.", data);
      const enviar = form.querySelector("button[type=submit]");
      enviar.disabled = true;
      try {
        bens = await api(atual ? "PUT" : "POST", "/api/bens" + (atual ? "/" + atual.id : ""), { tipo: tipo.value, nome: nome.value.trim(), valor: v, data: data.value });
        const foi = atual ? "Valor atualizado." : "Adicionado.";
        fechar(); toast(foi);
      } catch (e) { enviar.disabled = false; falha("O motor não aceitou: " + e.message); }
    });
    ajustar();
    return form;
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

  // ---------- listas de acompanhamento guardadas na conta ----------
  // A tela guarda as listas no aparelho (salvaListas) e avisa aqui; o motor guarda a cópia da conta,
  // com uma versão: se outro aparelho mudou antes, o motor recusa (409) e este aparelho relê.
  // Uma marca no aparelho lembra mudança que ainda não subiu (aba fechada, sem rede): ela sobe na próxima carga.
  const LS_LISTAS = "koiward-listas", LS_DONO = "koiward-listas-dono", LS_PENDENTE = "koiward-listas-pendente";
  const ls = { ler: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    pôr: (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem guardar */ } },
    tirar: (k) => { try { localStorage.removeItem(k); } catch { /* sem guardar */ } } };
  let listasLidas = false, versaoListas = null, listasNaConta = null, listasPedidas = null, enviandoListas = false, enviarListasEm = null, avisouListas = false;
  const listasJson = (v) => JSON.stringify((v || []).map((l) => ({ id: l.id, nome: l.nome, cor: l.cor, itens: l.itens || [] })));
  const temConteudo = (v) => (v || []).some((l) => (l.itens || []).length || /^l-/.test(l.id));
  ST.aoSalvarListas = (v) => {
    if (!usuario || !ST.real || !listasLidas) return; // antes de ler a conta, não sobrescreve nada
    listasPedidas = listasJson(v);
    clearTimeout(enviarListasEm);
    if (listasPedidas === listasNaConta) { if (!enviandoListas) ls.tirar(LS_PENDENTE); return; }
    ls.pôr(LS_PENDENTE, usuario.uid);
    enviarListasEm = setTimeout(enviarListas, 800);
  };
  async function enviarListas() {
    if (enviandoListas || !usuario) return; // quem está no ar manda de novo ao terminar, se mudou
    const j = listasPedidas;
    if (j === null || j === listasNaConta) return;
    enviandoListas = true;
    let conflito = false;
    try {
      const r = await api("PUT", "/api/listas", { listas: JSON.parse(j), base: versaoListas });
      versaoListas = r.versao; listasNaConta = listasJson(r.listas); avisouListas = false;
    } catch (e) {
      if (e.status === 409) conflito = true;
      else if (!avisouListas) { avisouListas = true; toast("Não consegui guardar as listas na sua conta agora. Elas ficam neste aparelho e sobem na próxima vez que o Koiward abrir."); }
    } finally { enviandoListas = false; }
    if (conflito) { await relerListas(true); return; }
    if (listasPedidas === listasNaConta) ls.tirar(LS_PENDENTE);
    else if (!avisouListas) enviarListasEm = setTimeout(enviarListas, 800);
  }
  /** Lê a conta e mostra o que está lá (a conta vale). */
  async function relerListas(conflito) {
    let r;
    try { r = await api("GET", "/api/listas"); } catch { return; }
    versaoListas = r.versao;
    listasNaConta = listasPedidas = listasJson(r.listas);
    if (typeof ST.aplicarListas === "function") ST.aplicarListas(r.listas);
    ls.tirar(LS_PENDENTE);
    render();
    if (conflito) toast("As listas mudaram em outro aparelho. Mostrei as mais novas; a última mudança feita aqui não foi guardada.");
  }
  async function lerListas() {
    if (listasLidas) return;
    // Listas de outra pessoa que entrou antes neste aparelho: saem da tela e nunca sobem.
    const dono = ls.ler(LS_DONO);
    if (dono && dono !== usuario.uid) {
      ls.tirar(LS_LISTAS); ls.tirar(LS_PENDENTE);
      if (typeof ST.aplicarListas === "function") ST.aplicarListas([]);
      render();
    }
    let r;
    try { r = await api("GET", "/api/listas"); } catch { return; } // sem a conta, nada sobe; tenta de novo na próxima carga
    ls.pôr(LS_DONO, usuario.uid);
    versaoListas = r.versao;
    listasNaConta = listasJson(r.listas);
    listasLidas = true;
    let local = [];
    try { local = JSON.parse(ls.ler(LS_LISTAS) || "[]"); } catch { /* fica vazio */ }
    const pendente = ls.ler(LS_PENDENTE) === usuario.uid;
    if ((pendente || !temConteudo(r.listas)) && temConteudo(local)) {
      // Mudança daqui que não subiu, ou conta ainda sem listas: sobem as do aparelho.
      listasPedidas = listasJson(local);
      enviarListas();
      return;
    }
    listasPedidas = listasNaConta;
    if (typeof ST.aplicarListas === "function") ST.aplicarListas(r.listas);
    ls.tirar(LS_PENDENTE);
    render();
  }
  // Voltar ao Koiward (outro aparelho pode ter mudado as listas): relê, se nada daqui está para subir.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && listasLidas && !enviandoListas && listasPedidas === listasNaConta) relerListas(false);
  });

  // ---------- fontes de dados (em Ajustes) ----------
  // As chaves grátis da própria pessoa: brapi (B3) e CoinGecko (cripto com o app fechado).
  // A chave vai cifrada para o motor e nunca volta para a tela; o teste gasta 1 consulta.
  const FONTES_CHAVE = [
    { id: "brapi-cotacao", nome: "brapi", faz: "Ações, FIIs e ETFs da B3, com até 30 minutos de atraso. Liga também a agenda de proventos, o Ibovespa e a busca de ativos da B3.",
      como: "Crie a sua de graça em brapi.dev, sem cartão. O plano grátis dá 1.000 consultas por mês.", link: "https://brapi.dev/dashboard",
      valida: /^[A-Za-z0-9_-]{8,120}$/, sem: "Sem chave, as ações da B3 ficam pelo preço de compra." },
    { id: "coingecko-usd", nome: "CoinGecko", faz: "Cripto conferida no servidor, para os alertas chegarem com o Koiward fechado.",
      como: "Crie a sua de graça em coingecko.com, no plano Demo: 10 mil consultas por mês.", link: "https://www.coingecko.com/en/api/pricing",
      valida: /^[A-Za-z0-9_-]{10,80}$/, sem: "Sem chave, a cripto é cotada pelo seu aparelho, com o Koiward aberto." },
    { id: "massive-eua", nome: "Massive (ex-Polygon)", faz: "Ações e ETFs dos EUA pelo fechamento do dia útil anterior, e o gráfico de até 2 anos. Sem tempo real no plano grátis.",
      como: "Crie a sua de graça em massive.com, no plano Stocks Basic: 5 consultas por minuto, para uso individual. Os dados vêm só para você.", link: "https://massive.com/pricing",
      valida: /^[A-Za-z0-9_-]{16,80}$/, sem: "Sem chave, as ações dos EUA ficam pelo preço de compra." },
  ];
  const FONTES_ABERTAS = [
    ["Banco Central e Ipeadata", "Dólar, CDI e IPCA. Abertas, sem chave."],
    ["CoinPaprika", "Cripto, pelo seu aparelho, com o Koiward aberto. Sem chave."],
  ];
  let fontesMotor = null; // lista de /api/fontes, "carregando", "erro" ou null
  let fonteAberta = null; // id da fonte com o campo de chave aberto
  let testes = {}; // id -> { ok, texto } do último teste nesta sessão
  const testando = new Set(); // ids com teste em andamento (o botão fica desligado mesmo se a tela redesenhar)
  function erroDaFonte(nome, e) {
    const t = String(e || "");
    if (t === "espere") return "Teste feito há pouco. Para poupar a sua cota, o próximo fica liberado em alguns segundos.";
    if (/HTTP 40[13]/.test(t)) return nome + " recusou a chave. Confira se copiou a chave inteira.";
    if (/HTTP 429/.test(t)) return nome + " diz que a cota da sua chave acabou por agora.";
    if (/HTTP 402/.test(t)) return nome + " diz que o plano da sua chave não inclui esta consulta.";
    if (/lista esperada|não veio|preço ausente|hora ausente/.test(t)) return nome + " respondeu, mas sem a cotação de teste.";
    return "Não consegui falar com " + nome + " agora (" + t + ").";
  }
  /** Anúncio para leitor de tela: uma região fixa, fora do quadro que é redesenhado. */
  function anunciar(texto) {
    let r = document.getElementById("tw-fontes-anuncio");
    if (!r) { r = elem("p", { id: "tw-fontes-anuncio", role: "status", classe: "sr", estilo: "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap" }); document.body.append(r); }
    r.textContent = "";
    setTimeout(() => { r.textContent = texto; }, 50);
  }
  function quadroFontes() {
    if (!usuario || !ST.real || ST.r !== "dados") return;
    const caixa = document.getElementById("tw-fontes");
    if (!caixa || caixa.dataset.cheio) return;
    caixa.dataset.cheio = "1";
    if (fontesMotor === null) lerFontes();
    preencherFontes(caixa);
  }
  function lerFontes() {
    fontesMotor = "carregando";
    api("GET", "/api/fontes").then((j) => { fontesMotor = Array.isArray(j.fontes) ? j.fontes : "erro"; }).catch(() => { fontesMotor = "erro"; })
      .then(() => { const c = document.getElementById("tw-fontes"); if (c) preencherFontes(c); });
  }
  function preencherFontes(caixa, focoDepois) {
    // O que a pessoa estava digitando e onde estava o foco sobrevivem ao redesenho.
    const ativo = document.activeElement && caixa.contains(document.activeElement) ? document.activeElement : null;
    const foco = focoDepois || (ativo && (ativo.id ? "#" + ativo.id : ativo.dataset.acao ? "[data-acao='" + ativo.dataset.acao + "']" : null));
    const digitado = fonteAberta ? (caixa.querySelector("#tw-chave-" + fonteAberta) || {}).value || "" : "";
    if (fontesMotor === "carregando" || fontesMotor === null) {
      caixa.replaceChildren(elem("p", { classe: "sub small", estilo: "padding:4px 0 14px", texto: "Carregando as fontes…" }));
      return;
    }
    const linhas = [];
    if (fontesMotor === "erro") {
      // Sem a lista não dá para dizer se a pessoa tem chave: não mostra "sem chave" para quem tem.
      linhas.push(elem("div", { classe: "banner", estilo: "margin:6px 0 12px;align-items:center;justify-content:space-between;flex-wrap:wrap" },
        elem("span", { texto: "Não consegui ler as suas fontes agora. As chaves guardadas continuam lá." }),
        botao("Tentar de novo", () => { lerFontes(); preencherFontes(caixa); anunciar("Carregando as fontes."); }, "btn sm")));
    } else {
      for (const f of FONTES_CHAVE) linhas.push(...linhaDaFonte(f, caixa, digitado));
    }
    for (const [nome, faz] of FONTES_ABERTAS) {
      linhas.push(elem("div", { classe: "sw" }, elem("div", {},
        elem("div", { classe: "t" }, elem("span", { classe: "hl ok", "aria-hidden": "true" }), nome),
        elem("div", { classe: "d", texto: faz }))));
    }
    linhas.push(elem("p", { classe: "note", estilo: "padding:10px 0 14px", texto: "As chaves ficam cifradas no seu perfil, só servem às suas consultas e nunca voltam para a tela. Quem cobra a cota é a própria fonte: o Koiward não paga nem repassa esses dados." }));
    caixa.replaceChildren(...linhas);
    if (foco) focar(caixa, foco);
  }
  function linhaDaFonte(f, caixa, digitado) {
    const l = fontesMotor.find((x) => x.id === f.id);
    const tem = !!(l && l.temChave);
    const teste = testes[f.id];
    const cor = !tem ? "idle" : teste ? (teste.ok ? "ok" : "bad") : l.estado === "aberto" ? "bad" : "ok";
    const situacao = testando.has(f.id) ? "Testando…" : !tem ? f.sem : teste ? teste.texto : l.estado === "aberto" ? "Ligada, mas sem responder nas últimas consultas." : "Ligada.";
    const aberto = fonteAberta === f.id;
    const acoes = elem("div", { estilo: "display:flex;gap:8px;flex-wrap:wrap;margin-top:10px" });
    const abrir = () => { fonteAberta = f.id; preencherFontes(caixa, "#tw-chave-" + f.id); };
    if (tem) {
      const b = botao(testando.has(f.id) ? "Testando…" : "Testar agora", () => testarFonte(f), "btn sm");
      b.dataset.acao = "testar-" + f.id;
      b.disabled = testando.has(f.id);
      acoes.append(b);
      if (!aberto) { const t = botao("Trocar a chave", abrir, "btn sm q"); t.dataset.acao = "abrir-" + f.id; acoes.append(t); }
    } else if (!aberto) {
      const c = botao("Colar chave", abrir, "btn sm pri");
      c.dataset.acao = "abrir-" + f.id;
      acoes.append(c);
    }
    const linha = elem("div", { classe: "sw", estilo: "display:block" + (aberto ? ";border-bottom:0;padding-bottom:4px" : "") },
      elem("h3", { classe: "t", estilo: "font-size:inherit;margin:0" }, elem("span", { classe: "hl " + cor, "aria-hidden": "true" }), f.nome),
      elem("div", { classe: "d", texto: f.faz }),
      elem("div", { classe: "d", estilo: "margin-top:4px;color:var(" + (cor === "bad" ? "--dn" : cor === "ok" ? "--ink" : "--mute") + ")", texto: situacao }),
      acoes.childElementCount ? acoes : null);
    return aberto ? [linha, formularioChave(f, tem, caixa, digitado)] : [linha];
  }
  function formularioChave(f, tem, caixa, digitado) {
    const id = "tw-chave-" + f.id;
    const campo = elem("input", { id, type: "password", autocomplete: "off", spellcheck: "false", autocapitalize: "off", classe: "inp",
      placeholder: tem ? "Nova chave" : "Cole a chave aqui", "aria-describedby": id + "-ajuda " + id + "-erro" });
    campo.value = digitado || "";
    const erroCampo = elem("p", { id: id + "-erro", classe: "small", role: "alert", estilo: "color:var(--dn);margin:6px 0 0" });
    const rotulo = tem ? "Trocar e testar" : "Guardar e testar";
    const guardar = botao(rotulo, async (ev) => {
      const b = ev.currentTarget;
      const chave = campo.value.trim();
      if (!f.valida.test(chave)) { erroCampo.textContent = "Isso não parece uma chave da " + f.nome + ". Copie de novo, sem espaços."; campo.setAttribute("aria-invalid", "true"); campo.focus(); return; }
      b.disabled = true; b.textContent = "Guardando…";
      try { await api("POST", "/api/fontes", { catalogo: f.id, chave }); }
      catch (e) { b.disabled = false; b.textContent = rotulo; erroCampo.textContent = "O motor não guardou: " + e.message; return; }
      campo.value = "";
      fonteAberta = null; delete testes[f.id];
      fontesMotor = (Array.isArray(fontesMotor) ? fontesMotor.filter((x) => x.id !== f.id) : []).concat([{ id: f.id, temChave: true, estado: "fechado" }]);
      await testarFonte(f);
      depoisDeLigar(f, true);
    }, "btn sm pri");
    guardar.dataset.acao = "guardar-" + f.id;
    campo.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); guardar.click(); } });
    const linhaBotoes = elem("div", { estilo: "display:flex;gap:8px;flex-wrap:wrap;margin-top:10px" }, guardar,
      botao("Cancelar", () => { fonteAberta = null; preencherFontes(caixa, "[data-acao='abrir-" + f.id + "']"); }, "btn sm q"));
    if (tem) {
      const tirar = botao("Tirar a chave", async (ev) => {
        const b = ev.currentTarget;
        if (!(await window.KW.confirmar({ titulo: "Tirar a chave da " + f.nome + "?", texto: f.sem + " A chave é apagada do cofre; para voltar, cole de novo.", botao: "Tirar a chave", perigo: true }))) return;
        b.disabled = true;
        try { await api("DELETE", "/api/fontes/" + f.id); }
        catch (e) { b.disabled = false; toast("Não consegui tirar: " + e.message); return; }
        fonteAberta = null; delete testes[f.id];
        fontesMotor = (Array.isArray(fontesMotor) ? fontesMotor : []).filter((x) => x.id !== f.id);
        preencherFontes(caixa, "[data-acao='abrir-" + f.id + "']");
        anunciar("Chave da " + f.nome + " tirada.");
        depoisDeLigar(f, false);
      }, "btn sm q");
      tirar.style.color = "var(--dn)";
      linhaBotoes.append(tirar);
    }
    const ajuda = elem("p", { id: id + "-ajuda", classe: "d", estilo: "margin-top:6px" }, f.como + " ",
      elem("a", { href: f.link, target: "_blank", rel: "noopener noreferrer", texto: "Abrir " + new URL(f.link).hostname.replace(/^www\./, "") }));
    return elem("div", { classe: "sw", estilo: "display:block" },
      elem("label", { classe: "field", for: id, estilo: "margin-bottom:0" }, elem("span", { texto: "Chave da " + f.nome }), campo),
      ajuda, erroCampo, linhaBotoes);
  }
  async function testarFonte(f) {
    if (testando.has(f.id)) return;
    testando.add(f.id);
    const redesenhar = () => { const c = document.getElementById("tw-fontes"); if (c) preencherFontes(c); };
    redesenhar();
    anunciar("Testando a chave da " + f.nome + ".");
    let r;
    try { r = await api("POST", "/api/fontes/testar", { id: f.id }); }
    catch (e) { r = { ok: false, erro: e.message }; }
    testando.delete(f.id);
    const valor = (v, m) => (m === "BRL" ? brl(v) : "US$ " + Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    const quando = (iso) => { if (!iso) return ""; const d = new Date(iso); return ", de " + d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
    // "Espere" não apaga o resultado anterior: só avisa.
    if (r.erro === "espere") { anunciar(erroDaFonte(f.nome, "espere")); toast(erroDaFonte(f.nome, "espere")); redesenhar(); return; }
    testes[f.id] = r.ok
      ? { ok: true, texto: "Funcionando: " + String(r.ativo).replace(/-USD$/, "") + " a " + valor(r.preco, r.moeda) + quando(r.hora) + "." }
      : { ok: false, texto: erroDaFonte(f.nome, r.erro) };
    redesenhar();
    anunciar(f.nome + ": " + testes[f.id].texto);
  }
  /** Com fonte nova (ou sem ela), o que dependia dela é buscado de novo. */
  function depoisDeLigar(f, ligada) {
    if (f.id === "brapi-cotacao") { agendaProv = null; historico = null; disciplina = null; }
    if (f.id === "coingecko-usd") temChaveCripto = ligada;
    precosCache.clear(); // gráfico e comparação: "falta a chave" ou "chave recusada" não ficam guardados
    carregar();
  }

  // Apaga no motor tudo o que é da pessoa (carteira, chaves, alertas, avisos, conexões de IA,
  // parte social) e depois o login dela no Firebase. Confirmação forte: digitar APAGAR.
  // ---------- modo guardião ----------
  // Dona: convida, vê quem aceitou, libera ou encerra. Quem acompanha: aceita um código e lê um
  // retrato só de leitura. O que o retrato leva e o que nunca leva está em src/worker/guardiao.js.
  let guardioes = null, acompanho = null, codigoNovo = null, guardiaoFoco = null;
  const dataHora = (ms) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const MOSTRA = "o que você tem (ativo e quantidade), o total da última foto da carteira, os DARFs em aberto (valor e vencimento) e quando vence cada título de renda fixa (só o tipo e a data)";
  function buscarGuardiao() {
    guardioes = "carregando"; acompanho = "carregando";
    const desenhar = () => { const c = document.getElementById("tw-guardiao"); if (c) preencherGuardiao(c); };
    api("GET", "/api/guardiao").then((j) => { guardioes = j.guardioes || []; }).catch((e) => { guardioes = { erro: e.message }; }).then(desenhar);
    api("GET", "/api/guardiao/acompanho").then((j) => { acompanho = j.carteiras || []; }).catch((e) => { acompanho = { erro: e.message }; }).then(desenhar);
  }
  function quadroGuardiao() {
    if (!usuario || !ST.real || ST.r !== "dados") return;
    const main = document.getElementById("main");
    if (!main || main.querySelector("#tw-guardiao")) return;
    const caixa = elem("section", { id: "tw-guardiao", classe: "surf", estilo: "margin-top:14px", "aria-labelledby": "tw-guardiao-t" });
    const antes = main.querySelector("#tw-apagar-conta");
    if (antes) antes.before(caixa); else main.append(caixa);
    if (guardioes === null || acompanho === null) buscarGuardiao();
    preencherGuardiao(caixa);
  }
  /** Faz o pedido com o botão travado; depois relê tudo e devolve o foco. */
  async function acaoGuardiao(botaoUsado, fazer, foco) {
    if (botaoUsado) botaoUsado.disabled = true;
    try { const r = await fazer(); guardiaoFoco = foco; buscarGuardiao(); return r; }
    catch (e) { toast("O motor não aceitou: " + e.message); if (botaoUsado && botaoUsado.isConnected) botaoUsado.disabled = false; return null; }
  }
  const linhaG = (...filhos) => elem("div", { estilo: "padding:12px 0;border-bottom:1px solid var(--line)" }, ...filhos);
  const botoesG = (...b) => elem("div", { classe: "row wrap", estilo: "gap:6px;margin-top:8px" }, ...b);
  function preencherGuardiao(caixa) {
    const titulo = elem("div", { classe: "hd" }, elem("h2", { id: "tw-guardiao-t", texto: "Modo guardião", tabindex: "-1" }));
    if (guardioes === "carregando" || acompanho === "carregando" || guardioes === null) { carregando(caixa, "Modo guardião"); caixa.querySelector("h2").id = "tw-guardiao-t"; return; }
    const filhos = [titulo, elem("p", { classe: "sub small", estilo: "margin-top:2px", texto: "Uma pessoa de confiança acompanha a sua carteira, só lendo: " + MOSTRA + ". Essa pessoa nunca vê suas chaves, seus lançamentos, o preço médio nem as razões que você anotou, e não muda nada." })];

    // Lado da dona.
    filhos.push(elem("h3", { estilo: "margin-top:16px", texto: "Quem acompanha você" }));
    if (guardioes.erro) filhos.push(elem("div", { classe: "banner off", role: "alert", estilo: "align-items:center;justify-content:space-between;flex-wrap:wrap" },
      elem("span", { texto: "Não consegui ler: " + guardioes.erro }), botao("Tentar de novo", () => { buscarGuardiao(); })));
    else {
      const visiveis = guardioes.filter((g) => g.estado !== "expirou" || g.expira > Date.now() - 7 * 86400000);
      if (!visiveis.length) filhos.push(elem("p", { classe: "sub small", texto: "Ninguém por enquanto." }));
      for (const g of visiveis) {
        const quem = g.nome || "Convite";
        if (g.estado === "convidado") {
          const cancelar = botao("Cancelar convite", () => acaoGuardiao(cancelar, () => api("DELETE", "/api/guardiao/" + g.id), "h2"), "btn sm q");
          filhos.push(linhaG(elem("b", { texto: "Convite em aberto" }), elem("p", { classe: "sub small", texto: "Vale até " + dataHora(g.expira) + ". Ainda ninguém aceitou." }), botoesG(cancelar)));
        } else if (g.estado === "aceito") {
          const liberar = botao("Liberar acesso", async () => {
            const ok = !(window.KW && window.KW.confirmar) || await window.KW.confirmar({ titulo: "Liberar o acesso para " + quem + "?", texto: quem + (g.email ? " (" + g.email + ")" : "") + " vai ver " + MOSTRA + ". Dá para encerrar a qualquer hora.", botao: "Liberar" });
            if (ok) acaoGuardiao(liberar, () => api("POST", "/api/guardiao/" + g.id + "/liberar"), "h2");
          }, "btn sm pri");
          const recusar = botao("Recusar", () => acaoGuardiao(recusar, () => api("DELETE", "/api/guardiao/" + g.id), "h2"), "btn sm q");
          filhos.push(linhaG(elem("div", { classe: "banner sig", estilo: "display:block;margin:0" },
            elem("b", { texto: quem + " aceitou o seu convite" }),
            elem("p", { classe: "small", estilo: "margin-top:4px", texto: g.email ? "Login com o e-mail " + g.email + ", confirmado pelo Google. Libere só se reconhecer a pessoa e o e-mail." : "O login dessa pessoa não tem um e-mail confirmado. Libere só se tiver certeza de quem é." }),
            elem("p", { classe: "small", estilo: "margin-top:4px", texto: "Ao liberar, essa pessoa passa a ver " + MOSTRA + "." }),
            botoesG(liberar, recusar))));
        } else if (g.estado === "liberado") {
          const encerrar = botao("Encerrar acesso", async () => {
            const ok = !(window.KW && window.KW.confirmar) || await window.KW.confirmar({ titulo: "Encerrar o acesso de " + quem + "?", texto: "A pessoa deixa de ver a sua carteira na hora. Para voltar, é preciso um convite novo.", botao: "Encerrar", perigo: true });
            if (ok) acaoGuardiao(encerrar, () => api("DELETE", "/api/guardiao/" + g.id), "h2");
          }, "btn sm q", "Encerrar o acesso de " + quem);
          filhos.push(linhaG(elem("b", { texto: quem }), elem("p", { classe: "sub small", texto: (g.email ? g.email + ". " : "") + "Acompanha desde " + dataHora(g.liberado) + ". " + (g.ultimoAcesso ? "Última leitura: " + dataHora(g.ultimoAcesso) + "." : "Ainda não leu.") }), botoesG(encerrar)));
        } else {
          const porque = g.estado === "expirou" || g.encerradoPor === "prazo" ? "Convite venceu sem ninguém aceitar." : (quem + ": acesso encerrado" + (g.encerradoPor === "guardiao" ? " pela própria pessoa" : "") + (g.encerrado ? " em " + dataHora(g.encerrado) : "") + ".");
          filhos.push(linhaG(elem("p", { classe: "sub small", texto: porque })));
        }
      }
      if (codigoNovo) {
        const copiar = botao("Copiar código", async () => { try { await navigator.clipboard.writeText(codigoNovo.codigo); toast("Código copiado."); } catch { toast("Não consegui copiar; selecione o código."); } }, "btn sm");
        const link = location.origin + "/?guardiao=" + codigoNovo.codigo + "#dados";
        const msg = "Criei um convite para você acompanhar a minha carteira no Koiward, só lendo. Abra " + link + " ou, no app, em Dados > Modo guardião, use o código " + codigoNovo.codigo + " até " + dataHora(Date.parse(codigoNovo.expira)) + ".";
        const compartilhar = navigator.share ? botao("Compartilhar", async () => { try { await navigator.share({ text: msg }); } catch { /* fechou */ } }, "btn sm")
          : botao("Copiar mensagem com o link", async () => { try { await navigator.clipboard.writeText(msg); toast("Mensagem copiada, com o link que abre o convite."); } catch { toast("Não consegui copiar. " + msg); } }, "btn sm");
        filhos.push(elem("div", { classe: "preview", estilo: "margin-top:12px" },
          elem("p", { classe: "sub small", texto: "Código do convite" }),
          elem("p", { estilo: "font-size:24px;font-weight:600;letter-spacing:.06em;font-variant-numeric:tabular-nums;margin:2px 0 6px", texto: codigoNovo.codigo }),
          elem("p", { classe: "sub small", texto: "Vale 48 horas e serve uma vez. Mande só para quem você quer que acompanhe. Depois que a pessoa aceitar, você confere o nome e o e-mail dela aqui e libera." }),
          botoesG(copiar, compartilhar)));
      }
      const ativos = guardioes.filter((g) => ["convidado", "aceito", "liberado"].includes(g.estado)).length;
      if (ativos < 3 && !codigoNovo) {
        const nome = elem("input", { id: "tw-guardiao-nome", autocomplete: "off", maxlength: "40", value: (usuario.displayName || "").split(" ").slice(0, 2).join(" ") });
        const criar = botao("Criar convite", async () => {
          if (!nome.value.trim()) { if (window.KW) window.KW.erroNoCampo("tw-guardiao-nome", "Diga como você quer aparecer."); else toast("Diga como você quer aparecer."); return; }
          const r = await acaoGuardiao(criar, () => api("POST", "/api/guardiao/convite", { nome: nome.value }), "h2");
          if (r && r.codigo) { codigoNovo = { codigo: r.codigo, expira: r.expira }; const c = document.getElementById("tw-guardiao"); if (c) preencherGuardiao(c); }
        }, "btn sm");
        nome.setAttribute("enterkeyhint", "go");
        nome.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); criar.click(); } });
        filhos.push(elem("div", { estilo: "display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:end;margin-top:12px" },
          elem("label", { classe: "field", estilo: "margin:0" }, elem("span", { texto: "Como você quer aparecer para quem vai acompanhar" }), nome), criar));
      } else if (!codigoNovo) filhos.push(nota("Até 3 pessoas por carteira, contando convites em aberto."));
    }

    // Lado de quem acompanha.
    filhos.push(elem("h3", { estilo: "margin-top:20px", texto: "Carteiras que você acompanha" }));
    if (acompanho && acompanho.erro) filhos.push(elem("div", { classe: "banner off", role: "alert", estilo: "align-items:center;justify-content:space-between;flex-wrap:wrap" },
      elem("span", { texto: "Não consegui ler: " + acompanho.erro }), botao("Tentar de novo", () => { buscarGuardiao(); })));
    else for (const c of acompanho || []) {
      const sair = botao(c.estado === "encerrado" ? "Tirar da lista" : "Deixar de acompanhar", async () => {
        const ok = c.estado === "encerrado" || !(window.KW && window.KW.confirmar) || await window.KW.confirmar({ titulo: "Deixar de acompanhar a carteira de " + c.nomeDono + "?", texto: "Para voltar, " + c.nomeDono + " precisa criar um convite novo.", botao: "Deixar de acompanhar", perigo: true });
        if (ok) acaoGuardiao(sair, () => api("DELETE", "/api/guardiao/acompanho/" + c.id), "h2");
      }, "btn sm q", (c.estado === "encerrado" ? "Tirar da lista a carteira de " : "Deixar de acompanhar a carteira de ") + c.nomeDono);
      if (c.estado !== "liberado") {
        const txt = c.estado === "aguardando" ? "Você aceitou. Falta " + c.nomeDono + " liberar o acesso." : c.estado === "encerrado" ? c.nomeDono + " encerrou o acesso, ou a conta não existe mais." : "Não consegui ler agora: " + (c.erro || "tente de novo mais tarde.");
        filhos.push(linhaG(elem("b", { texto: c.nomeDono }), elem("p", { classe: "sub small", texto: txt }), botoesG(sair)));
        continue;
      }
      const partes = [elem("b", { texto: c.nomeDono }), elem("p", { classe: "sub small", texto: "Só leitura. Lido agora, " + dataHora(c.lidoEm) + "." })];
      if (c.foto) partes.push(elem("p", { classe: "money", estilo: "margin-top:8px", texto: "Total na última foto da carteira, em " + dataBr(c.foto.data) + ": " + brl(c.foto.valor) }));
      if (c.posicoes.length) partes.push(elem("ul", { estilo: "list-style:none;margin:8px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:6px 14px" },
        c.posicoes.map((p) => elem("li", { classe: "small", estilo: "font-variant-numeric:tabular-nums" }, elem("b", { texto: p.ativo }), " " + fmtQtd(p.quantidade)))));
      else partes.push(elem("p", { classe: "sub small", estilo: "margin-top:6px", texto: "Nenhuma posição na carteira." }));
      if (c.darfs && c.darfs.length) for (const d of c.darfs) partes.push(elem("p", { classe: "small money" + (d.vencido ? " dn" : ""), estilo: "margin-top:6px", texto: "DARF de " + d.oQue + ": " + brl(d.valor) + (d.vencido ? ", venceu em " : ", vence em ") + dataBr(d.vence) + "." }));
      else if (c.darfs) partes.push(elem("p", { classe: "sub small", estilo: "margin-top:6px", texto: "Nenhum DARF em aberto." }));
      for (const r of c.rendaFixa || []) partes.push(elem("p", { classe: "small", estilo: "margin-top:4px", texto: r.tipo + " vence em " + dataBr(r.vencimento) + "." }));
      for (const a of c.avisos || []) partes.push(nota(a));
      partes.push(botoesG(sair));
      filhos.push(linhaG(...partes));
    }
    if (!acompanho?.erro && !(acompanho || []).length) filhos.push(elem("p", { classe: "sub small", texto: "Nenhuma por enquanto." }));
    // Aceitar um código.
    // Sem limite de tamanho: a pessoa pode colar a mensagem inteira do convite, e o código sai dela.
    const cod = elem("input", { id: "tw-guardiao-cod", autocomplete: "off", autocapitalize: "characters", autocorrect: "off", spellcheck: "false", enterkeyhint: "next", placeholder: "KG-XXXX-XXXX-XXXX ou a mensagem do convite" });
    // Mesmas letras que o motor usa (sem 0/O, 1/I/L): um código impossível não gasta tentativa.
    const tirarCodigo = () => { const m = cod.value.match(/\bkg[\s-]*([a-hjkmnp-z2-9]{4})[\s-]*([a-hjkmnp-z2-9]{4})[\s-]*([a-hjkmnp-z2-9]{4})(?![a-z0-9])/i); if (m) cod.value = ("KG-" + m[1] + "-" + m[2] + "-" + m[3]).toUpperCase(); return !!m; };
    cod.addEventListener("paste", () => setTimeout(tirarCodigo, 0));
    cod.addEventListener("blur", tirarCodigo);
    const meuNome = elem("input", { id: "tw-guardiao-meu", autocomplete: "off", maxlength: "40", value: (usuario.displayName || "").split(" ").slice(0, 2).join(" ") });
    const aceitar = botao("Aceitar", async () => {
      if (!tirarCodigo()) { if (window.KW) window.KW.erroNoCampo("tw-guardiao-cod", "O código tem o formato KG-XXXX-XXXX-XXXX. Pode colar a mensagem inteira do convite."); else toast("O código tem o formato KG-XXXX-XXXX-XXXX."); return; }
      const r = await acaoGuardiao(aceitar, () => api("POST", "/api/guardiao/aceitar", { codigo: cod.value, nome: meuNome.value }), "h2");
      if (r) { codigoDoLink = null; toast("Pronto. Falta " + r.nomeDono + " liberar o acesso."); }
    }, "btn sm");
    meuNome.setAttribute("enterkeyhint", "go");
    if (codigoDoLink) {
      // Um redesenho da tela (cotação que chegou, por exemplo) desenha o campo de novo: o código continua nele.
      cod.value = codigoDoLink;
      cod.addEventListener("input", () => { codigoDoLink = null; }, { once: true });
      if (!conviteAvisado) { conviteAvisado = true; setTimeout(() => { meuNome.scrollIntoView({ block: "center" }); meuNome.focus(); }, 0); toast("Código do convite pronto. Confira seu nome e toque em Aceitar."); }
    }
    cod.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (tirarCodigo()) meuNome.focus(); else aceitar.click(); } });
    meuNome.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); aceitar.click(); } });
    filhos.push(elem("p", { classe: "sub small", estilo: "margin-top:12px", texto: "Recebeu um código? Quem convidou vê o nome abaixo e o e-mail do seu login antes de liberar." }),
      elem("div", { estilo: "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;align-items:end;margin-top:8px" },
        elem("label", { classe: "field", estilo: "margin:0" }, elem("span", { texto: "Código" }), cod),
        elem("label", { classe: "field", estilo: "margin:0" }, elem("span", { texto: "Seu nome para quem convidou" }), meuNome),
        elem("div", {}, aceitar)));
    filhos.push(nota("O Koiward não sugere comprar nem vender, nem para quem acompanha."));
    caixa.replaceChildren(...filhos);
    if (guardiaoFoco) { const f = guardiaoFoco; guardiaoFoco = null; focar(caixa, f); }
  }

  // ---------- apagar a conta inteira (em Ajustes) ----------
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
    p1.textContent = "Apaga para sempre tudo o que o Koiward guarda de você: lançamentos, carteiras, metas, alertas, chaves de fontes e de IA, conexões de IA, avisos, a parte social (perfil, círculos que você criou, o que escreveu e as amizades), o modo guardião (quem acompanha você deixa de ver, e você deixa de acompanhar) e o seu login. Não dá para desfazer. Se quiser guardar uma cópia, baixe a planilha na página da Carteira antes.";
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
      try { if ("caches" in window) await caches.delete("koiward-compartilhado"); } catch { /* segue */ }
      if (!semLogin) { try { await auth.mod.signOut(auth.instancia); } catch { /* segue */ } }
      // Folha do app no lugar do alerta do navegador; qualquer saída leva ao início.
      if (window.KW) await window.KW.confirmar(semLogin
        ? { titulo: "Conta apagada", texto: "Os seus dados e o seu login no Koiward não existem mais.", botao: "Ir para o início", sozinho: true }
        : { titulo: "Dados apagados", texto: "O login do Google no Koiward continuou. Se entrar de novo, começa uma conta vazia. Para tirar o acesso do Koiward à sua conta Google, vá nas configurações da conta Google, em apps de terceiros conectados.", botao: "Ir para o início", sozinho: true });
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
  if (principal) new MutationObserver(() => { seletorCarteira(); quadroBusca(); quadroHistorico(); quadroProventos(); quadroAgenda(); quadroCalendario(); quadroMetas(); quadroRendaFixa(); quadroBens(); quadroSimuladas(); quadroEspelho(); quadroDisciplina(); quadroRever(); quadroDolar(); quadroSetor(); quadroEstresse(); quadroTaxas(); quadroLancamentos(); quadroSimular(); quadroPrecos(); quadroComparar(); quadroFund(); quadroFiltro(); quadroRazoes(); quadroImportar(); quadroPlanilha(); quadroIR(); quadroDeclaracao(); quadroExportar(); quadroFontes(); quadroIA(); quadroResumo(); quadroConversa(); quadroGuardiao(); quadroApagarConta(); }).observe(principal, { childList: true });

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
  /** Liga os avisos neste aparelho no mesmo toque em que a pessoa escolheu um aviso (pede a permissão se ainda não pediu). */
  // Nada aqui pode prender o botão: cada espera tem prazo (o pedido do navegador pode ficar sem resposta).
  const comPrazo = (p, ms, sobra) => Promise.race([p, new Promise((ok) => setTimeout(() => ok(sobra), ms))]);
  async function garantirPush() {
    if (!CFG.vapidPublica || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "sem";
    if (Notification.permission === "denied") return "negado";
    try {
      if (Notification.permission !== "granted") {
        const resp = await comPrazo(Notification.requestPermission(), 20000, "default"); // pedido sai já, ainda dentro do toque
        if (resp === "denied") return "negado";
        if (resp !== "granted") return "pendente"; // fechou ou ignorou o pedido: não é bloqueio
      }
      const insc = await comPrazo((async () => {
        const reg = await navigator.serviceWorker.ready;
        return (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deB64(CFG.vapidPublica) }));
      })(), 8000, null);
      if (!insc) return "erro";
      await comPrazo(enviarInscricao(insc), 8000, null);
      return "ok";
    } catch { return "erro"; }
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
      // Outra pessoa entrou (em outra aba, sem recarregar): começa do zero, nada da anterior segue na memória.
      if (usuario && u && u.uid !== usuario.uid) { location.reload(); return; }
      // Quem estava dentro saiu (por aqui ou por fora): um arquivo compartilhado à espera não fica para o próximo.
      if (usuario && !u) {
        try { if ("caches" in window) caches.delete("koiward-compartilhado"); } catch { /* segue */ }
        if (ST.cfg) { ST.cfg.aporteUltimo = null; ST.cfg.aporteDono = null; ST.cfg.estresse = null; if (window.TW.save) window.TW.save(); }
        estresse = { sel: "tudo10", choques: null }; codigoDoLink = null;
      }
      usuario = u;
      if (u) { ST.user = { nome: u.displayName || "", email: u.email || "" }; mostrarFaixa("Carregando os seus dados…"); carregar(); }
      else { for (const k of Object.keys(resumoCache)) delete resumoCache[k]; simuladas = null; geracaoSim++; cotandoSim.clear(); conversaHist.length = 0; rascunhoPergunta = ""; estadoIA = null; rascunhoIA = null; ST.state = "login"; render(); mostrarFaixa(""); }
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
    if ("logout" in d && usuario) {
      ev.stopImmediatePropagation();
      // As listas ficam guardadas na conta; o aparelho não guarda as de quem saiu.
      if (listasPedidas === listasNaConta) { ls.tirar(LS_LISTAS); ls.tirar(LS_DONO); ls.tirar(LS_PENDENTE); }
      ST.cfg.alvos = null; ST.cfg.tol = null; ST.cfg.aporteUltimo = null; ST.cfg.aporteDono = null; ST.cfg.estresse = null; if (window.TW.save) window.TW.save(); // os alvos estão na conta; o último aporte é de quem saiu
      try { if ("caches" in window) await caches.delete("koiward-compartilhado"); } catch { /* segue */ }

      await auth.mod.signOut(auth.instancia); location.reload(); return;
    }
    if (!usuario) return; // sem login, o protótipo segue sozinho, só neste aparelho

    if (d.saved === "Operação lançada") {
      // A folha só fecha quando o motor aceita; se recusar, o que a pessoa digitou fica e o erro diz como resolver.
      ev.stopImmediatePropagation();
      ev.preventDefault();
      const tipo = { c: "compra", v: "venda" }[(document.querySelector("[data-tp][aria-pressed=true]") || { dataset: {} }).dataset.tp || "c"];
      const campo = (id) => document.getElementById(id);
      const ativo = (campo("ftk").value || "").trim().toUpperCase();
      const quantidade = num(campo("fq").value), preco = num(campo("fp").value);
      const taxas = campo("ftaxa") && campo("ftaxa").value.trim() ? num(campo("ftaxa").value) : 0;
      const data = campo("fdt").value;
      const razao = (campo("fporque") && campo("fporque").value.trim()) || undefined;
      const carteira = (campo("fconta") && campo("fconta").dataset.real && campo("fconta").value) || carteiraDeLancar();
      const F = window.KW;
      if (!tipo) { toast("Por enquanto, só compra e venda vão para a sua carteira."); return; }
      if (!/^[A-Z0-9.\-^=_]{1,24}$/.test(ativo)) return F ? F.erroNoCampo("ftk", "Escolha o ativo na lista ou escreva o código, como PETR4.") : toast("Escolha o ativo.");
      if (!(quantidade > 0)) return F ? F.erroNoCampo("fq", "Diga a quantidade, maior que zero.") : toast("Diga a quantidade.");
      if (!(preco > 0)) return F ? F.erroNoCampo("fp", "Diga o preço por unidade, maior que zero.") : toast("Diga o preço.");
      if (!(taxas >= 0)) return F ? F.erroNoCampo("ftaxa", "As taxas não podem ser negativas. Deixe vazio se não houve.") : toast("Taxas inválidas.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return F ? F.erroNoCampo("fdt", "Escolha a data da operação.") : toast("Escolha a data.");
      const a = garantirAtivo(ativo);
      const texto = b.textContent;
      b.disabled = true; b.textContent = "Lançando…";
      try {
        const r = await api("POST", "/api/lancamentos", { ativo, tipo, quantidade, preco, data, taxas, moeda: moedaDe(a), carteira, razao });
        lancamentosDe.delete(ativo);
        if (razao) resetNotas();
        if (F) F.lancou({ ativo, tipo, quantidade, preco, data, taxas, carteira, id: r.id, moeda: moedaDe(a) });
        else { window.TW.fechar(); toast("Lançado."); }
        carregar();
      } catch (e) {
        b.disabled = false; b.textContent = texto;
        if (F) F.erroAoLancar(e, { ativo, tipo, quantidade, carteira });
        else toast("O motor não aceitou: " + e.message);
      }
      return;
    }
    if (d.saved === "Alerta criado") {
      ev.stopImmediatePropagation();
      ev.preventDefault();
      const lado = (document.querySelector("#alk [aria-pressed=true]") || { dataset: {} }).dataset.alk || "abaixo";
      let ativo = (document.getElementById("alt").value || "").trim().toUpperCase();
      if (ativo === "USD" || ativo === "DOLAR" || ativo === "DÓLAR") ativo = "USDBRL"; // "Vigiar o dólar" escrevia USD
      const limite = num(document.getElementById("alv").value);
      const F = window.KW;
      if (!["abaixo", "acima", "var", "pm"].includes(lado)) { toast("Por enquanto, o motor avisa acima ou abaixo de um preço, por variação desde agora ou abaixo do preço médio."); return; }
      if (!ativo) return F ? F.erroNoCampo("alt", "Escolha o ativo na lista, ou USD para o dólar.") : toast("Escolha o ativo.");
      const ehCripto = garantirAtivo(ativo).m === "Cripto";
      const texto = b.textContent;
      b.disabled = true; b.textContent = "Criando…";
      // A variação conta do preço de agora: se este código ainda não tem cotação na tela, busca.
      if ((lado === "var" || lado === "pm") && !(A[ativo] && A[ativo].real)) await cotar([ativo]);
      const conta = contaDoAlerta(ativo, lado, limite);
      if (conta.erro) { b.disabled = false; b.textContent = texto; return F ? F.erroNoCampo("alv", conta.erro) : toast(conta.erro); }
      const pedidos = conta.pedidos;
      const criados = [];
      try {
        // Cripto aparece em dólar no app, então o alerta também é em dólar (BTC-USD no motor).
        for (const [l, v] of pedidos) {
          const r = await api("POST", "/api/alertas", { ativo: ehCripto && !ativo.endsWith("-USD") ? ativo + "-USD" : ativo, lado: l, limite: v });
          if (r && r.id) criados.push(r.id);
        }
        window.TW.fechar();
        const restam = criados.slice();
        const desfazer = restam.length ? async () => {
          const total = restam.length;
          try {
            while (restam.length) { await api("DELETE", "/api/alertas/" + encodeURIComponent(restam[0])); restam.shift(); }
            toast(total > 1 ? "Alertas desfeitos." : "Alerta desfeito.");
          } catch (e2) { toast("Não consegui desfazer " + (total === 1 ? "o alerta" : restam.length === total ? "os alertas" : "um dos alertas") + ": " + e2.message + ". Apague na lista de alertas."); }
          finally { carregar(); }
        } : null;
        const nome = ativo.replace(/-USD$/, "");
        // Um aviso só, para o Desfazer não ser coberto por outro aviso logo depois.
        const extra = ehCripto && !temChaveCripto ? " Sem a sua chave do CoinGecko, avisa só com o Koiward aberto."
          : ativo === "USDBRL" ? " Com o app fechado, usa a PTAX do dia útil anterior (Ipeadata)." : "";
        toast((pedidos.length > 1 ? "Alertas criados: " : "Alerta criado: ") + nome + " " + pedidos.map(([l, v]) => (l === "acima" ? "acima de " : "abaixo de ") + precoAlerta(v)).join(" e ") + "." + extra, desfazer);
        carregar();
      } catch (e) {
        // Se o primeiro de dois foi criado e o segundo falhou, tira o primeiro: tudo ou nada.
        const desfeitos = await Promise.allSettled(criados.map((id) => api("DELETE", "/api/alertas/" + encodeURIComponent(id))));
        const ficou = desfeitos.some((x) => x.status === "rejected");
        if (criados.length) carregar();
        b.disabled = false; b.textContent = texto;
        const msg = "Não consegui criar o alerta: " + e.message + "." + (ficou ? " Um dos dois avisos ficou criado; confira na lista de alertas antes de tentar de novo." : "");
        if (F) F.erroNaFolha(msg, ficou ? null : "Tentar de novo", ficou ? null : () => b.click());
        else toast("O motor não aceitou o alerta: " + e.message + (ficou ? " Um dos avisos ficou criado." : ""));
      }
      return;
    }
    if (d.open === "desd" && usuario && ST.real) { // desdobramento ou grupamento: uma folha e o motor refaz a história
      ev.stopImmediatePropagation(); ev.preventDefault();
      const t = String(d.t || "").toUpperCase();
      const r = await window.KW.formulario({
        titulo: "Desdobramento ou grupamento de " + t,
        texto: "Os lançamentos de " + t + " antes da data passam a contar na quantidade nova. O custo total não muda, então o preço médio e o imposto continuam certos.",
        campos: [
          { id: "tipo", rotulo: "O que houve", tipo: "escolha", valor: "desd", opcoes: [["desd", "Desdobramento"], ["grup", "Grupamento"]],
            aoMudar: (v) => { const f = window.KW.formularioAberto; if (f) { f.definir("de", v.tipo === "desd" ? "1" : "10"); f.definir("para", v.tipo === "desd" ? "2" : "1"); } } },
          { id: "de", rotulo: "Cada", tipo: "numero", valor: "1", obrigatorio: true, validar: (v) => (Number.isInteger(v) && v >= 1 && v <= 1000 ? "" : "Use um número inteiro, como 1 ou 10.") },
          { id: "para", rotulo: "virou", tipo: "numero", valor: "2", obrigatorio: true, dica: "Ex.: cada 1 virou 2 (desdobramento) ou cada 10 virou 1 (grupamento).",
            validar: (v, todos) => (!(Number.isInteger(v) && v >= 1 && v <= 1000) ? "Use um número inteiro, como 1 ou 2." : v === todos.de ? "Os dois números iguais não mudam nada." : "") },
          { id: "data", rotulo: "A partir de (data ex)", tipo: "data", obrigatorio: true, faltou: "Diga a data ex: o primeiro dia em que a ação negociou na quantidade nova.",
            validar: (v) => (v > hoje() ? "A data ex ainda não chegou." : ""), dica: "O primeiro dia em que a ação já negociou na quantidade nova. Compras e vendas desse dia em diante não mudam." },
        ],
        botao: "Aplicar a " + t, erro: "O motor não aceitou",
        enviar: async (v) => ({ ...v, res: await api("POST", "/api/lancamentos/desdobramento", { ativo: t, de: v.de, para: v.para, data: v.data }) }),
      });
      if (!r) return;
      await depoisDeMudar(t);
      const fmtQ = (q) => Number(q).toLocaleString("pt-BR", { maximumFractionDigits: 6 });
      // Alertas de preço do ativo que ainda estão ligados: a pessoa escolhe quais acompanham a proporção nova.
      const deP = Number(r.de), paraP = Number(r.para);
      const als = (ST.rAl || []).filter((x) => x.ativo === t && x.armado !== false && (x.lado === "abaixo" || x.lado === "acima"));
      let ajustados = [], ajuste = null;
      if (als.length && window.KW) {
        const esc = window.TW.esc, preco = (v) => window.TW.cur(t) + Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 8 : 2 });
        const escolhidos = new Set(als.map((x) => String(x.id)));
        const marcar = (e) => { const c = e.target.closest && e.target.closest("[data-ajal]"); if (c) { if (c.checked) escolhidos.add(c.dataset.ajal); else escolhidos.delete(c.dataset.ajal); } };
        document.addEventListener("change", marcar);
        const zonaId = String((zonas[t] || {}).alerta || "");
        const linhas = als.map((x) => '<label class="sw" style="cursor:pointer"><div><div class="t">' + (String(x.id) === zonaId ? "Zona de compra" : x.lado === "abaixo" ? "Abaixo de" : "Acima de") +
          '</div><div class="d money">' + esc(preco(x.limite)) + " → " + esc(preco(Math.round((x.limite * deP / paraP) * 1e8) / 1e8)) + '</div></div><input type="checkbox" checked data-ajal="' + esc(String(x.id)) + '" aria-label="Ajustar este alerta"></label>').join("");
        const resp = await window.KW.confirmar({ titulo: "Ajustar os alertas de " + t + "?", texto: "Eles estão no preço de antes do " + (paraP > deP ? "desdobramento" : "grupamento") + ". Marque os que devem acompanhar a proporção nova (cada " + deP + " virou " + paraP + ").",
          html: '<div style="margin:0 0 14px">' + linhas + "</div>", botao: "Ajustar os marcados", cancelar: "Deixar como estão" });
        document.removeEventListener("change", marcar);
        if (resp && escolhidos.size) {
          try { ajuste = await api("POST", "/api/alertas/ajustar", { ativo: t, de: deP, para: paraP, ids: [...escolhidos] }); ajustados = ajuste.ajustados || []; await carregar(); }
          catch (e) { ajustados = []; toast("Não consegui ajustar os alertas: " + e.message); }
        }
      }
      const sobra = als.length - ajustados.length;
      const aviso = sobra ? " " + (sobra > 1 ? sobra + " alertas de preço continuam" : "Um alerta de preço continua") + " no valor de antes." : ajustados.length ? " Alertas ajustados." : "";
      toast(t + ": " + r.res.ajustados + (r.res.ajustados > 1 ? " lançamentos ajustados" : " lançamento ajustado") + ". Agora você tem " + fmtQ(r.res.quantidade) + "." + aviso, async () => {
        // Primeiro o desdobramento; os alertas só voltam se ele voltou.
        try { await api("DELETE", "/api/lancamentos/desdobramento/" + r.res.id); }
        catch (e) { toast("Não consegui desfazer: " + e.message); return; }
        if (ajustados.length) {
          try { await api("POST", "/api/alertas/ajustar", { ativo: t, restaurar: ajustados.map((x) => ({ id: x.id, limite: x.antes })), zona: ajuste && ajuste.zonaAntes }); }
          catch (e) { toast("O desdobramento foi desfeito, mas os alertas não voltaram: " + e.message); depoisDeMudar(t); return; }
        }
        toast("Desfeito: " + t + " voltou como era" + (ajustados.length ? ", com os alertas." : ".")); depoisDeMudar(t);
      });
      return;
    }
    if ("alvsave" in d && usuario && ST.real) { // alvos guardados na conta, com Desfazer
      ev.stopImmediatePropagation(); ev.preventDefault();
      const v = lerAlvosDaFolha();
      if (v.erro) {
        const [campo, msg] = v.erro;
        if (campo && !campo.id) campo.id = "kw-al-" + Math.random().toString(36).slice(2, 7);
        if (campo && window.KW) window.KW.erroNoCampo(campo.id, msg); else toast(msg);
        return;
      }
      const bt = ev.target.closest("[data-alvsave]");
      const antes = { classes: ST.cfg.alvos ? { ...ST.cfg.alvos } : null, ativos: ST.cfg.tol ? JSON.parse(JSON.stringify(ST.cfg.tol)) : {} };
      if (bt) bt.disabled = true;
      try {
        aplicarAlvos(await api("PUT", "/api/alvos", v));
        window.TW.fechar(); render();
        const n = Object.keys(v.ativos).length;
        toast("Alvos guardados na sua conta" + (n ? ", com " + n + (n > 1 ? " ativos" : " ativo") + " por faixa" : "") + ".", async () => {
          try {
            const r = antes.classes ? await api("PUT", "/api/alvos", antes) : await api("PUT", "/api/alvos", { classes: null, ativos: antes.ativos });
            aplicarAlvos(r); render(); toast("Alvos de antes de volta.");
          } catch (e) { toast("Não consegui desfazer: " + e.message); }
        });
      } catch (e) { if (bt) bt.disabled = false; toast("O motor não aceitou: " + e.message); }
      return;
    }
    if (d.zona) { // Zona de compra: guardada na conta, com um alerta de verdade no topo da faixa
      ev.stopImmediatePropagation();
      const t = d.zona, bt = ev.target.closest("[data-zona]");
      const ler = (id) => { const v = (document.getElementById(id) || {}).value || ""; return v.trim() ? (window.KoiwardBusca ? KoiwardBusca.lerNumero(v) : num(v)) : null; };
      const de = ler("zde"), ate = ler("zate");
      const F = window.KW;
      if (!(ate > 0)) { if (F) F.erroNoCampo("zate", "Diga até que preço a faixa vai, como 42,00."); return; }
      if (de != null && !(de > 0 && de <= ate)) { if (F) F.erroNoCampo("zde", "O começo da faixa precisa ser um preço menor que o fim."); return; }
      const a = garantirAtivo(t);
      if (a.real && a.p > 0 && ate >= a.p) { if (F) F.erroNoCampo("zate", t + " já está abaixo disso (" + window.TW.px(t) + "). Escolha um preço menor que o de agora."); return; }
      bt.disabled = true;
      const L = window.TW.LISTS().find((l) => l.id === "comprar");
      const antes = { tinha: !!(L && L.itens.includes(t)), zona: zonas[t] || null };
      const codigo = mercado(t) === "Cripto" && !t.endsWith("-USD") ? t + "-USD" : t;
      try {
        await api("PUT", "/api/zonas/" + encodeURIComponent(t), { de, ate, codigoAlerta: codigo });
        if (L && !L.itens.includes(t)) L.itens.push(t);
        await carregar();
        const preco = (x) => window.TW.cur(t) + x.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: x < 1 ? 8 : 2 });
        toast((antes.zona ? "Zona trocada" : "Pronto") + ": aviso quando " + t + " chegar a " + preco(ate) + ".", async () => {
          try {
            if (antes.zona) await api("PUT", "/api/zonas/" + encodeURIComponent(t), { de: antes.zona.de, ate: antes.zona.ate, codigoAlerta: codigo });
            else await api("DELETE", "/api/zonas/" + encodeURIComponent(t));
            if (L && !antes.tinha) L.itens = L.itens.filter((x) => x !== t);
            toast("Zona desfeita."); carregar();
          } catch (e) { toast("Não consegui desfazer: " + e.message); }
        });
      } catch (e) { bt.disabled = false; toast("O motor não aceitou: " + e.message); }
      return;
    }
    if (d.alx) { // apagar um alerta real
      ev.stopImmediatePropagation();
      // Apaga na hora e oferece desfazer (cria de novo o mesmo aviso, ligado).
      const al = (ST.rAl || []).find((x) => String(x.id) === String(d.alx));
      try {
        await api("DELETE", "/api/alertas/" + encodeURIComponent(d.alx)); await carregar();
        // Alerta que já disparou não volta: ligado de novo, avisaria outra vez na hora.
        const desfazer = al && al.armado !== false ? async () => {
          try { await api("POST", "/api/alertas", { ativo: al.motor || al.ativo, lado: al.lado, limite: +al.limite, ...(al.aceitaDuvida ? { aceitaDuvida: true } : {}) }); toast("Alerta de volta."); carregar(); }
          catch (e) { toast("Não consegui desfazer: " + e.message); }
        } : null;
        toast("Alerta de " + (al ? al.ativo : "") + " apagado.", desfazer);
      }
      catch (e) { toast("Não consegui apagar: " + e.message); }
      return;
    }
    if ("obdone" in d) { // primeiro uso: as posições marcadas e os alertas ligados vão para o motor
      const lancar = Object.entries(ST.hold || {}).filter(([, h]) => num(h[0]) > 0);
      // Sem preço médio o app não inventa (a cotação de hoje viraria um custo falso no imposto).
      const semPreco = [], falhas = [];
      const md = String(ST.obdesde || "").trim().match(/^(\d{4})-(\d{1,2})$/) || String(ST.obdesde || "").trim().match(/^(\d{1,2})\/(\d{4})$/);
      const mes = md ? (md[1].length === 4 ? md[1] + "-" + md[2].padStart(2, "0") : md[2] + "-" + md[1].padStart(2, "0")) : "";
      const data = /^\d{4}-(0[1-9]|1[0-2])$/.test(mes) && mes < hoje().slice(0, 7) ? mes + "-01" : hoje();
      const naoEntendi = !!String(ST.obdesde || "").trim() && !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes);
      let lancadas = 0;
      for (const [ativo, h] of lancar) {
        const a = garantirAtivo(ativo);
        const preco = window.KoiwardBusca ? KoiwardBusca.lerNumero(String(h[1] || "")) : num(h[1]);
        if (!(preco > 0)) { semPreco.push(ativo); continue; }
        try { await api("POST", "/api/lancamentos", { ativo, tipo: "compra", quantidade: window.KoiwardBusca ? KoiwardBusca.lerNumero(String(h[0])) : num(h[0]), preco, data, moeda: moedaDe(a), carteira: carteiraDeLancar() }); lancadas++; }
        catch { falhas.push(ativo); }
      }
      // Alertas sugeridos que ficaram ligados (só os que o motor guarda: abaixo ou acima de um preço).
      let alertas = 0;
      const sug = (window.TW.obSug ? window.TW.obSug() : []).filter((x) => x[3] && ST.obal[x[0]] !== 0);
      for (const [, , , al] of sug) {
        const cripto = mercado(al.ativo) === "Cripto";
        try { await api("POST", "/api/alertas", { ativo: cripto && !al.ativo.endsWith("-USD") ? al.ativo + "-USD" : al.ativo, lado: al.lado, limite: al.limite }); alertas++; }
        catch { falhas.push("alerta de " + al.ativo); }
      }
      const partes = [];
      if (lancadas) partes.push(lancadas + (lancadas > 1 ? " posições lançadas" : " posição lançada"));
      if (alertas) partes.push(alertas + (alertas > 1 ? " alertas ligados" : " alerta ligado"));
      if (naoEntendi) partes.push("não entendi o mês, então entraram com a data de hoje (dá para corrigir em Carteira)");
      if (semPreco.length) partes.push("sem preço médio, ficaram para lançar em Carteira: " + semPreco.join(", "));
      if (falhas.length) partes.push("o motor não aceitou: " + falhas.join(", "));
      if (partes.length) toast(partes.join(". ").replace(/^./, (c) => c.toUpperCase()) + ".");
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
