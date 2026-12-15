// Dias sem expediente bancário no país inteiro, para o vencimento do DARF ("último dia útil").
// Conferido na Agenda Tributária da Receita (gov.br/receitafederal), lido em 15/12/2026:
// - 31/12: o DARF 6015/4600 de novembro de 2026 vence em 30/12/2026 (31/12 é quinta-feira);
// - Sexta-feira da Paixão: o de fevereiro de 2024 venceu em 28/03/2024 (29/03 foi a Paixão);
// - Corpus Christi: o de abril de 2018 venceu em 30/05/2018 (31/05 foi Corpus Christi).
// Carnaval (segunda e terça) entra pelo calendário dos bancos; não achei exemplo na Agenda.
// Feriados nacionais fixos pela lei; Consciência Negra (20/11) desde 2024 (Lei 14.759/2023).
// Feriados estaduais e municipais ficam de fora: valem só para quem paga naquele lugar.

const FIXOS = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "12-25", "12-31"];

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano), em UTC. */
export function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(ano, mes - 1, dia);
}

const iso = (t) => new Date(t).toISOString().slice(0, 10);
const cache = new Map();

/** Conjunto de datas AAAA-MM-DD sem expediente bancário nacional no ano. */
export function feriadosDoAno(ano) {
  if (cache.has(ano)) return cache.get(ano);
  const DIA = 86400000, p = pascoa(ano);
  const s = new Set(FIXOS.map((md) => `${ano}-${md}`));
  if (ano >= 2024) s.add(`${ano}-11-20`);
  for (const delta of [-48, -47, -2, 60]) s.add(iso(p + delta * DIA)); // Carnaval (seg e ter), Paixão, Corpus Christi
  Object.freeze(s); // o mesmo conjunto volta do cache: ninguém muda
  cache.set(ano, s);
  return s;
}

/** Dia útil para pagamento: de segunda a sexta e fora dos dias acima. */
export function diaUtil(dataIso) {
  const d = new Date(dataIso + "T12:00:00Z").getUTCDay();
  return d !== 0 && d !== 6 && !feriadosDoAno(Number(dataIso.slice(0, 4))).has(dataIso);
}
