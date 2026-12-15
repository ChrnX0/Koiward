// Risco da carteira a partir do índice de retorno por tempo (TWR) das fotos diárias.
// As fotos não são todos os dias (só quando o app abre), então cada intervalo pesa pelos
// dias corridos que cobre. Tudo em dias corridos, anualizado por 365.

const DIA = 86400000;
const dias = (a, b) => (Date.parse(b) - Date.parse(a)) / DIA;

/**
 * indice: [{data, indice}] do TWR; cdiAnual: CDI do mesmo período em fração ao ano (ou null).
 * Devolve null se houver menos de 10 fotos ou menos de 30 dias.
 */
export function risco(indice, cdiAnual = null) {
  const s = indice.filter((x) => x.indice > 0);
  if (s.length < 10) return null;
  const total = dias(s[0].data, s.at(-1).data);
  if (total < 30) return null;
  // Volatilidade: variância por dia estimada com retornos log ponderados pelo intervalo.
  let somaL = 0, somaG = 0, somaG2 = 0;
  const passos = [];
  for (let i = 1; i < s.length; i++) {
    const g = dias(s[i - 1].data, s[i].data);
    if (!(g > 0)) continue;
    const l = Math.log(s[i].indice / s[i - 1].indice);
    passos.push({ l, g, de: s[i - 1].data, ate: s[i].data });
    somaL += l; somaG += g; somaG2 += g * g;
  }
  // Intervalos efetivos: 9 dias seguidos e um buraco de 30 dias valem menos de 2 intervalos.
  const efetivos = (somaG * somaG) / somaG2;
  if (efetivos < 8) return null;
  const mu = somaL / somaG;
  // Divide por G − ΣG²/G (e não por G): sem isso, um buraco longo derruba a volatilidade pela metade.
  const varDia = passos.reduce((v, p) => v + (p.l - mu * p.g) ** 2, 0) / (somaG - somaG2 / somaG);
  const volatilidade = Math.sqrt(varDia * 365);
  // Pior queda: maior distância de um pico até o vale seguinte.
  let pico = s[0], pior = { queda: 0, pico: null, vale: null };
  for (const x of s) {
    if (x.indice > pico.indice) pico = x;
    const q = x.indice / pico.indice - 1;
    if (q < pior.queda) pior = { queda: q, pico: pico.data, vale: x.data };
  }
  const maximo = Math.max(...s.map((x) => x.indice));
  const retornoAnual = (s.at(-1).indice / s[0].indice) ** (365 / total) - 1;
  const piorPasso = passos.reduce((a, p) => (!a || p.l < a.l ? p : a), null);
  const pct = (v) => Math.round(v * 1e4) / 1e2;
  return {
    desde: s[0].data, ate: s.at(-1).data, fotos: s.length, intervalosEfetivos: Math.round(efetivos * 10) / 10,
    volatilidade: pct(volatilidade),
    piorQueda: pior.pico ? { pct: pct(pior.queda), pico: pior.pico, vale: pior.vale } : null,
    abaixoDoPico: pct(s.at(-1).indice / maximo - 1),
    retornoAnual: pct(retornoAnual),
    cdiAnual: cdiAnual == null ? null : pct(cdiAnual),
    // Quanto a carteira rendeu acima do CDI para cada ponto de oscilação (índice de Sharpe).
    sharpe: cdiAnual == null || !(volatilidade > 1e-4) ? null : Math.round(((retornoAnual - cdiAnual) / volatilidade) * 100) / 100,
    piorIntervalo: piorPasso ? { pct: pct(Math.exp(piorPasso.l) - 1), de: piorPasso.de, ate: piorPasso.ate } : null,
  };
}
