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
  async function mandarRetrato() {
    let T;
    try { T = TW.totals(); } catch { return; }
    if (!T || !(T.v > 0) || !ST.real || ST.state === "empty") return;
    const classes = {}, ativos = {};
    for (const [k, v] of Object.entries(T.byc)) if (v > 0) classes[CLASSES_SERVIDOR.includes(k) ? k : "Outros"] = (classes[k] || 0) + v / T.v * 100;
    for (const x of T.r.filter((x) => !x.ign && x.v > 0)) ativos[x.t] = x.v / T.v * 100;
    const arred = (o) => { const r = {}; for (const [k, v] of Object.entries(o)) { const n = Math.round(v); if (n > 0) r[k] = n; } return r; };
    const corpo = { classes: arred(classes), ativos: arred(ativos) };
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
  const cbar = (c) => {
    const e = Object.entries(c || {}).filter((x) => x[1] > 0);
    if (!e.length) return '<p class="note" style="margin-top:4px">Ainda sem retrato.</p>';
    return `<div class="cbar" role="img" aria-label="${esc(e.map(([k, v]) => k + " " + v + "%").join(", "))}">${e.map(([k, v]) => `<i style="width:${v}%;background:${(CLS[k] || { c: "var(--s3)" }).c}"></i>`).join("")}</div>`;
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
    return `<h1 style="margin-top:12px">Círculos</h1>
    <div class="grid g2" style="align-items:start;margin-top:14px"><div class="surf">
      <h2>Investir junto, sem mostrar quanto</h2>
      <ul class="steps" style="margin-top:10px">
        <li>Amigos só por convite. Nada é público, ninguém acha você por busca.</li>
        <li>No círculo aparecem só porcentagens da carteira, nunca valores.</li>
        <li>O que os outros fazem chega às 18h, nunca na hora, para ninguém comprar no impulso de outro.</li>
        <li>Placar de quem pensa bem, não de quem ganhou mais: teses revistas em 90 dias, palpites com chance, pactos cumpridos.</li>
      </ul></div>
    <div class="surf"><h2>Crie o seu perfil</h2>
      <label class="field" style="margin-top:12px"><span>Nome que os amigos veem</span><input id="kw-nome" maxlength="40" value="${nome}" autocomplete="name"></label>
      <label class="sw" style="padding:0 0 12px"><span class="t">Tenho 18 anos ou mais</span><input type="checkbox" class="tog" id="kw-18" aria-label="Tenho 18 anos ou mais"></label>
      <button class="btn pri wide" data-kws="criar-perfil">Criar perfil</button>
      <p class="note" style="margin-top:8px">Regras da casa: nada de combinar compra ou venda em grupo, repassar informação não pública, links, apostas ou cobrar por dica. Quem fizer sai do círculo. Dá para apagar tudo da parte social a qualquer momento, em Você. Como os dados são tratados: <a href="/privacidade" target="_blank" rel="noopener">privacidade</a>.</p></div></div>`;
  }

  const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  function mesDoCirculo(C) {
    const M = C.mes;
    if (!M || !M.de) return "";
    const nome = NOMES_MES[Number(M.mes.slice(5)) - 1];
    const pct = Math.round((M.aportaram / M.de) * 100);
    const faltam = M.de - M.aportaram;
    const comum = C.em_comum?.length
      ? `<h3 style="margin:14px 0 6px">Em comum</h3><div class="chips w">${C.em_comum.map((x) => `<span class="chip" style="cursor:default">${esc(x.ativo)} <span class="note">${x.pessoas} de ${C.com_ativos}</span></span>`).join("")}</div><p class="note" style="margin-top:6px">Quantas pessoas têm cada ativo, entre as ${C.com_ativos} que mostram o peso por ativo. Nunca quanto cada uma tem. Ter em comum não quer dizer que é bom.</p>`
      : Array.isArray(C.em_comum) ? `<p class="note" style="margin-top:10px">Nenhum ativo aparece em 2 carteiras ou mais entre as ${C.com_ativos} que mostram o peso por ativo.</p>`
      : C.com_ativos > 0 ? `<p class="note" style="margin-top:10px">Os ativos em comum aparecem quando 3 pessoas mostrarem o peso por ativo. Hoje: ${C.com_ativos}.</p>` : "";
    return `<div class="surf"><h2>${nome.charAt(0).toUpperCase() + nome.slice(1)} do círculo</h2>
      <div class="row between" style="margin-top:8px"><span class="sub small">${M.aportaram} de ${M.de} já aportaram em ${nome}</span><b>${pct}%</b></div>
      <div class="bar" style="margin:6px 0 4px"><i style="width:${pct}%"></i></div>
      <p class="note">${faltam === 0 ? "Todo mundo aportou este mês." : "Meta do grupo, não disputa: ninguém ganha nada, e o valor de cada um nunca aparece."}</p>${comum}</div>`;
  }

  function vCirculos() {
    const C = circuloAtual();
    if (!C) {
      return `<div class="surf" style="max-width:560px"><h2>Nenhum círculo ainda</h2><p class="sub small" style="margin:6px 0 12px">Um círculo é um grupo fechado: família, amigos da faculdade, o clube de investimento. Crie um e mande o convite.</p>
      <div class="row" style="gap:8px"><button class="btn pri" data-kws="novo-circulo">${ic("plus")}Criar círculo</button><button class="btn" data-kws="tenho-convite">Tenho um convite</button></div></div>`;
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
      comparacao = `<div class="surf"><h2>Você e a mediana</h2><p class="sub small" style="margin-top:6px">A mediana aparece quando 3 pessoas do círculo tiverem retrato. Hoje: ${C.retratos}.</p></div>`;
    }
    const obs = C.observacao.length ? C.observacao.map((o) => {
      const a = A[o.ativo];
      const forte = a && a.real && !a.nd && a.s && Math.abs(a.d) > 2 * a.s;
      return `<div class="it" style="grid-template-columns:minmax(0,1fr) auto auto"><div><div class="tk">${esc(o.ativo)}${forte ? ' <span class="tag sig">fora do normal hoje</span>' : ""}</div><div class="note">${esc(o.por.split(" ")[0])}${o.motivo ? ": " + esc(o.motivo) : ""}</div></div><button class="btn sm q" data-go="ativo-${esc(o.ativo.toLowerCase())}">Ver</button><button class="ib" aria-label="Tirar ${esc(o.ativo)} da lista" data-kws="desobservar" data-ativo="${esc(o.ativo)}">${ic("x")}</button></div>`;
    }).join("") : '<p class="sub small">Nada na lista. Quem do círculo achar algo interessante põe aqui; cada um vê com a própria cotação.</p>';
    const feed = C.itens.length ? C.itens.map(itemHtml).join("") : '<p class="sub small">Nada ainda. Compartilhe uma tese, um palpite ou faça uma pergunta ao círculo.</p>';
    return `<div class="chips" style="margin:0 0 12px" role="group" aria-label="Círculos">${meusCirculos().map((c) => `<button class="chip" aria-pressed="${c.id === C.id}" data-kws="circulo" data-id="${c.id}">${esc(c.nome)}</button>`).join("")}<button class="chip" data-kws="novo-circulo">${ic("plus")}Novo</button></div>
    <div class="grid g3" style="align-items:start">
      <div class="surf"><div class="hd"><h2>${esc(C.nome)}</h2><span class="sub small">${C.pessoas.length} pessoa${C.pessoas.length === 1 ? "" : "s"}</span></div>
        <div class="list">${C.pessoas.map((p) => `<div class="it" style="grid-template-columns:auto minmax(0,1fr) auto">${av(p)}<div><div class="tk">${esc(p.nome)}${p.eu ? ' <span class="note">você</span>' : ""}${p.dono ? ' <span class="tag">criou</span>' : ""}</div>${p.retrato?.classes ? cbar(p.retrato.classes) : '<p class="note">Sem retrato compartilhado.</p>'}${p.constancia && Object.keys(p.constancia.ultimos || {}).length ? `<div class="row" style="gap:8px;margin-top:6px">${pontos(p.constancia.ultimos)}<span class="note">${p.constancia.meses} ${p.constancia.meses === 1 ? "mês" : "meses"} seguidos</span></div>` : ""}</div>${!p.eu && C.dono ? `<button class="ib" aria-label="Tirar ${esc(p.nome)} do círculo" data-kws="tirar" data-pid="${p.pid}">${ic("x")}</button>` : "<span></span>"}</div>`).join("")}</div>
        <div class="row wrap" style="gap:12px;margin-top:10px" aria-hidden="true">${Object.entries(CLS).map(([k, v]) => `<span class="note row" style="gap:5px"><i style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${v.c}"></i>${esc(k)}</span>`).join("")}</div>
        <p class="note" style="margin-top:8px">Ordem por nome. Não há ranking de quem ganhou mais. As bolinhas são meses com aporte; um mês perdido a cada 12 não quebra a sequência.</p>
        <div class="row wrap" style="gap:8px;margin-top:12px"><button class="btn sm pri" data-kws="convidar" data-id="${C.id}">${ic("plus")}Convidar</button><button class="btn sm q" data-kws="sair" data-id="${C.id}">Sair do círculo</button></div></div>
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
    if (!E) return `<h1 style="margin-top:12px">Círculos</h1><div class="surf"><p class="sub">${erroCarga ? "Não consegui carregar: " + esc(erroCarga) + "." : "Carregando…"}</p>${erroCarga ? '<button class="btn sm" style="margin-top:10px" data-kws="recarregar">Tentar de novo</button>' : ""}</div>`;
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
    if (t.dataset?.kwr) { const b = document.querySelector(`[data-kwv="${t.dataset.kwr}"]`); if (b) b.textContent = t.value + "%"; }
  });
  document.addEventListener("change", (e) => { if (e.target.id === "kw-cc") gerarCodigo(); });
  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-kws]");
    if (!el) return;
    const d = el.dataset, a = d.kws;
    if (a === "recarregar") { erroCarga = ""; carregar(); }
    if (a === "aba") { aba = d.k; desenhar(); }
    if (a === "circulo") { circSel = d.id; desenhar(); }
    if (a === "criar-perfil") {
      const nome = val("kw-nome");
      if (!document.getElementById("kw-18")?.checked) { toast("A parte social é só para maiores de 18 anos."); return; }
      const r = await agir(() => api("POST", "/perfil", { nome, maior18: true }), "Perfil criado. Agora crie um círculo ou use um convite.");
      if (r) { await depoisDeCarregar(); desenhar(); }
    }
    if (a === "editar-nome") {
      const n = window.prompt("Nome que os amigos veem:", E.perfil.nome);
      if (n !== null) agir(() => api("POST", "/perfil", { nome: n }), "Nome trocado.");
    }
    if (a === "aviso") agir(() => api("POST", "/perfil", { nome: E.perfil.nome, aviso: !!el.checked }), el.checked ? "Aviso das 18h ligado." : "Aviso das 18h desligado.")
      .then((r) => { if (!r) el.checked = !el.checked; }); // falhou: volta a caixinha ao que o servidor tem
    if (a === "partilha") agir(() => api("POST", "/perfil", { nome: E.perfil.nome, partilha: { [d.k]: !E.perfil.partilha[d.k] } }));
    if (a === "novo-circulo") {
      const n = window.prompt("Nome do círculo (ex.: Família, Amigos da faculdade):");
      if (n) { const r = await agir(() => api("POST", "/circulos", { nome: n }), "Círculo criado. Agora convide quem você quiser."); if (r) { circSel = r.id; aba = "circ"; desenhar(); folhaConvite(r.id); } }
    }
    if (a === "tenho-convite") {
      const c = window.prompt("Código do convite (ex.: KW-ABCD-1234):");
      if (c) { const r = await agir(() => api("POST", "/entrar", { codigo: c })); if (r) { if (r.circulo) circSel = r.circulo; toast(`Você e ${r.amigo} agora são amigos.` + (r.circulo ? " Você entrou no círculo." : "")); desenhar(); } }
    }
    if (a === "convidar") folhaConvite(d.id || circuloAtual()?.id);
    if (a === "compartilhar" || a === "copiar") {
      if (!codigoAtual) { toast("Espere o código aparecer."); return; }
      if (a === "compartilhar" && navigator.share) { try { await navigator.share({ title: "Convite para o Koiward", text: textoConvite() }); } catch { /* cancelou */ } return; }
      try { await navigator.clipboard.writeText(a === "copiar" ? linkConvite() : textoConvite()); toast(a === "copiar" ? "Link copiado." : "Convite copiado. Cole na conversa com a pessoa."); }
      catch { window.prompt("Copie o convite:", textoConvite()); }
    }
    if (a === "sair" && window.confirm("Sair do círculo? Você deixa de ver o que é dele, e o que você escreveu fica lá até você apagar.")) {
      if (await agir(() => api("DELETE", `/circulos/${d.id}/membros/eu`), "Você saiu do círculo.")) circSel = null;
      desenhar();
    }
    if (a === "tirar" && window.confirm("Tirar esta pessoa do círculo? Ela não é avisada, e pode voltar só com um convite novo.")) agir(() => api("DELETE", `/circulos/${circuloAtual().id}/membros/${d.pid}`), "Pessoa tirada do círculo.");
    if (a === "desfazer" && window.confirm("Desfazer a amizade? Vocês continuam nos círculos em comum até alguém sair.")) agir(() => api("DELETE", `/amigos/${d.pid}`), "Amizade desfeita.");
    if (a === "bloquear" && window.confirm("Bloquear? A pessoa some para você, sai dos círculos que você criou e não consegue usar convites seus. Ela não é avisada.")) agir(() => api("POST", "/bloquear", { pid: d.pid }), "Pessoa bloqueada.");
    if (a === "apagar-tudo" && window.confirm("Apagar toda a sua parte social? Perfil, círculos que você criou, tudo o que escreveu e amizades. Não dá para desfazer.")) {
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
    if (a === "tirar-contraponto" && window.confirm("Tirar este outro lado? Some para todo o círculo.")) agir(() => api("DELETE", `/itens/${d.id}/contraponto${d.pid ? "/" + d.pid : ""}`), "Tirado.");
    if (a === "considerei") agir(() => api("POST", `/itens/${d.id}/considerei/${d.pid}`), "Marcado como considerado.");
    if (a === "apagar" && window.confirm("Apagar? Some para todo o círculo.")) agir(() => api("DELETE", `/itens/${d.id}`), "Apagado.");
    if (a === "denunciar") {
      const ops = [["manipulacao", "combina compra ou venda em grupo"], ["privilegiada", "fala de informação não pública"], ["golpe", "golpe ou promessa de ganho"], ["propaganda", "propaganda"], ["aposta", "aposta"], ["ofensa", "ofensa"], ["outro", "outro motivo"]];
      TW.abrir(`<div class="hd"><h2 id="sht">Denunciar</h2>${close}</div><p class="sub small" style="margin-bottom:12px">O item some para você na hora. Com 3 denúncias, some para todo o círculo.</p><div class="list">${ops.map(([k, l]) => `<button class="it" style="grid-template-columns:minmax(0,1fr)" data-kws="denuncia" data-id="${d.id}" data-k="${k}">${l}</button>`).join("")}</div>`);
    }
    if (a === "denuncia") { TW.fechar(); agir(() => api("POST", `/itens/${d.id}/denunciar`, { motivo: d.k }), "Denúncia registrada. O item some para você."); }
    if (a === "observar") {
      const C = circuloAtual(); if (!C) return;
      const at = window.prompt("Código do ativo para a lista do círculo (ex.: VALE3, NVDA, BTC):");
      if (!at) return;
      const mot = window.prompt("Por que vale olhar? (opcional, até 200 letras)") || "";
      agir(() => api("POST", "/observar", { circulo: C.id, ativo: at.trim().toUpperCase(), motivo: mot }), `${at.trim().toUpperCase()} entrou na lista do círculo.`);
    }
    if (a === "desobservar") { const C = circuloAtual(); if (C) agir(() => api("DELETE", `/observar/${C.id}/${encodeURIComponent(d.ativo)}`)); }
  });
})();
