// Reconhecedor de perguntas: o "modelo simples" do app. Sem IA generativa:
// regras que acham a intenção e o ativo, em português e inglês. Roda no
// aparelho, não custa nada e não inventa número, porque a resposta é um molde
// preenchido pelas ferramentas (docs/arquitetura.md, seção 13, caminho 3).

const INTENCOES = [
  { intencao: "por_que_duvida", re: /(por\s*qu[eê]|porque|why).*(d[uú]vida|doubt|diverg)/i },
  { intencao: "carteira", re: /(minha\s+carteira|\bcarteira\b|portf[oó]lio|my\s+portfolio|quanto\s+(eu\s+)?(tenho|ganhei|perdi)|how\s+much\s+(did\s+i|do\s+i))/i },
  { intencao: "alertas", re: /\b(alertas?|alerts?|gatilhos?)\b/i },
  { intencao: "fontes", re: /\b(fontes?|sources?)\b.*\b(dados|sa[uú]de|status|est[aã]o|are)\b|\b(estado|sa[uú]de)\s+das\s+fontes/i },
  { intencao: "cotacao", re: /(quanto\s+(est[aá]|t[aá]|vale|custa)|pre[cç]o|cota[cç][aã]o|how\s+much\s+is|price|quote)/i },
];

// B3: 4 letras + 1 ou 2 números (PETR4, TAEE11, opcional F do fracionário);
// EUA: 1 a 5 letras maiúsculas; cripto: XXX-USD.
const TICKER = /\b([A-Z]{4}\d{1,2}F?|[A-Z]{2,5}-[A-Z]{3}|[A-Z]{1,5})\b/g;
const PALAVRAS_COMUNS = new Set(["E", "A", "O", "OU", "DE", "DA", "DO", "EM", "UM", "I", "IS", "THE", "MY", "OF", "BRL", "USD", "PRECO", "CDI"]);

export function reconhecer(pergunta, { ativosConhecidos = [] } = {}) {
  const texto = String(pergunta ?? "").trim();
  if (!texto) return null;
  const idioma = /\b(how|what|why|my|price|quote|portfolio|alerts?)\b/i.test(texto) ? "en" : "pt-BR";
  const conhecidos = new Set(ativosConhecidos.map((a) => a.toUpperCase()));

  // Ativo: primeiro um que a pessoa acompanha; depois um com formato da B3 ou cripto.
  const candidatos = [...texto.toUpperCase().matchAll(TICKER)].map((m) => m[1]).filter((t) => !PALAVRAS_COMUNS.has(t));
  const ativo = candidatos.find((t) => conhecidos.has(t))
    ?? candidatos.find((t) => /^[A-Z]{4}\d{1,2}F?$/.test(t) || /-/.test(t))
    ?? (candidatos.length === 1 && /^[A-Z]{1,5}$/.test(texto.trim()) ? candidatos[0] : undefined);

  for (const { intencao, re } of INTENCOES) {
    if (!re.test(texto)) continue;
    if ((intencao === "cotacao" || intencao === "por_que_duvida") && !ativo) continue;
    return { intencao, ativo, idioma };
  }
  // Só um código solto ("PETR4?") = pergunta de preço.
  if (ativo && texto.replace(/[?!.\s]/g, "").toUpperCase() === ativo) return { intencao: "cotacao", ativo, idioma };
  return null;
}

/** Monta a resposta sem IA, chamando as ferramentas. O texto cita os números ([nX]). */
export async function responderSemIA(r, ferramentas) {
  const en = r.idioma === "en";
  const fmt = (v, casas = 2) => new Intl.NumberFormat(en ? "en-US" : "pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas }).format(v);

  if (r.intencao === "cotacao" || r.intencao === "por_que_duvida") {
    const c = await ferramentas.chamar("cotacao", { ativo: r.ativo });
    if (c.preco === null) return en ? `I have no recent price for ${r.ativo}.` : `Não tenho preço recente de ${r.ativo}.`;
    const estado = {
      confirmado: en ? "confirmed by 2 or more sources" : "confirmado por 2 ou mais fontes",
      fonte_unica: en ? "from a single source" : "de uma fonte só",
      em_duvida: en ? "in doubt: sources disagree, showing the last confirmed price" : "em dúvida: as fontes discordam, então mostro o último confirmado",
      velho: en ? "stale: no recent data, showing the last confirmed price" : "velho: sem dado recente, então mostro o último confirmado",
    }[c.estado];
    let texto = en ? `${r.ativo}: ${c.moeda} ${fmt(c.preco)} [${c.id}], ${estado}.` : `${r.ativo}: ${c.moeda} ${fmt(c.preco)} [${c.id}], ${estado}.`;
    if (c.faixa && c.estado !== "confirmado") {
      texto += en
        ? ` Estimated range: ${fmt(c.faixa.min)} [${c.faixa.id_min}] to ${fmt(c.faixa.max)} [${c.faixa.id_max}].`
        : ` Faixa estimada: de ${fmt(c.faixa.min)} [${c.faixa.id_min}] a ${fmt(c.faixa.max)} [${c.faixa.id_max}].`;
    }
    return texto;
  }

  if (r.intencao === "carteira") {
    const c = await ferramentas.chamar("carteira");
    if (!c.posicoes.length) return en ? "Your portfolio is empty." : "Sua carteira está vazia.";
    const linhas = c.totais.map((t) => en
      ? `Total in ${t.moeda}: ${fmt(t.valor)} [${t.id_valor}], result ${fmt(t.resultado)} [${t.id_resultado}] (${fmt(t.resultado_pct)}% [${t.id_resultado_pct}]).`
      : `Total em ${t.moeda}: ${fmt(t.valor)} [${t.id_valor}], resultado de ${fmt(t.resultado)} [${t.id_resultado}] (${fmt(t.resultado_pct)}% [${t.id_resultado_pct}]).`);
    return linhas.join("\n");
  }

  if (r.intencao === "alertas") {
    const a = await ferramentas.chamar("alertas");
    if (!a.alertas.length) return en ? "You have no alerts." : "Você não tem alertas.";
    return a.alertas.map((x) => `${x.ativo} ${x.lado === "acima" ? (en ? "above" : "acima de") : (en ? "below" : "abaixo de")} ${fmt(x.limite)} [${x.id_limite}]: ${x.armado ? (en ? "armed" : "armado") : (en ? "already fired" : "já disparou")}`).join("\n");
  }

  if (r.intencao === "fontes") {
    const f = await ferramentas.chamar("estado_das_fontes");
    return f.fontes.map((x) => `${x.id}: ${x.estado}`).join("\n");
  }
  return null;
}
