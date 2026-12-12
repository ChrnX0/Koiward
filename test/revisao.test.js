// Um teste para cada falha achada na revisão independente do código (12/12/2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Mercado } from "../src/motor/mercado.js";
import { validarFicha, executarFicha, mesmoDominio, ferramentaDeLeitura, fichaDaPessoa } from "../src/motor/adaptadores.js";
import { criarServidorMcp, PedidosPendentes } from "../src/mcp/servidor.js";
import { criarFerramentas } from "../src/conversa/ferramentas.js";

const T = Date.UTC(2026, 11, 14, 15, 0);
const fonte = (id, extra = {}) => ({ id, tipos: ["cotacao"], atrasoDeclaradoMs: 0, licenca: { escopo: "app", redistribuir: true }, ...extra });

test("1. alerta não dispara com o preço de uma fonte que a outra, na mesma busca, desmente", async () => {
  // "a" (a mentirosa) vem primeiro na fila; sem histórico nenhum.
  const m = new Mercado(criarSqlDeTeste(), { fontes: [fonte("a"), fonte("b")], aleatorio: () => 1 });
  m.alertas.salvar({ id: "x", uid: "u", ativo: "PETR4", lado: "acima", limite: 40 });
  const precos = { a: 45, b: 37 };
  const { resultado } = await m.buscar("PETR4", { executar: async (f) => ({ preco: precos[f.id], moeda: "BRL", tsBolsa: T }), relogio: () => T });
  assert.equal(resultado.estado, "em_duvida");
  assert.deepEqual(resultado.disparados, []);
});

test("2. fonte nova entra em quarentena, não dispara alerta sozinha e a quarentena sobrevive ao objeto sair da memória", () => {
  const sql = criarSqlDeTeste();
  const m = new Mercado(sql, { fontes: [fonte("nova", { quarentena: true })] });
  m.alertas.salvar({ id: "x", uid: "u", ativo: "PETR4", lado: "acima", limite: 40 });
  const r = m.receber({ ativo: "PETR4", fonte: "nova", preco: 45, moeda: "BRL", tsBolsa: T, tsChegada: T, licenca: { escopo: "app", redistribuir: true } });
  assert.equal(r.estado, "fonte_unica");
  assert.equal(r.quarentena, true);
  assert.deepEqual(r.disparados, []);
  const acordou = new Mercado(sql, { fontes: [fonte("nova")] });
  assert.equal(acordou.quarentena.emQuarentena("nova"), true);
});

test("2b. escala da ficha só aceita potência de 10", () => {
  const base = { id: "x-y", tipo: "http", docs: "https://exemplo.com/docs", http: { url: "https://api.exemplo.com/{ativo}" },
    resposta: { preco: "p", hora: "h", formatoHora: "iso", moedaFixa: "BRL" }, tipos: ["cotacao"], atrasoDeclaradoMs: 0, licenca: { redistribuir: false } };
  assert.match(validarFicha({ ...base, resposta: { ...base.resposta, escala: 1.05 } }).join(), /potência de 10/);
  assert.deepEqual(validarFicha({ ...base, resposta: { ...base.resposta, escala: 0.01 } }), []);
});

test("3. a chave não vai para outro dono numa hospedagem compartilhada", () => {
  assert.equal(mesmoDominio("minha-api.github.io", "atacante.github.io"), false);
  assert.equal(mesmoDominio("docs.minha.gitbook.io", "outra.gitbook.io"), false);
  assert.equal(mesmoDominio("docs.exemplo.com.br", "api.exemplo.com.br"), true);
  assert.equal(mesmoDominio("brapi.dev", "brapi.dev"), true);
  assert.equal(mesmoDominio("www.brapi.dev", "brapi.dev"), true);
  assert.equal(mesmoDominio("exemplo.co.uk", "outro.co.uk"), false);
});

test("4. redirecionamento é recusado (a chave não segue para outro endereço)", async () => {
  const ficha = { id: "x-y", tipo: "http", docs: "https://exemplo.com/docs", http: { url: "https://api.exemplo.com/{ativo}" },
    chave: { onde: "header", nome: "x-key" }, resposta: { preco: "p", hora: "h", formatoHora: "iso", moedaFixa: "BRL" },
    tipos: ["cotacao"], atrasoDeclaradoMs: 0, licenca: { redistribuir: false } };
  let opcoes;
  const fetch = async (url, init) => { opcoes = init; return { ok: false, status: 301, type: "basic" }; };
  await assert.rejects(executarFicha(ficha, "PETR4", { chave: "k", fetch }), /redirecionamento recusado/);
  assert.equal(opcoes.redirect, "manual");
});

test("5. ficha MCP só aceita ferramenta de leitura", () => {
  for (const nome of ["close_position", "close_all_positions", "swap", "mint_nft", "get_page_and_place_order", "liquidate"]) {
    assert.equal(ferramentaDeLeitura(nome), false, nome);
  }
  for (const nome of ["get_stock_quote", "list_assets", "get_page", "search_symbols"]) assert.equal(ferramentaDeLeitura(nome), true, nome);
});

test("6. MCP: __proto__ e campos herdados não entram no pedido", async () => {
  const pedidos = new PedidosPendentes(criarSqlDeTeste());
  const atender = criarServidorMcp({ uid: "ana", pedidos, relogio: () => T,
    ferramentas: criarFerramentas({ cotacao: async () => null, posicoes: async () => [], alertas: async () => [], origem: async () => ({}), fontes: async () => [] }) });
  const args = JSON.parse('{"ativo":"PETR4","lado":"acima","limite":40,"__proto__":{"uid":"outro"}}');
  const r = await atender({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "criar_alerta", arguments: args } });
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /campo não aceito: __proto__/);
  const r2 = await atender({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "criar_alerta", arguments: { ativo: "PETR4", lado: "acima", limite: 40, constructor: 1 } } });
  assert.equal(r2.result.isError, true);
  assert.equal(pedidos.pendentes("ana", T).length, 0);
});

test("11. alerta que aceita dúvida dispara com o preço em disputa", () => {
  const m = new Mercado(criarSqlDeTeste(), { fontes: [fonte("a"), fonte("b")] });
  m.alertas.salvar({ id: "x", uid: "u", ativo: "PETR4", lado: "acima", limite: 40, aceitaDuvida: true });
  m.receber({ ativo: "PETR4", fonte: "a", preco: 37, moeda: "BRL", tsBolsa: T, tsChegada: T, licenca: { escopo: "app", redistribuir: true } });
  m.receber({ ativo: "PETR4", fonte: "b", preco: 37, moeda: "BRL", tsBolsa: T, tsChegada: T, licenca: { escopo: "app", redistribuir: true } });
  const r = m.receber({ ativo: "PETR4", fonte: "a", preco: 45, moeda: "BRL", tsBolsa: T + 1000, tsChegada: T + 1000, licenca: { escopo: "app", redistribuir: true } });
  assert.equal(r.estado, "em_duvida");
  assert.equal(r.disparados.length, 1);
});

test("12. o Mercado compartilhado recusa dado de chave pessoal mesmo vindo por fora da busca", () => {
  const m = new Mercado(criarSqlDeTeste());
  assert.throws(() => m.receber({ ativo: "PETR4", fonte: "brapi-ana", preco: 37, moeda: "BRL", tsBolsa: T, tsChegada: T,
    licenca: { escopo: "usuario", dono: "ana", redistribuir: false } }), /licença não permite/);
  // No Coordenador da Ana, o mesmo dado entra
  const daAna = new Mercado(criarSqlDeTeste(), { dono: "ana" });
  const ficha = fichaDaPessoa({ id: "brapi-ana", licenca: { redistribuir: false } }, "ana");
  assert.equal(daAna.receber({ ativo: "PETR4", fonte: "brapi-ana", preco: 37, moeda: "BRL", tsBolsa: T, tsChegada: T, licenca: ficha.licenca }).estado, "fonte_unica");
  assert.throws(() => daAna.receber({ ativo: "PETR4", fonte: "brapi-beto", preco: 37, moeda: "BRL", tsBolsa: T, tsChegada: T,
    licenca: { escopo: "usuario", dono: "beto", redistribuir: false } }), /licença não permite/);
});
