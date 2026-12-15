// Renda fixa: CDB, LCI, LCA, Tesouro e afins, marcados "na curva" (o que o título rende até hoje
// pela taxa contratada), com imposto e IOF estimados e a cobertura do FGC por instituição.
// Não é o preço de mercado: vender antes do vencimento pode dar mais ou menos que isto.

export const TIPOS = {
  cdb: "CDB", rdb: "RDB", lci: "LCI", lca: "LCA", lc: "Letra de Câmbio", lcd: "LCD", lh: "Letra Hipotecária",
  poupanca: "Poupança", debenture: "Debênture", cri: "CRI", cra: "CRA", lf: "Letra Financeira",
  "tesouro-selic": "Tesouro Selic", "tesouro-ipca": "Tesouro IPCA+", "tesouro-pre": "Tesouro Prefixado",
  "tesouro-renda": "Tesouro Renda+", "tesouro-educa": "Tesouro Educa+", outro: "Outro",
};
// Produtos com garantia do FGC (lista de fgc.org.br/sobre-garantia-fgc, lida em 14/12/2026).
export const COBERTOS_FGC = new Set(["cdb", "rdb", "lci", "lca", "lc", "lcd", "lh", "poupanca"]);
// Isentos de IR para pessoa física por padrão; a pessoa pode mudar (ex.: debênture incentivada).
const ISENTOS = new Set(["lci", "lca", "lcd", "lh", "cri", "cra", "poupanca"]);
export const INDEXADORES = ["cdi", "ipca", "pre", "poupanca"];
export const LIMITE_FGC = 250000;

/** Indexador que faz sentido para cada tipo, se a pessoa não disser. */
export function indexadorPadrao(tipo) {
  if (tipo === "tesouro-selic") return "cdi";
  if (tipo === "tesouro-ipca" || tipo === "tesouro-renda" || tipo === "tesouro-educa") return "ipca";
  if (tipo === "tesouro-pre") return "pre";
  if (tipo === "poupanca") return "poupanca";
  return "cdi";
}

export const isentoPadrao = (tipo) => ISENTOS.has(tipo);

/** Alíquota de IR da tabela regressiva pelos dias corridos da aplicação. */
export function aliquotaIR(dias) {
  if (dias <= 180) return 0.225;
  if (dias <= 360) return 0.2;
  if (dias <= 720) return 0.175;
  return 0.15;
}

// IOF sobre o rendimento de resgates com menos de 30 dias (tabela regressiva diária).
const IOF = [96, 93, 90, 86, 83, 80, 76, 73, 70, 66, 63, 60, 56, 53, 50, 46, 43, 40, 36, 33, 30, 26, 23, 20, 16, 13, 10, 6, 3];
export const aliquotaIOF = (dias) => (dias >= 1 && dias < 30 ? IOF[dias - 1] / 100 : dias < 1 ? 1 : 0);

const DIA = 86400000;
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DIA);

/**
 * Fator de correção de um título entre a aplicação e `ate` (exclusive), usando:
 * cdi: série diária em % ao dia (dias úteis); taxa = % do CDI (110 = 110% do CDI).
 * ipca: série mensal em % ao mês ("AAAA-MM-01"); taxa = juro real em % ao ano (IPCA + taxa).
 * pre: taxa em % ao ano por dias úteis/252. Os dias úteis vêm das datas da própria série do CDI.
 * poupanca: 0,5% ao mês corrido se o CDI anual passa de 8,5%, senão 70% do CDI (sem a TR).
 */
export function fator({ indexador, taxa, data, ate }, ind) {
  const cdi = ind.cdi ?? {};
  const diasCdi = Object.keys(cdi).filter((d) => d >= data && d < ate).sort();
  const avisos = [];
  // Dias úteis: os dias com CDI publicado; depois do último publicado (ou sem a série),
  // completa com segunda a sexta, para o prefixado e o IPCA+ não perderem os dias recentes.
  const ultimoCdi = Object.keys(cdi).sort().at(-1);
  let du = diasCdi.length;
  const desde = ultimoCdi && ultimoCdi >= data ? proximoDia(ultimoCdi) : data;
  for (let t = Date.parse(desde); t < Date.parse(ate); t += DIA) { const w = new Date(t).getUTCDay(); if (w % 6) du++; }
  if (!ultimoCdi) { if (indexador !== "pre" && ate > data) avisos.push("sem a série do CDI para o período"); }
  else if (indexador === "cdi" && ultimoCdi < anterior(ate, 7) && ate > data) avisos.push("CDI dos últimos dias ainda não publicado");
  if (indexador === "cdi") return { f: diasCdi.reduce((f, d) => f * (1 + (cdi[d] / 100) * (taxa / 100)), 1), du, avisos };
  if (indexador === "pre") return { f: (1 + taxa / 100) ** (du / 252), du, avisos };
  if (indexador === "poupanca") {
    // Aproximação: sem a TR e sem o aniversário mensal.
    let f = 1;
    for (const d of diasCdi) {
      const anual = (1 + cdi[d] / 100) ** 252 - 1;
      f *= anual > 0.085 ? 1.005 ** (1 / 21) : 1 + (cdi[d] / 100) * 0.7;
    }
    return { f, du, avisos: [...avisos, "poupança sem a TR"] };
  }
  if (indexador === "ipca") {
    const ipca = ind.ipca ?? {};
    const meses = Object.keys(ipca).sort();
    let f = 1, ultimo = meses.length ? ipca[meses[meses.length - 1]] : null, usouEstimativa = false, semIpca = false;
    // Cada mês corrido entra com a fração de dias em que o dinheiro esteve aplicado.
    for (let m = data.slice(0, 7); m <= anterior(ate, 1).slice(0, 7); m = proximoMes(m)) {
      const inicio = m + "-01", fim = proximoMes(m) + "-01";
      const de = data > inicio ? data : inicio, aa = ate < fim ? ate : fim;
      const fr = diasEntre(de, aa) / diasEntre(inicio, fim);
      if (fr <= 0) continue;
      let v = ipca[inicio];
      if (v == null) { v = ultimo ?? 0; if (ultimo == null) semIpca = true; else usouEstimativa = true; }
      f *= (1 + v / 100) ** fr;
    }
    if (usouEstimativa) avisos.push("IPCA dos meses sem divulgação estimado pelo último");
    if (semIpca) avisos.push("sem IPCA publicado para o período; a inflação ficou de fora");
    return { f: f * (1 + taxa / 100) ** (du / 252), du, avisos };
  }
  throw new Error("indexador desconhecido: " + indexador);
}

function proximoMes(m) {
  const [a, mm] = m.split("-").map(Number);
  return mm === 12 ? `${a + 1}-01` : `${a}-${String(mm + 1).padStart(2, "0")}`;
}
const proximoDia = (d) => new Date(Date.parse(d) + DIA).toISOString().slice(0, 10);
const anterior = (d, n) => new Date(Date.parse(d) - n * DIA).toISOString().slice(0, 10);

/** Um título avaliado em `hoje`: bruto, imposto e IOF se resgatasse hoje, líquido. */
export function avaliar(t, ind, hoje) {
  const venceu = t.vencimento && t.vencimento <= hoje;
  const ate = venceu ? t.vencimento : hoje;
  const { f, du, avisos } = fator({ indexador: t.indexador, taxa: t.taxa, data: t.data, ate }, ind);
  const bruto = t.aplicado * f;
  const rendimento = bruto - t.aplicado;
  const dias = diasEntre(t.data, ate);
  const iof = rendimento > 0 && t.indexador !== "poupanca" ? rendimento * aliquotaIOF(dias) : 0; // poupança não tem IOF
  const ir = t.isento || rendimento <= 0 ? 0 : (rendimento - iof) * aliquotaIR(dias);
  return {
    ...t,
    bruto: arred(bruto), rendimento: arred(rendimento),
    iof: arred(iof), ir: arred(ir), aliquotaIR: t.isento ? 0 : aliquotaIR(dias),
    liquido: arred(bruto - iof - ir),
    dias, diasUteis: du, venceu: !!venceu,
    coberto: COBERTOS_FGC.has(t.tipo),
    avisos,
  };
}

/** Soma do que cada instituição tem de produtos cobertos, contra o limite de R$ 250 mil por CPF. */
export function fgc(avaliados) {
  const por = new Map();
  let semNome = 0;
  for (const t of avaliados) {
    if (!t.coberto || t.venceu) continue;
    const chave = normalizar(t.emissor) || "#" + semNome++; // sem nome, cada título conta sozinho
    const g = por.get(chave) ?? { emissor: t.emissor || "Sem instituição", total: 0, titulos: 0 };
    g.total += t.bruto; g.titulos++;
    por.set(chave, g);
  }
  const grupos = [...por.values()].map((g) => ({ ...g, total: arred(g.total), descoberto: arred(Math.max(0, g.total - LIMITE_FGC)) }))
    .sort((a, b) => b.total - a.total);
  const garantido = grupos.reduce((s, g) => s + Math.min(g.total, LIMITE_FGC), 0);
  return { grupos, garantido: arred(garantido), limitePorInstituicao: LIMITE_FGC, tetoGlobal: 1000000, passaDoTetoGlobal: garantido > 1000000 };
}

export const normalizar = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\b(s\.?\/?a\.?|banco|bco)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const arred = (v) => Math.round(v * 100) / 100;
