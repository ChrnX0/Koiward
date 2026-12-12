// Conferência de números: antes de mostrar uma resposta escrita por uma IA,
// cada número do texto precisa ter saído de uma ferramenta (ou da própria
// pergunta da pessoa). Número que ninguém deu = número inventado = resposta recusada.

const NUMERO = /-?\d+(?:[.,]\d+)*(?:[.,]\d+)?/g;

/** Acha os números de um texto, com as leituras possíveis (pt-BR e en). */
export function extrairNumeros(texto) {
  // Tira as citações [n12]: o número delas é um id, não um valor.
  // Tira também códigos de ativo com número (PETR4, TAEE11): não são valores.
  const limpo = texto.replace(/\[n\d+\]/g, " ").replace(/\b[A-Za-z]+\d+[A-Za-z]?\b/g, " ");
  const achados = [];
  for (const m of limpo.matchAll(NUMERO)) {
    const bruto = m[0];
    achados.push({ bruto, leituras: leituras(bruto), casas: casasDecimais(bruto) });
  }
  return achados;
}

/**
 * Confere o texto.
 * @param permitidos  [{ id, valor }] do caderno
 * @param pergunta    texto da pessoa (os números dela também valem)
 * Devolve { ok, problemas: [...] }.
 */
export function conferir(texto, permitidos, { pergunta = "" } = {}) {
  const problemas = [];
  const valores = permitidos.map((p) => p.valor);
  for (const n of extrairNumeros(pergunta)) valores.push(...n.leituras);

  const numeros = extrairNumeros(texto);
  for (const n of numeros) {
    const ok = n.leituras.some((v) => valores.some((a) => bate(v, a, n.casas)));
    if (!ok) problemas.push(`número sem origem: ${n.bruto}`);
  }

  // Citações precisam existir no caderno.
  const ids = new Set(permitidos.map((p) => p.id));
  const citados = [...texto.matchAll(/\[(n\d+)\]/g)].map((m) => m[1]);
  for (const c of citados) if (!ids.has(c)) problemas.push(`citação inexistente: [${c}]`);

  // Texto com número precisa citar de onde veio.
  if (numeros.length && !citados.length) problemas.push("há números sem nenhuma citação [n]");
  return { ok: problemas.length === 0, problemas };
}

/** Troca cada [nX] por "(fonte, hora)" para a tela. */
export function trocarCitacoes(texto, caderno, { idioma = "pt-BR", fusoHorario = "America/Sao_Paulo" } = {}) {
  const hora = new Intl.DateTimeFormat(idioma, { hour: "2-digit", minute: "2-digit", timeZone: fusoHorario });
  return texto.replace(/\s*\[(n\d+)\]/g, (_, id) => {
    const n = caderno.numeros.get(id);
    if (!n) return "";
    return n.ts ? ` (${n.fonte}, ${hora.format(new Date(n.ts))})` : ` (${n.fonte})`;
  });
}

// --- auxiliares ---------------------------------------------------------------

// "1.234,56" → 1234.56 (pt); "1,234.56" → 1234.56 (en); "37,42" → 37.42 (pt) ou 3742 (en, milhar).
function leituras(bruto) {
  const sinal = bruto.startsWith("-") ? -1 : 1;
  const s = bruto.replace(/^-/, "");
  const resultado = new Set();
  // pt-BR: ponto separa milhar, vírgula separa decimal
  if (/^\d{1,3}(\.\d{3})*(,\d+)?$/.test(s) || /^\d+(,\d+)?$/.test(s)) resultado.add(Number(s.replaceAll(".", "").replace(",", ".")));
  // en: vírgula separa milhar, ponto separa decimal
  if (/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(s) || /^\d+(\.\d+)?$/.test(s)) resultado.add(Number(s.replaceAll(",", "")));
  return [...resultado].filter(Number.isFinite).map((v) => sinal * v);
}

function casasDecimais(bruto) {
  const m = bruto.match(/[.,](\d+)$/);
  // "1.234" pode ser milhar; nesse caso a tolerância vem da leitura inteira.
  return m ? m[1].length : 0;
}

// v (escrito com `casas` decimais) bate com a (da ferramenta) se for o
// arredondamento de a, com uma folga de 0,5% para números grandes arredondados.
function bate(v, a, casas) {
  if (Math.sign(v) !== Math.sign(a) && Math.abs(a) > 1e-9) {
    // sinal pode ter sido escrito por extenso ("caiu 3,2%"): compara o tamanho
    if (Math.abs(Math.abs(v) - Math.abs(a)) <= 0.5 * 10 ** -casas + 1e-9) return true;
    return false;
  }
  const arredondamento = 0.5 * 10 ** -casas + 1e-9;
  return Math.abs(v - a) <= Math.max(arredondamento, Math.abs(a) * 0.005 * (casas === 0 && Math.abs(a) >= 1000 ? 1 : 0));
}
