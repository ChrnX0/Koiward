// Importar compras e vendas de uma planilha de outro app ou da própria pessoa (CSV ou as linhas de um .xlsx).
// Tudo é lido neste aparelho. O arquivo nunca sai daqui: só as operações vão para o motor.
// Arquivo comum (sem import/export) para o navegador e os testes lerem igual.
(function (raiz) {
  const semAcento = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

  /** CSV -> linhas[][]. Acha o separador (; , ou tab) pela primeira linha; respeita aspas. */
  function lerCsv(texto) {
    const t = String(texto ?? "").replace(/^﻿/, "");
    const primeira = t.split(/\r?\n/, 1)[0] ?? "";
    const conta = (c) => primeira.split(c).length - 1;
    const sep = [";", "\t", ","].sort((a, b) => conta(b) - conta(a))[0];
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

  // Nomes de coluna de vários apps e idiomas (sem acento, minúsculas). A pessoa pode trocar na prévia.
  const NOMES = {
    data: ["trade date", "data operacao", "data da operacao", "data do negocio", "data de negociacao", "data compra", "data", "date", "datum", "fecha"],
    ativo: ["ativo", "codigo", "codigo ativo", "codigo de negociacao", "ticker", "papel", "symbol", "simbolo", "code", "acao", "instrument", "titulo"],
    tipo: ["tipo", "operacao", "operacao c/v", "c/v", "compra/venda", "tipo de movimentacao", "tipo de operacao", "action", "type", "side", "movimentacao", "natureza"],
    quantidade: ["quantidade", "qtd", "qtde", "quant", "quantity", "qty", "shares", "anzahl", "cotas"],
    preco: ["purchase price", "preco unitario", "preco de compra", "valor unitario", "unit price", "unitprice", "preco", "preco medio", "price", "kurs", "cotacao"],
    total: ["valor", "valor total", "total", "valor da operacao", "valor operacao", "amount", "value"],
    taxas: ["taxas", "taxa", "corretagem", "custos", "fee", "fees", "commission", "comissao", "gebuhren", "emolumentos"],
    moeda: ["moeda", "currency", "waehrung", "divisa"],
    instituicao: ["corretora", "instituicao", "broker", "banco", "conta"],
  };
  const CAMPOS = Object.keys(NOMES);

  /** Acha a linha do cabeçalho (até a 10ª) e qual coluna é cada campo. */
  function detectar(linhas) {
    let melhor = { linha: 0, mapa: {}, pontos: -1 };
    for (let i = 0; i < Math.min(10, linhas.length); i++) {
      const cab = linhas[i].map(semAcento);
      const mapa = {};
      let pontos = 0;
      for (const campo of CAMPOS) {
        // Nome exato primeiro, na ordem de preferência (o mais específico antes: "trade date" antes de "date");
        // depois um nome conhecido contido no título da coluna.
        let j = -1;
        for (const nome of NOMES[campo]) { j = cab.findIndex((c, k) => c === nome && !Object.values(mapa).includes(k)); if (j >= 0) break; }
        if (j < 0) j = cab.findIndex((c, k) => c && !Object.values(mapa).includes(k) && !/current|atual/.test(c) && NOMES[campo].some((n) => n.length > 3 && c.includes(n)));
        if (j >= 0 && !Object.values(mapa).includes(j)) { mapa[campo] = j; pontos++; }
      }
      if (pontos > melhor.pontos) melhor = { linha: i, mapa, pontos };
    }
    return { cabecalho: linhas[melhor.linha] ?? [], linhaCabecalho: melhor.linha, mapa: melhor.mapa };
  }

  /** Número em qualquer formato comum: "1.234,56", "1,234.56", "R$ 38,00", "US$ 12.30", "(12,5)". */
  function numero(v) {
    if (typeof v === "number") return v;
    let s = String(v ?? "").trim();
    const negativo = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/[^\d,.\-]/g, ""));
    s = s.replace(/[^\d,.]/g, "");
    if (!s) return NaN;
    const ultVirg = s.lastIndexOf(","), ultPonto = s.lastIndexOf(".");
    if (ultVirg > ultPonto) s = s.replace(/\./g, "").replace(",", ".");
    else if (ultPonto > ultVirg && ultVirg >= 0) s = s.replace(/,/g, "");
    else if (ultVirg < 0 && (s.match(/\./g) || []).length > 1) s = s.replace(/\./g, ""); // "1.234.567"
    const n = parseFloat(s);
    return negativo ? -n : n;
  }

  /** Qual formato de data a coluna usa: dia primeiro (dd/mm) ou mês primeiro (mm/dd). null = não dá para saber. */
  function formatoDasDatas(valores) {
    let dia = false, mes = false;
    for (const v of valores) {
      const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(String(v ?? "").trim());
      if (!m) continue;
      if (+m[1] > 12) dia = true;
      if (+m[2] > 12) mes = true;
    }
    return dia && !mes ? "dmy" : mes && !dia ? "mdy" : null;
  }

  /** Data -> "AAAA-MM-DD" (ou null). Aceita AAAA-MM-DD, AAAAMMDD, dd/mm/aaaa, mm/dd/aaaa e série do Excel. */
  function data(v, formato = "dmy") {
    if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10);
    const s = String(v ?? "").trim();
    let a, m, d, r;
    if ((r = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) [a, m, d] = [r[1], r[2], r[3]];
    else if ((r = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) [a, m, d] = [r[1], r[2], r[3]];
    else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s))) {
      [d, m] = formato === "mdy" ? [r[2], r[1]] : [r[1], r[2]];
      a = r[3].length === 2 ? "20" + r[3] : r[3];
    } else return null;
    const iso = `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const dt = new Date(iso + "T00:00:00Z");
    return Number.isFinite(dt.getTime()) && dt.toISOString().slice(0, 10) === iso ? iso : null; // recusa 31/02
  }

  /** "C", "Compra", "Buy", "Venda"... -> "compra" | "venda" | null (dividendo, depósito etc. ficam de fora). */
  function tipo(v) {
    const s = semAcento(v);
    if (/^(c|compra|compra a vista|buy|b|kauf|purchase|bought|credito|entrada)$/.test(s) || /^compra\b/.test(s)) return "compra";
    if (/^(v|venda|venda a vista|sell|s|verkauf|sale|sold|debito|saida)$/.test(s) || /^venda\b/.test(s)) return "venda";
    return null;
  }

  /** Código como o Koiward usa: PETR4.SA -> PETR4; BTC-USD -> BTC; sem espaços. */
  function ativo(v) {
    let s = String(v ?? "").trim().toUpperCase().replace(/\s+/g, "");
    s = s.replace(/\.SA$/, "").replace(/-(USD|BRL)$/, "");
    if (/^[A-Z]{4}\d{1,2}F$/.test(s)) s = s.slice(0, -1); // fracionário: PETR4F -> PETR4
    return /^[A-Z0-9.\-^=_]{1,24}$/.test(s) ? s : null;
  }

  /**
   * Linhas + mapa de colunas -> lançamentos para o motor, e as linhas que não deram, com o motivo.
   * moedaPadrao(ativo) diz a moeda quando a planilha não tem a coluna.
   */
  function converter(linhas, { linhaCabecalho = 0, mapa = {}, formatoData = "dmy", moedaPadrao = () => "BRL" } = {}) {
    const lancamentos = [], problemas = [], ignoradas = [];
    const col = (l, campo) => (mapa[campo] == null || mapa[campo] === "" ? undefined : l[mapa[campo]]);
    for (let i = linhaCabecalho + 1; i < linhas.length; i++) {
      const l = linhas[i], n = i + 1;
      if (!l || l.every((c) => String(c ?? "").trim() === "")) continue;
      const cod = ativo(col(l, "ativo"));
      const dia = data(col(l, "data"), formatoData);
      let qtd = numero(col(l, "quantidade"));
      let t = mapa.tipo != null && mapa.tipo !== "" ? tipo(col(l, "tipo")) : null;
      if (mapa.tipo != null && mapa.tipo !== "" && !t) { ignoradas.push({ linha: n, motivo: "não é compra nem venda (" + String(col(l, "tipo") ?? "").slice(0, 30) + ")" }); continue; }
      if (!t && Number.isFinite(qtd)) t = qtd < 0 ? "venda" : "compra"; // sem coluna de tipo: o sinal da quantidade diz
      qtd = Math.abs(qtd);
      let preco = Math.abs(numero(col(l, "preco")));
      const total = Math.abs(numero(col(l, "total")));
      if (!(preco > 0) && total > 0 && qtd > 0) preco = total / qtd;
      const taxas = Math.abs(numero(col(l, "taxas")));
      if (!cod) { problemas.push({ linha: n, motivo: "sem código de ativo" }); continue; }
      if (!dia) { problemas.push({ linha: n, motivo: "data que não entendi (" + String(col(l, "data") ?? "").slice(0, 20) + ")" }); continue; }
      if (!(qtd > 0)) { problemas.push({ linha: n, motivo: "sem quantidade" }); continue; }
      if (!(preco > 0)) { problemas.push({ linha: n, motivo: "sem preço" }); continue; }
      const m = String(col(l, "moeda") ?? "").trim().toUpperCase();
      const moeda = /^[A-Z]{3}$/.test(m) ? m : moedaPadrao(cod);
      const inst = String(col(l, "instituicao") ?? "").trim().slice(0, 80);
      lancamentos.push({ ativo: cod, tipo: t, quantidade: qtd, preco: Math.round(preco * 1e8) / 1e8, taxas: Number.isFinite(taxas) ? taxas : 0, data: dia, moeda, ...(inst ? { instituicao: inst } : {}) });
    }
    return { lancamentos, problemas, ignoradas };
  }

  raiz.KoiwardPlanilha = { lerCsv, detectar, converter, numero, data, formatoDasDatas, tipo, ativo, CAMPOS };
})(typeof window !== "undefined" ? window : globalThis);
