// Metas (ex.: aposentadoria, entrada de um imóvel) com simulação de aportes no CDI.
// Juros compostos por mês: valor futuro de hoje + valor futuro de uma série de aportes
// no fim de cada mês. É conta, não promessa: a taxa usada é o CDI dos últimos 12 meses,
// sem imposto, e a inflação é a do IPCA dos últimos 12 meses.

const mensal = (anual) => (1 + anual) ** (1 / 12) - 1;

/** Taxa composta de 12 meses a partir de uma série diária em % ao dia (CDI) ou mensal em % ao mês (IPCA). */
export function acumulada(serie) {
  return Object.values(serie).reduce((f, v) => f * (1 + v / 100), 1) - 1;
}

/** Meses inteiros de hoje até o prazo ("AAAA-MM"); o mês do prazo conta. */
export function mesesAte(hoje, prazo) {
  const [a, m] = prazo.split("-").map(Number), [ha, hm] = hoje.split("-").map(Number);
  return (a - ha) * 12 + (m - hm);
}

/**
 * atual: quanto já tem; aporte: quanto põe por mês; alvo: onde quer chegar; meses até o prazo;
 * taxaAnual e inflacaoAnual em fração (0,1365 = 13,65% ao ano).
 */
export function simular({ atual, aporte, alvo, meses, taxaAnual, inflacaoAnual = 0 }) {
  const i = mensal(taxaAnual), n = Math.max(0, meses);
  const fator = (1 + i) ** n;
  const serie = i ? (fator - 1) / i : n; // quanto vira 1 real posto em cada um dos n meses
  const valorNoPrazo = atual * fator + aporte * serie;
  const falta = alvo - atual * fator;
  const aporteNecessario = n > 0 ? Math.max(0, falta / serie) : falta > 0 ? null : 0;
  // Com o aporte de agora, em quantos meses chega? (até 100 anos; null se nunca)
  let mesesParaChegar = null;
  if (atual >= alvo) mesesParaChegar = 0;
  else if (aporte > 0 || (atual > 0 && i > 0)) {
    let v = atual;
    for (let k = 1; k <= 1200; k++) { v = v * (1 + i) + aporte; if (v >= alvo) { mesesParaChegar = k; break; } }
  }
  const deflator = (1 + mensal(inflacaoAnual)) ** n;
  return {
    valorNoPrazo: arred(valorNoPrazo),
    emDinheiroDeHoje: arred(valorNoPrazo / deflator), // o mesmo valor, descontada a inflação até o prazo
    aporteNecessario: aporteNecessario == null ? null : arred(aporteNecessario),
    mesesParaChegar,
    chega: valorNoPrazo >= alvo,
  };
}

const arred = (v) => Math.round(v * 100) / 100;
