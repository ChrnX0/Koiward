// Formatação para a tela. Aqui fica a trava que impede uma estimativa de
// aparecer como se fosse cotação (docs/arquitetura.md, seção 7).

const NIVEL_TEXTO = { "pt-BR": "de chance", en: "confidence" };

/**
 * Formata uma COTAÇÃO: precisa vir do consenso (`resultado.mostrar`), com
 * fonte e hora. Recusa estimativa do Kalman e número solto.
 */
export function formatarCotacao(cotacao, { idioma = "pt-BR", fusoHorario = "America/Sao_Paulo" } = {}) {
  if (cotacao === null || typeof cotacao !== "object") {
    throw new Error("cotação precisa vir do consenso, com fonte e hora (número solto não é aceito)");
  }
  if (cotacao.tipo === "estimativa") {
    throw new Error("estimativa não pode ser mostrada como cotação");
  }
  if (!(cotacao.preco > 0) || !cotacao.fonte || !Number.isFinite(cotacao.tsBolsa) || !cotacao.moeda || !cotacao.ref) {
    throw new Error("cotação incompleta: faltam preço, fonte, hora, moeda ou origem (ref)");
  }
  const valor = new Intl.NumberFormat(idioma, { style: "currency", currency: cotacao.moeda }).format(cotacao.preco);
  const hora = new Intl.DateTimeFormat(idioma, { hour: "2-digit", minute: "2-digit", timeZone: fusoHorario })
    .format(new Date(cotacao.tsBolsa));
  return { valor, fonte: cotacao.fonte, hora, texto: `${valor}, ${cotacao.fonte}, ${hora}` };
}

/** Formata uma FAIXA de confiança. Só aceita estimativa. */
export function formatarFaixa(est, { moeda, idioma = "pt-BR" } = {}) {
  if (est?.tipo !== "estimativa") throw new Error("faixa só aceita estimativa");
  const f = new Intl.NumberFormat(idioma, { style: "currency", currency: moeda });
  const pct = Math.round(est.nivel * 100);
  const entre = idioma.startsWith("pt") ? `entre ${f.format(est.min)} e ${f.format(est.max)}` : `between ${f.format(est.min)} and ${f.format(est.max)}`;
  return `${entre} (${pct}% ${NIVEL_TEXTO[idioma] ?? NIVEL_TEXTO.en})`;
}
