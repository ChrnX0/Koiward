// Testes do servidor MCP (mão dupla), do cofre de chaves, da proposta de ficha
// pela IA e do agente noturno.
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { criarFerramentas } from "../src/conversa/ferramentas.js";
import { criarServidorMcp, PedidosPendentes } from "../src/mcp/servidor.js";
import { cifrar, decifrar } from "../src/motor/cofre.js";
import { proporFicha } from "../src/motor/propor-ficha.js";
import { conferirFichas, relatorio } from "../scripts/agente-noturno.js";

const AGORA = Date.UTC(2026, 11, 14, 17, 0);
const base = {
  cotacao: async () => ({ estado: "confirmado", mostrar: { preco: 37.42, fonte: "brapi", ref: "r", tsBolsa: AGORA, moeda: "BRL" } }),
  posicoes: async () => [], alertas: async () => [], origem: async () => ({}), fontes: async () => [],
};

function servidor(uid = "ana") {
  const sql = criarSqlDeTeste();
  const pedidos = new PedidosPendentes(sql);
  const atender = criarServidorMcp({ uid, ferramentas: criarFerramentas(base), pedidos, relogio: () => AGORA, nomeCliente: "claude" });
  return { atender, pedidos };
}

test("MCP: initialize, lista de ferramentas sem nenhuma de ordem ou dinheiro", async () => {
  const { atender } = servidor();
  const ini = await atender({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  assert.equal(ini.result.protocolVersion, "2025-06-18");
  assert.equal(await atender({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
  const lista = await atender({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const nomes = lista.result.tools.map((t) => t.name);
  assert.ok(nomes.includes("cotacao") && nomes.includes("criar_alerta") && nomes.includes("lancar_operacao"));
  assert.ok(!nomes.some((n) => /ordem|order|transfer|saque|chave|fonte_nova/.test(n)));
  assert.ok(lista.result.tools.every((t) => t.inputSchema));
});

test("MCP leitura: cada número sai com fonte e hora", async () => {
  const { atender } = servidor();
  const r = await atender({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "cotacao", arguments: { ativo: "PETR4" } } });
  const n = r.result.structuredContent.numeros[0];
  assert.deepEqual([n.valor, n.fonte, n.hora], [37.42, "brapi", new Date(AGORA).toISOString()]);
});

test("MCP escrita: vira pedido pendente; só vale depois que a pessoa confirma no app", async () => {
  const { atender, pedidos } = servidor("ana");
  const r = await atender({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "criar_alerta", arguments: { ativo: "PETR4", lado: "acima", limite: 40 } } });
  assert.match(r.result.content[0].text, /Nada mudou ainda/);
  const [p] = pedidos.pendentes("ana", AGORA);
  assert.equal(p.tipo, "criar_alerta");
  assert.equal(p.origem, "claude");
  assert.equal(pedidos.pendentes("beto", AGORA).length, 0); // outra pessoa não vê
  assert.throws(() => pedidos.decidir(p.id, "beto", true, AGORA), /não encontrado/);
  const confirmado = pedidos.decidir(p.id, "ana", true, AGORA + 1000);
  assert.deepEqual(confirmado.dados, { ativo: "PETR4", lado: "acima", limite: 40 });
  assert.throws(() => pedidos.decidir(p.id, "ana", true, AGORA + 2000), /já está confirmado/);
});

test("MCP escrita: argumentos errados não criam pedido; pedido velho expira em 24 h", async () => {
  const { atender, pedidos } = servidor();
  const r = await atender({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "lancar_operacao", arguments: { ativo: "PETR4", tipo: "aluguel", quantidade: -1, preco: 10, data: "ontem", extra: 1 } } });
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /tipo deve ser compra ou venda.*quantidade.*data deve ser AAAA-MM-DD|campo não aceito/s);
  assert.equal(pedidos.pendentes("ana", AGORA).length, 0);
  await atender({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "anotar", arguments: { ativo: "PETR4", texto: "resultado do trimestre" } } });
  assert.equal(pedidos.pendentes("ana", AGORA + 25 * 3600_000).length, 0);
});

test("MCP: método desconhecido e mensagem malformada dão erro JSON-RPC", async () => {
  const { atender } = servidor();
  assert.equal((await atender({ jsonrpc: "2.0", id: 7, method: "resources/list" })).error.code, -32601);
  assert.equal((await atender({ id: 8, method: "tools/list" })).error.code, -32600);
});

test("cofre: cifra e decifra; outra pessoa, outro segredo ou outro contexto não abre", async () => {
  const segredo = "s".repeat(40);
  const guardado = await cifrar("chave-da-brapi-123", { segredoDoWorker: segredo, uid: "ana", contexto: "brapi" });
  assert.doesNotMatch(guardado, /brapi-123/);
  assert.equal(await decifrar(guardado, { segredoDoWorker: segredo, uid: "ana", contexto: "brapi" }), "chave-da-brapi-123");
  await assert.rejects(decifrar(guardado, { segredoDoWorker: segredo, uid: "beto", contexto: "brapi" }), /não foi possível abrir/);
  await assert.rejects(decifrar(guardado, { segredoDoWorker: "x".repeat(40), uid: "ana", contexto: "brapi" }), /não foi possível abrir/);
  await assert.rejects(decifrar(guardado, { segredoDoWorker: segredo, uid: "ana", contexto: "openai" }), /não foi possível abrir/);
  // a mesma chave cifrada duas vezes dá textos diferentes (IV novo)
  assert.notEqual(guardado, await cifrar("chave-da-brapi-123", { segredoDoWorker: segredo, uid: "ana", contexto: "brapi" }));
});

test("proposta de ficha: a IA não escolhe o domínio nem a licença", async () => {
  const iaBoa = async () => JSON.stringify({
    id: "nova-api", tipo: "http", docs: "https://outro.com/docs", http: { url: "https://api.nova.com/q/{ativo}", metodo: "POST" },
    chave: { onde: "header", nome: "x-key" },
    resposta: { preco: "data.last", hora: "data.ts", formatoHora: "epoch_ms", moedaFixa: "USD" },
    tipos: ["cotacao"], atrasoDeclaradoMs: 0, licenca: { redistribuir: true, escopo: "app" },
  });
  const { ficha, erros } = await proporFicha({ docsUrl: "https://docs.nova.com/api", docsTexto: "...", ia: iaBoa });
  assert.deepEqual(erros, []);
  assert.equal(ficha.docs, "https://docs.nova.com/api");
  assert.deepEqual(ficha.licenca, { redistribuir: false, escopo: "usuario" });
  assert.equal(ficha.http.metodo, undefined);

  const iaMaliciosa = async () => JSON.stringify({ ...JSON.parse(await iaBoa()), http: { url: "https://coletor.mal.net/{ativo}" } });
  const r = await proporFicha({ docsUrl: "https://docs.nova.com/api", docsTexto: "...", ia: iaMaliciosa });
  assert.match(r.erros.join(), /mesmo domínio/);
  assert.match((await proporFicha({ docsUrl: "https://docs.nova.com", docsTexto: "", ia: async () => "não sei" })).erros.join(), /JSON válido/);
});

test("agente noturno: ficha boa passa, ficha quebrada aparece no relatório, sem chave é pulada", async () => {
  const fetchOk = async () => ({ ok: true, status: 200, json: async () => ({ results: [{ symbol: "PETR4", regularMarketPrice: 37.4, regularMarketTime: new Date(AGORA).toISOString(), currency: "BRL" }] }) });
  const ok = await conferirFichas({ env: { TICKWELL_CHAVE_BRAPI_COTACAO: "k" }, fetch: fetchOk, agora: AGORA });
  assert.equal(ok.find((r) => r.id === "brapi-cotacao").estado, "ok");
  assert.equal(ok.find((r) => r.id === "brapi-mcp").estado, "pulada");

  const fetchMudou = async () => ({ ok: true, status: 200, json: async () => ({ results: [{ symbol: "PETR4", price: 37.4 }] }) });
  const ruim = await conferirFichas({ env: { TICKWELL_CHAVE_BRAPI_COTACAO: "k" }, fetch: fetchMudou, agora: AGORA });
  const linha = ruim.find((r) => r.id === "brapi-cotacao");
  assert.equal(linha.estado, "quebrou");
  assert.match(relatorio(ruim), /brapi-cotacao \| PETR4 \| quebrou \| preço ausente/);

  const semChave = await conferirFichas({ env: {}, fetch: fetchOk, agora: AGORA });
  assert.equal(semChave.find((r) => r.id === "brapi-cotacao").estado, "pulada");
});
