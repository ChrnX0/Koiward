// Testes da conversa: ferramentas, conferência de números, reconhecedor e IA (falsa).
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarFerramentas } from "../src/conversa/ferramentas.js";
import { conferir, extrairNumeros } from "../src/conversa/conferir.js";
import { reconhecer } from "../src/conversa/reconhecedor.js";
import { responder } from "../src/conversa/conversa.js";
import { provedorAnthropic, provedorCompativel } from "../src/conversa/provedores.js";

const HORA = Date.UTC(2026, 11, 14, 17, 2); // 14h02 em Brasília
const cot = (preco, estado = "confirmado") => ({
  estado, mostrar: { preco, fonte: "brapi", ref: "ref-x", tsBolsa: HORA, moeda: "BRL" },
  faixa: { tipo: "estimativa", min: preco * 0.99, max: preco * 1.01, nivel: 0.95, t: HORA },
});
const base = {
  cotacao: async (a) => ({ PETR4: cot(37.42), VALE3: cot(60, "em_duvida") })[a] ?? { estado: "velho", mostrar: null },
  posicoes: async () => [{ ativo: "PETR4", quantidade: 100, precoMedio: 30, moeda: "BRL" }, { ativo: "VALE3", quantidade: 10, precoMedio: 70, moeda: "BRL" }],
  alertas: async () => [{ id: "a1", ativo: "PETR4", lado: "acima", limite: 40, armado: true }],
  origem: async () => ({ fonte: "brapi", tsBolsa: HORA, tsChegada: HORA + 1000, atrasoDeclaradoMs: 0 }),
  fontes: async () => [{ id: "brapi", estado: "fechado", nota: 0.8 }],
};

test("a carteira vem calculada pelas ferramentas, por moeda", async () => {
  const f = criarFerramentas(base);
  const c = await f.chamar("carteira");
  assert.equal(c.totais[0].valor, 100 * 37.42 + 10 * 60);
  assert.equal(c.totais[0].resultado, 100 * 37.42 + 10 * 60 - (100 * 30 + 10 * 70));
  assert.ok(f.caderno.numeros.size > 5);
});

test("conferência: lê números em pt-BR e en e ignora códigos de ativo", () => {
  assert.deepEqual(extrairNumeros("PETR4 está em 1.234,56").map((n) => n.leituras).flat().includes(1234.56), true);
  const permitidos = [{ id: "n1", valor: 37.42 }, { id: "n2", valor: 4342 }];
  assert.equal(conferir("PETR4 está em R$ 37,42 [n1].", permitidos).ok, true);
  assert.equal(conferir("PETR4 is at 37.42 [n1].", permitidos).ok, true);
  assert.equal(conferir("Total de 4.342,00 [n2].", permitidos).ok, true);
});

test("conferência: número inventado, citação falsa e número sem citação são recusados", () => {
  const permitidos = [{ id: "n1", valor: 37.42 }];
  assert.match(conferir("PETR4 está em 38,10 [n1].", permitidos).problemas.join(), /sem origem: 38,10/);
  assert.match(conferir("PETR4 está em 37,42 [n9].", permitidos).problemas.join(), /inexistente/);
  assert.match(conferir("PETR4 está em 37,42.", permitidos).problemas.join(), /sem nenhuma citação/);
  // número que a própria pessoa escreveu na pergunta pode voltar
  assert.equal(conferir("Seu alerta de 40 [n1] continua armado; o preço está em 37,42 [n1].", permitidos, { pergunta: "e o alerta de 40?" }).ok, true);
});

test("reconhecedor entende as perguntas comuns em pt e en", () => {
  assert.deepEqual(reconhecer("quanto está PETR4?"), { intencao: "cotacao", ativo: "PETR4", idioma: "pt-BR" });
  assert.deepEqual(reconhecer("how much is AAPL?", { ativosConhecidos: ["AAPL"] }), { intencao: "cotacao", ativo: "AAPL", idioma: "en" });
  assert.equal(reconhecer("como está minha carteira?").intencao, "carteira");
  assert.equal(reconhecer("meus alertas").intencao, "alertas");
  assert.equal(reconhecer("por que VALE3 está em dúvida?").intencao, "por_que_duvida");
  assert.equal(reconhecer("PETR4?").intencao, "cotacao");
  assert.equal(reconhecer("qual a melhor ação para longo prazo?"), null);
});

test("sem IA: o reconhecedor responde com fonte e hora em cada número", async () => {
  const r = await responder("quanto está PETR4?", { ferramentas: criarFerramentas(base) });
  assert.equal(r.via, "reconhecedor");
  assert.match(r.exibir, /BRL 37,42 \(brapi, 14:02\), confirmado/);
});

test("sem IA: preço em dúvida avisa e mostra a faixa estimada", async () => {
  const r = await responder("quanto está VALE3?", { ferramentas: criarFerramentas(base) });
  assert.match(r.texto, /em dúvida/);
  assert.match(r.texto, /Faixa estimada/);
});

// fetch falso da Anthropic: 1ª resposta pede a ferramenta; 2ª escreve o texto pedido.
function anthropicFalsa(textoFinal) {
  const pedidos = [];
  let rodada = 0;
  const fetch = async (url, init) => {
    pedidos.push({ url, init, corpo: JSON.parse(init.body) });
    rodada++;
    const content = rodada === 1
      ? [{ type: "tool_use", id: "tu1", name: "cotacao", input: { ativo: "PETR4" } }]
      : [{ type: "text", text: typeof textoFinal === "function" ? textoFinal(rodada) : textoFinal }];
    return { ok: true, status: 200, json: async () => ({ content, stop_reason: rodada === 1 ? "tool_use" : "end_turn" }) };
  };
  fetch.pedidos = pedidos;
  return fetch;
}

test("IA (Anthropic, falsa): chama a ferramenta, cita o número e passa na conferência", async () => {
  const fetch = anthropicFalsa("A PETR4 vale 37,42 [n1] e está confirmada.");
  const r = await responder("Me fala da PETR4 e se vale a pena", {
    ferramentas: criarFerramentas(base),
    provedor: provedorAnthropic({ chave: "sk-teste", modelo: "modelo-de-teste", fetch }),
  });
  assert.equal(r.via, "anthropic");
  assert.match(r.exibir, /37,42 \(brapi, 14:02\)/);
  const p = fetch.pedidos[1];
  assert.equal(p.url, "https://api.anthropic.com/v1/messages");
  assert.equal(p.init.headers["x-api-key"], "sk-teste");
  assert.equal(p.corpo.messages[2].content[0].type, "tool_result");
  assert.equal(p.corpo.messages[2].content[0].tool_use_id, "tu1");
});

test("IA que inventa número: pede correção uma vez; se insistir, mostra só os dados", async () => {
  const fetch = anthropicFalsa("A PETR4 vale 39,99 [n1].");
  const r = await responder("Me fala da PETR4", {
    ferramentas: criarFerramentas(base),
    provedor: provedorAnthropic({ chave: "k", modelo: "m", fetch }),
  });
  assert.equal(r.via, "dados");
  assert.match(r.motivo, /39,99/);
  assert.doesNotMatch(r.texto, /39,99/);
  assert.equal(fetch.pedidos.length, 3); // pergunta, ferramenta, correção
});

test("IA que se corrige na segunda tentativa é aceita", async () => {
  const fetch = anthropicFalsa((n) => (n === 2 ? "Vale 39,99 [n1]." : "Vale 37,42 [n1]."));
  const r = await responder("Me fala da PETR4", { ferramentas: criarFerramentas(base), provedor: provedorAnthropic({ chave: "k", modelo: "m", fetch }) });
  assert.equal(r.via, "anthropic");
});

test("formato compatível (OpenAI e afins): só para endereços da lista", async () => {
  assert.throws(() => provedorCompativel({ provedor: "qualquer", chave: "k", modelo: "m" }), /não aceito/);
  let n = 0;
  const pedidos = [];
  const fetch = async (url, init) => {
    pedidos.push({ url, corpo: JSON.parse(init.body), auth: init.headers.authorization });
    n++;
    const message = n === 1
      ? { content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "alertas", arguments: "{}" } }] }
      : { content: "Você tem 1 [n2] alerta, de 40 [n1]." };
    return { ok: true, json: async () => ({ choices: [{ message, finish_reason: "stop" }] }) };
  };
  const r = await responder("Tenho algum aviso configurado?", {
    ferramentas: criarFerramentas(base), provedor: provedorCompativel({ provedor: "openai", chave: "k", modelo: "m", fetch }),
  });
  assert.equal(r.via, "openai");
  assert.equal(pedidos[0].url, "https://api.openai.com/v1/chat/completions");
  assert.equal(pedidos[0].auth, "Bearer k");
  assert.equal(pedidos[1].corpo.messages.at(-1).role, "tool");
});
