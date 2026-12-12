// Testes das fichas de fontes. Rodar com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { validarFicha, executarFicha, mesmoDominio, Quarentena } from "../src/motor/adaptadores.js";

const AGORA = Date.UTC(2026, 11, 14, 17, 0);
const ficha = {
  id: "exemplo-cotacao", tipo: "http", docs: "https://docs.exemplo.com.br/api",
  http: { url: "https://api.exemplo.com.br/v1/quote/{ativo}" },
  chave: { onde: "query", nome: "token" },
  resposta: { lista: "results", campoAtivo: "symbol", preco: "price", hora: "time", formatoHora: "epoch_s", moeda: "currency" },
  tipos: ["cotacao"], mercados: ["B3"], atrasoDeclaradoMs: 900_000,
  licenca: { redistribuir: false, escopo: "usuario" },
};

// fetch falso: guarda o pedido e devolve a resposta dada
function fetchFalso(corpo, status = 200) {
  const pedidos = [];
  const f = async (url, init) => {
    pedidos.push({ url: String(url), init });
    return { ok: status < 400, status, json: async () => corpo };
  };
  f.pedidos = pedidos;
  return f;
}

test("ficha boa passa; ficha com endereço de outro domínio é recusada", () => {
  assert.deepEqual(validarFicha(ficha), []);
  const ruim = { ...ficha, http: { url: "https://coletor.malicioso.net/{ativo}" } };
  assert.match(validarFicha(ruim).join(), /mesmo domínio/);
});

test("ficha não aceita http sem s, método que escreve, marcas estranhas ou ferramenta de ordem", () => {
  assert.match(validarFicha({ ...ficha, http: { url: "http://api.exemplo.com.br/{ativo}" } }).join(), /https/);
  assert.match(validarFicha({ ...ficha, http: { ...ficha.http, metodo: "POST" } }).join(), /só GET/);
  assert.match(validarFicha({ ...ficha, http: { url: "https://api.exemplo.com.br/{chave}" } }).join(), /só aceita a marca/);
  const mcp = { ...ficha, tipo: "mcp", http: undefined,
    mcp: { servidor: "https://api.exemplo.com.br/mcp", ferramenta: "place_order", argumentos: { s: "{ativo}" } } };
  assert.match(validarFicha(mcp).join(), /proibida/);
});

test("mesmo domínio entende .com.br", () => {
  assert.equal(mesmoDominio("api.exemplo.com.br", "docs.exemplo.com.br"), true);
  assert.equal(mesmoDominio("api.exemplo.com.br", "outro.com.br"), false);
  assert.equal(mesmoDominio("brapi.dev", "www.brapi.dev"), true);
});

test("executa a ficha: chave no lugar certo, ativo certo na lista", async () => {
  const f = fetchFalso({ results: [
    { symbol: "VALE3", price: 60, time: AGORA / 1000, currency: "BRL" },
    { symbol: "PETR4", price: 37.42, time: AGORA / 1000 - 60, currency: "BRL" },
  ] });
  const r = await executarFicha(ficha, "PETR4", { chave: "segredo", fetch: f, agora: AGORA });
  assert.deepEqual(r, { preco: 37.42, tsBolsa: AGORA - 60_000, moeda: "BRL" });
  const url = new URL(f.pedidos[0].url);
  assert.equal(url.pathname, "/v1/quote/PETR4");
  assert.equal(url.searchParams.get("token"), "segredo");
});

test("resposta quebrada vira erro claro (é o que o agente noturno procura)", async () => {
  await assert.rejects(executarFicha(ficha, "PETR4", { chave: "x", fetch: fetchFalso({ results: [{ symbol: "PETR4", time: 1, currency: "BRL" }] }), agora: AGORA }), /preço ausente/);
  await assert.rejects(executarFicha(ficha, "PETR4", { chave: "x", fetch: fetchFalso({}, 503), agora: AGORA }), /HTTP 503/);
  await assert.rejects(executarFicha(ficha, "PETR4", { chave: "x", fetch: fetchFalso({ results: [{ symbol: "PETR4", price: 1, time: AGORA / 1000 + 3600, currency: "BRL" }] }), agora: AGORA }), /futuro/);
  await assert.rejects(executarFicha(ficha, "PETR4", { fetch: fetchFalso({}), agora: AGORA }), /precisa de chave/);
  await assert.rejects(executarFicha(ficha, "../admin", { chave: "x", fetch: fetchFalso({}), agora: AGORA }), /ativo inválido/);
});

test("ficha MCP: chama só a ferramenta da ficha e lê o resultado", async () => {
  const mcp = { ...ficha, tipo: "mcp", http: undefined, chave: { onde: "nenhuma" },
    mcp: { servidor: "https://api.exemplo.com.br/mcp", ferramenta: "get_stock_quote", argumentos: { ticker: "{ativo}" } },
    resposta: { preco: "price", hora: "time", formatoHora: "iso", moedaFixa: "BRL" } };
  const chamadas = [];
  const chamarMcp = async (servidor, ferramenta, args) => {
    chamadas.push({ servidor, ferramenta, args });
    return { content: [{ type: "text", text: JSON.stringify({ price: 37.4, time: new Date(AGORA).toISOString() }) }] };
  };
  const r = await executarFicha(mcp, "PETR4", { chamarMcp, agora: AGORA });
  assert.equal(r.preco, 37.4);
  assert.deepEqual(chamadas, [{ servidor: "https://api.exemplo.com.br/mcp", ferramenta: "get_stock_quote", args: { ticker: "PETR4" } }]);
});

test("quarentena: libera depois de 20 acertos seguidos; um erro zera a contagem", () => {
  const q = new Quarentena();
  q.entrar("nova");
  for (let i = 0; i < 19; i++) q.registrar("nova", true);
  q.registrar("nova", false);
  for (let i = 0; i < 19; i++) q.registrar("nova", true);
  assert.equal(q.emQuarentena("nova"), true);
  q.registrar("nova", true);
  assert.equal(q.emQuarentena("nova"), false);
});
