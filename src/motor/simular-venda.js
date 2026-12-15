// Simulador antes de vender: o que muda no imposto se a pessoa vender agora.
// Não tem regra fiscal própria: roda a mesma apuração do imposto (ir.js) com e sem a venda
// e compara. Assim a simulação nunca discorda do quadro do imposto.
import { apurarIR, classeProvavel } from "./ir.js";

const ISENCAO = { acao: 20000, unit: 20000, cripto: 35000 };
const c2 = (v) => Math.round(v * 100) / 100;

/** Primeiro dia do mês seguinte a `data` (AAAA-MM-DD). */
export function inicioDoProximoMes(data) {
  const [a, m] = data.split("-").map(Number);
  return m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, "0")}-01`;
}

/** Carga total da apuração: imposto do mês (o maior entre o devido e o retido na fonte), cripto e o anual do exterior. */
function carga(ap) {
  let mensal = 0, darf = 0, irrf = 0;
  for (const m of ap.meses) {
    mensal += Math.max(m.imposto, m.irrf) + m.cripto.imposto;
    darf += Math.max(0, m.imposto - m.irrf) + m.cripto.imposto;
    irrf += m.irrf;
  }
  const anual = ap.exterior.reduce((s, e) => s + e.imposto15, 0);
  return { mensal, darf, irrf, anual };
}
const ganhoDoMes = (m) => (m ? m.comum.ganho + m.daytrade.ganho + m.fii.ganho + m.cripto.ganho : 0);
const prejuizoTotal = (ap) => ap.prejuizos.comum + ap.prejuizos.daytrade + ap.prejuizos.fii;

/**
 * @param {Array} lancamentos os lançamentos da pessoa (todos os ativos: a isenção é do mês inteiro)
 * @param {{ativo: string, quantidade: number, preco: number, taxas?: number, data: string}} venda
 * @param {{classes?: object, ptax?: (data: string) => number|null}} opcoes
 */
export function simularVenda(lancamentos, venda, { classes = {}, ptax = () => null } = {}) {
  const { ativo, data } = venda;
  const quantidade = Number(venda.quantidade), preco = Number(venda.preco), taxas = Math.max(0, Number(venda.taxas) || 0);
  if (!(quantidade > 0) || !(preco > 0)) return { erro: "Quantidade e preço precisam ser maiores que zero." };
  const doAtivo = lancamentos.filter((l) => l.ativo === ativo && l.data <= data);
  if (!doAtivo.length) return { erro: `Você não tem lançamentos de ${ativo}.` };
  const moeda = doAtivo[0].moeda;
  const posicao = doAtivo.reduce((s, l) => s + (l.tipo === "compra" ? l.quantidade : -l.quantidade), 0);
  if (quantidade > posicao + 1e-9) return { erro: `Você tem ${posicao.toLocaleString("pt-BR", { maximumFractionDigits: 8 })} ${ativo}; a simulação não vende mais do que isso.` };
  const classe = classes[ativo] ?? classeProvavel(ativo, moeda);
  if (classe === "?") return { erro: `Diga a classe de ${ativo} (FII, ETF ou unit) na parte do imposto, na Carteira, para simular.` };
  const cambio = moeda === "BRL" ? 1 : ptax(data);
  if (!(cambio > 0)) return { erro: `Ainda não tenho o dólar de ${data.split("-").reverse().join("/")} para converter a venda.` };

  const opcoes = { classes, ptax };
  const base = apurarIR(lancamentos, opcoes);
  const comVenda = (d, op = opcoes) => apurarIR([...lancamentos, { id: Number.MAX_SAFE_INTEGER, ativo, tipo: "venda", quantidade, preco, taxas, data: d, moeda }], op);
  const com = comVenda(data);
  const mes = data.slice(0, 7);
  const mb = base.meses.find((m) => m.mes === mes), mc = com.meses.find((m) => m.mes === mes);

  const cb = carga(base), cc = carga(com);
  const bruto = quantidade * preco * cambio, taxasReais = taxas * cambio;
  const irrfAMais = cc.irrf - cb.irrf;
  const impostoMensal = cc.mensal - cb.mensal, impostoAnual = cc.anual - cb.anual;
  const ganho = classe === "exterior"
    ? com.exterior.reduce((s, e) => s + e.ganho, 0) - base.exterior.reduce((s, e) => s + e.ganho, 0)
    : ganhoDoMes(mc) - ganhoDoMes(mb);
  const custo = bruto - taxasReais - ganho;
  const daytrade = (mc?.daytrade.ganho ?? 0) !== (mb?.daytrade.ganho ?? 0);
  const prejUsado = mc ? (mc.comum.prejuizoUsado + mc.daytrade.prejuizoUsado + mc.fii.prejuizoUsado) - (mb ? mb.comum.prejuizoUsado + mb.daytrade.prejuizoUsado + mb.fii.prejuizoUsado : 0) : 0;
  const prejGerado = Math.max(0, prejuizoTotal(com) - prejuizoTotal(base) + prejUsado);

  // Isenção do mês (ações à vista e units: R$ 20 mil em vendas; cripto: R$ 35 mil).
  let isencao = null;
  const limite = ISENCAO[classe];
  if (limite && !daytrade) {
    const vendas = (m) => (m ? (classe === "cripto" ? m.cripto.vendas : m.acoes.vendas) : 0);
    const antes = vendas(mb), depois = vendas(mc);
    isencao = {
      limite, antes: c2(antes), depois: c2(depois),
      dentro: depois <= limite,
      estoura: antes <= limite && depois > limite,
      cabe: c2(Math.max(0, limite - antes)),
      // Quantas unidades cabem no limite, ao mesmo preço (bruto, antes das taxas).
      quantidadeQueCabe: Math.max(0, Math.floor(((limite - antes) / (preco * cambio)) * 1e8) / 1e8),
    };
  }

  // Esperar o mês seguinte muda alguma coisa? Mesma venda, mesmo preço, só esta venda no mês novo.
  let proximoMes = null;
  if (limite && impostoMensal > 0.5) {
    const d2 = inicioDoProximoMes(data);
    {
      // O dólar do mês que vem ainda não existe: usa o de hoje, como o preço.
      const c3 = carga(comVenda(d2, { classes, ptax: (d) => (d === d2 ? cambio : ptax(d)) }));
      const imposto2 = c3.mensal - cb.mensal;
      if (imposto2 < impostoMensal - 0.5) proximoMes = { data: d2, imposto: c2(Math.max(0, imposto2)), economia: c2(impostoMensal - Math.max(0, imposto2)) };
    }
  }

  const avisos = com.avisos.filter((a) => !base.avisos.includes(a));
  return {
    ativo, classe, moeda, data, quantidade, preco, cambio: moeda === "BRL" ? null : cambio,
    posicao: c2(posicao * 1e6) / 1e6,
    bruto: c2(bruto), taxas: c2(taxasReais), irrfRetido: c2(Math.max(0, irrfAMais)),
    recebe: c2(bruto - taxasReais - Math.max(0, irrfAMais)),
    custo: c2(custo), ganho: c2(ganho),
    impostoMensal: c2(Math.max(0, impostoMensal)),
    darfAMais: c2(Math.max(0, cc.darf - cb.darf)),
    vence: mc?.darf6015.vence ?? null,
    impostoAnual: c2(Math.max(0, impostoAnual)),
    liquido: c2(bruto - taxasReais - Math.max(0, impostoMensal) - Math.max(0, impostoAnual)),
    daytrade, prejuizoUsado: c2(Math.max(0, prejUsado)), prejuizoGerado: c2(prejGerado),
    isencao, proximoMes, avisos,
  };
}
