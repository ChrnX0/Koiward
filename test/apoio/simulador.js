// Banco de falhas: fontes de mentira, determinísticas, que imitam os defeitos
// reais (docs/arquitetura.md, seção 12). Todo teste de caos usa estas peças.

import { quantilNormal } from "../../src/motor/kalman.js";

export function gerador(semente = 1) {
  let s = semente;
  const u = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) + 0.5) / 2 ** 31;
  return { u, normal: () => quantilNormal(u()) };
}

/** Preço verdadeiro: passeio aleatório, um valor por segundo. */
export function caminhoDePreco({ inicio = 100, volDiaria = 0.02, segundos = 6.5 * 3600, semente = 3 } = {}) {
  const g = gerador(semente);
  const v = volDiaria / Math.sqrt(6.5 * 3600);
  const precos = new Float64Array(segundos + 1);
  precos[0] = inicio;
  for (let i = 1; i <= segundos; i++) precos[i] = precos[i - 1] * Math.exp(v * g.normal());
  return precos;
}

/**
 * Uma fonte simulada. Defeitos (todos opcionais):
 *   atrasoS      quantos segundos o preço vem atrasado (declarado e real)
 *   ruido        ruído relativo (0,0005 = 0,05%)
 *   mente        desvio fixo relativo (0,03 = 3% acima)
 *   cai          [inicioS, fimS]: fora do ar nesse trecho
 *   congela      [inicioS, fimS]: repete o mesmo preço e a mesma hora
 *   cota         chamadas por dia; depois disso, erro 429
 *   mudaFormato  a partir deste segundo, a resposta perde o campo de preço
 */
export function fonteSimulada(id, precos, t0, defeitos = {}, semente = 9) {
  const g = gerador(semente);
  let usos = 0;
  let congelado = null;
  const fonte = {
    id, tipos: ["cotacao"], mercados: ["SIM"],
    atrasoDeclaradoMs: (defeitos.atrasoS ?? 0) * 1000,
    licenca: { escopo: "app", redistribuir: true },
  };
  const executar = async (agoraMs) => {
    const s = Math.floor((agoraMs - t0) / 1000);
    usos++;
    if (defeitos.cota && usos > defeitos.cota) throw new Error("HTTP 429");
    if (defeitos.cai && s >= defeitos.cai[0] && s < defeitos.cai[1]) throw new Error("HTTP 503");
    if (defeitos.mudaFormato !== undefined && s >= defeitos.mudaFormato) throw new Error("preço ausente ou inválido na resposta");
    const sRef = Math.max(0, s - (defeitos.atrasoS ?? 0));
    let preco = precos[Math.min(sRef, precos.length - 1)] * (1 + (defeitos.mente ?? 0)) * (1 + (defeitos.ruido ?? 0) * g.normal());
    let tsBolsa = t0 + sRef * 1000;
    if (defeitos.congela && s >= defeitos.congela[0] && s < defeitos.congela[1]) {
      congelado ??= { preco, tsBolsa };
      ({ preco, tsBolsa } = congelado);
    }
    return { preco: Math.round(preco * 100) / 100, tsBolsa, moeda: "BRL" };
  };
  return { fonte, executar };
}
