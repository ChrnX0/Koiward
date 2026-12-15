// Parte social do Koiward no app: perfil, amigos, círculos, teses, palpites,
// pactos, perguntas cegas e constância. Fala com /api/social (src/worker/social.js).
//
// No modo real, o protótipo mostra na aba Círculos um aviso de "exemplo". Este arquivo
// troca esse aviso pela parte social de verdade, usando as mesmas peças do desenho
// (surf, list, chips, tabs, cbar, a folha de baixo). Nada aqui mostra valor em reais:
// só percentuais, e o que é dos outros chega no fim do dia (18h de Brasília).
(() => {
  "use strict";
  const TW = window.TW, K = () => window.KoiwardApi;
  if (!TW || !TW.abrir) return;
  const { ST, A, toast, esc, ic, nf, CLS } = TW;
  const ORIGEM_APP = "https://koiward.com";
  const CLASSES_SERVIDOR = ["Ações BR", "FIIs", "EUA", "Cripto", "Renda fixa", "Caixa", "Outros"];
  let E = null;          // estado vindo do motor (GET /api/social), ou null
  let carregando = false, erroCarga = "";
  let aba = "circ", circSel = null;
  const close = '<button class="ib" data-close aria-label="Fechar">' + ic("x") + "</button>";
  const masc = (k) => (TW.MASC && TW.MASC[k] ? `<div class="masc-m">${TW.MASC[k]}</div>` : "");
  const SUGESTOES = ["Família", "Amigos da faculdade", "Trabalho", "Clube de investimento"];

  // Código de convite: aceita "KW-ABCD-1234", "abcd1234" ou o link inteiro que a pessoa recebeu.
  // Os códigos usam só A-Z e 2-9, sem 0, O, 1 e I (fáceis de confundir ao ler).
  const LETRA_OK = /[A-HJ-NP-Z2-9]/;
  function lerCodigo(txt) {
    let c = String(txt || "").trim();
    const m = c.match(/[?&]convite=([A-Za-z0-9-]{6,14})/);
    if (m) c = m[1];
    // Texto colado da conversa ("entra aqui: KW-ABCD-2345"): pega só o código.
    else if (/\s/.test(c)) { const k = c.match(/(?:KW-?)?([A-HJ-NP-Z2-9]{4})-?([A-HJ-NP-Z2-9]{4})(?![A-Z0-9])/i); if (k) c = k[1] + k[2]; }
    c = c.replace(/^KW-/i, ""); // o prefixo que o próprio campo mostra
    c = c.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (c.length === 10 && c.startsWith("KW")) c = c.slice(2);
    return c.slice(0, 8);
  }
  const mostrarCodigo = (c) => (c.length > 4 ? `KW-${c.slice(0, 4)}-${c.slice(4)}` : c ? `KW-${c}` : "");

  // Pergunta antes de algo que não volta, numa folha do próprio app (o confirm do navegador
  // é cinza, em inglês em alguns aparelhos e some atrás do teclado no celular).
  let confirmarResolver = null;
  function confirmar(pergunta, botao = "Confirmar") {
    const i = pergunta.indexOf("? ");
    const titulo = i > 0 ? pergunta.slice(0, i + 1) : pergunta, corpo = i > 0 ? pergunta.slice(i + 2) : "";
    if (confirmarResolver) confirmarResolver(false);
    return new Promise((res) => {
      confirmarResolver = res;
      TW.abrir(`<div class="hd"><h2 id="sht">${esc(titulo)}</h2>${close}</div>${corpo ? `<p class="sub small" style="margin-bottom:16px">${esc(corpo)}</p>` : ""}
        <div class="row" style="gap:8px;justify-content:flex-end"><button class="btn" data-kws="confirmar-nao">Cancelar</button><button class="btn" style="background:var(--dnbg);color:var(--dn);border-color:transparent" data-kws="confirmar-sim">${esc(botao)}</button></div>`);
      // O foco vai para Cancelar: Enter não repete a ação que abriu a folha.
      document.querySelector('[data-kws="confirmar-nao"]')?.focus();
    });
  }
  // Fechou a folha pelo X, por Esc ou tocando fora: conta como Cancelar.
  const cancelarConfirmacao = () => { if (confirmarResolver) { const r = confirmarResolver; confirmarResolver = null; r(false); } };
  document.addEventListener("click", (e) => { if (e.target.closest("[data-close]") || e.target.classList?.contains("sheet")) cancelarConfirmacao(); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") cancelarConfirmacao(); }, true);

  // ---------- convite que chegou pelo link (koiward.com/?convite=XXXX) ----------
  try {
    const q = new URLSearchParams(location.search).get("convite");
    if (q && /^[A-Za-z0-9-]{6,14}$/.test(q)) {
      localStorage.setItem("kw-convite", q.toUpperCase());
      history.replaceState(null, "", location.pathname + "#social");
    }
  } catch { /* sem localStorage: o código pode ser digitado */ }

  // ---------- conversa com o motor ----------
  async function api(metodo, caminho, corpo) { return K().api(metodo, "/api/social" + caminho, corpo); }
  async function carregar() {
    if (carregando || !K()?.logado()) return;
    carregando = true;
    try { E = await api("GET", "/"); erroCarga = ""; await depoisDeCarregar(); }
    catch (e) { erroCarga = e.message; }
    finally { carregando = false; desenhar(); }
  }
  async function agir(fn, ok) {
    try { const r = await fn(); if (r?.estado) E = r.estado; else if (r?.perfil !== undefined) E = r; if (ok) toast(ok); desenhar(); return r; }
    catch (e) { toast(e.message.charAt(0).toUpperCase() + e.message.slice(1) + "."); return null; }
  }

  // Depois de carregar: entra no convite guardado, manda o retrato em %, a constância e confere pactos.
  async function depoisDeCarregar() {
    if (!E?.perfil) return;
    const cod = localStorage.getItem("kw-convite");
    if (cod) {
      localStorage.removeItem("kw-convite");
      try { const r = await api("POST", "/entrar", { codigo: cod }); E = r.estado; toast(`Você e ${r.amigo} agora são amigos.` + (r.circulo ? " Você entrou no círculo." : "")); }
      catch (e) { toast("Convite: " + e.message + "."); }
    }
    await mandarRetrato();
    await conferirLancamentos();
  }

  /** Retrato em percentuais: a partir do que a tela da Carteira já calcula. Nunca manda reais. */
  // Classes da carteira em % (o mesmo que vai para o círculo), ou null sem carteira real.
  function classesLocais() {
    let T;
    try { T = TW.totals(); } catch { return null; }
    if (!T || !(T.v > 0) || !ST.real || ST.state === "empty") return null;
    const c = {};
    for (const [k, v] of Object.entries(T.byc)) if (v > 0) { const n = CLASSES_SERVIDOR.includes(k) ? k : "Outros"; c[n] = (c[n] || 0) + v / T.v * 100; }
    for (const k of Object.keys(c)) { c[k] = Math.round(c[k]); if (!c[k]) delete c[k]; }
    const soma = Object.values(c).reduce((x, v) => x + v, 0);
    return soma >= 90 && soma <= 110 ? c : null; // fora disso o retrato não sai, e a prévia também não mostra

  }
  async function mandarRetrato() {
    let T;
    try { T = TW.totals(); } catch { return; }
    if (!T || !(T.v > 0) || !ST.real || ST.state === "empty") return;
    const ativos = {};
    for (const x of T.r.filter((x) => !x.ign && x.v > 0)) ativos[x.t] = x.v / T.v * 100;
    const arred = (o) => { const r = {}; for (const [k, v] of Object.entries(o)) { const n = Math.round(v); if (n > 0) r[k] = n; } return r; };
    const corpo = { classes: classesLocais() || {}, ativos: arred(ativos) };
    const soma = Object.values(corpo.classes).reduce((s, v) => s + v, 0);
    if (soma < 90 || soma > 110) return;
    if (Object.values(corpo.ativos).reduce((s, v) => s + v, 0) < 90) corpo.ativos = {}; // muito ativo pequeno: só classes
    const chave = JSON.stringify(corpo);
    if (localStorage.getItem("kw-retrato") === chave) return;
    try { await api("POST", "/retrato", corpo); localStorage.setItem("kw-retrato", chave); } catch { /* tenta na próxima */ }
  }

  /** Constância (mês com compra = 1) e pactos (venda do ativo antes do prazo = quebrado), pelos lançamentos. */
  async function conferirLancamentos() {
    let lanc;
    try { lanc = (await K().api("GET", "/api/lancamentos")).lancamentos || []; } catch { return; }
    if (lanc.length) {
      const meses = {};
      const primeiro = lanc.map((l) => l.data.slice(0, 7)).sort()[0];
      const hoje = new Date();
      let [a, m] = primeiro.split("-").map(Number);
      for (let i = 0; i < 36 && (a < hoje.getFullYear() || (a === hoje.getFullYear() && m <= hoje.getMonth() + 1)); i++) {
        const k = `${a}-${String(m).padStart(2, "0")}`;
        meses[k] = lanc.some((l) => l.tipo === "compra" && l.data.startsWith(k)) ? 1 : 0;
        m++; if (m === 13) { m = 1; a++; }
      }
      const chave = JSON.stringify(meses);
      if (localStorage.getItem("kw-constancia") !== chave) {
        try { await api("POST", "/constancia", { meses }); localStorage.setItem("kw-constancia", chave); } catch { /* próxima */ }
      }
    }
    for (const c of E.circulos) for (const it of c.itens) {
      if (!it.meu || it.tipo !== "pacto" || it.res !== null) continue;
      const desde = new Date(it.criado_em).toISOString().slice(0, 10);
      const venda = lanc.find((l) => l.tipo === "venda" && l.ativo === it.ativo && l.data >= desde && l.data <= it.dados.ate);
      try {
        if (venda) { const r = await api("POST", `/itens/${it.id}/resultado`, { res: 0, conferido: "app", texto: `Venda de ${it.ativo} lançada em ${dataBr(venda.data)}.` }); E = r.estado; toast(`Pacto de ${it.ativo} marcado como quebrado: tem uma venda lançada em ${dataBr(venda.data)}.`); }
        else if (Date.now() >= it.rever_em) { const r = await api("POST", `/itens/${it.id}/resultado`, { res: 1, conferido: "app", texto: "Nenhuma venda lançada no prazo." }); E = r.estado; toast(`Pacto de ${it.ativo} cumprido. Nenhuma venda até ${dataBr(it.dados.ate)}.`); }
      } catch { /* próxima */ }
    }
  }

  // ---------- pedaços do desenho ----------
  const dataBr = (iso) => String(iso).slice(0, 10).split("-").reverse().join("/");
  const quando = (ts) => new Date(ts).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
  const iniciais = (n) => String(n).split(/\s+/).map((x) => x[0]).join("").slice(0, 2).toUpperCase();
  const av = (p, s = "s") => `<span class="av ${s}" style="--h:${Number(p?.cor) || 200};border-radius:50%" aria-hidden="true">${esc(iniciais(p?.nome || "?"))}</span>`;
  // O protótipo só pinta 4 classes; o servidor tem 7. Sem cor, FIIs e renda fixa sumiam no fundo.
  const COR_EXTRA = { FIIs: "color-mix(in srgb, var(--c1) 55%, var(--c2))", "Renda fixa": "var(--calm)", Outros: "var(--faint)" };
  const cor = (k) => (CLS[k] && CLS[k].c) || COR_EXTRA[k] || "var(--faint)";
  const cbar = (c) => {
    const e = Object.entries(c || {}).filter((x) => x[1] > 0);
    if (!e.length) return '<p class="note" style="margin-top:4px">Ainda sem retrato.</p>';
    return `<div class="cbar" role="img" aria-label="${esc(e.map(([k, v]) => k + " " + v + "%").join(", "))}">${e.map(([k, v]) => `<i style="width:${v}%;background:${cor(k)}"></i>`).join("")}</div>`;
  };
  const legenda = (c) => `<p class="note" style="margin-top:6px">${Object.entries(c || {}).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${esc(k)} ${v}%`).join(" · ")}</p>`;
  const brTxt = (b) => (b == null ? "sem palpites fechados ainda" : TW.brTxt(b));
  const meusCirculos = () => E?.circulos || [];
  const circuloAtual = () => meusCirculos().find((c) => c.id === circSel) || meusCirculos()[0] || null;
  const pontos = (ult) => {
    const meses = [];
    const d = new Date();
    for (let i = 5; i >= 0; i--) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); meses.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`); }
    return `<span class="row" style="gap:4px" aria-label="Aportes dos últimos 6 meses">${meses.map((m) => {
      const v = ult?.[m];
      return `<i title="${m}" style="display:inline-block;width:10px;height:10px;border-radius:50%;${v === 1 ? "background:var(--c1)" : v === 0 ? "border:1.5px solid var(--s3)" : "background:var(--s2)"}"></i>`;
    }).join("")}</span>`;
  };
  const NOMES_TIPO = { tese: "tese", palpite: "palpite", pacto: "pacto", pergunta: "pergunta" };

  // "O outro lado": o melhor argumento contra a tese, escrito por alguém do círculo.
  function outroLado(it) {
    const cs = it.contrapontos || [];
    const meu = cs.find((c) => c.meu);
    const linhas = cs.map((c) => `<div class="row" style="gap:8px;align-items:flex-start;margin-top:8px;padding-left:10px;border-left:2px solid var(--line)">${av(c.meu ? E.perfil : c.autor)}<div style="min-width:0"><div class="note">${c.meu ? "Você" : esc(c.autor?.nome?.split(" ")[0] || "Alguém")}, o outro lado${c.considerado ? ' · <span class="tag live">considerado</span>' : ""}</div><p class="small" style="margin-top:2px">${esc(c.texto)}</p>${it.meu && !c.considerado && it.res === null ? `<button class="btn sm q" style="margin-top:4px" data-kws="considerei" data-id="${it.id}" data-pid="${c.autor?.pid}">Considerei</button>` : ""}${c.pode_tirar && (c.meu || c.autor?.pid) ? `<button class="btn sm q" style="margin-top:4px" data-kws="tirar-contraponto" data-id="${it.id}" data-pid="${c.meu ? "" : c.autor?.pid || ""}">Tirar</button>` : ""}</div></div>`).join("");
    const botao = !it.meu && it.res === null ? `<button class="btn sm" style="margin-top:8px" data-kws="contrapor" data-id="${it.id}">${meu ? "Trocar o seu outro lado" : "Escrever o outro lado"}</button>` : "";
    const vazio = !cs.length && it.meu && it.res === null ? '<p class="note" style="margin-top:6px">Ninguém escreveu o outro lado ainda. Quando alguém escrever, você vê na hora.</p>' : "";
    return linhas + vazio + botao;
  }

  function itemHtml(it) {
    const quem = it.meu ? "Você" : esc(it.autor?.nome?.split(" ")[0] || "Alguém");
    let titulo = `${quem} · ${NOMES_TIPO[it.tipo]}${it.ativo ? " de " + esc(it.ativo) : ""}`;
    let corpo = `<p class="small" style="margin-top:2px;white-space:pre-wrap">${esc(it.texto)}</p>`;
    let rodape = "";
    if (it.tipo === "tese") {
      if (it.dados.mudaria) corpo += `<p class="note" style="margin-top:4px">Mudaria de ideia se: ${esc(it.dados.mudaria)}</p>`;
      corpo += outroLado(it);
      rodape = it.res === null ? `revisão em ${quando(it.rever_em)}` : `revista em ${quando(it.res_em)}: ${it.res ? "continua de pé" : "mudou de ideia"}${it.res_texto ? ". " + esc(it.res_texto) : ""}`;
    }
    if (it.tipo === "palpite") {
      rodape = `${Math.round(it.dados.p * 100)}% de chance · até ${dataBr(it.dados.ate)}` + (it.res === null ? "" : ` · ${it.res ? "aconteceu" : "não aconteceu"} (placar ${nf((it.dados.p - it.res) ** 2, 2)})`);
    }
    if (it.tipo === "pacto") {
      rodape = (it.dados.excecao ? `Exceção: ${esc(it.dados.excecao)} · ` : "") + (it.res === null ? `de pé até ${dataBr(it.dados.ate)}` : it.res ? "cumprido" : "quebrado") + (it.res !== null && it.res_texto ? ". " + esc(it.res_texto) : "");
    }
    if (it.tipo === "pergunta") {
      const aberta = it.res === null && Date.now() < it.rever_em;
      rodape = `até ${dataBr(it.dados.ate)} · ${it.votos} voto${it.votos === 1 ? "" : "s"}`;
      if (it.media != null) corpo += `<div class="row between" style="margin-top:8px"><span class="sub small">Média do círculo${it.meu_voto != null ? ` · você: ${Math.round(it.meu_voto * 100)}%` : ""}</span><b>${Math.round(it.media * 100)}%</b></div><div class="bar" style="margin:6px 0 2px"><i style="width:${Math.round(it.media * 100)}%"></i></div>`;
      else if (aberta) corpo += `<label class="field" style="margin:10px 0 6px"><span>Sua chance: <b data-kwv="${it.id}">50%</b></span><input type="range" min="5" max="95" step="5" value="50" data-kwr="${it.id}" aria-label="Sua chance"></label><button class="btn sm pri" data-kws="votar" data-id="${it.id}">Votar</button><p class="note" style="margin-top:6px">A média aparece depois do seu voto, para não puxar o seu número.</p>`;
      if (it.res !== null) rodape += ` · ${it.res ? "aconteceu" : "não aconteceu"}`;
    }
    const acoes = it.meu
      ? `<button class="btn sm q" data-kws="apagar" data-id="${it.id}">Apagar</button>`
      : `<button class="btn sm q" data-kws="denunciar" data-id="${it.id}">Denunciar</button>`;
    const espera = it.meu && it.visivel_em > Date.now() ? ' <span class="tag delay">o círculo vê às 18h</span>' : "";
    return `<div class="it" style="grid-template-columns:auto minmax(0,1fr);align-items:start">${av(it.meu ? E.perfil : it.autor)}<div><div class="tk">${titulo}${espera}</div>${corpo}<div class="row between wrap" style="gap:8px;margin-top:4px"><span class="note">${rodape}</span>${acoes}</div></div></div>`;
  }

  // ---------- telas ----------
  function semPerfil() {
    const nome = esc(K().nome() || ST.user?.nome || "");
    let convite = "";
    try { convite = localStorage.getItem("kw-convite") || ""; } catch { /* sem localStorage */ }
    // Mostra de verdade o que sairia da carteira dela; sem carteira, um exemplo marcado como tal.
    const minhas = classesLocais();
    const retrato = minhas || { "Ações BR": 40, EUA: 25, "Renda fixa": 20, Caixa: 10, Cripto: 5 };
    const promessas = [
      ["Só por convite.", "Ninguém acha você por busca, e nada é público."],
      ["Só porcentagens.", "Valores, quantidades e preço médio nunca saem do seu aparelho."],
      ["Às 18h, não na hora.", "O que os outros fazem chega no fim do dia, para ninguém comprar no impulso de outro."],
      ["Placar de quem pensa bem,", "não de quem ganhou mais: teses revistas em 90 dias, palpites com chance, pactos cumpridos."],
    ];
    return `<h1 style="margin-top:12px">Círculos</h1>
    ${convite ? `<div class="surf" style="margin-top:14px"><b>Você recebeu um convite.</b> <span class="sub small">Crie o perfil e o convite é usado na hora.</span></div>` : ""}
    <div class="grid g2" style="align-items:start;margin-top:14px">
      <div class="surf"><h2>Crie o seu perfil</h2><p class="sub small" style="margin-top:4px">Só quem você convidar vê você.</p>
        <label class="field" style="margin-top:14px"><span>Nome que os amigos veem</span><input id="kw-nome" maxlength="40" value="${nome}" autocomplete="name"></label>
        <label class="sw" style="padding:0 0 12px"><span class="t">Tenho 18 anos ou mais</span><input type="checkbox" class="tog" id="kw-18" aria-label="Tenho 18 anos ou mais"></label>
        <button class="btn pri wide" data-kws="criar-perfil" id="kw-criar" disabled>${convite ? "Criar perfil e usar o convite" : "Criar perfil"}</button>
        <p class="note" id="kw-criar-por" style="margin-top:8px" aria-live="polite">${porqueNaoCria(nome, false)}</p>
        <details style="margin-top:12px"><summary class="note" style="cursor:pointer">Regras da casa e privacidade</summary>
          <p class="note" style="margin-top:6px">Nada de combinar compra ou venda em grupo, repassar informação não pública, links, apostas ou cobrar por dica. Quem fizer sai do círculo. Dá para apagar tudo da parte social a qualquer momento, em Você. Como os dados são tratados: <a href="/privacidade" target="_blank" rel="noopener">privacidade</a>.</p></details></div>
      <div class="surf"><h2>Investir junto, sem mostrar quanto</h2>
        <p class="note" style="margin:12px 0 8px">${minhas ? "O que os amigos veriam da sua carteira hoje" : "Exemplo do que um amigo vê de você"}</p>
        <div class="row" style="gap:12px;align-items:center">${av({ nome: K().nome() || "Você", cor: 200 })}<div style="flex:1;min-width:0"><div class="tk">${nome || "Você"}</div>${cbar(retrato)}</div></div>
        ${legenda(retrato)}
        <div class="list" style="margin-top:12px">${promessas.map(([a, b]) => `<p class="small" style="padding:8px 0;border-top:1px solid var(--line)"><b>${a}</b> <span class="sub">${b}</span></p>`).join("")}</div></div>
    </div>`;
  }
  function porqueNaoCria(nome, maior) {
    if (String(nome || "").trim().length < 2) return "Escreva o nome que os amigos vão ver.";
    if (!maior) return "A parte social é só para maiores de 18 anos. Marque acima para continuar.";
    return "Pronto. Depois você cria um círculo ou usa um convite.";
  }

  const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  function mesDoCirculo(C) {
    const M = C.mes;
    if (!M || M.de < 2) return ""; // sozinho não é meta de grupo
    const nome = NOMES_MES[Number(M.mes.slice(5)) - 1];
    const pct = Math.round((M.aportaram / M.de) * 100);
    const faltam = M.de - M.aportaram;
    const comum = C.em_comum?.length
      ? `<h3 style="margin:14px 0 6px">Em comum</h3><div class="chips w">${C.em_comum.map((x) => `<span class="chip" style="cursor:default">${esc(x.ativo)} <span class="note">${x.pessoas} de ${C.com_ativos}</span></span>`).join("")}</div><p class="note" style="margin-top:6px">Quantas pessoas têm cada ativo, entre as ${C.com_ativos} que mostram o peso por ativo. Nunca quanto cada uma tem. Ter em comum não quer dizer que é bom.</p>`
      : Array.isArray(C.em_comum) ? `<p class="note" style="margin-top:10px">Nenhum ativo aparece em 2 carteiras ou mais entre as ${C.com_ativos} que mostram o peso por ativo.</p>`
      : C.com_ativos > 0 && C.pessoas.length >= 3 ? `<p class="note" style="margin-top:10px">Os ativos em comum aparecem quando 3 pessoas mostrarem o peso por ativo. Hoje: ${C.com_ativos}.</p>` : "";
    return `<div class="surf"><h2>${nome.charAt(0).toUpperCase() + nome.slice(1)} do círculo</h2>
      <div class="row between" style="margin-top:8px"><span class="sub small">${M.aportaram} de ${M.de} já aportaram em ${nome}</span><b>${pct}%</b></div>
      <div class="bar" style="margin:6px 0 4px"><i style="width:${pct}%"></i></div>
      <p class="note">${faltam === 0 ? "Todo mundo aportou este mês." : "Meta do grupo, não disputa: ninguém ganha nada, e o valor de cada um nunca aparece."}</p>${comum}</div>`;
  }

  function vCirculos() {
    const C = circuloAtual();
    if (!C) {
      return `<div class="grid g2" style="align-items:start">
        <div class="surf"><h2>Crie um círculo</h2><p class="sub small" style="margin:6px 0 12px">Um grupo fechado de até 30 pessoas. Só entra quem você convidar.</p>
          ${camposCirculo()}</div>
        <div class="surf"><h2>Recebeu um convite?</h2><p class="sub small" style="margin:6px 0 12px">Cole o código ou o link que te mandaram.</p>
          ${camposConvite()}</div></div>`;
    }
    const eu = C.pessoas.find((p) => p.eu);
    const meuR = eu?.retrato?.classes;
    let comparacao = "";
    if (C.mediana && meuR) {
      const difs = Object.keys({ ...C.mediana, ...meuR }).map((k) => [k, (meuR[k] || 0) - (C.mediana[k] || 0)]).filter((x) => Math.abs(x[1]) >= 5).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 2);
      comparacao = `<div class="surf"><h2>Você e a mediana</h2><p class="sub small" style="margin:6px 0 8px">Mediana das classes de ${C.retratos} pessoas.</p>
        <div class="note">Círculo</div>${cbar(C.mediana)}<div class="note" style="margin-top:10px">Você</div>${cbar(meuR)}
        <p class="small" style="margin-top:10px">${difs.length ? difs.map(([k, d]) => `${d > 0 ? d + " pontos a mais" : -d + " pontos a menos"} em ${esc(k)}`).join("; ").replace(/^./, (c) => c.toUpperCase()) + " que a mediana." : "Você está perto da mediana em todas as classes."}</p>
        <p class="note" style="margin-top:6px">É um retrato, não uma meta. Carteiras diferentes servem a vidas diferentes.</p></div>`;
    } else {
      comparacao = C.mediana ? `<div class="surf"><h2>A mediana do círculo</h2><p class="sub small" style="margin:6px 0 8px">Classes de ${C.retratos} pessoas.</p>${cbar(C.mediana)}${legenda(C.mediana)}
        <p class="note" style="margin-top:8px">${E.perfil.partilha.classes ? "Seu retrato aparece ao lado quando a carteira tiver posições com cotação." : "Você não mostra o seu retrato, então não aparece a comparação."}</p></div>` : "";
    }
    const obs = C.observacao.length ? C.observacao.map((o) => {
      const a = A[o.ativo];
      const forte = a && a.real && !a.nd && a.s && Math.abs(a.d) > 2 * a.s;
      return `<div class="it" style="grid-template-columns:minmax(0,1fr) auto auto"><div><div class="tk">${esc(o.ativo)}${forte ? ' <span class="tag sig">fora do normal hoje</span>' : ""}</div><div class="note">${esc(o.por.split(" ")[0])}${o.motivo ? ": " + esc(o.motivo) : ""}</div></div><button class="btn sm q" data-go="ativo-${esc(o.ativo.toLowerCase())}">Ver</button><button class="ib" aria-label="Tirar ${esc(o.ativo)} da lista" data-kws="desobservar" data-ativo="${esc(o.ativo)}">${ic("x")}</button></div>`;
    }).join("") : '<p class="sub small">Nada na lista. Quem do círculo achar algo interessante põe aqui; cada um vê com a própria cotação.</p>';
    const n = C.pessoas.length, comRetrato = C.pessoas.some((p) => p.retrato?.classes);
    const semRetrato = (p) => p.eu
      ? (E.perfil.partilha.classes ? "Seu retrato aparece quando a carteira tiver posições com cotação." : `Você não mostra o seu retrato. <button class="btn sm q" style="padding:0;min-height:0" data-kws="aba" data-k="voce">Mudar em Você</button>`)
      : "Não mostra o retrato.";
    // A mediana precisa de 3 retratos: a barra mostra quanto falta (pessoas, e depois retratos).
    const conta = n < 3 ? n : C.retratos;
    const progresso = !C.mediana ? `<div style="margin-top:12px"><div class="row" style="gap:6px" role="img" aria-label="${Math.min(conta, 3)} de 3 ${n < 3 ? "pessoas" : "retratos"}">${[1, 2, 3].map((k) => `<i style="flex:1;height:6px;border-radius:3px;background:${k <= Math.min(conta, 3) ? "var(--ink)" : "var(--s3)"}"></i>`).join("")}</div>
      <p class="note" style="margin-top:6px">${n < 3 ? `Com 3 pessoas mostrando o retrato aparece a mediana do círculo. ${n === 1 ? "Por enquanto, só você aparece aqui." : "Falta 1 pessoa."}` : `A mediana aparece com 3 retratos. Hoje: ${C.retratos}.`}</p></div>` : "";
    const feed = C.itens.length ? C.itens.map(itemHtml).join("") : '<p class="sub small">Nada ainda. Compartilhe uma tese, um palpite ou faça uma pergunta ao círculo.</p>';
    return `<div class="chips" style="margin:0 0 12px" role="group" aria-label="Círculos">${meusCirculos().map((c) => `<button class="chip" aria-pressed="${c.id === C.id}" data-kws="circulo" data-id="${c.id}">${esc(c.nome)}</button>`).join("")}<button class="chip" data-kws="novo-circulo">${ic("plus")}Novo</button></div>
    <div class="grid g3" style="align-items:start">
      <div class="surf"><div class="hd"><h2>${esc(C.nome)}</h2><span class="sub small">${C.pessoas.length} pessoa${C.pessoas.length === 1 ? "" : "s"}</span></div>
        <div class="list">${C.pessoas.map((p) => `<div class="it" style="grid-template-columns:auto minmax(0,1fr) auto">${av(p)}<div><div class="tk">${esc(p.nome)}${p.eu ? ' <span class="note">você</span>' : ""}${p.dono ? ' <span class="tag">criou</span>' : ""}</div>${p.retrato?.classes ? cbar(p.retrato.classes) : `<p class="note">${semRetrato(p)}</p>`}${p.constancia && Object.keys(p.constancia.ultimos || {}).length ? `<div class="row" style="gap:8px;margin-top:6px">${pontos(p.constancia.ultimos)}<span class="note">${p.constancia.meses} ${p.constancia.meses === 1 ? "mês" : "meses"} seguidos</span></div>` : ""}</div>${!p.eu && C.dono ? `<button class="ib" aria-label="Tirar ${esc(p.nome)} do círculo" data-kws="tirar" data-c="${C.id}" data-pid="${p.pid}">${ic("x")}</button>` : "<span></span>"}</div>`).join("")}</div>
        ${progresso}${!comRetrato ? "" : `<div class="row wrap" style="gap:12px;margin-top:10px" aria-hidden="true">${CLASSES_SERVIDOR.filter((k) => C.pessoas.some((p) => p.retrato?.classes?.[k])).map((k) => `<span class="note row" style="gap:5px"><i style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${cor(k)}"></i>${esc(k)}</span>`).join("")}</div>`}
        <p class="note" style="margin-top:8px">${n === 1 ? "O que você escrever aqui chega a quem você convidar, às 18h." : "Ordem por nome. Não há ranking de quem ganhou mais. As bolinhas são meses com aporte; um mês perdido a cada 12 não quebra a sequência."}</p>
        <div class="row wrap" style="gap:8px;margin-top:12px"><button class="btn ${n < 3 ? "" : "sm "}pri" data-kws="convidar" data-id="${C.id}">${ic("plus")}${n === 1 ? "Convidar a primeira pessoa" : "Convidar"}</button><button class="btn sm q" data-kws="sair" data-id="${C.id}">Sair do círculo</button></div></div>
      <div class="surf" style="grid-row:span 2"><div class="hd"><h2>Do círculo</h2><button class="btn sm pri" data-kws="escrever">${ic("plus")}Escrever</button></div><p class="note" style="margin:-4px 0 6px">Chega às 18h. É opinião de cada um, não recomendação.</p><div class="list">${feed}</div></div>
      <div class="grid">${mesDoCirculo(C)}${comparacao}
        <div class="surf"><div class="hd"><h2>Lista do círculo</h2><button class="btn sm" data-kws="observar">${ic("plus")}Ativo</button></div><div class="list">${obs}</div></div></div>
    </div>`;
  }

  function vVoce() {
    const P = E.perfil, pl = E.placar, s = P.partilha;
    const pend = E.pendentes.map((it) => {
      if (it.tipo === "tese") return `<div class="surf"><h2>Sua tese de ${esc(it.ativo)} fez 90 dias</h2><p class="small" style="margin:6px 0">${esc(it.texto)}</p>${it.dados.mudaria ? `<p class="note">Você disse que mudaria de ideia se: ${esc(it.dados.mudaria)}</p>` : ""}${(it.contrapontos || []).length ? `<p class="note" style="margin-top:6px">O outro lado que o círculo escreveu:</p>${it.contrapontos.map((t) => `<p class="small" style="margin-top:4px;padding-left:10px;border-left:2px solid var(--line)">${esc(t)}</p>`).join("")}` : ""}
        <label class="field" style="margin-top:10px"><span>O que aconteceu</span><textarea rows="2" maxlength="400" data-kwt="${it.id}"></textarea></label>
        <div class="row" style="gap:8px"><button class="btn sm pri" data-kws="rever" data-id="${it.id}" data-res="1">Continua de pé</button><button class="btn sm" data-kws="rever" data-id="${it.id}" data-res="0">Mudei de ideia</button></div></div>`;
      if (it.tipo === "palpite" || it.tipo === "pergunta") {
        let dica = "";
        const a = A[it.ativo];
        if (it.dados.lado && a && a.real && !Number.isNaN(a.p)) dica = `<p class="note">Cotação agora: ${a.m === "B3" ? "R$" : "US$"} ${nf(a.p, 2)}. Confira o preço no dia ${dataBr(it.dados.ate)} antes de marcar.</p>`;
        return `<div class="surf"><h2>O prazo chegou</h2><p class="small" style="margin:6px 0">${esc(it.texto)} (até ${dataBr(it.dados.ate)})</p>${dica}<div class="row" style="gap:8px;margin-top:8px"><button class="btn sm pri" data-kws="fechar" data-id="${it.id}" data-res="1">Aconteceu</button><button class="btn sm" data-kws="fechar" data-id="${it.id}" data-res="0">Não aconteceu</button></div></div>`;
      }
      return "";
    }).join("");
    const chip = (k, l) => `<button class="chip" aria-pressed="${!!s[k]}" data-kws="partilha" data-k="${k}">${l}</button>`;
    return `<div class="grid g2" style="align-items:start">
      <div class="surf"><div class="row" style="gap:14px">${av(P, "")}<div><h2>${esc(P.nome)}</h2><div class="sub small">No Koiward desde ${quando(P.criado_em)}</div></div><button class="btn sm q" style="margin-left:auto" data-kws="editar-nome">Mudar nome</button></div>
        <div class="kv" style="margin-top:14px"><div><span>Placar de calibração</span><strong>${pl.brier == null ? "—" : nf(pl.brier, 2)}</strong></div><div><span>Palpites</span><strong>${pl.fechados} fechados, ${pl.abertos} em aberto</strong></div><div><span>Pactos</span><strong>${pl.pactos.cumpridos} cumpridos, ${pl.pactos.quebrados} quebrados</strong></div><div><span>Aportes seguidos</span><strong>${E.constancia.meses} ${E.constancia.meses === 1 ? "mês" : "meses"}</strong></div></div>
        <p class="note" style="margin-top:8px">O placar mede se as suas chances batem com o que acontece: 0 é perfeito e 0,25 é o mesmo que chutar 50%. Você está ${brTxt(pl.brier)}.</p>
        <h3 style="margin:16px 0 8px">O que os amigos veem</h3>${E.retrato?.classes ? cbar(E.retrato.classes) + legenda(E.retrato.classes) : '<p class="note">Seu retrato aparece quando a carteira tiver posições com cotação.</p>'}
        <div class="chips w" style="margin-top:10px">${chip("classes", "Peso das classes")}${chip("ativos", "Peso por ativo")}${chip("teses", "Teses")}${chip("palpites", "Palpites e placar")}${chip("constancia", "Aportes seguidos")}</div>
        <p class="note" style="margin-top:8px">Valores, quantidades e preço médio nunca saem do seu aparelho. Só sai a porcentagem, arredondada.</p>
        <label class="sw" style="padding:12px 0 0"><span class="t">Aviso às 18h no celular quando houver novidade nos círculos</span><input type="checkbox" class="tog" data-kws="aviso" ${P.aviso !== false ? "checked" : ""} aria-label="Aviso às 18h no celular"></label>
        <p class="note">Um aviso por dia, só com o número de novidades e o nome do círculo. Nada de ativo ou texto na tela de bloqueio. Precisa dos avisos do celular ligados no Koiward.</p></div>
      <div class="grid">${pend}
        <div class="surf"><div class="hd"><h2>Amigos</h2><button class="btn sm pri" data-kws="convidar">${ic("plus")}Convidar</button></div>
          <div class="list">${E.amigos.length ? E.amigos.map((a) => `<div class="it" style="grid-template-columns:auto minmax(0,1fr) auto auto">${av(a)}<span>${esc(a.nome)}</span><button class="btn sm q" data-kws="desfazer" data-pid="${a.pid}">Desfazer</button><button class="btn sm q" data-kws="bloquear" data-pid="${a.pid}">Bloquear</button></div>`).join("") : '<p class="sub small">Ninguém ainda. Mande um convite: vale 48 horas.</p>'}</div>
          <button class="btn sm" style="margin-top:10px" data-kws="tenho-convite">Tenho um convite</button></div>
        <div class="surf"><h2>Apagar a parte social</h2><p class="sub small" style="margin:6px 0 10px">Some o perfil, os círculos que você criou, o que você escreveu e as amizades. A carteira não é tocada.</p><button class="btn sm q" data-kws="apagar-tudo">Apagar tudo</button></div>
      </div></div>`;
  }

  function vPalpites() {
    const meus = meusCirculos().flatMap((c) => c.itens.filter((i) => i.meu && (i.tipo === "palpite" || i.tipo === "pergunta" || i.tipo === "pacto")).map((i) => ({ ...i, circ: c.nome })));
    const fechados = meus.filter((i) => i.tipo === "palpite" && i.res !== null);
    // Calibração por faixa de chance: barras com a chance média e o quanto aconteceu.
    const faixas = [[0, 0.35], [0.35, 0.65], [0.65, 1.01]].map(([a, b]) => {
      const f = fechados.filter((i) => i.dados.p >= a && i.dados.p < b);
      return f.length ? { p: f.reduce((s, i) => s + i.dados.p, 0) / f.length, o: f.reduce((s, i) => s + i.res, 0) / f.length, n: f.length } : null;
    }).filter(Boolean);
    return `<div class="grid g3" style="align-items:start"><div class="surf"><div class="hd"><h2>Seus palpites e pactos</h2><button class="btn sm pri" data-kws="escrever" data-tipo="palpite">${ic("plus")}Palpite</button></div><p class="note" style="margin:0 0 10px">Sem dinheiro e sem prêmio. Você diz o que acha e com que chance, e o placar mostra se as suas chances acertam com o tempo.</p>
      <div class="list">${meus.length ? meus.map(itemHtml).join("") : '<p class="sub small">Nenhum ainda.</p>'}</div></div>
      <div class="surf"><h2>Placar de calibração</h2><div class="big" style="font-size:40px;margin:8px 0 2px">${E.placar.brier == null ? "—" : nf(E.placar.brier, 2)}</div><p class="sub small">Você está ${brTxt(E.placar.brier)}. Cada palpite conta (chance − resultado)², e o placar é a média. Perguntas do círculo em que você votou também contam.</p>
      ${faixas.length ? `<div class="calib" aria-label="Quanto as suas chances acertaram">${faixas.map((f) => `<div><span>${Math.round(f.p * 100)}%</span><i style="height:${Math.round(f.p * 100)}%"></i><b style="bottom:${Math.round(f.o * 100)}%"></b></div>`).join("")}</div><p class="note">Barra: a chance média que você deu. Ponto: quanto aconteceu de fato.</p>` : ""}</div>
      <div class="surf"><h2>Pactos</h2><p class="sub small" style="margin-top:6px">Um pacto é uma promessa a você mesmo, com o círculo de testemunha: "não vendo WEGE3 antes de junho". O app confere sozinho pelos seus lançamentos. Quem promete antes vende menos no pânico.</p><button class="btn sm" style="margin-top:10px" data-kws="escrever" data-tipo="pacto">${ic("plus")}Fazer um pacto</button></div></div>`;
  }

  function vSocialReal() {
    if (!E && !erroCarga) return `<h1 style="margin-top:12px">Círculos</h1><div class="grid g3" style="align-items:start;margin-top:14px" aria-busy="true" aria-label="Carregando os Círculos">
      <div class="surf sk" style="height:220px"></div><div class="surf sk" style="height:320px"></div><div class="surf sk" style="height:160px"></div></div>`;
    if (!E) {
      const fora = navigator.onLine === false;
      return `<h1 style="margin-top:12px">Círculos</h1><div class="surf" style="max-width:560px;margin-top:14px">${masc(fora ? "dormindo" : "pensando")}
        <h2>${fora ? "Sem internet agora" : "Os Círculos não abriram agora"}</h2>
        <p class="sub small" style="margin:6px 0 4px">${fora ? "Eu tento de novo sozinho quando a conexão voltar." : `Tente de novo daqui a pouco. Detalhe técnico: ${esc(erroCarga)}.`}</p>
        <p class="note" style="margin-bottom:14px">Seus círculos continuam guardados no servidor; é só esta tela que não abriu.</p>
        <button class="btn pri" data-kws="recarregar">Tentar de novo</button></div>`;
    }
    if (!E.perfil) return semPerfil();
    const tabs = [["circ", "Círculos"], ["palp", "Palpites e pactos"], ["voce", "Você"]];
    const npend = E.pendentes.length;
    let h = `<div class="row between wrap" style="margin-top:12px"><h1>Círculos</h1><button class="btn sm pri" data-kws="convidar">${ic("plus")}Convidar</button></div>
    <p class="sub" style="margin-top:6px;max-width:62ch">Amigos veem só porcentagens, nunca valores. O que eles fazem chega às 18h, não na hora, para ninguém comprar no impulso de outro.</p>
    <div class="tabs" role="tablist" style="margin-top:14px">${tabs.map(([k, l]) => `<button role="tab" aria-pressed="${aba === k}" aria-selected="${aba === k}" data-kws="aba" data-k="${k}">${l}${k === "voce" && npend ? ` <span class="tag sig">${npend}</span>` : ""}</button>`).join("")}</div>`;
    h += aba === "voce" ? vVoce() : aba === "palp" ? vPalpites() : vCirculos();
    return h;
  }

  // ---------- trocar o aviso de exemplo pela parte real ----------
  function desenhar() {
    if (ST.r !== "social" || !K()?.logado()) return;
    const main = document.getElementById("main");
    if (!main) return;
    const html = `<div id="kw-social">${vSocialReal()}</div>`;
    main.innerHTML = html;
  }
  const principal = document.getElementById("main");
  if (principal) new MutationObserver(() => {
    if (ST.r !== "social" || !K()?.logado()) return;
    if (principal.querySelector("#kw-social")) return;
    desenhar();
    if (!E && !carregando) carregar();
  }).observe(principal, { childList: true });
  window.addEventListener("online", () => { if (erroCarga && ST.r === "social") { erroCarga = ""; desenhar(); carregar(); } });
  // Volta para a aba: recarrega (o que os outros fizeram pode ter passado das 18h).
  window.addEventListener("hashchange", () => { if (location.hash === "#social") { E = E && E.perfil ? E : null; carregar(); } });

  // ---------- folhas (sheet) ----------
  function folhaConvite(circuloId) {
    const opcoes = meusCirculos().map((c) => `<option value="${c.id}" ${c.id === circuloId ? "selected" : ""}>${esc(c.nome)}</option>`).join("");
    TW.abrir(`<div class="hd"><h2 id="sht">Convidar</h2>${close}</div>
      <p class="sub small" style="margin-bottom:12px">Quem usar o código vira seu amigo${meusCirculos().length ? " e, se você escolher, entra no círculo" : ""}. Vale 48 horas.</p>
      <label class="field"><span>Para</span><select id="kw-cc"><option value="">Só amizade</option>${opcoes}</select></label>
      <div id="kw-cod" class="preview" style="text-align:center"><div class="note">Gerando o código…</div></div>
      <div class="row" style="gap:8px;margin-top:4px"><button class="btn pri" data-kws="compartilhar">Mandar convite</button><button class="btn" data-kws="copiar">Copiar link</button></div>`);
    gerarCodigo();
  }
  let codigoAtual = null;
  async function gerarCodigo() {
    const el = document.getElementById("kw-cod");
    const circulo = document.getElementById("kw-cc")?.value || null;
    codigoAtual = null;
    try {
      const r = await api("POST", "/convites", circulo ? { circulo } : {});
      codigoAtual = r.codigo;
      if (el) el.innerHTML = `<div class="note">Código do convite, vale até ${new Date(r.expira_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</div><div class="mid" style="letter-spacing:.08em;margin:4px 0;font-size:22px">KW-${esc(r.codigo.slice(0, 4))}-${esc(r.codigo.slice(4))}</div>`;
    } catch (e) { if (el) el.innerHTML = `<div class="note">Não consegui gerar: ${esc(e.message)}.</div>`; }
  }
  const linkConvite = () => `${ORIGEM_APP}/?convite=${codigoAtual}`;
  const textoConvite = () => `Te chamei para um círculo no Koiward. Lá a gente vê só porcentagens da carteira, nunca valores. Código ${codigoAtual}, vale 48 horas: ${linkConvite()}`;

  function camposCirculo() {
    return `<div class="chips w" style="margin-bottom:10px" role="group" aria-label="Sugestões de nome">${SUGESTOES.map((n) => `<button class="chip" data-kws="sugestao" data-n="${n}">${n}</button>`).join("")}</div>
      <label class="field"><span>Nome do círculo</span><input id="kw-ncirc" maxlength="40" placeholder="Família" autocomplete="off"></label>
      <button class="btn pri" data-kws="criar-circulo" id="kw-ncirc-ok" disabled>${ic("plus")}Criar e convidar</button>`;
  }
  function camposConvite() {
    return `<label class="field"><span>Código ou link</span><input id="kw-conv" placeholder="KW-ABCD-1234" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="300" style="letter-spacing:.06em"></label>
      <button class="btn" data-kws="usar-convite" id="kw-conv-ok" disabled>Entrar</button><p class="note" id="kw-conv-por" style="margin-top:8px" aria-live="polite"></p>`;
  }
  const folhaCirculo = () => TW.abrir(`<div class="hd"><h2 id="sht">Novo círculo</h2>${close}</div><p class="sub small" style="margin-bottom:12px">Até 30 pessoas. Só entra quem você convidar.</p>${camposCirculo()}`);
  const folhaUsarConvite = () => TW.abrir(`<div class="hd"><h2 id="sht">Usar um convite</h2>${close}</div><p class="sub small" style="margin-bottom:12px">Cole o código ou o link que te mandaram. Ele vale 48 horas.</p>${camposConvite()}`);
  const folhaNome = () => TW.abrir(`<div class="hd"><h2 id="sht">Nome que os amigos veem</h2>${close}</div>
    <label class="field"><span>Nome</span><input id="kw-novonome" maxlength="40" value="${esc(E.perfil.nome)}" autocomplete="name"></label>
    <button class="btn pri wide" data-kws="salvar-nome">Salvar</button>`);
  const folhaObservar = () => TW.abrir(`<div class="hd"><h2 id="sht">Pôr na lista do círculo</h2>${close}</div><p class="sub small" style="margin-bottom:12px">Cada um vê o ativo com a própria cotação. É um "vale olhar", não uma recomendação.</p>
    <label class="field"><span>Código do ativo</span><input id="kw-oat" placeholder="VALE3, NVDA, BTC" autocapitalize="characters" maxlength="16" autocomplete="off"></label>
    <label class="field"><span>Por que vale olhar (opcional)</span><input id="kw-omot" maxlength="200" placeholder="minério caindo, vale olhar o balanço"></label>
    <button class="btn pri wide" data-kws="observar-salvar">Pôr na lista</button>`);
  const folhaCopiar = (texto) => TW.abrir(`<div class="hd"><h2 id="sht">Copie o convite</h2>${close}</div><p class="sub small" style="margin-bottom:12px">Este aparelho não deixou copiar sozinho. Toque e segure no texto para copiar.</p>
    <label class="field"><span>Convite</span><textarea id="kw-copiar" rows="4" readonly>${esc(texto)}</textarea></label>`);

  function folhaEscrever(tipo = "tese") {
    const C = circuloAtual();
    if (!C) { toast("Crie ou entre num círculo primeiro."); return; }
    const opc = meusCirculos().map((c) => `<option value="${c.id}" ${c.id === C.id ? "selected" : ""}>${esc(c.nome)}</option>`).join("");
    const amanha = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
    const seg = [["tese", "Tese"], ["palpite", "Palpite"], ["pergunta", "Pergunta"], ["pacto", "Pacto"]];
    const campos = {
      tese: `<label class="field"><span>Ativo</span><input id="kw-a" placeholder="TAEE11" autocapitalize="characters" maxlength="16"></label>
        <label class="field"><span>Por que você tem ou quer ter</span><textarea id="kw-t" rows="3" maxlength="600" placeholder="Contrato longo corrigido pela inflação; compro para receber."></textarea></label>
        <label class="field"><span>O que faria você mudar de ideia</span><input id="kw-m" maxlength="300" placeholder="Se a revisão tarifária cortar a receita."></label>
        <p class="note" style="margin:-4px 0 12px">Em 90 dias o app pergunta como a tese envelheceu, e o círculo vê a resposta.</p>`,
      palpite: `<div class="two"><label class="field"><span>Ativo</span><input id="kw-a" placeholder="PETR4" autocapitalize="characters" maxlength="16"></label><label class="field"><span>Vai ficar</span><select id="kw-l"><option value="acima">acima de</option><option value="abaixo">abaixo de</option></select></label></div>
        <div class="two"><label class="field"><span>Preço</span><input id="kw-v" inputmode="decimal" placeholder="40,00"></label><label class="field"><span>Até</span><input id="kw-d" type="date" value="${amanha}"></label></div>
        <label class="field"><span>Chance: <b id="kw-pv">60%</b></span><input type="range" id="kw-p" min="5" max="95" step="5" value="60" aria-label="Chance"></label>
        <p class="note" id="kw-pp" style="margin:-4px 0 12px">Se acontecer, seu placar melhora 0,16 neste palpite. Se não, piora 0,36.</p>`,
      pergunta: `<label class="field"><span>Pergunta de sim ou não para o círculo</span><input id="kw-t" maxlength="200" placeholder="Ibovespa acima de 140 mil pontos?"></label>
        <label class="field"><span>Até</span><input id="kw-d" type="date" value="${amanha}"></label>
        <label class="field"><span>Sua chance: <b id="kw-pv">50%</b></span><input type="range" id="kw-p" min="5" max="95" step="5" value="50" aria-label="Sua chance"></label>
        <p class="note" style="margin:-4px 0 12px">Cada um vota sem ver a média. Ela aparece depois do voto. Quem fez a pergunta marca o resultado no prazo.</p>`,
      pacto: `<div class="two"><label class="field"><span>Não vendo</span><input id="kw-a" placeholder="WEGE3" autocapitalize="characters" maxlength="16"></label><label class="field"><span>Antes de</span><input id="kw-d" type="date" value="${new Date(Date.now() + 180 * 864e5).toISOString().slice(0, 10)}"></label></div>
        <label class="field"><span>A não ser que (opcional)</span><input id="kw-m" maxlength="300" placeholder="a tese quebre de verdade"></label>
        <p class="note" style="margin:-4px 0 12px">O app confere pelos seus lançamentos: uma venda do ativo antes da data marca o pacto como quebrado.</p>`,
    };
    TW.abrir(`<div class="hd"><h2 id="sht">Escrever no círculo</h2>${close}</div>
      <div class="seg" role="group" aria-label="Tipo" style="margin-bottom:12px">${seg.map(([k, l]) => `<button aria-pressed="${k === tipo}" data-kws="tipo" data-k="${k}">${l}</button>`).join("")}</div>
      <label class="field"><span>Círculo</span><select id="kw-c">${opc}</select></label>
      ${campos[tipo]}
      <button class="btn pri wide" data-kws="publicar" data-tipo="${tipo}">Publicar às 18h</button>
      <p class="note" style="margin-top:8px">Sem links. É a sua opinião, não recomendação, e ninguém ganha nada por publicar.</p>`);
  }

  // ---------- ações ----------
  const val = (id) => document.getElementById(id)?.value?.trim() ?? "";
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "kw-p") {
      const v = +t.value / 100;
      const pv = document.getElementById("kw-pv"); if (pv) pv.textContent = t.value + "%";
      const pp = document.getElementById("kw-pp"); if (pp) pp.textContent = `Se acontecer, seu placar melhora ${nf((1 - v) ** 2, 2)} neste palpite. Se não, piora ${nf(v ** 2, 2)}.`;
    }
    if (t.id === "kw-nome" || t.id === "kw-18") {
      const ok = val("kw-nome").length >= 2 && document.getElementById("kw-18")?.checked;
      const b = document.getElementById("kw-criar"); if (b) b.disabled = !ok;
      const w = document.getElementById("kw-criar-por"); if (w) w.textContent = porqueNaoCria(val("kw-nome"), document.getElementById("kw-18")?.checked);
    }
    if (t.id === "kw-ncirc") { const b = document.getElementById("kw-ncirc-ok"); if (b) b.disabled = t.value.trim().length < 2; }
    if (t.id === "kw-conv" && !e.isComposing) {
      const c = lerCodigo(t.value);
      const novo = mostrarCodigo(c);
      // Formata enquanto digita (KW-XXXX-XXXX) sem jogar o cursor para o fim.
      if (novo !== t.value && (!/[?&]convite=|\s/.test(t.value) || c.length === 8)) {
        const antes = lerCodigo(t.value.slice(0, t.selectionStart ?? t.value.length)).length;
        t.value = novo;
        let pos = 3, vistos = 0;
        while (pos < novo.length && vistos < antes) { if (novo[pos] !== "-") vistos++; pos++; }
        try { t.setSelectionRange(pos, pos); } catch { /* campo sem seleção */ }
      }
      const ruins = [...c].filter((x) => !LETRA_OK.test(x));
      const b = document.getElementById("kw-conv-ok"); if (b) b.disabled = c.length !== 8 || ruins.length > 0;
      const w = document.getElementById("kw-conv-por");
      if (w) w.textContent = ruins.length ? "O código não tem 0, O, 1 nem I. Confira as letras." : c.length && c.length < 8 ? `Faltam ${8 - c.length} letras ou números.` : "";
    }
    if (t.dataset?.kwr) { const b = document.querySelector(`[data-kwv="${t.dataset.kwr}"]`); if (b) b.textContent = t.value + "%"; }
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "kw-cc") gerarCodigo();
    if (e.target.id === "kw-18") e.target.dispatchEvent(new Event("input", { bubbles: true }));
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const alvo = { "kw-ncirc": "kw-ncirc-ok", "kw-conv": "kw-conv-ok", "kw-novonome": null }[e.target.id];
    if (alvo === undefined) return;
    e.preventDefault();
    (alvo ? document.getElementById(alvo) : document.querySelector('[data-kws="salvar-nome"]'))?.click();
  });
  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-kws]");
    if (!el) return;
    const d = el.dataset, a = d.kws;
    if (a === "confirmar-sim" || a === "confirmar-nao") { const r = confirmarResolver; confirmarResolver = null; TW.fechar(); if (r) r(a === "confirmar-sim"); return; }
    if (a === "recarregar") { erroCarga = ""; desenhar(); carregar(); }
    if (a === "aba") { aba = d.k; desenhar(); }
    if (a === "circulo") { circSel = d.id; desenhar(); }
    if (a === "criar-perfil") {
      const nome = val("kw-nome");
      if (!document.getElementById("kw-18")?.checked) { toast("A parte social é só para maiores de 18 anos."); return; }
      el.disabled = true;
      const r = await agir(() => api("POST", "/perfil", { nome, maior18: true }), "Perfil criado. Agora crie um círculo ou use um convite.");
      if (r) { await depoisDeCarregar(); desenhar(); } else el.disabled = false;
    }
    if (a === "editar-nome") folhaNome();
    if (a === "salvar-nome") { const n = val("kw-novonome"); if (await agir(() => api("POST", "/perfil", { nome: n }), "Nome trocado.")) TW.fechar(); }
    if (a === "aviso") agir(() => api("POST", "/perfil", { nome: E.perfil.nome, aviso: !!el.checked }), el.checked ? "Aviso das 18h ligado." : "Aviso das 18h desligado.")
      .then((r) => { if (!r) el.checked = !el.checked; }); // falhou: volta a caixinha ao que o servidor tem
    if (a === "partilha") agir(() => api("POST", "/perfil", { nome: E.perfil.nome, partilha: { [d.k]: !E.perfil.partilha[d.k] } }));
    if (a === "novo-circulo") folhaCirculo();
    if (a === "sugestao") { const i = document.getElementById("kw-ncirc"); if (i) { i.value = d.n; i.dispatchEvent(new Event("input", { bubbles: true })); i.focus(); } }
    if (a === "criar-circulo") {
      const n = val("kw-ncirc"); if (n.length < 2) return;
      el.disabled = true;
      const r = await agir(() => api("POST", "/circulos", { nome: n }), "Círculo criado. Agora convide quem você quiser.");
      if (r) { TW.fechar(); circSel = r.id; aba = "circ"; desenhar(); folhaConvite(r.id); } else el.disabled = false;
    }
    if (a === "tenho-convite") folhaUsarConvite();
    if (a === "usar-convite") {
      const c = lerCodigo(val("kw-conv")); if (c.length !== 8) return;
      el.disabled = true;
      const r = await agir(() => api("POST", "/entrar", { codigo: c }));
      if (r) { TW.fechar(); if (r.circulo) circSel = r.circulo; toast(`Você e ${r.amigo} agora são amigos.` + (r.circulo ? " Você entrou no círculo." : "")); desenhar(); }
      else el.disabled = false;
    }
    if (a === "convidar") folhaConvite(d.id || circuloAtual()?.id);
    if (a === "compartilhar" || a === "copiar") {
      if (!codigoAtual) { toast("Espere o código aparecer."); return; }
      if (a === "compartilhar" && navigator.share) { try { await navigator.share({ title: "Convite para o Koiward", text: textoConvite() }); } catch { /* cancelou */ } return; }
      try { await navigator.clipboard.writeText(a === "copiar" ? linkConvite() : textoConvite()); toast(a === "copiar" ? "Link copiado." : "Convite copiado. Cole na conversa com a pessoa."); }
      catch { folhaCopiar(a === "copiar" ? linkConvite() : textoConvite()); }
    }
    if (a === "sair" && await confirmar("Sair do círculo? Você deixa de ver o que é dele, e o que você escreveu fica lá até você apagar.", "Sair")) {
      if (await agir(() => api("DELETE", `/circulos/${d.id}/membros/eu`), "Você saiu do círculo.")) circSel = null;
      desenhar();
    }
    if (a === "tirar" && await confirmar("Tirar esta pessoa do círculo? Ela não é avisada, e pode voltar só com um convite novo.", "Tirar do círculo")) agir(() => api("DELETE", `/circulos/${d.c}/membros/${d.pid}`), "Pessoa tirada do círculo.");
    if (a === "desfazer" && await confirmar("Desfazer a amizade? Vocês continuam nos círculos em comum até alguém sair.", "Desfazer")) agir(() => api("DELETE", `/amigos/${d.pid}`), "Amizade desfeita.");
    if (a === "bloquear" && await confirmar("Bloquear? A pessoa some para você, sai dos círculos que você criou e não consegue usar convites seus. Ela não é avisada.", "Bloquear")) agir(() => api("POST", "/bloquear", { pid: d.pid }), "Pessoa bloqueada.");
    if (a === "apagar-tudo" && await confirmar("Apagar toda a sua parte social? Perfil, círculos que você criou, tudo o que escreveu e amizades. Não dá para desfazer.", "Apagar tudo")) {
      if (await agir(() => api("DELETE", "/perfil"), "Parte social apagada.")) { E = { perfil: null }; ["kw-retrato", "kw-constancia"].forEach((k) => localStorage.removeItem(k)); desenhar(); }
    }
    if (a === "escrever") folhaEscrever(d.tipo || "tese");
    if (a === "tipo") folhaEscrever(d.k);
    if (a === "publicar") {
      const tipo = d.tipo, corpo = { tipo, circulo: val("kw-c") };
      if (tipo === "tese") Object.assign(corpo, { ativo: val("kw-a"), texto: val("kw-t"), mudaria: val("kw-m") });
      if (tipo === "palpite") {
        const ativo = val("kw-a").toUpperCase(), lado = val("kw-l"), alvo = TW.num(val("kw-v"));
        if (!(alvo > 0)) { toast("Escreva o preço."); return; }
        const moeda = A[ativo]?.m && A[ativo].m !== "B3" ? "USD" : /^[A-Z]{4}\d{1,2}$/.test(ativo) ? "BRL" : "USD";
        Object.assign(corpo, { ativo, lado, alvo, moeda, ate: val("kw-d"), p: +val("kw-p") / 100,
          texto: `${ativo} ${lado === "acima" ? "acima" : "abaixo"} de ${moeda === "BRL" ? "R$" : "US$"} ${nf(alvo, 2)} até ${dataBr(val("kw-d"))}` });
      }
      if (tipo === "pergunta") Object.assign(corpo, { texto: val("kw-t"), ate: val("kw-d"), p: +val("kw-p") / 100 });
      if (tipo === "pacto") Object.assign(corpo, { ativo: val("kw-a"), ate: val("kw-d"), excecao: val("kw-m") });
      const r = await agir(() => api("POST", "/itens", corpo), "Publicado. O círculo vê às 18h.");
      if (r) { TW.fechar(); circSel = corpo.circulo; aba = tipo === "palpite" || tipo === "pacto" ? "palp" : "circ"; desenhar(); }
    }
    if (a === "votar") {
      const v = +document.querySelector(`[data-kwr="${d.id}"]`)?.value / 100;
      agir(() => api("POST", `/itens/${d.id}/voto`, { p: v }), "Voto registrado. Agora você vê a média do círculo.");
    }
    if (a === "fechar") agir(() => api("POST", `/itens/${d.id}/resultado`, { res: +d.res, conferido: "manual" }), "Registrado. O placar já conta.");
    if (a === "rever") agir(() => api("POST", `/itens/${d.id}/resultado`, { res: +d.res, texto: document.querySelector(`[data-kwt="${d.id}"]`)?.value || "" }), "Revisão registrada. O círculo vê às 18h.");
    if (a === "contrapor") {
      TW.abrir(`<div class="hd"><h2 id="sht">O outro lado</h2>${close}</div><p class="sub small" style="margin-bottom:12px">Escreva o melhor argumento contra esta tese, mesmo que você concorde com ela. Quem escreveu vê na hora; o círculo, às 18h. Nada de curtida nem placar.</p><label class="field"><span>Argumento contra</span><textarea id="kw-op" rows="3" maxlength="300" placeholder="Se os juros caírem, o desconto que justifica a compra some."></textarea></label><button class="btn pri wide" data-kws="contrapor-salvar" data-id="${d.id}">Mandar</button>`);
    }
    if (a === "contrapor-salvar") { const r = await agir(() => api("POST", `/itens/${d.id}/contraponto`, { texto: val("kw-op") }), "Mandado. Quem escreveu a tese já vê."); if (r) TW.fechar(); }
    if (a === "tirar-contraponto" && await confirmar("Tirar este outro lado? Some para todo o círculo.", "Tirar")) agir(() => api("DELETE", `/itens/${d.id}/contraponto${d.pid ? "/" + d.pid : ""}`), "Tirado.");
    if (a === "considerei") agir(() => api("POST", `/itens/${d.id}/considerei/${d.pid}`), "Marcado como considerado.");
    if (a === "apagar" && await confirmar("Apagar? Some para todo o círculo.", "Apagar")) agir(() => api("DELETE", `/itens/${d.id}`), "Apagado.");
    if (a === "denunciar") {
      const ops = [["manipulacao", "combina compra ou venda em grupo"], ["privilegiada", "fala de informação não pública"], ["golpe", "golpe ou promessa de ganho"], ["propaganda", "propaganda"], ["aposta", "aposta"], ["ofensa", "ofensa"], ["outro", "outro motivo"]];
      TW.abrir(`<div class="hd"><h2 id="sht">Denunciar</h2>${close}</div><p class="sub small" style="margin-bottom:12px">O item some para você na hora. Com 3 denúncias, some para todo o círculo.</p><div class="list">${ops.map(([k, l]) => `<button class="it" style="grid-template-columns:minmax(0,1fr)" data-kws="denuncia" data-id="${d.id}" data-k="${k}">${l}</button>`).join("")}</div>`);
    }
    if (a === "denuncia") { TW.fechar(); agir(() => api("POST", `/itens/${d.id}/denunciar`, { motivo: d.k }), "Denúncia registrada. O item some para você."); }
    if (a === "observar") {
      const C = circuloAtual(); if (!C) return;
      folhaObservar();
    }
    if (a === "observar-salvar") {
      const C = circuloAtual(); if (!C) return;
      const at = val("kw-oat").toUpperCase(); if (!at) { toast("Escreva o código do ativo."); return; }
      if (await agir(() => api("POST", "/observar", { circulo: C.id, ativo: at, motivo: val("kw-omot") }), `${at} entrou na lista do círculo.`)) TW.fechar();
    }
    if (a === "desobservar") { const C = circuloAtual(); if (C) agir(() => api("DELETE", `/observar/${C.id}/${encodeURIComponent(d.ativo)}`)); }
  });
})();
