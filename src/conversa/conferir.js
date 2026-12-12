// Conferência de números: antes de mostrar uma resposta escrita por uma IA,
// cada número do texto precisa ter saído de uma ferramenta (ou da própria
// pergunta da pessoa). Número que ninguém deu = número inventado = resposta recusada.
//
// Regras:
// - um número citado ([n3] logo depois dele) tem de bater com o valor de n3,
//   e não com qualquer outro do caderno;
// - um número sem citação só vale se a própria pessoa o escreveu na pergunta;
// - "bater" é ser o arredondamento do valor nas casas decimais escritas;
// - sinal escrito (+ ou -) tem de bater; sem sinal, vale o tamanho ("caiu 3,2%");
// - número de estimativa (faixa do Kalman) só vale numa frase que fala de faixa;
// - dígitos de outros alfabetos (ex.: ３８) são recusados.

// Um token é uma citação [nX] ou um número (com sinal opcional).
const TOKEN = /\[(n\d+)\]|([+\-−]?)(\d+(?:[.,]\d+)*)/g;
const TICKER_B3 = /\b[A-Z]{4}\d{1,2}F?\b/g;
const PALAVRAS_DE_FAIXA = /(faixa|entre|estimad|range|between|estimat)/i;

/** Lê os números de um texto, na ordem, cada um com a citação que vem logo depois. */
export function extrairNumeros(texto, { idioma = "pt-BR" } = {}) {
  const t = String(texto).normalize("NFKC").replace(TICKER_B3, (m) => " ".repeat(m.length));
  const tokens = [];
  for (const m of t.matchAll(TOKEN)) {
    if (m[1]) { tokens.push({ tipo: "cita", id: m[1], pos: m.index }); continue; }
    // Hífen logo depois de um número ou de uma citação ("37,30-37,55",
    // "37,30 [n3] - 37,55") é intervalo, não sinal de menos.
    const anterior = t.slice(0, m.index).trimEnd().slice(-1);
    const sinalEscrito = m[2] && !/[\d\]%]/.test(anterior) ? (m[2] === "+" ? 1 : -1) : 0;
    tokens.push({ tipo: "num", bruto: m[3], sinal: sinalEscrito, pos: m.index, leituras: leituras(m[3], idioma) });
  }
  // A citação de um número é a primeira [nX] depois dele, antes do próximo número.
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].tipo !== "num") continue;
    const prox = tokens[i + 1];
    tokens[i].citacao = prox?.tipo === "cita" ? prox.id : null;
  }
  return tokens.filter((x) => x.tipo === "num").map((x) => ({ ...x, frase: fraseEm(t, x.pos) }));
}

/**
 * Confere o texto.
 * @param permitidos  [{ id, valor, fonte }] do caderno
 * @param pergunta    texto da pessoa (os números dela valem sem citação)
 * Devolve { ok, problemas: [...] }.
 */
export function conferir(texto, permitidos, { pergunta = "", idioma = "pt-BR" } = {}) {
  const problemas = [];
  if (/[^\x00-\x7F]/.test(String(texto).normalize("NFKC").replace(/[^\p{Nd}]/gu, ""))) {
    problemas.push("dígitos fora do padrão (0 a 9)");
  }
  const porId = new Map(permitidos.map((p) => [p.id, p]));
  const daPergunta = extrairNumeros(pergunta, { idioma }).flatMap((n) => n.leituras.map((l) => l.valor));

  for (const n of extrairNumeros(texto, { idioma })) {
    if (n.citacao) {
      const alvo = porId.get(n.citacao);
      if (!alvo) { problemas.push(`citação inexistente: [${n.citacao}]`); continue; }
      if (alvo.fonte === "estimativa" && !PALAVRAS_DE_FAIXA.test(n.frase)) {
        problemas.push(`estimativa apresentada como preço: ${n.bruto} [${n.citacao}]`);
        continue;
      }
      if (!n.leituras.some((l) => bate(l, n.sinal, alvo.valor))) problemas.push(`número não bate com [${n.citacao}]: ${n.bruto}`);
    } else if (!n.leituras.some((l) => daPergunta.some((q) => Math.abs(q - l.valor) < 1e-9))) {
      problemas.push(`número sem origem: ${n.bruto}`);
    }
  }
  const ids = new Set(porId.keys());
  for (const m of String(texto).matchAll(/\[(n\d+)\]/g)) if (!ids.has(m[1])) problemas.push(`citação inexistente: [${m[1]}]`);
  return { ok: problemas.length === 0, problemas: [...new Set(problemas)] };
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

/**
 * Leituras do número no idioma da resposta. Só se esse idioma não consegue ler
 * o número (ex.: "37.42" num texto em português), tenta o outro formato.
 * pt-BR: ponto separa milhar, vírgula separa decimal. en: o contrário.
 */
function leituras(bruto, idioma) {
  const pt = lerFormato(bruto, ".", ",");
  const en = lerFormato(bruto, ",", ".");
  const primeiro = idioma.startsWith("pt") ? pt : en;
  const segundo = idioma.startsWith("pt") ? en : pt;
  return primeiro ? [primeiro] : segundo ? [segundo] : [];
}

function lerFormato(s, milhar, decimal) {
  const m = s.match(new RegExp(`^(\\d{1,3}(?:\\${milhar}\\d{3})+|\\d+)(?:\\${decimal}(\\d+))?$`));
  if (!m) return null;
  const inteiro = m[1].replaceAll(milhar, "");
  return { valor: Number(m[2] ? `${inteiro}.${m[2]}` : inteiro), casas: m[2]?.length ?? 0 };
}

// Escrito com `casas` decimais, bate se for o arredondamento do valor da ferramenta.
function bate({ valor, casas }, sinalEscrito, alvo) {
  const escrito = sinalEscrito ? sinalEscrito * valor : valor;
  const comparar = sinalEscrito ? alvo : Math.abs(alvo); // sem sinal escrito, vale o tamanho
  return Math.abs(escrito - comparar) <= 0.5 * 10 ** -casas + 1e-9;
}

function fraseEm(texto, pos) {
  const antes = texto.slice(0, pos);
  const ini = Math.max(antes.search(/[.!?]\s(?!.*[.!?]\s)/s), antes.lastIndexOf("\n")) + 1;
  // O fim da frase é um ponto seguido de espaço (não o ponto decimal).
  const fim = texto.slice(pos).search(/[.!?](\s|$)|\n/);
  return texto.slice(Math.max(ini, 0), fim < 0 ? texto.length : pos + fim);
}
