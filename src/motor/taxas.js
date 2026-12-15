// Raio-X de taxas: o que a pessoa paga de taxa e quanto isso pesa em 10 anos.
// Taxas dos lançamentos (corretagem e emolumentos, como a pessoa lançou), custódia do Tesouro
// Direto (tarifa da B3) e a taxa anual que a pessoa disser de cada ETF ou fundo.

const c2 = (v) => Math.round(v * 100) / 100;

/** Mesma data um ano antes (29/02 vira 28/02). */
export function umAnoAntes(hoje) {
  const [a, m, d] = hoje.split("-").map(Number);
  const dt = new Date(Date.UTC(a - 1, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) dt.setUTCDate(0);
  return dt.toISOString().slice(0, 10);
}

// Tarifa de custódia do Tesouro Direto (B3): 0,20% ao ano sobre o valor dos títulos; no Tesouro
// Selic, isento até R$ 10.000 por CPF, cobrado só sobre o excedente. Lido em
// https://www.b3.com.br/pt_br/produtos-e-servicos/tarifas/tarifas-de-tesouro-direto/ em 15/12/2026.
// Tesouro Educa+ e Renda+ têm regra própria (só no resgate antecipado acima de um limite): fora da conta,
// por isso têm tipo próprio na renda fixa e não entram em TESOURO_COMUM.
export const CUSTODIA_TESOURO = { taxa: 0.002, isencaoSelic: 10000 };
const TESOURO_COMUM = new Set(["tesouro-ipca", "tesouro-pre"]);

/**
 * Taxas pagas por ano e nos últimos 12 meses.
 * @param {Array} lancamentos com taxas (na moeda do lançamento)
 * @param {(data: string) => number|null} ptax dólar do dia, para lançamentos em dólar
 */
export function taxasPagas(lancamentos, ptax, hoje) {
  const desde12 = umAnoAntes(hoje);
  const anos = new Map(), ultimos = { taxas: 0, volume: 0, operacoes: 0 };
  const semDolar = new Set();
  let comTaxa = 0;
  for (const l of lancamentos) {
    if (l.data > hoje) continue;
    const cambio = l.moeda === "BRL" ? 1 : ptax(l.data);
    // Sem o dólar do dia não dá para pôr em reais: fica fora da conta, e só vira aviso se tinha taxa.
    if (!(cambio > 0)) { if ((Number(l.taxas) || 0) > 0) semDolar.add(l.ativo); continue; }
    const taxa = (Number(l.taxas) || 0) * cambio, volume = l.quantidade * l.preco * cambio;
    if (taxa > 0) comTaxa++;
    const ano = l.data.slice(0, 4);
    const a = anos.get(ano) ?? { ano, taxas: 0, volume: 0, operacoes: 0 };
    a.taxas += taxa; a.volume += volume; a.operacoes++;
    anos.set(ano, a);
    if (l.data > desde12) { ultimos.taxas += taxa; ultimos.volume += volume; ultimos.operacoes++; }
  }
  const pct = (x) => (x.volume > 0 ? (x.taxas / x.volume) * 100 : 0);
  return {
    porAno: [...anos.values()].sort((a, b) => b.ano.localeCompare(a.ano)).map((a) => ({ ...a, taxas: c2(a.taxas), volume: c2(a.volume), pct: pct(a) })),
    ultimos12: { ...ultimos, taxas: c2(ultimos.taxas), volume: c2(ultimos.volume), pct: pct(ultimos) },
    operacoes: [...anos.values()].reduce((s, a) => s + a.operacoes, 0),
    operacoesComTaxa: comTaxa,
    semDolar: [...semDolar],
  };
}

/** Custódia anual do Tesouro Direto pelo valor de hoje dos títulos cadastrados (os que não venceram). */
export function custodiaTesouro(titulos) {
  const vivos = titulos.filter((t) => !t.venceu);
  const selic = vivos.filter((t) => t.tipo === "tesouro-selic").reduce((s, t) => s + t.bruto, 0);
  const outros = vivos.filter((t) => TESOURO_COMUM.has(t.tipo)).reduce((s, t) => s + t.bruto, 0);
  const base = outros + Math.max(0, selic - CUSTODIA_TESOURO.isencaoSelic);
  return {
    valor: c2(selic + outros),
    base: c2(base),
    selicIsento: c2(Math.min(selic, CUSTODIA_TESOURO.isencaoSelic)),
    anual: c2(base * CUSTODIA_TESOURO.taxa),
  };
}

/**
 * Quanto as taxas pesam em `anos` anos, com o dinheiro rendendo `r` ao ano.
 * - Taxa paga a cada ano (corretagem, custódia em reais): o que esse dinheiro teria virado
 *   se tivesse ficado investido: soma de A × (1 + r)^k.
 * - Taxa em % ao ano sobre um valor (ETF, fundo): diferença entre o valor rendendo r e
 *   rendendo r com a taxa descontada todo ano.
 */
export function projecao({ porAno = 0, percentuais = [], r = 0, anos = 10 }) {
  const fv = r > 0 ? ((1 + r) ** anos - 1) / r : anos;
  const deAnual = c2(porAno * fv);
  const porPct = percentuais.map((p) => ({
    ...p,
    custo: c2(p.valor * (1 + r) ** anos - p.valor * ((1 + r) * (1 - p.pct / 100)) ** anos),
  }));
  return { anos, r, deAnual, porPct, total: c2(deAnual + porPct.reduce((s, p) => s + p.custo, 0)) };
}
