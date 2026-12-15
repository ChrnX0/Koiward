// Agenda de proventos a partir dos eventos que a brapi devolve com a chave da própria pessoa
// (quote/{ativo}?dividends=true, campo dividendsData.cashDividends; formato conferido em 15/12/2026):
// - próximos: anunciados e ainda não pagos, com a quantidade que a pessoa tinha na data-com;
// - faltando: já pagos, que a pessoa tinha direito e não lançou;
// - 12 meses: o que os últimos 12 meses pagariam com a posição de hoje (não é previsão).

const TIPO = { DIVIDENDO: "dividendo", JCP: "jcp", RENDIMENTO: "rendimento", "JUROS SOBRE CAPITAL PRÓPRIO": "jcp" };
const DIA = 86400000;

/** Eventos em dinheiro da resposta da brapi, normalizados. */
export function eventosDaBrapi(resultado) {
  const lista = resultado?.dividendsData?.cashDividends;
  if (!Array.isArray(lista)) return [];
  const data = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
  const vistos = new Set();
  return lista.map((e) => ({
    tipo: TIPO[String(e?.label ?? "").toUpperCase()] ?? "outro",
    valorPorUnidade: Number(e?.rate),
    dataCom: data(e?.lastDatePrior),
    pagamento: data(e?.paymentDate),
  })).filter((e) => {
    if (!(e.valorPorUnidade > 0 && e.valorPorUnidade < 1e6 && e.dataCom)) return false;
    const k = [e.tipo, e.dataCom, e.pagamento, e.valorPorUnidade].join("|"); // a brapi pode repetir o evento
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

/** Quantidade em carteira ao fim de `data` (compras e vendas até esse dia). */
export function quantidadeEm(lancamentos, data) {
  let q = 0;
  for (const l of lancamentos) if (l.data <= data) q += l.tipo === "compra" ? l.quantidade : l.tipo === "venda" ? -l.quantidade : 0;
  return Math.max(0, q);
}

/** JCP tem IR na fonte: 15% até 2025 e 17,5% desde 2026 (LC 224/2025). */
export const retencaoJcp = (pagamento) => (pagamento && pagamento >= "2026-01-01" ? 0.175 : 0.15);
const liquido = (e, bruto) => (e.tipo === "jcp" ? bruto * (1 - retencaoJcp(e.pagamento)) : bruto);
const arred = (v) => Math.round(v * 100) / 100;

/**
 * ativo: código; eventos: eventosDaBrapi; lancamentos do ativo; lancados: proventos já lançados do ativo;
 * custo: custo total da posição de hoje, para o rendimento sobre o custo.
 */
export function agenda({ ativo, eventos, lancamentos, lancados, custo, hoje }) {
  const proximos = [], faltando = [];
  const qHoje = quantidadeEm(lancamentos, hoje);
  const primeiro = lancamentos.map((l) => l.data).sort()[0];
  // Já lançado: mesmo ativo, pagamento até 7 dias de diferença e tipo compatível (JCP do extrato
  // da B3 entra como "juros"; "outro" casa com qualquer um). Cada lançado vale para um evento só.
  const usados = new Set();
  const compativel = (a, b) => a === b || a === "outro" || b === "outro" || (["jcp", "juros"].includes(a) && ["jcp", "juros"].includes(b));
  const jaTem = (e) => {
    const i = lancados.findIndex((p, k) => !usados.has(k) && compativel(p.tipo, e.tipo) && Math.abs(Date.parse(p.data) - Date.parse(e.pagamento)) <= 7 * DIA);
    if (i < 0) return false;
    usados.add(i);
    return true;
  };
  let ultimos12 = 0;
  const ha12 = new Date(Date.parse(hoje) - 365 * DIA).toISOString().slice(0, 10);
  for (const e of eventos) {
    if (e.tipo !== "outro" && e.pagamento && e.pagamento > ha12 && e.pagamento <= hoje) ultimos12 += e.valorPorUnidade; // "outro" pode ser amortização
    const futuraDataCom = e.dataCom >= hoje;
    const q = futuraDataCom ? qHoje : quantidadeEm(lancamentos, e.dataCom);
    if (!(q > 0)) continue;
    const bruto = q * e.valorPorUnidade;
    const item = { ativo, tipo: e.tipo, dataCom: e.dataCom, pagamento: e.pagamento, quantidade: q, valorPorUnidade: e.valorPorUnidade,
      bruto: arred(bruto), liquido: arred(liquido(e, bruto)), seMantiverAteADataCom: futuraDataCom };
    if (!e.pagamento || e.pagamento > hoje) proximos.push(item);
    else if (primeiro && e.dataCom >= primeiro && !jaTem(e)) faltando.push(item);
  }
  const porAno = qHoje * ultimos12;
  return {
    proximos, faltando,
    doze: qHoje > 0 && porAno > 0 ? { valor: arred(porAno), sobreCusto: custo > 0 ? Math.round((porAno / custo) * 1e4) / 1e2 : null } : null,
  };
}
