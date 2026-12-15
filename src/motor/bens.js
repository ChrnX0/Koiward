// Patrimônio fora da bolsa: conta, imóvel, carro, previdência, FGTS, participação numa empresa e dívidas.
// A pessoa informa o valor e a data do valor; o app não busca preço de nada disso e não sugere nada.

export const TIPOS_BEM = {
  conta: "Conta e poupança",
  imovel: "Imóvel",
  veiculo: "Veículo",
  previdencia: "Previdência",
  fgts: "FGTS",
  negocio: "Participação em empresa",
  outro: "Outro bem",
  divida: "Dívida",
};

const dataReal = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

/**
 * Confere o que chegou e devolve o bem pronto para gravar, ou lança um Error com a mensagem para a pessoa.
 * @param {object} corpo  { nome, tipo, valor, data }
 * @param {string} hoje   AAAA-MM-DD no fuso de Brasília
 */
export function validarBem(corpo = {}, hoje) {
  const tipo = String(corpo.tipo ?? "");
  if (!Object.hasOwn(TIPOS_BEM, tipo)) throw new Error("tipo de bem desconhecido");
  const nome = String(corpo.nome ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || TIPOS_BEM[tipo];
  const valor = Math.round(Number(corpo.valor) * 100) / 100; // centavos; 0,004 vira 0 e é recusado
  if (!Number.isFinite(valor) || !(valor > 0)) throw new Error("valor inválido: use um número maior que zero");
  if (valor > 1e11) throw new Error("valor grande demais: o limite é R$ 100 bilhões");
  const data = String(corpo.data ?? hoje);
  if (!dataReal(data) || data > hoje || data < "1990-01-01") throw new Error("data do valor inválida (até hoje)");
  return { nome, tipo, valor, data };
}

/**
 * Totais: bens somam, dívidas subtraem. `velhos` conta os valores com mais de 12 meses, para lembrar de atualizar.
 */
export function resumoBens(lista = [], hoje) {
  const umAno = new Date(Date.parse(hoje) - 365 * 86400000).toISOString().slice(0, 10);
  let bens = 0, dividas = 0, velhos = 0;
  const porTipo = {};
  for (const b of lista) {
    if (b.tipo === "divida") dividas += b.valor; else bens += b.valor;
    porTipo[b.tipo] = (porTipo[b.tipo] || 0) + b.valor;
    if (b.data < umAno) velhos++;
  }
  const r2 = (v) => Math.round(v * 100) / 100;
  return { bens: r2(bens), dividas: r2(dividas), liquido: r2(bens - dividas), velhos, porTipo };
}
