// Agendador: decide quando buscar cada ativo (docs/arquitetura.md, seção 8).
//
// A pergunta que ele responde: "quanto tempo posso esperar antes de buscar de
// novo, sem correr risco de perder um alerta?"
//
// Com o preço andando ao acaso (passeio aleatório), a chance de ele tocar um
// limite a uma distância d em h segundos é, pelo princípio da reflexão:
//     P(tocar) = 2 × (1 − Φ(d / (σ √h)))
// onde σ é a volatilidade por raiz de segundo e Φ a normal acumulada.
// O agendador escolhe o maior intervalo h em que essa chance fica abaixo do
// alvo (5%). Longe de alerta, h fica grande; perto, h fica pequeno.
// Depois reparte a cota da fonte: se todo mundo junto pede mais chamadas do
// que a cota aguenta até o fim do pregão, os intervalos esticam por igual.

import { normalAcumulada } from "./kalman.js";

const SEG = 1000;
const MIN = 60 * SEG;

export const PADROES_AGENDA = {
  alvo: 0.05, // aceita até 5% de chance de um alerta ser cruzado entre duas buscas
  minimoMs: 15 * SEG, // nunca busca mais rápido que isso
  maximoMs: 15 * MIN, // nunca espera mais que isso
  atencaoMs: 2 * MIN, // com alguém olhando a tela, o preço não fica mais velho que isso
};

/** Chance de o preço tocar um limite a uma distância relativa `d` em `h` segundos. */
export function chanceDeTocar(d, volPorSeg, hSeg) {
  if (!(d > 0)) return 1; // já no limite (ou passou)
  if (!(volPorSeg > 0) || !(hSeg > 0)) return 0;
  const zscore = Math.log(1 + d) / (volPorSeg * Math.sqrt(hSeg));
  return Math.min(1, 2 * (1 - normalAcumulada(zscore)));
}

/**
 * Intervalo ideal para um ativo, sem pensar em cota.
 * ativo = { distancia, volPorSeg, observadores }
 */
export function intervaloIdeal(ativo, opcoes = {}) {
  const o = { ...PADROES_AGENDA, ...opcoes };
  let h;
  if (!Number.isFinite(ativo.distancia)) {
    h = o.maximoMs; // sem alerta
  } else {
    // Busca binária no intervalo: o maior h com chance <= alvo.
    let lo = o.minimoMs, hi = o.maximoMs;
    if (chanceDeTocar(ativo.distancia, ativo.volPorSeg, hi / SEG) <= o.alvo) h = hi;
    else if (chanceDeTocar(ativo.distancia, ativo.volPorSeg, lo / SEG) > o.alvo) h = lo;
    else {
      for (let i = 0; i < 30; i++) {
        const meio = (lo + hi) / 2;
        if (chanceDeTocar(ativo.distancia, ativo.volPorSeg, meio / SEG) <= o.alvo) lo = meio; else hi = meio;
      }
      h = lo;
    }
  }
  if ((ativo.observadores ?? 0) > 0) h = Math.min(h, o.atencaoMs); // alguém está olhando
  return Math.max(o.minimoMs, Math.round(h));
}

/**
 * Plano da rodada: quais ativos buscar agora, numa fonte com cota.
 *
 * @param ativos  [{ ativo, ultimaBusca, distancia, volPorSeg, observadores }]
 * @param cota.restante        chamadas que ainda restam hoje nesta fonte
 * @param cota.fimDoPregao     hora em que a cota precisa durar até (ms)
 * @param maxPorRodada         no máximo quantas buscas agora
 */
export function planejar(ativos, { agora, cota = null, maxPorRodada = Infinity, ...opcoes } = {}) {
  const o = { ...PADROES_AGENDA, ...opcoes };
  const comIntervalo = ativos.map((a) => ({ ...a, intervalo: intervaloIdeal(a, o) }));

  // Esticar por igual se a demanda passa da cota.
  let fator = 1;
  if (cota) {
    const tempoRestante = Math.max(cota.fimDoPregao - agora, MIN);
    const demanda = comIntervalo.reduce((s, a) => s + tempoRestante / a.intervalo, 0); // chamadas pedidas
    if (cota.restante <= 0) fator = Infinity;
    else if (demanda > cota.restante) fator = demanda / cota.restante;
  }

  const vencidos = [];
  for (const a of comIntervalo) {
    const intervalo = a.intervalo * fator;
    const espera = agora - (a.ultimaBusca ?? -Infinity);
    if (espera >= intervalo) {
      // Urgência: chance de cruzar desde a última busca, pesada pela atenção.
      const desde = Math.min(espera, 24 * 60 * MIN) / SEG;
      const chance = Number.isFinite(a.distancia) ? chanceDeTocar(a.distancia, a.volPorSeg, desde) : 0;
      const urgencia = chance + 0.01 * Math.log2(1 + (a.observadores ?? 0)) + espera / (1000 * o.maximoMs);
      vencidos.push({ ativo: a.ativo, urgencia, intervalo });
    }
  }
  vencidos.sort((x, y) => y.urgencia - x.urgencia || x.ativo.localeCompare(y.ativo));
  const limite = Math.min(maxPorRodada, cota ? Math.max(0, cota.restante) : Infinity);
  return { buscar: vencidos.slice(0, limite), fator };
}
