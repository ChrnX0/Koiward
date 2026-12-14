// Cliente MCP: o Koiward lendo cotação de um servidor MCP de fora (fonte da pessoa).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ClienteMcp, autenticacaoDaFicha, daSse } from "../src/motor/cliente-mcp.js";
import { executarFicha } from "../src/motor/adaptadores.js";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

const SERVIDOR = "https://mcp.exemplo.com.br/mcp";
const agora = Date.UTC(2026, 11, 14, 18, 0);

/** Servidor MCP falso. `opcoes.sse` responde em fluxo SSE; `esquecer()` simula sessão vencida. */
function servidorFalso({ sse = false, ferramentas } = {}) {
  const log = [];
  let sessaoValida = "sessao-1";
  const tools = ferramentas ?? [
    { name: "get_quote", annotations: { readOnlyHint: true } },
    { name: "get_and_reset", annotations: { readOnlyHint: false } },
    { name: "get_sem_descricao" },
  ];
  const resposta = (status, corpo, { sessao, tipo } = {}) => {
    const h = new Headers({ "content-type": tipo ?? "application/json" });
    if (sessao) h.set("mcp-session-id", sessao);
    return { ok: status >= 200 && status < 300, status, type: "basic", headers: h, text: async () => corpo };
  };
  const fetch = async (url, init) => {
    const msg = JSON.parse(init.body);
    log.push({ url: String(url), metodo: msg.method, cabecalhos: init.headers, redirect: init.redirect });
    if (msg.method === "initialize") return resposta(200, JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} } } }), { sessao: sessaoValida });
    if (init.headers["mcp-session-id"] !== sessaoValida) return resposta(404, "");
    if (msg.method === "notifications/initialized") return resposta(202, "");
    let result;
    if (msg.method === "tools/list") result = { tools };
    if (msg.method === "tools/call") result = { structuredContent: { symbol: msg.params.arguments.ticker, price: 38.15, time: new Date(agora - 60_000).toISOString(), currency: "BRL" } };
    const corpo = JSON.stringify({ jsonrpc: "2.0", id: msg.id, result });
    if (!sse) return resposta(200, corpo);
    const aviso = JSON.stringify({ jsonrpc: "2.0", method: "notifications/progress", params: { progress: 1 } });
    return resposta(200, `event: message\ndata: ${aviso}\n\nevent: message\ndata: ${corpo}\n\n`, { tipo: "text/event-stream" });
  };
  return { fetch, log, esquecer: () => { sessaoValida = "sessao-2"; } };
}

test("abre a sessão, avisa que iniciou, lista e chama; a sessão volta em todo pedido", async () => {
  const s = servidorFalso();
  const c = new ClienteMcp({ fetch: s.fetch });
  const r = await c.chamar(SERVIDOR, "get_quote", { ticker: "PETR4" });
  assert.equal(r.structuredContent.price, 38.15);
  assert.deepEqual(s.log.map((l) => l.metodo), ["initialize", "notifications/initialized", "tools/list", "tools/call"]);
  assert.equal(s.log[3].cabecalhos["mcp-session-id"], "sessao-1");
  assert.equal(s.log[3].cabecalhos["mcp-protocol-version"], "2025-06-18");
  assert.match(s.log[0].cabecalhos.accept, /application\/json.*text\/event-stream/);
  assert.ok(s.log.every((l) => l.redirect === "manual"));
  await c.chamar(SERVIDOR, "get_quote", { ticker: "VALE3" });
  assert.equal(s.log.filter((l) => l.metodo === "initialize").length, 1); // reaproveita a sessão
});

test("resposta em fluxo SSE, com notificação antes", async () => {
  const c = new ClienteMcp({ fetch: servidorFalso({ sse: true }).fetch });
  assert.equal((await c.chamar(SERVIDOR, "get_quote", { ticker: "ITSA4" })).structuredContent.symbol, "ITSA4");
  assert.equal(daSse("data: {\"jsonrpc\":\"2.0\",\"id\":9,\"result\":{}}\r\n\r\n", 9).id, 9);
  assert.equal(daSse("data: nada\n\n", 1), null);
});

test("ferramenta que não se diz só de leitura, ou que não existe, é recusada", async () => {
  const c = new ClienteMcp({ fetch: servidorFalso().fetch });
  await assert.rejects(c.chamar(SERVIDOR, "get_and_reset", {}), /só de leitura/);
  await assert.rejects(c.chamar(SERVIDOR, "get_outra", {}), /não tem a ferramenta/);
  // sem descrição nenhuma: a ficha já filtrou o nome; o cliente aceita
  assert.ok(await c.chamar(SERVIDOR, "get_sem_descricao", { ticker: "X" }));
});

test("sessão vencida: abre de novo uma vez e segue", async () => {
  const s = servidorFalso();
  const c = new ClienteMcp({ fetch: s.fetch });
  await c.chamar(SERVIDOR, "get_quote", { ticker: "A" });
  s.esquecer();
  assert.equal((await c.chamar(SERVIDOR, "get_quote", { ticker: "B" })).structuredContent.symbol, "B");
  assert.equal(s.log.filter((l) => l.metodo === "initialize").length, 2);
});

test("redirecionamento é recusado (a chave poderia ir para outro endereço)", async () => {
  const c = new ClienteMcp({ fetch: async () => ({ ok: false, status: 307, type: "basic", headers: new Headers(), text: async () => "" }) });
  await assert.rejects(c.chamar(SERVIDOR, "get_quote", {}), /redirecionamento/);
});

test("chave da pessoa vai onde a ficha manda", () => {
  const h = {}, u = new URL(SERVIDOR);
  autenticacaoDaFicha({ chave: { onde: "bearer" } }, "segredo")(u, h);
  assert.equal(h.authorization, "Bearer segredo");
  autenticacaoDaFicha({ chave: { onde: "query", nome: "token" } }, "abc")(u, h);
  assert.equal(u.searchParams.get("token"), "abc");
  assert.throws(() => autenticacaoDaFicha({ chave: { onde: "bearer" } }, null), /precisa de chave/);
});

const FICHA = {
  id: "corretora-mcp", nome: "Servidor MCP de exemplo", tipo: "mcp", docs: "https://docs.exemplo.com.br/mcp",
  mcp: { servidor: SERVIDOR, ferramenta: "get_quote", argumentos: { ticker: "{ativo}" } },
  chave: { onde: "bearer" },
  resposta: { preco: "price", hora: "time", formatoHora: "iso", moeda: "currency" },
  tipos: ["cotacao"], mercados: ["B3"], atrasoDeclaradoMs: 900_000, licenca: { redistribuir: false, escopo: "usuario" },
};

test("executarFicha com o cliente de verdade lê o preço", async () => {
  const c = new ClienteMcp({ fetch: servidorFalso().fetch, autenticar: autenticacaoDaFicha(FICHA, "k") });
  const d = await executarFicha(FICHA, "PETR4", { chamarMcp: (s, f, a) => c.chamar(s, f, a), agora });
  assert.equal(d.preco, 38.15);
  assert.equal(d.moeda, "BRL");
});

test("ponta a ponta no Coordenador: a pessoa liga o servidor MCP dela com a chave e vê a cotação", async () => {
  const s = servidorFalso();
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora, __fetch: s.fetch };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => (await co.fetch(new Request(`https://interno${caminho}`, {
    method: metodo, headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined,
  }))).json();
  const salvo = await pedir("POST", "/api/fontes", { ficha: FICHA, chave: "chave-da-ana" });
  assert.equal(salvo.quarentena, true); // fonte nova não dispara alerta até provar que acerta
  const c = await pedir("GET", "/api/cotacao/PETR4");
  assert.equal(c.mostrar.preco, 38.15);
  assert.equal(c.mostrar.fonte, "corretora-mcp");
  assert.equal(s.log.find((l) => l.metodo === "tools/call").cabecalhos.authorization, "Bearer chave-da-ana");
});
