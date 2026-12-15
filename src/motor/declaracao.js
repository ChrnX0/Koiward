// Ajuda para a declaração anual do IRPF: Bens e Direitos (custo de aquisição em 31/12 do ano
// anterior e do ano-base), rendimentos de proventos por ficha e saldos de renda fixa.
// É um rascunho para a pessoa conferir com os informes da corretora e do banco; o Koiward não
// envia nada à Receita.
//
// Códigos (lidos em patrimo.app/blog/guia-completo-declarar-investimentos-ir-2026, 14/12/2026,
// e conferidos com o guia da XP para FII):
// - Ações: Bens e Direitos grupo 03, código 01. Dividendos: Rendimentos Isentos, código 09.
//   JCP: Tributação Exclusiva, código 10.
// - FII: grupo 07, código 03. Rendimentos: Isentos, código 99 (Outros).
// - Criptoativos: grupo 08; código 01 Bitcoin, 02 outras moedas, 03 stablecoins.
// - Renda fixa: poupança 04/01; tributados (CDB, Tesouro) 04/02, rendimento em Exclusiva 06;
//   isentos (LCI, LCA, CRI, CRA) 04/03, rendimento em Isentos 12.
// ETF, BDR e units ficam sem código: a pessoa escolhe no programa da Receita.

import { classeProvavel } from "./ir.js";
import { avaliar } from "./renda-fixa.js";

const STABLE = new Set(["USDT", "USDC", "DAI", "BUSD", "FDUSD", "TUSD", "USDE"]);

/** Grupo e código de Bens e Direitos para uma classe; null quando o Koiward não tem certeza. */
export function codigoBem(classe, ativo) {
  if (classe === "acao") return { grupo: "03", codigo: "01", nome: "Ações" };
  if (classe === "exterior") return { grupo: "03", codigo: "01", nome: "Ações (no exterior: informe o país)" };
  if (classe === "fii") return { grupo: "07", codigo: "03", nome: "Fundos de Investimento Imobiliário" };
  if (classe === "cripto") {
    const a = String(ativo).toUpperCase().replace(/-USD$/, "");
    if (a === "BTC") return { grupo: "08", codigo: "01", nome: "Criptoativo Bitcoin" };
    if (STABLE.has(a)) return { grupo: "08", codigo: "03", nome: "Stablecoins" };
    return { grupo: "08", codigo: "02", nome: "Outras criptomoedas" };
  }
  return null;
}

const NOME_CLASSE = { acao: "ações", unit: "units", etf: "cotas do ETF", fii: "cotas do FII", bdr: "BDRs", cripto: "unidades de", exterior: "ações de" };
const brl = (v) => "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtd = (v) => v.toLocaleString("pt-BR", { maximumFractionDigits: 8 });
const arred = (v) => Math.round(v * 100) / 100;

/**
 * Custo de cada ativo em 31/12 de `ano - 1` e de `ano`, em reais, pelo preço médio
 * (taxas somam na compra; venda tira custo na proporção). Operações em dólar usam o dólar do dia.
 */
export function bensEDireitos(lancamentos, { ano, classes = {}, ptax = () => null, instituicoes = {}, desdobramentos = [] }) {
  const fim0 = `${ano - 1}-12-31`, fim1 = `${ano}-12-31`;
  const porAtivo = new Map();
  for (const l of [...lancamentos].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : (a.id ?? 0) - (b.id ?? 0)))) {
    if (l.data > fim1) continue;
    (porAtivo.get(l.ativo) ?? porAtivo.set(l.ativo, []).get(l.ativo)).push(l);
  }
  const bens = [], avisos = new Set();
  for (const [ativo, lista] of porAtivo) {
    const moeda = lista[0].moeda;
    const classe = classes[ativo] ?? classeProvavel(ativo, moeda);
    // Mesmo critério do apurarIR: por dia, a parte casada (day trade) não mexe no custo;
    // a sobra da compra entra pelo preço médio do dia e a sobra da venda tira custo na proporção.
    let q = 0, custo = 0, foto0 = { q: 0, custo: 0 }, falhou = false;
    const dias = new Map();
    for (const l of lista) (dias.get(l.data) ?? dias.set(l.data, []).get(l.data)).push(l);
    for (const [data, doDia] of dias) {
      if (data > fim0 && foto0.marcada !== true) foto0 = { q, custo, marcada: true };
      const compras = doDia.filter((l) => l.tipo === "compra"), vendas = doDia.filter((l) => l.tipo === "venda");
      const qc = compras.reduce((x, l) => x + l.quantidade, 0), qv = vendas.reduce((x, l) => x + l.quantidade, 0);
      let vc = compras.reduce((x, l) => x + l.quantidade * l.preco + (l.taxas ?? 0), 0);
      if (qc && moeda !== "BRL") {
        const fx = ptax(data);
        if (!(fx > 0)) { falhou = true; avisos.add(`Sem o dólar de ${data} para converter a compra de ${ativo}.`); vc = null; }
        else vc *= fx;
      }
      const dq = classe === "cripto" || classe === "exterior" ? 0 : Math.min(qc, qv);
      const qcResto = qc - dq, qvResto = qv - dq;
      if (qcResto > 0 && vc != null) { custo += qcResto * (vc / qc); q += qcResto; }
      if (qvResto > 0) {
        if (qvResto > q + 1e-9) { avisos.add(`${ativo}: venda de ${data} maior que a posição; ficou de fora, confira os lançamentos.`); continue; }
        custo -= q ? custo * (qvResto / q) : 0; q -= qvResto;
        if (q < 1e-12) { q = 0; custo = 0; }
      }
    }
    if (foto0.marcada !== true) foto0 = { q, custo };
    if (q < 1e-12 && foto0.q < 1e-12) continue; // não tinha em nenhum dos dois 31/12
    const cod = classe === "?" ? null : codigoBem(classe, ativo);
    const nome = String(ativo).replace(/-USD$/, "");
    const inst = instituicoes[ativo];
    // Lançamentos ficam nas unidades de hoje; em 31/12 a quantidade era a de antes dos desdobramentos posteriores.
    const fator = desdobramentos.filter((d) => d.ativo === ativo && d.data > fim1).reduce((f, d) => (f * d.para) / d.de, 1);
    const discriminacao = q > 1e-12
      ? `${qtd(q / fator)} ${NOME_CLASSE[classe] ?? "unidades de"} ${nome}, custo médio de ${brl(custo / (q / fator))} por unidade` +
        (moeda !== "BRL" ? ", comprado em dólar e convertido pelo dólar de cada data" : "") + (inst ? `. Custódia: ${inst}` : "") + "."
      : `${nome}: vendido durante ${ano}.`;
    bens.push({
      ativo: nome, classe, grupo: cod?.grupo ?? null, codigo: cod?.codigo ?? null, nomeCodigo: cod?.nome ?? null,
      quantidade: q / fator, situacaoAnterior: arred(foto0.custo), situacaoAtual: arred(custo), discriminacao, incompleto: falhou,
    });
    if (!cod) avisos.add(`${nome}: escolha o grupo e o código no programa da Receita (o Koiward não tem certeza para ${classe === "?" ? "esta classe" : NOME_CLASSE[classe] ?? classe}).`);
  }
  bens.sort((a, b) => (a.grupo ?? "99").localeCompare(b.grupo ?? "99") || a.ativo.localeCompare(b.ativo));
  return { bens, avisos: [...avisos] };
}

/**
 * Custo em reais de cada posição em dólar, hoje: preço médio com o dólar do dia de cada
 * compra, lançamento por lançamento na ordem de data e id (a mesma ordem do preço médio da
 * posição). Taxas entram na compra; venda tira custo na proporção; posição zerada recomeça.
 * Cada compra usa a própria moeda (uma compra em real conta 1 para 1).
 * porAtivo: Map ativo -> lançamentos; quantidades: Map ativo -> quantidade da posição.
 * Só devolve o ativo quando tem o dólar de todas as compras do lote atual e a quantidade bate.
 */
export function custoEmReais(porAtivo, quantidades, ptax) {
  const out = {};
  for (const [ativo, ls] of porAtivo) {
    const ordem = [...ls].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : (a.id ?? 0) - (b.id ?? 0)));
    let q = 0, custo = 0, ok = true;
    for (const l of ordem) {
      if (l.tipo === "compra") {
        const fx = l.moeda === "BRL" ? 1 : ptax(l.data);
        if (!(fx > 0)) ok = false;
        else custo += (l.quantidade * l.preco + (l.taxas ?? 0)) * fx;
        q += l.quantidade;
      } else if (l.tipo === "venda") {
        if (l.quantidade > q + 1e-9) { ok = false; break; }
        custo -= q ? custo * (l.quantidade / q) : 0; q -= l.quantidade;
        if (q < 1e-12) { q = 0; custo = 0; ok = true; } // lote zerado: o que faltou antes não pesa mais
      }
    }
    const alvo = quantidades.get(ativo);
    if (ok && custo > 0 && Math.abs(q - alvo) < 1e-6 * Math.max(1, alvo)) out[ativo] = Math.round(custo * 100) / 100;
  }
  return out;
}

/** Proventos recebidos no ano, separados pela ficha da declaração. */
export function rendimentos(proventos, { ano, classes = {} }) {
  const fichas = new Map();
  const somar = (chave, ficha, codigo, descricao, ativo, valor) => {
    const f = fichas.get(chave) ?? fichas.set(chave, { ficha, codigo, descricao, total: 0, porAtivo: {} }).get(chave);
    f.total += valor; f.porAtivo[ativo] = (f.porAtivo[ativo] ?? 0) + valor;
  };
  const avisos = new Set();
  for (const p of proventos) {
    if (!p.data?.startsWith(String(ano))) continue;
    if (p.moeda !== "BRL") { avisos.add(`Provento em ${p.moeda} de ${p.ativo} fica de fora (dividendo do exterior tem outra ficha).`); continue; }
    const classe = classes[p.ativo] ?? classeProvavel(p.ativo, p.moeda);
    if (p.tipo === "jcp") somar("jcp", "Rendimentos Sujeitos à Tributação Exclusiva", "10", "Juros sobre capital próprio", p.ativo, p.valor);
    else if (classe === "fii") somar("fii", "Rendimentos Isentos e Não Tributáveis", "99", "Outros (rendimentos de FII)", p.ativo, p.valor);
    else if (classe === "bdr") { somar("bdr", "Confira a ficha (BDR é tributável)", null, "Dividendos de BDR", p.ativo, p.valor); avisos.add("Dividendo de BDR não é isento: vem do exterior e é tributável. Confira a ficha no programa da Receita."); }
    else if (classe === "?" ) { somar("outro", "Confira a ficha", null, "Proventos de ativo sem classe definida", p.ativo, p.valor); avisos.add(`${p.ativo}: defina a classe (FII, ETF ou unit) no quadro do imposto para separar o provento na ficha certa.`); }
    else if (p.tipo === "dividendo") somar("div", "Rendimentos Isentos e Não Tributáveis", "09", "Lucros e dividendos recebidos", p.ativo, p.valor);
    else { somar("outro", "Confira a ficha", null, "Outros proventos", p.ativo, p.valor); }
  }
  const lista = [...fichas.values()].map((f) => ({ ...f, total: arred(f.total), porAtivo: Object.fromEntries(Object.entries(f.porAtivo).map(([a, v]) => [a, arred(v)])) }));
  if (fichas.has("jcp")) avisos.add("JCP: o valor é o que você lançou (líquido, como caiu na conta). Confira no informe da corretora o valor que ela informa para o código 10.");
  return { rendimentos: lista, avisos: [...avisos] };
}

/** Saldo de cada título de renda fixa em 31/12 (na curva) com o grupo e código. */
export function rendaFixaNaDeclaracao(titulos, ind, ano, hoje = "9999-12-31") {
  // No ano em curso (prévia), o saldo vai só até hoje.
  const corte = `${ano + 1}-01-01` < hoje ? `${ano + 1}-01-01` : hoje, corte0 = `${ano}-01-01`;
  const lista = [];
  for (const t of titulos) {
    if (t.data >= corte) continue;
    const atual = t.vencimento && t.vencimento <= `${ano}-12-31` ? 0 : avaliar(t, ind, corte).bruto; // vence em 01/01 (LTN): ainda está na carteira em 31/12
    const anterior = t.data >= corte0 || (t.vencimento && t.vencimento <= `${ano - 1}-12-31`) ? 0 : avaliar(t, ind, corte0).bruto;
    if (!atual && !anterior) continue;
    const codigo = t.tipo === "poupanca" ? "01" : t.isento ? "03" : "02";
    lista.push({ nome: t.nome, emissor: t.emissor, tipo: t.tipo, grupo: "04", codigo, situacaoAnterior: anterior, situacaoAtual: atual,
      discriminacao: `${t.nome}${t.emissor ? " emitido por " + t.emissor : ""}, aplicado em ${t.data.split("-").reverse().join("/")}` +
        (t.vencimento ? `, vencimento ${t.vencimento.split("-").reverse().join("/")}` : "") + "." });
  }
  return lista;
}
