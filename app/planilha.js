// Importar compras e vendas de uma planilha de outro app ou da própria pessoa (CSV ou as linhas de um .xlsx).
// Tudo é lido neste aparelho. O arquivo nunca sai daqui: só as operações vão para o motor.
// Regra deste arquivo: na dúvida, a linha fica de fora com o motivo, ou a tela pergunta. Número errado
// que entra calado na carteira é o pior erro possível.
// Arquivo comum (sem import/export) para o navegador e os testes lerem igual.
(function (raiz) {
  const semAcento = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

  /** Qual separador de campo a primeira linha usa (; tab ou ,). */
  function separadorDeCampo(texto) {
    const primeira = String(texto ?? "").replace(/^﻿/, "").split(/\r?\n/, 1)[0] ?? "";
    const conta = (c) => primeira.split(c).length - 1;
    return [";", "\t", ","].sort((a, b) => conta(b) - conta(a))[0];
  }

  /** CSV -> linhas[][]. Respeita aspas. */
  function lerCsv(texto) {
    const t = String(texto ?? "").replace(/^﻿/, "");
    const sep = separadorDeCampo(t);
    const linhas = [];
    let linha = [], campo = "", aspas = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (aspas) {
        if (c === '"' && t[i + 1] === '"') { campo += '"'; i++; }
        else if (c === '"') aspas = false;
        else campo += c;
      } else if (c === '"' && campo === "") aspas = true;
      else if (c === sep) { linha.push(campo); campo = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && t[i + 1] === "\n") i++;
        linha.push(campo); linhas.push(linha); linha = []; campo = "";
      } else campo += c;
    }
    if (campo !== "" || linha.length) { linha.push(campo); linhas.push(linha); }
    return linhas.filter((l) => l.some((c) => String(c).trim() !== ""));
  }

  // Nomes de coluna de vários apps e idiomas (sem acento, minúsculas), do mais específico para o mais geral.
  // A pessoa troca na prévia se o Koiward errar.
  const NOMES = {
    data: ["trade date", "data operacao", "data da operacao", "data do negocio", "data de negociacao", "data compra", "data", "date", "datum", "fecha"],
    ativo: ["ativo", "codigo", "codigo ativo", "codigo de negociacao", "ticker", "papel", "symbol", "simbolo", "code", "acao", "instrument", "titulo"],
    tipo: ["operacao c/v", "c/v", "compra/venda", "operacao", "tipo de operacao", "tipo de movimentacao", "movimentacao", "action", "side", "type", "tipo", "natureza"],
    quantidade: ["quantidade", "qtd", "qtde", "quant", "quantity", "qty", "shares", "anzahl", "cotas"],
    preco: ["purchase price", "preco unitario", "preco de compra", "valor unitario", "unit price", "unitprice", "preco", "preco medio", "price", "kurs"],
    total: ["valor total", "valor da operacao", "valor operacao", "total", "valor", "amount", "value"],
    taxas: ["taxas", "taxa", "corretagem", "custos", "emolumentos", "impostos", "fee", "fees", "commission", "comissao", "gebuhren"],
    moeda: ["moeda", "currency", "waehrung", "divisa"],
    instituicao: ["corretora", "instituicao", "broker", "banco", "conta"],
  };
  const CAMPOS = Object.keys(NOMES);
  // Títulos que parecem preço, valor ou data, mas são da cotação de hoje ou da liquidação: nunca valem.
  const NAO = /current|atual|mercado|market|last|close|ultimo|fechamento|liquidacao|settlement|cotacao/;

  /** "C", "Compra", "Buy", "Venda"... -> "compra" | "venda" | null (bonificação, dividendo, transferência ficam de fora). */
  function tipo(v) {
    const s = semAcento(v);
    if (/^(c|compra|compra a vista|buy|b|kauf|purchase|bought)$/.test(s) || /^compra\b/.test(s)) return "compra";
    if (/^(v|venda|venda a vista|sell|s|verkauf|sale|sold)$/.test(s) || /^venda\b/.test(s)) return "venda";
    return null;
  }

  /** Acha a linha do cabeçalho (até a 10ª) e qual coluna é cada campo. Várias colunas de taxa são somadas. */
  function detectar(linhas) {
    let melhor = { linha: 0, mapa: {}, pontos: -1 };
    for (let i = 0; i < Math.min(10, linhas.length); i++) {
      const cab = linhas[i].map(semAcento);
      const mapa = {};
      const usada = (k) => Object.values(mapa).flat().includes(k);
      let pontos = 0;
      for (const campo of CAMPOS) {
        let j = -1;
        if (campo === "tipo") {
          // A coluna que mais tem compra/venda de verdade (uma coluna "Tipo" com Ação/FII não serve).
          const cands = cab.map((c, k) => [c, k]).filter(([c, k]) => c && !usada(k) && NOMES.tipo.some((n) => c === n || (n.length > 3 && c.includes(n))));
          const nota = ([, k]) => linhas.slice(i + 1, i + 41).filter((l) => tipo(l[k])).length;
          const boa = cands.map((x) => [x, nota(x)]).sort((a, b) => b[1] - a[1])[0];
          if (boa && boa[1] > 0) j = boa[0][1];
        } else {
          for (const nome of NOMES[campo]) { j = cab.findIndex((c, k) => c === nome && !usada(k)); if (j >= 0) break; }
          if (j < 0) j = cab.findIndex((c, k) => c && !usada(k) && !NAO.test(c) && NOMES[campo].some((n) => n.length > 3 && c.includes(n)));
        }
        if (j >= 0) { mapa[campo] = j; pontos++; }
      }
      // Outras colunas de custo (corretagem, emolumentos, impostos) somam com a de taxas.
      if (mapa.taxas != null) {
        const extras = cab.map((c, k) => k).filter((k) => k !== mapa.taxas && !usada(k) && NOMES.taxas.includes(cab[k]));
        if (extras.length) mapa.taxasExtras = extras;
      }
      if (pontos > melhor.pontos) melhor = { linha: i, mapa, pontos };
    }
    return { cabecalho: linhas[melhor.linha] ?? [], linhaCabecalho: melhor.linha, mapa: melhor.mapa };
  }

  const limparNumero = (v) => String(v ?? "").trim().replace(/[−‒–]/g, "-");
  /**
   * Qual é o separador decimal das colunas de número: "," "." ou null quando nada no arquivo decide
   * (só números como "1.234", que podem ser mil e duzentos ou um vírgula dois). Aí a tela pergunta.
   */
  function separadorDecimal(linhas, { linhaCabecalho = 0, mapa = {} } = {}, dica = null) {
    let virg = 0, ponto = 0, amb = 0;
    const cols = ["quantidade", "preco", "total", "taxas"].map((c) => mapa[c]).filter((k) => k != null && k !== "");
    for (const l of linhas.slice(linhaCabecalho + 1)) {
      for (const k of cols) {
        if (typeof l[k] === "number") continue;
        if (ambiguo(l[k])) amb++;
        const s = limparNumero(l[k]).replace(/[^\d,.]/g, "");
        if (!s) continue;
        if (/,\d{1,2}$|,\d{4,}$/.test(s) || /\.\d{3},/.test(s)) virg++;
        if (/\.\d{1,2}$|\.\d{4,}$/.test(s) || /,\d{3}\./.test(s)) ponto++;
      }
    }
    if (virg && !ponto) return ",";
    if (ponto && !virg) return ".";
    // Nenhum número decide: sem "1.234" no arquivo, tanto faz; com, ";" é planilha brasileira (ponto é milhar); senão, a pessoa decide.
    if (!virg && !ponto) return !amb ? "." : dica === ";" ? "," : null;
    return null; // as duas formas no mesmo arquivo: a pessoa decide
  }

  /** Número, com o separador decimal do arquivo. "1.234,56", "1,234.56", "R$ 38,00", "(12,5)", "1,5E-05", "38-". */
  function numero(v, decimal = null) {
    if (typeof v === "number") return v;
    let s = limparNumero(v);
    const compacto = s.replace(/\s/g, "");
    const neg = /^\(.*\)$/.test(compacto) || /^[^\d]*-\d/.test(compacto) || /^-/.test(compacto) || /\d-$/.test(compacto);
    s = s.replace(/[^\d,.eE+\-]/g, "").replace(/^-|-$/g, "");
    if (/^\d+([.,]\d+)?e[-+]?\d+$/i.test(s)) { const n = Number(s.replace(",", ".")); return neg ? -n : n; } // notação científica do Excel
    s = s.replace(/[eE+\-]/g, "");
    if (!/\d/.test(s)) return NaN;
    if (decimal === ",") s = s.replace(/\./g, "").replace(",", ".");
    else if (decimal === ".") s = s.replace(/,/g, "");
    else {
      const v1 = s.lastIndexOf(","), p1 = s.lastIndexOf(".");
      if (v1 >= 0 && p1 >= 0) s = v1 > p1 ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
      else if ((s.match(/,/g) || []).length > 1) s = s.replace(/,/g, ""); // "1,000,000"
      else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, ""); // "1.234.567"
      else s = s.replace(",", ".");
    }
    const n = parseFloat(s);
    return neg ? -n : n;
  }
  /** Um número que só o separador decimal decide ("1.234", "1,234"). */
  const ambiguo = (v) => typeof v !== "number" && /^[^\d]*\d{1,3}[.,]\d{3}[^\d]*$/.test(limparNumero(v));

  /** Qual formato de data a coluna usa: "dmy", "mdy", "iso" (sem dd/mm nem mm/dd) ou null (não dá para saber). */
  function formatoDasDatas(valores) {
    let dia = false, mes = false, algum = false;
    for (const v of valores) {
      const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(String(v ?? "").trim());
      if (!m) continue;
      algum = true;
      if (+m[1] > 12) dia = true;
      if (+m[2] > 12) mes = true;
    }
    if (!algum) return "iso";
    return dia && !mes ? "dmy" : mes && !dia ? "mdy" : null;
  }

  /** Data -> "AAAA-MM-DD" (ou null). Aceita AAAA-MM-DD (com hora e fuso), AAAAMMDD, dd/mm/aaaa, mm/dd/aaaa e série do Excel. */
  function data(v, formato = "dmy") {
    if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000).toISOString().slice(0, 10);
    const s = String(v ?? "").trim();
    let a, m, d, r;
    if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
      const t = new Date(s); // com fuso: o dia é o do relógio de quem importa
      if (!Number.isFinite(t.getTime())) return null;
      [a, m, d] = [t.getFullYear(), t.getMonth() + 1, t.getDate()];
    } else if ((r = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) [a, m, d] = [r[1], r[2], r[3]];
    else if ((r = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) [a, m, d] = [r[1], r[2], r[3]];
    else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s))) {
      [d, m] = formato === "mdy" ? [r[2], r[1]] : [r[1], r[2]];
      a = r[3].length === 2 ? (2000 + +r[3] > new Date().getFullYear() ? "19" : "20") + r[3] : r[3]; // 99 é 1999, não 2099
    } else return null;
    const iso = `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const dt = new Date(iso + "T00:00:00Z");
    return Number.isFinite(dt.getTime()) && dt.toISOString().slice(0, 10) === iso ? iso : null; // recusa 31/02
  }

  const RODAPE = /^(TOTAL|TOTAIS|SUBTOTAL|SALDO|RESUMO)$/;
  /** Código como o Koiward usa: PETR4.SA -> PETR4; BTC-USD -> { codigo: BTC, moeda: USD }; sem espaços. */
  function ativo(v) {
    let s = String(v ?? "").trim().toUpperCase().replace(/\s+/g, "");
    let moeda = null;
    const m = /-(USD|BRL|EUR)$/.exec(s);
    if (m) { moeda = m[1]; s = s.slice(0, -4); }
    s = s.replace(/\.SA$/, "");
    if (/^[A-Z]{4}\d{1,2}F$/.test(s)) s = s.slice(0, -1); // fracionário: PETR4F -> PETR4
    if (RODAPE.test(s) || !/^[A-Z0-9.\-^=_]{1,24}$/.test(s)) return null;
    return moeda ? { codigo: s, moeda } : s;
  }
  const SIMBOLOS = { "R$": "BRL", "US$": "USD", "$": "USD", "€": "EUR", "£": "GBP" };
  function moedaDe(v) {
    const s = String(v ?? "").trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(s)) return s;
    return SIMBOLOS[s] ?? null;
  }

  /**
   * Linhas + mapa de colunas -> lançamentos para o motor, e as linhas que não deram, com o motivo.
   * moedaPadrao(codigo) diz a moeda quando a planilha não tem a coluna. decimal null = perguntar.
   */
  function converter(linhas, { linhaCabecalho = 0, mapa = {}, formatoData = "dmy", decimal = null, moedaPadrao = () => "BRL", hoje = new Date().toISOString().slice(0, 10) } = {}) {
    const lancamentos = [], problemas = [], ignoradas = [];
    const largura = (linhas[linhaCabecalho] ?? []).length;
    const tem = (campo) => mapa[campo] != null && mapa[campo] !== "";
    const col = (l, campo) => (tem(campo) ? l[mapa[campo]] : undefined);
    const num = (x) => numero(x, decimal);
    for (let i = linhaCabecalho + 1; i < linhas.length; i++) {
      const l = linhas[i], n = i + 1;
      if (!l || l.every((c) => String(c ?? "").trim() === "")) continue;
      const fora = (motivo, lista = problemas) => lista.push({ linha: n, motivo });
      if (largura && l.length > largura && l.slice(largura).some((c) => String(c ?? "").trim() !== "")) { fora("colunas a mais que o título (vírgula decimal sem aspas?)"); continue; }
      const a = ativo(col(l, "ativo"));
      const cod = a && typeof a === "object" ? a.codigo : a;
      if (!cod) {
        const bruto = String(col(l, "ativo") ?? "").trim();
        if (bruto && RODAPE.test(bruto.toUpperCase())) fora("linha de total", ignoradas);
        else fora(bruto ? "não é código de ativo (" + bruto.slice(0, 20) + ")" : "sem código de ativo");
        continue;
      }
      let t = null;
      if (tem("tipo")) { t = tipo(col(l, "tipo")); if (!t) { fora("não é compra nem venda (" + String(col(l, "tipo") ?? "").slice(0, 30) + ")", ignoradas); continue; } }
      if (formatoData === null) { // formato ainda não escolhido: só passa data que lê igual nos dois jeitos
        const r = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/.exec(String(col(l, "data") ?? "").trim());
        if (r && +r[1] !== +r[2]) { fora("data que pode ser dia/mês ou mês/dia: escolha o formato acima"); continue; }
      }
      const dia = data(col(l, "data"), formatoData ?? "dmy");
      if (!dia) { fora("data que não entendi (" + String(col(l, "data") ?? "").slice(0, 20) + ")"); continue; }
      if (dia > hoje) { fora("data no futuro (" + dia.split("-").reverse().join("/") + "): dia e mês trocados?"); continue; }
      if (decimal === null && ["quantidade", "preco", "total"].some((c) => ambiguo(col(l, c)))) { fora("número que pode ser mil ou decimal: escolha o separador acima"); continue; }
      let qtd = num(col(l, "quantidade"));
      if (!t && Number.isFinite(qtd)) t = qtd < 0 ? "venda" : "compra"; // sem coluna de tipo: o sinal da quantidade diz
      qtd = Math.abs(qtd);
      if (!(qtd > 0)) { fora("sem quantidade"); continue; }
      let preco = Math.abs(num(col(l, "preco")));
      const total = Math.abs(num(col(l, "total")));
      let doTotal = false;
      if (!(preco > 0) && total > 0) { preco = total / qtd; doTotal = true; }
      if (!(preco > 0)) { fora("sem preço"); continue; }
      // Preço e total juntos precisam bater (erro de separador, total com taxas, coluna trocada).
      if (!doTotal && total > 0 && Math.abs(preco * qtd - total) / total > 0.02) { fora("preço × quantidade não bate com o total"); continue; }
      let taxas = [mapa.taxas, ...(mapa.taxasExtras ?? [])].filter((k) => k != null && k !== "").reduce((s, k) => { const x = Math.abs(num(l[k])); return s + (Number.isFinite(x) ? x : 0); }, 0);
      taxas = Math.round(taxas * 100) / 100;
      const moeda = moedaDe(col(l, "moeda")) ?? (a && typeof a === "object" ? a.moeda : null) ?? moedaPadrao(cod);
      const inst = String(col(l, "instituicao") ?? "").trim().slice(0, 80);
      lancamentos.push({ ativo: cod, tipo: t, quantidade: qtd, preco: Math.round(preco * 1e8) / 1e8, taxas, data: dia, moeda,
        ...(inst ? { instituicao: inst } : {}), ...(doTotal ? { precoDoTotal: true } : {}) });
    }
    return { lancamentos, problemas, ignoradas };
  }

  /** Resumo por ativo, para a pessoa comparar com o app de onde veio: quantidade final e total comprado. */
  function resumoPorAtivo(lancamentos) {
    const m = new Map();
    for (const l of lancamentos) {
      const r = m.get(l.ativo) ?? { ativo: l.ativo, moeda: l.moeda, quantidade: 0, comprado: 0, operacoes: 0 };
      r.quantidade += l.tipo === "compra" ? l.quantidade : -l.quantidade;
      if (l.tipo === "compra") r.comprado += l.quantidade * l.preco + l.taxas;
      r.operacoes++;
      m.set(l.ativo, r);
    }
    return [...m.values()].sort((a, b) => b.comprado - a.comprado);
  }

  raiz.KoiwardPlanilha = { lerCsv, separadorDeCampo, detectar, separadorDecimal, converter, resumoPorAtivo, numero, ambiguo, data, formatoDasDatas, tipo, ativo, moedaDe, CAMPOS };
})(typeof window !== "undefined" ? window : globalThis);
