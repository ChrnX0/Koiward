// Várias carteiras e contas: cada lançamento e provento é marcado com uma carteira;
// o preço médio do imposto continua somando todas (a Receita junta as corretoras).
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

function coordenador(sql = criarSqlDeTeste()) {
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 14, 22) };
  const co = new Coordenador({ storage: { sql, setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  return async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
}

test("carteiras: criar, lançar em cada uma, posições separadas e juntas, mover e apagar", async () => {
  const pedir = coordenador();
  const xp = (await pedir("POST", "/api/carteiras", { nome: "Aposentadoria", instituicao: "XP" })).json;
  assert.equal(xp.id, "aposentadoria");
  assert.equal((await pedir("POST", "/api/carteiras", { nome: "Aposentadoria" })).json.id, "aposentadoria-2"); // nome repetido ganha número
  assert.equal((await pedir("POST", "/api/carteiras", { nome: "  " })).status, 400);
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 30, data: "2026-12-01", carteira: "aposentadoria" });
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 40, data: "2026-12-02" });
  assert.equal((await pedir("POST", "/api/lancamentos", { ativo: "VALE3", tipo: "compra", quantidade: 1, preco: 60, data: "2026-12-02", carteira: "nao-existe" })).status, 400);
  const todas = (await pedir("GET", "/api/posicoes")).json.posicoes;
  assert.deepEqual(todas.map((p) => [p.ativo, p.quantidade, p.precoMedio]), [["PETR4", 200, 35]]); // imposto: tudo junto
  const apos = (await pedir("GET", "/api/posicoes?carteira=aposentadoria")).json.posicoes;
  assert.deepEqual(apos.map((p) => [p.ativo, p.quantidade, p.precoMedio]), [["PETR4", 100, 30]]);
  const lista = (await pedir("GET", "/api/carteiras")).json.carteiras;
  assert.deepEqual(lista.map((c) => [c.id, c.lancamentos]), [["principal", 1], ["aposentadoria", 1], ["aposentadoria-2", 0]]);
  // Mover um lançamento de carteira.
  const id = (await pedir("GET", "/api/lancamentos?ativo=PETR4")).json.lancamentos.find((l) => l.carteira === "aposentadoria").id;
  assert.equal((await pedir("DELETE", "/api/carteiras/aposentadoria")).status, 409); // tem lançamento
  assert.equal((await pedir("PATCH", `/api/lancamentos/${id}`, { carteira: "principal" })).status, 200);
  assert.equal((await pedir("DELETE", "/api/carteiras/aposentadoria")).status, 200);
  assert.equal((await pedir("DELETE", "/api/carteiras/principal")).status, 400);
  assert.equal((await pedir("PATCH", "/api/carteiras/aposentadoria-2", { nome: "Filhos" })).status, 200);
  assert.equal((await pedir("GET", "/api/carteiras")).json.carteiras.at(-1).nome, "Filhos");
});

test("carteira com venda e sem a compra: aviso, não erro", async () => {
  const pedir = coordenador();
  await pedir("POST", "/api/carteiras", { nome: "Day trade" });
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 30, data: "2026-12-01" });
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "venda", quantidade: 50, preco: 31, data: "2026-12-02", carteira: "day-trade" });
  const r = (await pedir("GET", "/api/posicoes?carteira=day-trade")).json;
  assert.deepEqual(r.posicoes, []);
  assert.equal(r.avisos.length, 1);
});

test("extrato da B3 separado por corretora: cada instituição vira uma carteira (ou reusa a que já existe)", async () => {
  const pedir = coordenador();
  const lancamentos = [
    { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 30, data: "2026-12-01", instituicao: "XP INVESTIMENTOS CCTVM S/A" },
    { ativo: "ITSA4", tipo: "compra", quantidade: 10, preco: 10, data: "2026-12-01", instituicao: "NU INVEST CORRETORA DE VALORES S.A." },
    { ativo: "PETR4", tipo: "compra", quantidade: 50, preco: 32, data: "2026-12-02", instituicao: "XP INVESTIMENTOS CCTVM S/A" },
  ];
  const r = (await pedir("POST", "/api/lancamentos/lote", { lancamentos, origem: "b3", porInstituicao: true })).json;
  assert.equal(r.importados, 3);
  const cs = (await pedir("GET", "/api/carteiras")).json.carteiras;
  assert.deepEqual(cs.map((c) => [c.nome, c.lancamentos]), [["Principal", 0], ["XP INVESTIMENTOS CCTVM S/A", 2], ["NU INVEST CORRETORA DE VALORES S.A.", 1]]);
  // Sem separar: tudo na carteira escolhida.
  const pedir2 = coordenador();
  await pedir2("POST", "/api/carteiras", { nome: "Bolsa" });
  await pedir2("POST", "/api/lancamentos/lote", { lancamentos, origem: "b3", carteira: "bolsa" });
  assert.equal((await pedir2("GET", "/api/carteiras")).json.carteiras.find((c) => c.id === "bolsa").lancamentos, 3);
});

test("banco antigo, sem a coluna carteira: os lançamentos que já existiam ficam na Principal", async () => {
  const sql = criarSqlDeTeste();
  sql.exec(`CREATE TABLE lancamentos (id INTEGER PRIMARY KEY, ativo TEXT NOT NULL, tipo TEXT NOT NULL, quantidade REAL NOT NULL,
    preco REAL NOT NULL, data TEXT NOT NULL, taxas REAL NOT NULL DEFAULT 0, moeda TEXT NOT NULL, origem TEXT NOT NULL)`);
  sql.exec("INSERT INTO lancamentos (ativo, tipo, quantidade, preco, data, moeda, origem) VALUES ('BTC', 'compra', 100, 46000, '2026-12-14', 'USD', 'app')");
  const pedir = coordenador(sql);
  const l = (await pedir("GET", "/api/lancamentos")).json.lancamentos;
  assert.equal(l[0].carteira, "principal");
  coordenador(sql); // abrir de novo não tenta criar a coluna outra vez
});
