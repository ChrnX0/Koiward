// Imposto de renda de pessoa física sobre renda variável, a partir dos lançamentos.
// É uma ESTIMATIVA para a pessoa conferir; o Koiward não emite nem paga DARF.
//
// Regras (lidas em 14/12/2026; fontes completas em docs/arquitetura.md, seção IR):
// - Ações, ETF de ações e BDR em bolsa, operação comum: 15% sobre o ganho líquido do mês
//   (Lei 11.033/2004, art. 2º, II; IN RFB 1.585/2015, art. 57).
// - Isenção: vendas de AÇÕES no mês até R$ 20.000, para o conjunto das ações (Lei 11.033,
//   art. 3º, I). Não vale para ETF, day trade, FII (IN 1.585, art. 59, §2º); BDR fica de fora
//   (a IN só isenta "ações"; leitura nossa, sem frase explícita).
// - Day trade: 20%, sem isenção (Lei 11.033, art. 2º, I; IN 1.585, art. 65). Mesmo dia,
//   mesmo ativo; aqui supomos a mesma corretora (o lançamento não diz qual).
// - FII (venda de cotas): 20%, sem isenção; prejuízo só compensa com FII (IN 1.585, art. 37).
// - Prejuízo: comum com comum, day trade com day trade, FII com FII; não vence; mês com
//   vendas isentas também gera prejuízo compensável (IN 1.585, arts. 59 §1º e 64).
// - Custo: preço médio ponderado; taxas somam na compra e saem da venda (IN 1.585, art. 58;
//   Perguntas e Respostas IRPF 2026, pergunta 708).
// - IR na fonte: 0,005% das vendas comuns (dispensado até R$ 1 no mês) e 1% do ganho de
//   day trade, descontados do imposto (Lei 11.033, art. 2º, §§1º, 4º, 7º; IN 1.585, art. 65).
// - DARF 6015 até o último dia útil do mês seguinte; abaixo de R$ 10 soma no mês seguinte
//   (IN 1.585, art. 56, §5º; Lei 9.430/1996, art. 68, §1º).
// - Cripto em corretora no Brasil: vendas do mês até R$ 35.000 isentas; acima, 15% a 22,5%
//   sobre o ganho, DARF 4600 até o último dia útil do mês seguinte (P&R IRPF 2026, perguntas
//   574 e 653). Cripto custodiada no exterior e ação comprada no exterior: 15% no ano, na
//   declaração anual (Lei 14.754/2023), sem DARF mensal.
// - A MP 1.303/2025 (17,5% para tudo) perdeu a validade em 08/10/2025 (ADC nº 67/2025).

import { diaUtil } from "./feriados.js";

const ACAO = /^[A-Z]{4}([3-8])F?$/;
const BDR = /^[A-Z]{4}(3[2-5]|39)F?$/;
const FINAL_11 = /^[A-Z]{4}11F?$/;
const CRIPTO = new Set(["BTC", "ETH", "SOL", "ADA", "XRP", "DOGE", "USDT", "USDC"]);
export const CLASSES = ["acao", "unit", "etf", "fii", "bdr", "cripto", "exterior"];
const ISENCAO_ACOES = 20000;
const ISENCAO_CRIPTO = 35000;
const DARF_MINIMO = 10;

/** Classe provável pelo código. "?" = precisa a pessoa dizer (final 11 pode ser FII, ETF ou unit). */
export function classeProvavel(ativo, moeda) {
  const a = String(ativo).toUpperCase().replace(/-USD$/, "");
  if (CRIPTO.has(a)) return "cripto";
  if (BDR.test(a)) return "bdr";
  if (ACAO.test(a)) return "acao";
  if (FINAL_11.test(a)) return "?";
  return moeda === "BRL" ? "?" : "exterior";
}

const centavos = (v) => Math.round(v * 100) / 100;

/** Último dia útil do mês seguinte a "AAAA-MM": sem fim de semana nem feriado bancário nacional (motor/feriados.js). */
export function vencimentoDarf(mes) {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m + 1, 0)); // último dia do mês seguinte
  while (!diaUtil(d.toISOString().slice(0, 10))) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function aliquotaCripto(ganho) {
  // P&R IRPF 2026, pergunta 574: faixas sobre o ganho
  const faixas = [[5e6, 0.15], [10e6, 0.175], [30e6, 0.2], [Infinity, 0.225]];
  let resto = ganho, base = 0, imposto = 0;
  for (const [ate, aliq] of faixas) {
    const parte = Math.min(resto, ate - base);
    if (parte <= 0) break;
    imposto += parte * aliq;
    resto -= parte;
    base = ate;
  }
  return imposto;
}

/**
 * @param lancamentos  [{ id, ativo, tipo, quantidade, preco, data, taxas, moeda }]
 * @param classes      { ATIVO: classe } escolhidas pela pessoa (vencem a classe provável)
 * @param ptax         (dataISO) => dólar em reais naquele dia (ou dia útil anterior), ou null
 */
export function apurarIR(lancamentos, { classes = {}, ptax = () => null } = {}) {
  const avisos = new Set();
  const porAtivo = new Map();
  for (const l of [...lancamentos].sort((x, y) => (x.data < y.data ? -1 : x.data > y.data ? 1 : x.id - y.id))) {
    const lista = porAtivo.get(l.ativo) ?? [];
    lista.push(l);
    porAtivo.set(l.ativo, lista);
  }

  // Resultado de cada venda, por mês e por "pote".
  const meses = new Map();
  const mesDe = (data) => {
    const k = data.slice(0, 7);
    if (!meses.has(k)) meses.set(k, { mes: k, vendasAcoes: 0, vendasComuns: 0, comum: 0, comumAcoes: 0, daytrade: 0, fii: 0, cripto: { vendas: 0, ganho: 0 } });
    return meses.get(k);
  };
  const exterior = new Map(); // ano -> ganho em reais
  const semClasse = [];

  for (const [ativo, lista] of porAtivo) {
    const moeda = lista[0].moeda;
    const classe = classes[ativo] ?? classeProvavel(ativo, moeda);
    if (classe === "?") { semClasse.push(ativo); continue; }
    const emDolar = moeda !== "BRL";
    // Converte um valor da data para reais (cripto e exterior lançados em dólar).
    const emReais = (valor, data) => {
      if (!emDolar) return valor;
      const c = ptax(data);
      if (!(c > 0)) { avisos.add(`Sem o dólar de ${data} para converter ${ativo}; essa operação ficou de fora.`); return null; }
      return valor * c;
    };
    if (emDolar) avisos.add("Operações em dólar convertidas pela PTAX de venda do dia (Banco Central, via Ipeadata). Confira a conversão que a Receita pede para o seu caso.");

    let q = 0, custo = 0; // custo total em reais da posição
    // Agrupa por dia para achar day trade (compra e venda no mesmo dia).
    const dias = new Map();
    for (const l of lista) { const d = dias.get(l.data) ?? []; d.push(l); dias.set(l.data, d); }
    for (const [data, doDia] of dias) {
      const compras = doDia.filter((l) => l.tipo === "compra"), vendas = doDia.filter((l) => l.tipo === "venda");
      const somaQ = (ls) => ls.reduce((s, l) => s + l.quantidade, 0);
      // Valor em reais: compra com taxas somadas, venda com taxas descontadas.
      const valorCompra = (ls) => ls.reduce((s, l) => s + (emReais(l.quantidade * l.preco + (l.taxas ?? 0), data) ?? NaN), 0);
      const valorVenda = (ls) => ls.reduce((s, l) => s + (emReais(l.quantidade * l.preco - (l.taxas ?? 0), data) ?? NaN), 0);
      const qc = somaQ(compras), qv = somaQ(vendas);
      const vc = qc ? valorCompra(compras) : 0, vv = qv ? valorVenda(vendas) : 0;
      if (!Number.isFinite(vc) || !Number.isFinite(vv)) continue;
      const m = mesDe(data);
      const brutoVendas = vendas.reduce((s, l) => s + (emReais(l.quantidade * l.preco, data) ?? 0), 0);

      // Day trade: a parte casada no mesmo dia (só em bolsa no Brasil).
      const dq = classe === "cripto" || classe === "exterior" ? 0 : Math.min(qc, qv);
      if (dq > 0) {
        const ganhoDt = dq * (vv / qv) - dq * (vc / qc);
        if (classe === "fii") m.fii += ganhoDt; // FII: 20% igual; vai para o pote de FII
        else m.daytrade += ganhoDt;
      }
      // O que sobra da compra entra na posição; o que sobra da venda sai dela.
      const qcResto = qc - dq, qvResto = qv - dq;
      if (qcResto > 0) { custo += qcResto * (vc / qc); q += qcResto; }
      if (qvResto > 0) {
        if (qvResto > q + 1e-9) { avisos.add(`${ativo}: venda de ${data} maior que a posição; confira os lançamentos.`); continue; }
        const custoSaida = q ? custo * (qvResto / q) : 0;
        const ganho = qvResto * (vv / qv) - custoSaida;
        custo -= custoSaida; q -= qvResto;
        if (q < 1e-12) { q = 0; custo = 0; }
        const brutoResto = brutoVendas * (qvResto / qv);
        if (classe === "cripto") { m.cripto.vendas += brutoResto; m.cripto.ganho += ganho; }
        else if (classe === "exterior") { const ano = data.slice(0, 4); exterior.set(ano, (exterior.get(ano) ?? 0) + ganho); }
        else if (classe === "fii") m.fii += ganho;
        else {
          m.comum += ganho;
          m.vendasComuns += brutoResto;
          if (classe === "acao" || classe === "unit") { m.vendasAcoes += brutoResto; m.comumAcoes += ganho; }
        }
      }
    }
    if (classe === "unit") avisos.add(`${ativo} está como unit: tratamos como ação, inclusive na isenção de R$ 20 mil (não confirmamos essa regra para units).`);
  }

  // Apuração mês a mês, com os potes de prejuízo.
  let prejComum = 0, prejDt = 0, prejFii = 0, darfAcumulado = 0, darfCriptoAcumulado = 0;
  const saida = [];
  for (const m of [...meses.values()].sort((a, b) => (a.mes < b.mes ? -1 : 1))) {
    const isento = m.vendasAcoes > 0 && m.vendasAcoes <= ISENCAO_ACOES;
    // Mês isento: o ganho das ações não paga, mas prejuízo delas conta para compensar.
    let baseComum = isento ? m.comum - Math.max(0, m.comumAcoes) : m.comum;
    let usadoComum = 0;
    if (baseComum > 0) { usadoComum = Math.min(prejComum, baseComum); baseComum -= usadoComum; prejComum -= usadoComum; }
    else { prejComum += -baseComum; baseComum = 0; }
    let baseDt = m.daytrade, usadoDt = 0;
    if (baseDt > 0) { usadoDt = Math.min(prejDt, baseDt); baseDt -= usadoDt; prejDt -= usadoDt; } else { prejDt += -baseDt; baseDt = 0; }
    let baseFii = m.fii, usadoFii = 0;
    if (baseFii > 0) { usadoFii = Math.min(prejFii, baseFii); baseFii -= usadoFii; prejFii -= usadoFii; } else { prejFii += -baseFii; baseFii = 0; }

    const imposto = baseComum * 0.15 + baseDt * 0.2 + baseFii * 0.2;
    const irrfComum = m.vendasComuns * 0.00005 > 1 ? m.vendasComuns * 0.00005 : 0;
    const irrfDt = m.daytrade > 0 ? m.daytrade * 0.01 : 0;
    let darf = Math.max(0, imposto - irrfComum - irrfDt) + darfAcumulado;
    darfAcumulado = darf < DARF_MINIMO ? darf : 0;

    const criptoIsento = m.cripto.vendas <= ISENCAO_CRIPTO;
    const impostoCripto = !criptoIsento && m.cripto.ganho > 0 ? aliquotaCripto(m.cripto.ganho) : 0;
    let darfCripto = impostoCripto + darfCriptoAcumulado;
    darfCriptoAcumulado = darfCripto < DARF_MINIMO ? darfCripto : 0;

    saida.push({
      mes: m.mes,
      acoes: { vendas: centavos(m.vendasAcoes), isento },
      comum: { ganho: centavos(m.comum), prejuizoUsado: centavos(usadoComum), base: centavos(baseComum) },
      daytrade: { ganho: centavos(m.daytrade), prejuizoUsado: centavos(usadoDt), base: centavos(baseDt) },
      fii: { ganho: centavos(m.fii), prejuizoUsado: centavos(usadoFii), base: centavos(baseFii) },
      imposto: centavos(imposto),
      irrf: centavos(irrfComum + irrfDt),
      darf6015: { valor: darf >= DARF_MINIMO ? centavos(darf) : 0, acumulaParaOProximo: darf < DARF_MINIMO ? centavos(darf) : 0, vence: vencimentoDarf(m.mes) },
      cripto: {
        vendas: centavos(m.cripto.vendas), ganho: centavos(m.cripto.ganho), isento: criptoIsento, imposto: centavos(impostoCripto),
        darf4600: { valor: darfCripto >= DARF_MINIMO ? centavos(darfCripto) : 0, vence: vencimentoDarf(m.mes) },
      },
    });
  }
  if (semClasse.length) avisos.add(`Diga a classe de ${semClasse.join(", ")} (FII, ETF ou unit): sem ela, esses ativos ficaram fora da conta.`);
  if (saida.some((m) => m.daytrade.ganho !== 0)) avisos.add("Day trade: supomos compra e venda do mesmo dia na mesma corretora.");
  if (saida.some((m) => m.cripto.vendas > 0)) avisos.add("Cripto: supomos corretora no Brasil. Cripto guardada no exterior paga 15% no ano, na declaração (Lei 14.754/2023). Prejuízo de cripto não foi compensado entre meses (não confirmamos essa regra).");
  avisos.add("Vencimento do DARF pelos feriados nacionais e dos bancos; feriado da sua cidade não entra.");
  return {
    meses: saida,
    prejuizos: { comum: centavos(prejComum), daytrade: centavos(prejDt), fii: centavos(prejFii) },
    exterior: [...exterior].map(([ano, ganho]) => ({ ano, ganho: centavos(ganho), imposto15: centavos(Math.max(0, ganho) * 0.15) })),
    semClasse,
    avisos: [...avisos],
  };
}
