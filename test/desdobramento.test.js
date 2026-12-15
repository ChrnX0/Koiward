import { test } from "node:test";
import assert from "node:assert/strict";
import { Coordenador } from "../src/worker/koiward.js";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";

function coordenador() {
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 15, 15), __fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  return async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
}

test("desdobramento: lançamentos antes da data passam à quantidade nova, custo igual; desfazer volta", async () => {
  const pedir = coordenador();
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 30, data: "2026-01-05", moeda: "BRL" });
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "venda", quantidade: 50, preco: 40, data: "2026-03-01", moeda: "BRL" });
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 10, preco: 20, data: "2026-07-01", moeda: "BRL" });
  const r = await pedir("POST", "/api/lancamentos/desdobramento", { ativo: "petr4", de: 1, para: 2, data: "2026-06-01" });
  assert.equal(r.status, 200);
  assert.equal(r.json.ajustados, 2);
  const ls = (await pedir("GET", "/api/lancamentos?ativo=PETR4")).json.lancamentos.map((l) => [l.tipo, l.quantidade, l.preco]);
  assert.deepEqual(ls, [["compra", 200, 15], ["venda", 100, 20], ["compra", 10, 20]]);
  assert.equal(r.json.quantidade, 110);
  // reimportar o extrato antigo depois do desdobramento não duplica nada
  const re = await pedir("POST", "/api/lancamentos/lote", { lancamentos: [
    { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 30, data: "2026-01-05" }, { ativo: "PETR4", tipo: "venda", quantidade: 50, preco: 40, data: "2026-03-01" }], origem: "b3" });
  assert.deepEqual([re.json.importados, re.json.repetidos], [0, 2]);
  const volta = await pedir("DELETE", "/api/lancamentos/desdobramento/" + r.json.id);
  assert.equal(volta.status, 200);
  assert.deepEqual((await pedir("GET", "/api/lancamentos?ativo=PETR4")).json.lancamentos.map((l) => [l.quantidade, l.preco]), [[100, 30], [50, 40], [10, 20]]);
});

test("desdobramento recusa o que não dá", async () => {
  const pedir = coordenador();
  await pedir("POST", "/api/lancamentos", { ativo: "ITUB4", tipo: "compra", quantidade: 10, preco: 30, data: "2026-05-05", moeda: "BRL" });
  assert.equal((await pedir("POST", "/api/lancamentos/desdobramento", { ativo: "ITUB4", de: 1, para: 1, data: "2026-06-01" })).status, 400);
  assert.equal((await pedir("POST", "/api/lancamentos/desdobramento", { ativo: "ITUB4", de: 1.5, para: 2, data: "2026-06-01" })).status, 400);
  assert.equal((await pedir("POST", "/api/lancamentos/desdobramento", { ativo: "ITUB4", de: 1, para: 2, data: "2026-01-01" })).status, 400); // nada antes
  assert.equal((await pedir("POST", "/api/lancamentos/desdobramento", { ativo: "ITUB4", de: 1, para: 2, data: "06/01/2026" })).status, 400);
});

test("grupamento de 3 para 1 com compras quebradas não deixa sobra nem recusa", async () => {
  const pedir = coordenador();
  for (let i = 0; i < 3; i++) await pedir("POST", "/api/lancamentos", { ativo: "VALE3", tipo: "compra", quantidade: 1, preco: 60, data: "2026-0" + (i + 1) + "-10", moeda: "BRL" });
  await pedir("POST", "/api/lancamentos", { ativo: "VALE3", tipo: "venda", quantidade: 3, preco: 70, data: "2026-05-10", moeda: "BRL" });
  const r = await pedir("POST", "/api/lancamentos/desdobramento", { ativo: "VALE3", de: 3, para: 1, data: "2026-06-01" });
  assert.equal(r.status, 200);
  assert.equal(r.json.quantidade, 0);
});

test("zona de compra: guardar cria o alerta, trocar troca, apagar apaga", async () => {
  const pedir = coordenador();
  const z1 = await pedir("PUT", "/api/zonas/PETR4", { de: 30, ate: 32 });
  assert.equal(z1.status, 200);
  let al = (await pedir("GET", "/api/alertas")).json.alertas;
  assert.deepEqual(al.map((a) => [a.ativo, a.lado, a.limite]), [["PETR4", "abaixo", 32]]);
  await pedir("PUT", "/api/zonas/PETR4", { ate: 31 });
  al = (await pedir("GET", "/api/alertas")).json.alertas;
  assert.deepEqual(al.map((a) => a.limite), [31]);
  assert.deepEqual((await pedir("GET", "/api/zonas")).json.zonas.map((z) => [z.ativo, z.de, z.ate]), [["PETR4", null, 31]]);
  assert.equal((await pedir("PUT", "/api/zonas/PETR4", { de: 40, ate: 31 })).status, 400);
  await pedir("DELETE", "/api/zonas/PETR4");
  assert.equal((await pedir("GET", "/api/alertas")).json.alertas.length, 0);
  assert.equal((await pedir("GET", "/api/zonas")).json.zonas.length, 0);
});

test("alertas depois do desdobramento: só os escolhidos, a zona acompanha, e voltar é o mesmo com a proporção trocada", async () => {
  const pedir = coordenador();
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 30, data: "2026-01-05", moeda: "BRL" });
  const a1 = (await pedir("POST", "/api/alertas", { ativo: "PETR4", lado: "abaixo", limite: 28 })).json.id;
  const a2 = (await pedir("POST", "/api/alertas", { ativo: "PETR4", lado: "acima", limite: 40 })).json.id;
  const outro = (await pedir("POST", "/api/alertas", { ativo: "VALE3", lado: "acima", limite: 70 })).json.id;
  const z = (await pedir("PUT", "/api/zonas/PETR4", { de: 25, ate: 27 })).json.alerta;
  const r = await pedir("POST", "/api/alertas/ajustar", { ativo: "PETR4", de: 1, para: 2, ids: [a1, z] });
  assert.equal(r.status, 200);
  const lim = async () => Object.fromEntries((await pedir("GET", "/api/alertas")).json.alertas.map((x) => [x.id, x.limite]));
  let l = await lim();
  assert.deepEqual([l[a1], l[a2], l[z], l[outro]], [14, 40, 13.5, 70]);
  assert.deepEqual((await pedir("GET", "/api/zonas")).json.zonas.map((x) => [x.de, x.ate]), [[12.5, 13.5]]);
  // alerta de outro ativo é recusado, sem mexer em nada
  assert.equal((await pedir("POST", "/api/alertas/ajustar", { ativo: "PETR4", de: 1, para: 2, ids: [a2, outro] })).status, 400);
  assert.equal((await lim())[a2], 40);
  await pedir("POST", "/api/alertas/ajustar", { ativo: "PETR4", restaurar: r.json.ajustados.map((x) => ({ id: x.id, limite: x.antes })), zona: r.json.zonaAntes });
  l = await lim();
  assert.deepEqual([l[a1], l[z]], [28, 27]);
  assert.deepEqual((await pedir("GET", "/api/zonas")).json.zonas.map((x) => [x.de, x.ate]), [[25, 27]]);
});

test("ajustar alertas em 1 para 3 e desfazer volta ao valor exato", async () => {
  const pedir = coordenador();
  const a = (await pedir("POST", "/api/alertas", { ativo: "ITUB4", lado: "abaixo", limite: 10 })).json.id;
  const r = await pedir("POST", "/api/alertas/ajustar", { ativo: "ITUB4", de: 1, para: 3, ids: [a] });
  assert.equal(r.json.ajustados[0].depois, 3.33333333);
  await pedir("POST", "/api/alertas/ajustar", { ativo: "ITUB4", restaurar: r.json.ajustados.map((x) => ({ id: x.id, limite: x.antes })) });
  assert.equal((await pedir("GET", "/api/alertas")).json.alertas.find((x) => x.id === a).limite, 10);
});
