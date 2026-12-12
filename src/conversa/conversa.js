// Conversa: recebe a pergunta da pessoa e devolve uma resposta em que todo
// número tem fonte e hora (docs/arquitetura.md, seção 13).
//
// Ordem (a conversa também é roteada, do mais barato para o mais caro):
//   1. reconhecedor sem IA  →  2. IA da pessoa ou reserva da Cloudflare
// A IA só chama ferramentas; o conferidor recusa número inventado; se a IA
// errar duas vezes, a pessoa recebe só os dados das ferramentas.

import { reconhecer, responderSemIA } from "./reconhecedor.js";
import { conferir, trocarCitacoes } from "./conferir.js";

export const SISTEMA = [
  "Você é a conversa do Tickwell, um app que acompanha ações e cripto.",
  "Responda só com dados que as ferramentas devolverem. Nunca calcule: somas, variações e médias vêm prontas das ferramentas.",
  "Depois de cada número, escreva o id dele entre colchetes, como [n3]. Copie o número como a ferramenta devolveu (pode arredondar para 2 casas).",
  "Não escreva horários nem datas: o app mostra a fonte e a hora de cada número.",
  "Se o estado de um preço for em_duvida ou velho, diga isso.",
  "Não recomende comprar nem vender. Responda na língua da pergunta, em poucas frases.",
].join("\n");

/**
 * @param pergunta     texto da pessoa
 * @param ferramentas  criarFerramentas(...) desta conversa
 * @param provedor     um provedor de provedores.js, ou null (só o reconhecedor)
 */
export async function responder(pergunta, { ferramentas, provedor = null, ativosConhecidos = [], maxRodadas = 4, idioma } = {}) {
  const caderno = ferramentas.caderno;
  const finalizar = (texto, via, extra = {}) => ({
    texto, via, exibir: trocarCitacoes(texto, caderno, { idioma: idioma ?? "pt-BR" }), ...extra,
  });

  // 1. Reconhecedor: de graça, na hora, sem risco de número inventado.
  const r = reconhecer(pergunta, { ativosConhecidos });
  if (r) {
    const texto = await responderSemIA(r, ferramentas);
    if (texto !== null) return finalizar(texto, "reconhecedor", { intencao: r.intencao });
  }

  if (!provedor) {
    return finalizar("Ainda não entendo essa pergunta sem IA. Tente: \"quanto está PETR4?\", \"minha carteira\" ou \"meus alertas\". Para perguntas livres, cadastre sua chave de IA.", "nenhum");
  }

  // 2. IA com ferramentas.
  const estado = provedor.iniciar(SISTEMA, pergunta);
  let correcoes = 0;
  for (let rodada = 0; rodada < maxRodadas; rodada++) {
    const resp = await provedor.chamar(estado, ferramentas.definicoes);
    if (resp.recusou) return dadosSemTexto(caderno, finalizar, "a IA recusou a pergunta");
    if (resp.chamadas.length) {
      const resultados = [];
      for (const c of resp.chamadas) {
        try {
          resultados.push({ id: c.id, saida: await ferramentas.chamar(c.nome, c.args) });
        } catch (e) {
          resultados.push({ id: c.id, saida: { erro: String(e.message) }, erro: true });
        }
      }
      provedor.anexarResultados(estado, resultados);
      continue;
    }
    const conf = conferir(resp.texto, caderno.permitidos(), { pergunta, idioma: idioma ?? "pt-BR" });
    if (conf.ok) return finalizar(resp.texto, provedor.nome);
    if (correcoes++ >= 1) return dadosSemTexto(caderno, finalizar, `números sem origem: ${conf.problemas.join("; ")}`);
    provedor.pedirCorrecao(estado, resp.texto, conf.problemas);
  }
  return dadosSemTexto(caderno, finalizar, "a IA não terminou a resposta");
}

// Plano B: a pessoa vê os números que as ferramentas trouxeram, sem texto da IA.
function dadosSemTexto(caderno, finalizar, motivo) {
  const linhas = caderno.permitidos().map((n) => `${n.descricao}: ${formatar(n.valor)} [${n.id}]`);
  const texto = linhas.length ? linhas.join("\n") : "Não consegui responder com os dados do sistema.";
  return finalizar(texto, "dados", { motivo });
}

function formatar(v) {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(v);
}
