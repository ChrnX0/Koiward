// A IA propõe uma ficha de fonte a partir da documentação de uma API
// (docs/arquitetura.md, seção 10). Usado no app, quando a pessoa cola uma API
// nova, e pelo agente noturno, quando uma fonte muda de formato.
//
// Travas: a IA nunca vê a chave; a ficha passa pela mesma validação de
// qualquer ficha; o endereço da documentação é o que a PESSOA deu (a IA não
// escolhe); e a licença começa sempre fechada (só a pessoa, sem redistribuir),
// porque uma IA não pode decidir o que a licença de uma fonte permite.

import { validarFicha } from "./adaptadores.js";

const INSTRUCOES = `Você recebe a documentação de uma API de cotações e devolve UMA ficha JSON, sem texto fora do JSON.
Campos: id (minúsculas e hífen), tipo ("http" ou "mcp"), http.url (https, com {ativo} onde vai o código do ativo)
ou mcp.servidor + mcp.ferramenta + mcp.argumentos, chave.onde ("nenhuma", "query", "header" ou "bearer") e chave.nome,
resposta.lista (opcional), resposta.campoAtivo (opcional), resposta.preco, resposta.hora (caminhos com pontos),
resposta.formatoHora ("iso", "epoch_s" ou "epoch_ms"), resposta.moeda ou resposta.moedaFixa,
tipos (ex.: ["cotacao"]), mercados (só B3, EUA, Cripto ou Cambio; ex.: ["B3"]), atrasoDeclaradoMs (número), cota.porDia (se a documentação disser).
Só leitura: nunca use ferramentas ou endpoints que enviam ordens, transferem ou mudam a conta.`;

/**
 * @param docsUrl    endereço da documentação, dado pela pessoa
 * @param docsTexto  texto da documentação (já baixado)
 * @param ia         async (instrucoes, texto) => resposta da IA em texto
 */
export async function proporFicha({ docsUrl, docsTexto, ia, exemploDeResposta = null }) {
  const pedido = `Documentação (${docsUrl}):\n${String(docsTexto).slice(0, 40_000)}` +
    (exemploDeResposta ? `\n\nExemplo de resposta real da API:\n${JSON.stringify(exemploDeResposta).slice(0, 5000)}` : "");
  const resposta = await ia(INSTRUCOES, pedido);
  let ficha;
  try {
    ficha = JSON.parse(String(resposta).replace(/^```(json)?|```$/gm, "").trim());
  } catch {
    return { ficha: null, erros: ["a IA não devolveu um JSON válido"] };
  }
  // O que a IA não decide:
  ficha.docs = docsUrl;
  ficha.licenca = { redistribuir: false, escopo: "usuario" }; // o dono entra com fichaDaPessoa(ficha, uid)
  ficha.quarentena = true; // fonte nova: não dispara alerta até concordar com as outras
  ficha.http && delete ficha.http.metodo;
  return { ficha, erros: validarFicha(ficha) };
}
