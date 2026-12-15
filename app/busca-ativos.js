// Busca de ativos e leitura de texto livre, sem tela e sem rede.
// Usado pelo app (app/facil.js) e pelos testes (test/busca-ativos.test.js).
//
// O que tem aqui:
// - indexar(lista): prepara o catálogo (app/ativos.json) para buscar rápido;
// - buscar(indice, texto, opcoes): acha ativos por código, código parcial, nome,
//   apelido ("magalu") e erro de digitação ("petrobas"), com a carteira e os
//   recentes primeiro;
// - lerFrase(texto, ajuda): entende "comprei 100 petr4 a 38,20 ontem" e parecidos;
// - lerNota(texto, ajuda): lê o texto copiado de uma nota de corretagem (padrão
//   SINACOR, o da maioria das corretoras) e devolve as operações;
// - lerNumero(texto): número no jeito brasileiro ou americano, com R$ ou US$.
//
// É um script comum (não módulo) para rodar no navegador sem build; expõe tudo em
// globalThis.KoiwardBusca.
(function () {
  "use strict";

  // ---------- texto ----------
  const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
  const junto = (s) => norm(s).replace(/ /g, "");

  // Palavras que não ajudam a achar a empresa (aparecem em quase todo nome).
  const VAZIAS = new Set(["s", "a", "sa", "s a", "cia", "companhia", "inc", "corp", "corporation", "co", "ltd", "ltda", "plc",
    "de", "do", "da", "dos", "das", "e", "the", "and", "class", "holding", "holdings", "participacoes", "part",
    "fundo", "investimento", "imobiliario", "fii", "resp", "limitada", "classe", "unica", "cl", "com", "group", "grupo"]);

  // Apelidos que as pessoas usam e que o nome oficial não tem.
  // Fatos públicos (nome comercial de cada empresa); a lista é curta de propósito.
  const APELIDOS = {
    magalu: ["MGLU3"], "magazine luiza": ["MGLU3"], "banco do brasil": ["BBAS3"], bb: ["BBAS3"], itau: ["ITUB4", "ITSA4"],
    bradesco: ["BBDC4", "BBDC3"], santander: ["SANB11"], btg: ["BPAC11"], nubank: ["NU", "ROXO34"], nu: ["NU", "ROXO34"],
    petrobras: ["PETR4", "PETR3"], petro: ["PETR4", "PETR3"], eletrobras: ["ELET3", "ELET6"], sabesp: ["SBSP3"], copel: ["CPLE6", "CPLE3"],
    gerdau: ["GGBR4", "GOAU4"], usiminas: ["USIM5"], suzano: ["SUZB3"], klabin: ["KLBN11"], ambev: ["ABEV3"], weg: ["WEGE3"],
    embraer: ["EMBR3"], localiza: ["RENT3"], rumo: ["RAIL3"], raizen: ["RAIZ4"], cosan: ["CSAN3"], vivo: ["VIVT3"], tim: ["TIMS3"],
    "pao de acucar": ["PCAR3"], assai: ["ASAI3"], natura: ["NTCO3"], hapvida: ["HAPV3"], rede: ["RDOR3"], "rede dor": ["RDOR3"],
    b3: ["B3SA3"], bolsa: ["B3SA3"], taesa: ["TAEE11"], cemig: ["CMIG4"], engie: ["EGIE3"], sanepar: ["SAPR11"], caixa: ["CXSE3"],
    google: ["GOOGL", "GOOG"], alphabet: ["GOOGL", "GOOG"], facebook: ["META"], meta: ["META"], apple: ["AAPL"], microsoft: ["MSFT"],
    amazon: ["AMZN"], tesla: ["TSLA"], nvidia: ["NVDA"], netflix: ["NFLX"], berkshire: ["BRK-B"], coca: ["KO"], "coca cola": ["KO"],
    bitcoin: ["BTC"], ethereum: ["ETH"], ether: ["ETH"], solana: ["SOL"], dolar: ["USDBRL"], "dolar comercial": ["USDBRL"],
    sp500: ["IVVB11", "VOO", "SPY"], "s p 500": ["IVVB11", "VOO", "SPY"], ibovespa: ["BOVA11"], ibov: ["BOVA11"],
  };

  // Os mais negociados de cada mercado: desempatam "petrobras" a favor de PETR4.
  // Lista curta e escrita à mão (fato público), não ranking de recomendação.
  const LIQUIDOS = new Set(("PETR4 VALE3 ITUB4 BBDC4 BBAS3 B3SA3 ABEV3 WEGE3 ITSA4 ELET3 RENT3 SUZB3 PRIO3 BPAC11 GGBR4 " +
    "RADL3 EQTL3 VIVT3 LREN3 MGLU3 HAPV3 RDOR3 SBSP3 CMIG4 CPLE6 TAEE11 KLBN11 SANB11 BBSE3 EMBR3 BOVA11 IVVB11 SMAL11 " +
    "HGLG11 MXRF11 KNRI11 XPML11 VISC11 BTLG11 KNCR11 HGRU11 " +
    "AAPL MSFT NVDA AMZN GOOGL META TSLA BRK-B JPM V KO NFLX VOO SPY QQQ BTC ETH SOL USDT").split(" "));

  const MERCADO = { ON: "B3", PN: "B3", PNA: "B3", PNB: "B3", UNT: "B3", FII: "B3", ETF: "B3", BDR: "B3", EUA: "EUA", CRIPTO: "Cripto", CAMBIO: "Câmbio" };
  const CLASSE = { ON: "Ação", PN: "Ação", PNA: "Ação", PNB: "Ação", UNT: "Unit", FII: "FII", ETF: "ETF", BDR: "BDR", EUA: "Ação", CRIPTO: "Cripto", CAMBIO: "Câmbio" };

  /** Nome legível: "PETROLEO BRASILEIRO S.A. PETROBRAS" vira "Petroleo Brasileiro S.A. Petrobras". */
  function nomeBonito(n) {
    const s = String(n ?? "").trim().replace(/\s+/g, " ");
    if (!s) return "";
    if (s !== s.toUpperCase()) return s; // já vem com maiúsculas e minúsculas
    const siglas = new Set(["S.A.", "SA", "S/A", "FII", "ETF", "BDR", "ON", "PN", "LTDA", "CI", "RL", "II", "III", "IV", "BTG", "XP", "BB", "CSHG", "HSI", "TRX", "JHSF", "TRXF"]);
    const minus = new Set(["DE", "DO", "DA", "DOS", "DAS", "E"]);
    return s.split(" ").map((p, i) => siglas.has(p) ? p : (i && minus.has(p) ? p.toLowerCase() : p.charAt(0) + p.slice(1).toLowerCase())).join(" ");
  }

  /**
   * Prepara o catálogo. Cada item da lista é [código, nome, tipo], com tipo em
   * ON, PN, PNA, PNB, UNT, FII, ETF, BDR, EUA, CRIPTO ou CAMBIO.
   */
  function indexar(lista) {
    const itens = [];
    const porCodigo = new Map();
    for (const linha of lista || []) {
      const [t, nome, tipo = ""] = linha;
      if (!t || porCodigo.has(t)) continue;
      const it = criarItem(t, nome, tipo);
      itens.push(it);
      porCodigo.set(t, it);
    }
    return { itens, porCodigo };
  }

  function criarItem(t, nome, tipo) {
    const n = nomeBonito(nome);
    const palavras = norm(n).split(" ").filter((p) => p && !VAZIAS.has(p));
    return { t, n, tipo, m: MERCADO[tipo] || mercadoPeloCodigo(t), k: CLASSE[tipo] || "", tl: t.toLowerCase().replace(/[^a-z0-9]/g, ""), palavras, nj: palavras.join("") };
  }

  /** Bolsa provável só pelo código (para o que não está no catálogo). */
  function mercadoPeloCodigo(t) {
    t = String(t).toUpperCase();
    if (/^(BTC|ETH|SOL|ADA|XRP|DOGE|USDT|USDC|BNB|AVAX|DOT|LINK|LTC|TRX|MATIC|POL|SHIB|TON|XLM|BCH|UNI|ATOM)(-USD)?$/.test(t)) return "Cripto";
    if (/^(USD|EUR)BRL$/.test(t)) return "Câmbio";
    if (/^[A-Z][A-Z0-9]{3}\d{1,2}F?$/.test(t)) return "B3";
    return "EUA";
  }

  /** Distância de edição com troca de letras vizinhas (Damerau, versão simples). Para cedo acima de max. */
  function distancia(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const m = a.length, n = b.length;
    let ant2 = null, ant = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      let menor = i;
      for (let j = 1; j <= n; j++) {
        const custo = a[i - 1] === b[j - 1] ? 0 : 1;
        let v = Math.min(ant[j] + 1, cur[j - 1] + 1, ant[j - 1] + custo);
        if (ant2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, ant2[j - 2] + 1);
        cur.push(v);
        if (v < menor) menor = v;
      }
      if (menor > max) return max + 1;
      ant2 = ant; ant = cur;
    }
    return ant[n];
  }

  /** Nota de 0 (não serve) para cima: quanto o item combina com o texto. */
  function nota(it, q, qj, qPal, semFuzzy) {
    if (!qj) return 0;
    if (it.tl === qj) return 1000;
    // raiz da B3 ("vale", "itub"): vem antes do papel americano de mesmo código (VALE, ITUB)
    if (it.m === "B3" && qj.length === 4 && it.tl.startsWith(qj) && /^\d+$/.test(it.tl.slice(4))) return 990;
    let s = 0;
    if (it.tl.startsWith(qj)) s = 900 - (it.tl.length - qj.length) * 6;
    // nome: começo do nome, começo de uma palavra, todas as palavras digitadas
    if (s < 700 && it.nj.startsWith(qj) && qj.length >= 2) s = 700;
    if (s < 660 && qPal.length === 1 && it.palavras.some((p) => p.startsWith(qj))) s = 660 - (it.palavras.findIndex((p) => p.startsWith(qj)) * 4);
    if (s < 640 && qPal.length > 1 && qPal.every((w) => it.palavras.some((p) => p.startsWith(w)))) s = 640;
    if (s < 450 && qj.length >= 3 && it.nj.includes(qj)) s = 450;
    if (s || semFuzzy) return s;
    // erro de digitação: "petrobas", "itaú unibancco", "nvidea"
    if (qj.length >= 4) {
      const max = qj.length >= 7 ? 2 : 1;
      let melhor = max + 1;
      melhor = Math.min(melhor, distancia(qj, it.tl, max));
      for (const p of it.palavras) {
        if (melhor === 0) break;
        melhor = Math.min(melhor, distancia(qj, p, max));
        if (p.length > qj.length) melhor = Math.min(melhor, distancia(qj, p.slice(0, qj.length), max) + (qj.length >= 5 ? 0 : 1));
      }
      if (qPal.length > 1) melhor = Math.min(melhor, distancia(qj, it.nj.slice(0, qj.length), max));
      if (melhor <= max) return 320 - melhor * 70;
    }
    return 0;
  }

  /**
   * Busca no catálogo e nos extras.
   * opcoes: { limite, carteira: Set de códigos, recentes: [códigos, mais novo primeiro],
   *           extras: [{t, n, tipo|m}] (ativos que o app já conhece fora do catálogo), mercado }
   * Sem texto: carteira e recentes. Devolve [{t, n, m, k, nota, carteira, recente, fuzzy}].
   */
  function buscar(indice, texto, opcoes = {}) {
    const limite = opcoes.limite ?? 8;
    const carteira = opcoes.carteira || new Set();
    const recentes = opcoes.recentes || [];
    const extras = (opcoes.extras || []).map((e) => e.palavras ? e : criarItem(e.t, e.n || e.t, e.tipo || ""));
    const q = norm(texto), qj = q.replace(/ /g, ""), qPal = q.split(" ").filter((p) => p && !VAZIAS.has(p));
    const vistos = new Map();
    const pegar = (it, s, fuzzy) => {
      if (!s) return;
      if (opcoes.mercado && it.m !== opcoes.mercado) return;
      let bonus = 0;
      if (carteira.has(it.t)) bonus += 220;
      const ir = recentes.indexOf(it.t);
      if (ir >= 0) bonus += 140 - ir * 8;
      if (LIQUIDOS.has(it.t)) bonus += 40;
      const v = s + bonus;
      const velho = vistos.get(it.t);
      if (!velho || velho.nota < v) vistos.set(it.t, { t: it.t, n: it.n || velho?.n || "", m: it.m, k: it.k || velho?.k || "", tipo: it.tipo, nota: v, carteira: carteira.has(it.t), recente: ir >= 0, fuzzy: !!fuzzy });
    };
    const porCodigo = indice?.porCodigo || new Map();
    const achar = (t) => porCodigo.get(t) || extras.find((e) => e.t === t) || criarItem(t, t, "");

    if (!qj) {
      for (const t of carteira) pegar(achar(t), 500);
      for (const t of recentes) pegar(achar(t), 400);
      return ordenar(vistos, limite);
    }
    // apelidos ("magalu", "banco do brasil")
    const apelido = APELIDOS[q] || APELIDOS[qj];
    if (apelido) apelido.forEach((t, i) => pegar(achar(t), 780 - i * 10));
    const fora = [...extras, ...[...carteira].filter((t) => !porCodigo.has(t) && !extras.some((e) => e.t === t)).map(achar)];
    // 1ª volta sem erro de digitação (rápida); a 2ª, mais cara, só quando a 1ª achou pouco
    for (const semFuzzy of [true, false]) {
      if (!semFuzzy && vistos.size >= limite) break;
      for (const it of indice?.itens || []) { if (!semFuzzy && vistos.has(it.t)) continue; const s = nota(it, q, qj, qPal, semFuzzy); if (s) pegar(it, s, s < 400); }
      for (const it of fora) { if (!semFuzzy && vistos.has(it.t)) continue; const s = nota(it, q, qj, qPal, semFuzzy); if (s) pegar(it, s, s < 400); }
    }
    return ordenar(vistos, limite);
  }

  function ordenar(vistos, limite) {
    return [...vistos.values()].sort((a, b) => b.nota - a.nota || a.t.length - b.t.length || a.t.localeCompare(b.t)).slice(0, limite);
  }

  // ---------- números ----------
  /**
   * "38,20", "38.20", "1.234,56", "1,234.56", "R$ 3.820", "US$ 1.5k", "10 mil", "1,5 mi".
   * Com um só separador e 3 dígitos depois dele ("1.234"), é milhar, igual ao app;
   * a não ser que opcoes.fracao diga que frações são comuns (cripto).
   */
  function lerNumero(txt, opcoes = {}) {
    let s = String(txt ?? "").trim().toLowerCase().replace(/^(r\$|us\$|u\$|\$)\s*/, "").replace(/\s+/g, " ");
    let mult = 1;
    const sufixo = s.match(/\s*(mil|k|mi|milh(?:ao|ão|oes|ões)|bi)\.?$/);
    if (sufixo) { mult = /^(mil|k)$/.test(sufixo[1]) ? 1e3 : sufixo[1] === "bi" ? 1e9 : 1e6; s = s.slice(0, sufixo.index).trim(); }
    s = s.replace(/\s/g, "");
    if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return NaN;
    const ultVirg = s.lastIndexOf(","), ultPonto = s.lastIndexOf(".");
    let n;
    if (ultVirg >= 0 && ultPonto >= 0) n = ultVirg > ultPonto ? +s.replace(/\./g, "").replace(",", ".") : +s.replace(/,/g, "");
    else if (ultVirg >= 0) n = (s.match(/,/g).length > 1) ? +s.replace(/,/g, "") : +s.replace(",", ".");
    else if (ultPonto >= 0) {
      const pontos = s.match(/\./g).length;
      if (pontos > 1) n = +s.replace(/\./g, "");
      else if (/^[1-9]\d{0,2}\.\d{3}$/.test(s) && !opcoes.fracao) n = +s.replace(".", "");
      else n = +s;
    } else n = +s;
    return Number.isFinite(n) ? n * mult : NaN;
  }

  // ---------- datas ----------
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const DIAS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];

  /** Acha uma data no texto; devolve { iso, texto } ou null. "hoje", "ontem", "anteontem", "sexta", "10/12", "10/12/26", "dia 10". */
  function lerData(q, hoje) {
    const h = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    const menos = (n) => { const d = new Date(h); d.setDate(d.getDate() - n); return d; };
    let m;
    if ((m = q.match(/\b(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?\b/))) {
      let a = m[3] ? +m[3] : h.getFullYear();
      if (a < 100) a += 2000;
      const d = new Date(a, +m[2] - 1, +m[1]);
      if (d.getMonth() !== +m[2] - 1) return null; // 31/02 não existe
      if (!m[3] && d > h) d.setFullYear(a - 1); // "20/12" em janeiro é do ano passado
      return { iso: iso(d), texto: m[0] };
    }
    if ((m = q.match(/\banteontem\b/))) return { iso: iso(menos(2)), texto: m[0] };
    if ((m = q.match(/\bontem\b/))) return { iso: iso(menos(1)), texto: m[0] };
    if ((m = q.match(/\bhoje\b/))) return { iso: iso(h), texto: m[0] };
    if ((m = q.match(/\b(?:na |no |em |desta |dessa |nesta |nessa )?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:\s*feira)?(?:\s+passad[ao])?\b/))) {
      const alvo = DIAS.indexOf(m[1]);
      let n = (h.getDay() - alvo + 7) % 7;
      if (n === 0) n = 7; // "sexta" numa sexta é a da semana passada
      return { iso: iso(menos(n)), texto: m[0] };
    }
    if ((m = q.match(/\bdia (\d{1,2})\b/))) {
      const n = +m[1];
      if (n < 1 || n > 31) return null;
      // o dia N mais recente que existe e não está no futuro (em 15/04, "dia 31" é 31/03)
      for (let k = 0; k < 3; k++) {
        const d = new Date(h.getFullYear(), h.getMonth() - k, n);
        if (d.getDate() === n && d <= h) return { iso: iso(d), texto: m[0] };
      }
      return null;
    }
    return null;
  }

  // ---------- frase livre ----------
  // Palavras que sobram na frase e nunca são o ativo (várias existem como código nos EUA: PARA, SO, MAS, VAI, DIA).
  const COMUNS = new Set(("de da do das dos em no na nos nas as os o a e um uma uns umas reais r us u acoes acao cotas cota minhas meus minha meu " +
    "unidades unidade ao aos preco valor eu hj pra para pro so mas vai dia com sem que mais bem ja ate por pela pelo hoje agora tambem " +
    "aposentadoria reserva carteira conta corretora filho filha filhos mes ano semana passada passado ai la aqui isso esse essa").split(" "));
  const NUM = String.raw`\d[\d.,]*(?:\s*(?:mil|k|mi|milh(?:ao|oes)|bi)\b)?`;

  /**
   * Entende uma frase de lançamento. ajuda: { indice, carteira, recentes, extras, posicao(t) => quantidade, hoje }.
   * Devolve { tipo:'compra'|'venda', ativo, quantidade, preco, total, data, parte:'metade'|'tudo'|null,
   *           ativoTexto, entendi:[...], faltou:[...] } ou null quando não há nada de lançamento.
   */
  function lerFrase(texto, ajuda = {}) {
    const hoje = ajuda.hoje || new Date();
    // Como norm, mas guarda vírgula e ponto entre dígitos (números) e a barra das datas.
    let q = String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/(\d)[.,](?=\d)/g, (x) => x.replace(",", "\u0001").replace(".", "\u0002"))
      .replace(/(\d)\s*\/\s*(?=\d)/g, "$1\u0003")
      .replace(/[^a-z0-9\u0001\u0002\u0003]+/g, " ").trim()
      .replace(/\u0001/g, ",").replace(/\u0002/g, ".").replace(/\u0003/g, "/");
    if (!q) return null;
    const r = { tipo: "compra", ativo: "", quantidade: null, preco: null, total: null, data: null, parte: null, ativoTexto: "", entendi: [], faltou: [] };
    let m;
    if ((m = q.match(/\b(vendi|vender|venda|vendo|vende)\b/) || q.match(/^v(?= )/))) { r.tipo = "venda"; q = q.replace(m[0], " "); }
    else if ((m = q.match(/\b(comprei|comprar|compra|compro|compre|aportei|aporte)\b/) || q.match(/^c(?= )/))) { q = q.replace(m[0], " "); }
    const d = lerData(q, hoje);
    if (d) { r.data = d.iso; q = q.replace(d.texto, " "); }
    // preço: "a 38,20", "por 38", "@ 38" (o @ some no norm: tratamos "a"), "preco 38", "cada"
    if ((m = q.match(new RegExp(String.raw`\b(?:a|por|preco(?: de)?|pm(?: de)?|cada|cotacao)\s+(?:r\s+|us\s+|u\s+)?(${NUM})(?:\s+cada)?\b`)))) {
      r.preco = lerNumero(m[1]); q = q.replace(m[0], " ");
    }
    // total: "r$ 1000 de bitcoin", "1000 reais de petr4", "us$ 500 em aapl"
    if ((m = q.match(new RegExp(String.raw`(?:^|\s)(?:(?:r|us|u)\s+(${NUM})|(${NUM})\s+(?:reais|dolares|dolar|real|pila|conto|contos))\s+(?:de|em|no|na)\b`)))) {
      r.total = lerNumero(m[1] || m[2]); q = q.replace(m[0], " ");
    }
    // parte: "metade de", "tudo de", "todas as", "um terco"
    if ((m = q.match(/\b(metade|tudo|todas|todos|toda)\b(?:\s+(?:de|das|dos|as|os|minhas|meus|minha|meu))*/))) {
      r.parte = m[1] === "metade" ? "metade" : "tudo"; q = q.replace(m[0], " ");
    }
    // quantidade: primeiro número que sobrou, com "acoes de", "cotas de", "unidades de"
    if ((m = q.match(new RegExp(String.raw`(?:^|\s)(${NUM})(?:\s+(?:acoes|acao|cotas|cota|unidades|unidade|papeis|papel|lotes?))?(?:\s+(?:de|da|do))?(?=\s|$)`)))) {
      r.qBruta = m[1]; q = q.replace(m[0], " ");
    }
    // preço sem palavra antes: o número que sobrou depois do ativo ("c 100 petr4 38,2")
    const sobra = q.split(" ").filter(Boolean);
    const numsSobra = sobra.filter((w) => /^\d[\d.,]*$/.test(w));
    if (r.preco == null && numsSobra.length === 1 && r.qBruta != null) { r.preco = lerNumero(numsSobra[0]); }
    const resto = sobra.filter((w) => !/^\d[\d.,]*$/.test(w) && !COMUNS.has(w));
    // ativo: um código no texto, ou o nome resolvido pela busca
    const maiusculas = new Set(String(texto).split(/[^A-Za-z0-9.-]+/).filter((w) => w.length >= 1 && w === w.toUpperCase() && /[A-Z]/.test(w)).map((w) => w.toLowerCase()));
    const codigo = resto.find((w) => /^[a-z][a-z0-9]{3}\d{1,2}f?$/.test(w)) ||
      resto.find((w) => /^[a-z]{1,5}$/.test(w) && ajuda.indice?.porCodigo.has(w.toUpperCase()) && (maiusculas.has(w) || (resto.length === 1 && w.length >= 2)));
    if (codigo) { r.ativo = codigo.toUpperCase().replace(/F$/, ""); r.ativoTexto = codigo; }
    else if (resto.length) {
      r.ativoTexto = resto.join(" ");
      const achados = buscar(ajuda.indice, r.ativoTexto, { ...ajuda, limite: 1 });
      if (achados[0] && achados[0].nota >= 400) r.ativo = achados[0].t;
    }
    if (r.qBruta != null) r.quantidade = lerNumero(r.qBruta, { fracao: mercadoPeloCodigo(r.ativo || "") === "Cripto" });
    delete r.qBruta;
    if (!r.ativo && r.quantidade == null && r.preco == null && r.total == null && !r.parte) return null;
    if (r.parte && r.ativo && typeof ajuda.posicao === "function") {
      const tem = ajuda.posicao(r.ativo) || 0;
      if (tem > 0) r.quantidade = r.parte === "metade" ? arred(tem / 2, r.ativo) : tem;
    }
    if (r.total != null && r.preco > 0 && r.quantidade == null) r.quantidade = arred(r.total / r.preco, r.ativo);
    if (r.total != null && r.quantidade > 0 && r.preco == null) r.preco = Math.round(r.total / r.quantidade * 100) / 100;
    if (!r.ativo) r.faltou.push("ativo");
    if (r.quantidade == null && r.total == null) r.faltou.push("quantidade");
    if (r.preco == null && r.total == null) r.faltou.push("preço");
    if (Number.isNaN(r.preco)) { r.preco = null; r.faltou.push("preço"); }
    if (Number.isNaN(r.quantidade)) { r.quantidade = null; r.faltou.push("quantidade"); }
    return r;
  }

  /** Quantidade a partir de um valor: ação da B3 em número inteiro (lote fracionário), cripto e EUA com frações. */
  function arred(q, ativo) {
    if (mercadoPeloCodigo(ativo || "") === "B3") return Math.floor(q);
    return Math.floor(q * 1e8) / 1e8;
  }

  /** Várias operações numa linha ou em várias: "comprei 10 petr4 a 38 e vendi 5 vale3 a 60". */
  function lerFrases(texto, ajuda) {
    // Cada linha (ou parte com ";") é lida sozinha. Dentro dela, "comprei 100 PETR4 e 50 VALE3 a 61,40" são duas
    // operações: o "e" antes de quantidade e código também separa, e a parte sem verbo nem data fica com os da
    // primeira ("vendi ontem 100 PETR4 e 50 VALE3" vende as duas, ontem). O preço não passa de uma para a outra.
    const VERBO = /(?:^|\s)(vendi|vender|venda|vendo|vende|comprei|comprar|compra|compro|compre|aportei|aporte|c|v)(?=\s|$)/i;
    const saida = [];
    for (const linha of String(texto).split(/\n|;/).map((s) => s.trim()).filter(Boolean)) {
      const partes = linha.split(/\s+e\s+(?=(?:comprei|vendi|compra|venda|compro|vendo|aportei|c|v)\b)|\s+e\s+(?=\d[\d.,]*\s+(?:a[cç][õo]es\s+(?:d[ae]\s+)?)?[a-z]{4}\d{1,2}\b)/i).map((s) => s.trim()).filter(Boolean);
      let primeira = null;
      for (const p of partes) {
        const r = lerFrase(p, ajuda);
        if (!r) continue;
        if (!primeira) { primeira = r; saida.push(r); continue; }
        if (!VERBO.test(p)) r.tipo = primeira.tipo;
        if (!r.data && primeira.data) r.data = primeira.data;
        saida.push(r);
      }
    }
    return saida;
  }

  // ---------- nota de corretagem ----------
  // Sufixo do código da B3 pela classe que a nota escreve.
  const SUFIXO = { ON: ["3"], PN: ["4"], PNA: ["5"], PNB: ["6"], PNC: ["7"], PND: ["8"], UNT: ["11"], UNIT: ["11"], CI: ["11"], DR3: ["34", "35", "33"], DRN: ["34", "35"], DR2: ["33", "35"], BDR: ["34", "35"] };

  /**
   * Lê o texto colado de uma nota de corretagem (padrão SINACOR: Clear, XP, Rico, BTG,
   * Inter, Nu e outras). Devolve { data, operacoes:[{tipo, ativo, quantidade, preco, valor, especificacao, taxas}], taxas, naoAchei:[especificação] }.
   */
  function lerNota(texto, ajuda = {}) {
    const linhas = String(texto).replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
    if (linhas.length < 1) return null;
    const tudo = linhas.join("\n");
    let data = null, m;
    if ((m = tudo.match(/preg[aã]o[\s\S]{0,80}?(\d{2})\/(\d{2})\/(\d{4})/i) || tudo.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/))) data = `${m[3]}-${m[2]}-${m[1]}`;
    const ops = [];
    const naoAchei = [];
    // "1-BOVESPA C VISTA PETROBRAS PN N2 100 38,20 3.820,00 D"
    const re = /(?:^|\s)(C|V)\s+(VISTA|FRACIONARIO|FRACIONÁRIO|TERMO)\s+(.+?)\s+(\d[\d.]*)\s+(\d[\d.]*,\d{2,})\s+(\d[\d.]*,\d{2})\s*([DC])?\s*$/i;
    for (const l of linhas) {
      const x = l.match(re);
      if (!x) continue;
      const espec = x[3].replace(/\s[#@*]+/g, " ").replace(/\s[#@*]+$/, "").trim();
      const quantidade = lerNumero(x[4]), preco = lerNumero(x[5]), valor = lerNumero(x[6]);
      const ativo = ativoDaEspecificacao(espec, ajuda);
      if (!ativo) naoAchei.push(espec);
      ops.push({ tipo: x[1].toUpperCase() === "V" ? "venda" : "compra", ativo, quantidade, preco, valor, especificacao: espec, taxas: 0 });
    }
    if (!ops.length) return null;
    // custos da nota: taxa de liquidação, registro, emolumentos, corretagem, ISS, taxa operacional
    let taxas = 0;
    const custos = /(taxa de liquida[cç][aã]o|taxa de registro|taxa de termo|taxa a\.?n\.?a\.?|emolumentos|taxa operacional|corretagem|iss\b|impostos|execu[cç][aã]o|cust[oó]dia|taxa de transfer)[^\d\n]*(\d[\d.]*,\d{2})/gi;
    let c;
    while ((c = custos.exec(tudo))) taxas += lerNumero(c[2]);
    taxas = Math.round(taxas * 100) / 100;
    const soma = ops.reduce((a, o) => a + (o.valor || 0), 0);
    if (taxas > 0 && soma > 0) {
      let usado = 0;
      ops.forEach((o, i) => {
        o.taxas = i === ops.length - 1 ? Math.round((taxas - usado) * 100) / 100 : Math.round(taxas * o.valor / soma * 100) / 100;
        usado += o.taxas;
      });
    }
    return { data, operacoes: ops, taxas, naoAchei };
  }

  /** "PETROBRAS PN N2" vira PETR4; "FII CSHG LOG HGLG11 CI" vira HGLG11; "ITAUUNIBANCO PN EJ N1" vira ITUB4. */
  function ativoDaEspecificacao(espec, ajuda) {
    const E = espec.toUpperCase();
    const direto = E.match(/\b([A-Z][A-Z0-9]{3}\d{1,2})\b/);
    if (direto) return direto[1];
    const partes = E.split(" ");
    const iClasse = partes.findIndex((p) => SUFIXO[p]);
    const empresa = (iClasse > 0 ? partes.slice(0, iClasse) : partes).filter((p) => !/^(FII|ETF|BDR|N1|N2|NM|MA|MB|EJ|ED|EDJ|ER|EB|ES|EX|DR\d?)$/.test(p)).join(" ");
    const sufixos = iClasse >= 0 ? SUFIXO[partes[iClasse]] : null;
    const ej = junto(empresa);
    if (!ej) return "";
    const cand = (ajuda.indice?.itens || []).filter((it) => it.m === "B3" && (it.nj.includes(ej) || it.tl.startsWith(ej.slice(0, 4)) && ej.length <= 5 || (ej.length >= 5 && it.nj.startsWith(ej.slice(0, Math.max(5, ej.length - 2))))));
    const comClasse = sufixos ? cand.filter((it) => sufixos.some((s) => it.t.endsWith(s) && /^[A-Z][A-Z0-9]{3}$/.test(it.t.slice(0, it.t.length - s.length)))) : cand;
    const lista = comClasse.length ? comClasse : [];
    if (!lista.length) return "";
    lista.sort((a, b) => (LIQUIDOS.has(b.t) - LIQUIDOS.has(a.t)) || (sufixos ? sufixos.findIndex((s) => a.t.endsWith(s)) - sufixos.findIndex((s) => b.t.endsWith(s)) : 0) || a.t.localeCompare(b.t));
    return lista[0].t;
  }

  /** Parece nota de corretagem? (para o campo de texto saber quando ler como nota) */
  const pareceNota = (texto) => /\b(C|V)\s+(VISTA|FRACIONARIO|FRACIONÁRIO)\b/i.test(texto) || /nota de (negocia|corretagem)/i.test(texto);

  globalThis.KoiwardBusca = { norm, nomeBonito, indexar, buscar, lerNumero, lerData, lerFrase, lerFrases, lerNota, pareceNota, mercadoPeloCodigo, distancia, APELIDOS, LIQUIDOS };
})();
