// DARF a pagar e lembretes no celular, a partir da apuração mensal (src/motor/ir.js).
// Regras conferidas em gov.br/receitafederal (Cálculo e Pagamento do Imposto, renda variável,
// lido em 15/12/2026): código 6015, pago até o último dia útil do mês seguinte ao do ganho;
// isenção de ações quando as vendas do mês somam até R$ 20.000,00 (página Isenções).

const HORA_DO_LEMBRETE = 13; // 10h em Brasília (UTC−3)
const DIA = 86400000;

/**
 * DARFs com valor a pagar que a pessoa ainda não marcou como pagos.
 * pagos: Map "AAAA-MM|código" → valor marcado como pago. Se a apuração do mês subir depois
 * (lançamento novo), a diferença volta a aparecer.
 */
export function pendentes(apuracao, pagos = new Map(), hoje) {
  const lista = [];
  for (const m of apuracao?.meses ?? []) {
    const itens = [
      { codigo: "6015", valor: m.darf6015?.valor, vence: m.darf6015?.vence, oQue: "ações, FIIs e day trade" },
      { codigo: "4600", valor: m.cripto?.darf4600?.valor, vence: m.cripto?.darf4600?.vence, oQue: "cripto" },
    ];
    for (const d of itens) {
      if (!(d.valor > 0)) continue;
      const jaPago = pagos.get(m.mes + "|" + d.codigo);
      const falta = jaPago == null ? d.valor : Math.round((d.valor - jaPago) * 100) / 100;
      if (!(falta > 0.01)) continue;
      lista.push({ mes: m.mes, codigo: d.codigo, valor: falta, total: d.valor, diferenca: jaPago != null, vence: d.vence, oQue: d.oQue,
        vencido: d.vence < hoje, diasAte: Math.round((Date.parse(d.vence) - Date.parse(hoje)) / DIA) });
    }
  }
  return lista.sort((a, b) => a.vence.localeCompare(b.vence));
}

/** Vendas do mês corrente contra os limites de isenção (ações R$ 20 mil; cripto R$ 35 mil). */
export function isencaoDoMes(apuracao, hoje) {
  const m = (apuracao?.meses ?? []).find((x) => x.mes === hoje.slice(0, 7));
  return { mes: hoje.slice(0, 7), acoes: { vendido: m?.acoes?.vendas ?? 0, limite: 20000 }, cripto: { vendido: m?.cripto?.vendas ?? 0, limite: 35000 } };
}

/** Os dois lembretes de cada DARF pendente: 3 dias antes e no dia do vencimento, às 10h de Brasília. */
export function lembretes(lista) {
  const saida = [];
  for (const d of lista) {
    const dia = Date.parse(d.vence + "T00:00:00Z") + HORA_DO_LEMBRETE * 3600000;
    const valor = "R$ " + d.valor.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    // Cada lembrete só vale no seu dia, das 10h às 21h: depois disso, não sai atrasado.
    saida.push({ chave: `${d.mes}|${d.codigo}|3`, quando: dia - 3 * DIA, titulo: `DARF ${d.codigo} de ${valor} vence em 3 dias`, ate: dia - 3 * DIA + 11 * 3600000 });
    saida.push({ chave: `${d.mes}|${d.codigo}|0`, quando: dia, titulo: `DARF ${d.codigo} de ${valor} vence hoje`, ate: dia + 11 * 3600000 });
  }
  return saida;
}
