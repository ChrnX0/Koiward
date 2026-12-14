// Rentabilidade da carteira e comparação com CDI, IPCA e dólar.
//
// A ideia central: o Koiward não tem o preço passado de cada ação (a B3 não
// deixa repassar), mas tem as datas e os valores de cada compra e venda. Com
// isso dá para responder, desde o primeiro lançamento, "se cada real que você
// pôs na carteira tivesse ido para o CDI (ou corrigido pelo IPCA, ou virado
// dólar) no mesmo dia, quanto valeria hoje?". O valor da própria carteira vem
// das fotos diárias que o app guarda (uma por dia em que é aberto).
//
// Datas sempre "AAAA-MM-DD"; valores em reais.

const DIA = 86_400_000;
const somarDias = (data, n) => new Date(Date.parse(data) + n * DIA).toISOString().slice(0, 10);
const diasNoMes = (data) => new Date(Date.UTC(+data.slice(0, 4), +data.slice(5, 7), 0)).getUTCDate();

/**
 * Dinheiro que entrou (+) ou saiu (−) da carteira em cada dia, em reais.
 * Compra = quantidade × preço + taxas; venda = −(quantidade × preço − taxas).
 * Operação em dólar vira real pela PTAX do dia (ptax(data) → número ou null).
 */
export function fluxosDosLancamentos(lancamentos, ptax) {
  const fluxos = new Map();
  const avisos = [];
  for (const l of lancamentos) {
    const bruto = l.quantidade * l.preco;
    let valor = l.tipo === "venda" ? -(bruto - (l.taxas ?? 0)) : bruto + (l.taxas ?? 0);
    if (l.moeda !== "BRL") {
      const d = ptax(l.data);
      if (!(d > 0)) { avisos.push(`${l.ativo} em ${l.data}: sem dólar do dia, ficou de fora da comparação`); continue; }
      valor *= d;
    }
    if (!Number.isFinite(valor)) continue;
    fluxos.set(l.data, (fluxos.get(l.data) ?? 0) + valor);
  }
  return { fluxos, avisos };
}

/** Dólar do dia; em fim de semana e feriado, o do dia útil anterior (até 7 dias). */
export function ptaxDe(valores) {
  return (data) => {
    for (let i = 0; i < 8; i++) { const v = valores[somarDias(data, -i)]; if (v > 0) return v; }
    return null;
  };
}

/**
 * Para cada dia, do primeiro fluxo até hoje: quanto foi investido (soma dos
 * fluxos) e quanto o mesmo dinheiro valeria no CDI, corrigido pelo IPCA e em dólar.
 *
 * - CDI: o dinheiro do dia rende a taxa do dia (série diária, só dias úteis).
 * - IPCA: a variação do mês é espalhada igualmente pelos dias do mês. Mês sem
 *   IPCA publicado ainda (o do mês corrente sai no mês seguinte) não corrige nada.
 * - Dólar: cada real vira dólar pela PTAX do dia e é contado de volta pela PTAX de cada dia.
 * Uma venda tira dinheiro das três comparações no mesmo dia, como saiu da carteira.
 */
export function comparar(fluxos, indices, hoje, { maxPontos = 400 } = {}) {
  const datas = [...fluxos.keys()].sort();
  if (!datas.length || datas[0] > hoje) return { pontos: [], ultimoIpca: null, ultimoCdi: null };
  const cdi = indices.cdi ?? {}, ipca = indices.ipca ?? {};
  const ptax = ptaxDe(indices.dolar ?? {});
  let investido = 0, vCdi = 0, vIpca = 0, dolares = 0;
  const todos = [];
  for (let d = datas[0]; d <= hoje; d = somarDias(d, 1)) {
    const f = fluxos.get(d) ?? 0;
    investido += f;
    vCdi += f;
    vIpca += f;
    const dol = ptax(d);
    if (f && dol) dolares += f / dol;
    const taxa = cdi[d];
    if (typeof taxa === "number") vCdi *= 1 + taxa / 100;
    const mes = ipca[d.slice(0, 8) + "01"];
    if (typeof mes === "number") vIpca *= (1 + mes / 100) ** (1 / diasNoMes(d));
    todos.push({ data: d, investido: arred(investido), cdi: arred(vCdi), ipca: arred(vIpca), dolar: dol ? arred(dolares * dol) : null });
  }
  // Gráfico de celular: no máximo ~400 pontos, sempre com o primeiro e o último dia.
  const passo = Math.max(1, Math.ceil(todos.length / maxPontos));
  const pontos = todos.filter((_, i) => i % passo === 0 || i === todos.length - 1);
  // Último dado publicado: o que o cofre informa ou, sem isso, o último que veio.
  const ultIpca = indices.ultimos?.ipca ?? Object.keys(ipca).sort().at(-1);
  const ultCdi = indices.ultimos?.cdi ?? Object.keys(cdi).sort().at(-1);
  return { pontos, ultimoIpca: ultIpca?.slice(0, 7) ?? null, ultimoCdi: ultCdi ?? null };
}

/**
 * Rentabilidade por tempo (TWR): só o desempenho dos ativos, sem contar como
 * lucro o dinheiro que entrou. Entre duas fotos da carteira (a e b), o que
 * entrou ou saiu no meio conta como se tivesse entrado logo depois de a:
 * r = valor(b) / (valor(a) + fluxos) − 1. Devolve o índice acumulado (começa em 1).
 */
export function twr(fotos, fluxos) {
  const ord = [...fotos].filter((f) => f.valor >= 0).sort((a, b) => (a.data < b.data ? -1 : 1));
  if (!ord.length) return [];
  const saida = [{ data: ord[0].data, indice: 1 }];
  let indice = 1;
  for (let i = 1; i < ord.length; i++) {
    const a = ord[i - 1], b = ord[i];
    let f = 0;
    for (const [d, v] of fluxos) if (d > a.data && d <= b.data) f += v;
    const base = a.valor + f;
    if (base > 0) indice *= b.valor / base;
    saida.push({ data: b.data, indice: Math.round(indice * 1e8) / 1e8 });
  }
  return saida;
}

const arred = (v) => Math.round(v * 100) / 100;

/**
 * Rentabilidade da carteira por período, a partir das fotos diárias:
 * hoje (contra a última foto de antes de hoje), no mês, no ano e desde o início.
 * Para cada período: retorno pelo tempo (TWR, em %) e ganho em reais
 * (valor final − valor inicial − o que entrou + o que saiu).
 * Sem foto antes do início do período, conta a partir da primeira foto
 * (marcado "parcial"); sem duas fotos, o período fica null.
 */
export function periodos(fotos, fluxos, hoje) {
  const ord = [...fotos].filter((f) => f.valor >= 0).sort((a, b) => (a.data < b.data ? -1 : 1));
  if (ord.length < 2) return { hoje: null, mes: null, ano: null, inicio: null };
  const indice = new Map(twr(ord, fluxos).map((x) => [x.data, x.indice]));
  const ultima = ord.at(-1);
  const calc = (inicioPeriodo) => {
    let base = null;
    for (const f of ord) if (f.data < inicioPeriodo) base = f;
    const parcial = !base;
    base ??= ord[0];
    if (base.data >= ultima.data) return null;
    let entrou = 0;
    for (const [d, v] of fluxos) if (d > base.data && d <= ultima.data) entrou += v;
    return {
      retorno: Math.round((indice.get(ultima.data) / indice.get(base.data) - 1) * 1e4) / 1e2, // em %, 2 casas
      ganho: Math.round((ultima.valor - base.valor - entrou) * 100) / 100,
      desde: base.data,
      ate: ultima.data,
      parcial,
    };
  };
  const inicio = calc("0000-00-00");
  return {
    hoje: ultima.data === hoje ? calc(hoje) : null, // sem foto de hoje, não há "hoje"
    mes: calc(hoje.slice(0, 8) + "01"),
    ano: calc(hoje.slice(0, 5) + "01-01"),
    inicio: inicio && { ...inicio, parcial: false },
  };
}

/**
 * Taxa interna de retorno anual (TIR, "money-weighted"): a taxa que zera o valor
 * presente do que entrou, do que saiu e do valor final. Comparada com o TWR, mostra
 * o efeito das datas das decisões (pôr mais perto do topo, tirar perto do fundo).
 * fluxos: Map data -> reais (+ entrou na carteira); final: { data, valor }.
 */
export function tir(fluxos, final) {
  const itens = [...fluxos].filter(([d]) => d <= final.data).map(([d, v]) => [d, -v]); // do ponto de vista do bolso
  itens.push([final.data, final.valor]);
  if (itens.length < 2 || !itens.some(([, v]) => v < 0) || !itens.some(([, v]) => v > 0)) return null;
  const t0 = Date.parse(itens[0][0]);
  const anos = itens.map(([d, v]) => [(Date.parse(d) - t0) / (365 * DIA), v]);
  const vp = (r) => anos.reduce((s, [t, v]) => s + v / (1 + r) ** t, 0);
  // Bisseção entre −99% e +1000% ao ano: lenta, mas sempre converge se houver troca de sinal.
  let lo = -0.99, hi = 10, flo = vp(lo), fhi = vp(hi);
  if (flo * fhi > 0) return null;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2, fm = vp(mid);
    if (Math.abs(fm) < 1e-7) return mid;
    if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
  }
  return (lo + hi) / 2;
}

/** TWR anualizado entre a primeira e a última foto (null com menos de 30 dias). */
export function twrAnual(indice) {
  if (indice.length < 2) return null;
  const dias = (Date.parse(indice.at(-1).data) - Date.parse(indice[0].data)) / DIA;
  if (dias < 30) return null;
  return indice.at(-1).indice ** (365 / dias) - 1;
}

/**
 * "Eu disciplinado": o mesmo dinheiro, nas mesmas datas, dividido pelos alvos
 * por classe da própria pessoa, sem escolher ativo nem hora. Cada classe compra
 * "cotas" de um índice que a representa; venda tira de cada classe na mesma
 * proporção dos alvos. Sem rebalancear (é o mais simples de explicar).
 *
 * alvos: { classe: peso } (qualquer escala); precos: { classe: (data) => preço | null }.
 * Classe sem preço fica de fora e os pesos das outras são refeitos (a resposta diz quais).
 */
export function disciplinado(fluxos, alvos, precos, hoje, { maxPontos = 120 } = {}) {
  const datas = [...fluxos.keys()].sort();
  const usadas = Object.entries(alvos).filter(([c, p]) => p > 0 && precos[c]);
  const faltam = Object.entries(alvos).filter(([c, p]) => p > 0 && !precos[c]).map(([c]) => c);
  const soma = usadas.reduce((s, [, p]) => s + p, 0);
  if (!datas.length || !soma || datas[0] > hoje) return { pontos: [], valor: null, usadas: usadas.map(([c]) => c), faltam };
  const cotas = Object.fromEntries(usadas.map(([c]) => [c, 0]));
  const todos = [];
  let semPreco = false;
  for (let d = datas[0]; d <= hoje; d = somarDias(d, 1)) {
    const f = fluxos.get(d) ?? 0;
    let valor = 0;
    for (const [c, p] of usadas) {
      const preco = precos[c](d);
      if (!(preco > 0)) { semPreco = true; continue; }
      if (f) cotas[c] = Math.max(0, cotas[c] + (f * p / soma) / preco);
      valor += cotas[c] * preco;
    }
    todos.push({ data: d, valor: arred(valor) });
  }
  const passo = Math.max(1, Math.ceil(todos.length / maxPontos));
  const pontos = todos.filter((_, i) => i % passo === 0 || i === todos.length - 1);
  return { pontos, valor: pontos.at(-1).valor, usadas: usadas.map(([c]) => c), faltam, semPreco };
}

/**
 * Preço de um índice a partir de um fator acumulado diário (CDI): começa em 1.
 * O CDI do dia d rende de d para o dia seguinte: no dia d, vale o fator até o dia útil anterior.
 * As consultas vêm em ordem de data (cursor), para não percorrer a série a cada dia.
 */
export function indiceDoCdi(cdi) {
  const dias = Object.keys(cdi).sort();
  const fator = [];
  let f = 1;
  for (const d of dias) { f *= 1 + cdi[d] / 100; fator.push(f); }
  return emOrdem(dias, (i) => (i < 0 ? 1 : fator[i]), (d, data) => d < data);
}

/** Preço em degraus: o último valor publicado até a data (série mensal ou diária). */
export function precoEmDegraus(serie) {
  const ord = Object.entries(serie).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return emOrdem(ord.map(([d]) => d), (i) => (i < 0 ? null : ord[i][1]), (d, data) => d <= data);
}

// Busca com cursor: avança enquanto a data da série "conta" para a data pedida; volta ao início se pedirem data anterior.
function emOrdem(datas, valorEm, conta) {
  let i = -1, ultima = "";
  return (data) => {
    if (data < ultima) i = -1;
    ultima = data;
    while (i + 1 < datas.length && conta(datas[i + 1], data)) i++;
    return valorEm(i);
  };
}
