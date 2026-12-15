// Calendário único: junta DARF, renda fixa, proventos e a declaração; .ics que o celular abre.
import { test } from "node:test";
import assert from "node:assert/strict";
import { montarCalendario, ics } from "../src/motor/calendario.js";

const hoje = "2026-12-15";

test("calendário: junta tudo na ordem, com o DARF atrasado no topo", () => {
  const r = montarCalendario({
    hoje,
    darfs: [
      { mes: "2026-10", codigo: "6015", valor: 120, vence: "2026-11-30", vencido: true, oQue: "ações, FIIs e day trade" },
      { mes: "2026-11", codigo: "4600", valor: 300, vence: "2026-12-31", vencido: false, oQue: "cripto" },
    ],
    rendaFixa: [
      { id: 1, nome: "CDB Banco X", tipo: "cdb", vencimento: "2027-01-10", liquido: 10500.5, venceu: false },
      { id: 2, nome: "", tipo: "tesouro-ipca", vencimento: "2035-05-15", liquido: 1, venceu: false }, // fora da janela
      { id: 3, nome: "LCI velha", tipo: "lci", vencimento: "2026-01-01", liquido: 1, venceu: true },
    ],
    proventos: [{ ativo: "PETR4", tipo: "dividendo", dataCom: "2026-12-20", pagamento: "2027-01-05", quantidade: 100, liquido: 150, seMantiverAteADataCom: true }],
  });
  assert.equal(JSON.stringify(r.eventos.map((e) => [e.data, e.tipo])), JSON.stringify([
    ["2026-11-30", "darf"], ["2026-12-20", "data-com"], ["2026-12-31", "darf"], ["2027-01-05", "provento"], ["2027-01-10", "renda-fixa"],
  ]));
  assert.equal(r.eventos[0].atrasado, true);
  assert.match(r.eventos[0].titulo, /DARF 6015 de outubro de 2026/);
  assert.match(r.eventos[3].detalhe, /Se você ainda tiver 100 PETR4 na data-com/);
  assert.equal(r.ate, "2027-04-13");
  assert.match(r.notas[0], /ainda não publicou o prazo da declaração do IR 2027\. Em 2026, foi de 23\/03\/2026 a 29\/05\/2026/);
});

test("calendário: prazo publicado da declaração vira dois eventos", () => {
  const r = montarCalendario({ hoje: "2026-02-01", prazos: { 2026: { de: "2026-03-23", ate: "2026-05-29" } } });
  assert.deepEqual(r.eventos.map((e) => e.data), ["2026-03-23", "2026-05-29"]);
  assert.equal(r.notas.length, 0);
});

test("calendário: data-com que já passou mostra só o pagamento", () => {
  const r = montarCalendario({ hoje, proventos: [{ ativo: "ITSA4", tipo: "jcp", dataCom: "2026-12-01", pagamento: "2026-12-30", quantidade: 10, liquido: 5, seMantiverAteADataCom: false }] });
  assert.deepEqual(r.eventos.map((e) => e.tipo), ["provento"]);
  assert.match(r.eventos[0].titulo, /JCP de ITSA4/);
});

test("ics: dias inteiros, UID estável, texto escapado e linhas de até 75 bytes", () => {
  const texto = ics([{ data: "2026-12-31", tipo: "darf", titulo: "DARF 4600, cripto; teste", detalhe: "Imposto de cripto, pelos seus lançamentos. ".repeat(4), valor: 300, chave: "darf-2026-11-4600" }], { agora: new Date(Date.UTC(2026, 11, 15, 10)) });
  assert.match(texto, /^BEGIN:VCALENDAR\r\n/);
  assert.match(texto, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101/);
  assert.match(texto, /UID:darf-2026-11-4600@koiward\.com/);
  assert.ok(texto.includes(String.raw`SUMMARY:DARF 4600\, cripto\; teste (R$ 300\,00)`));
  for (const l of texto.split("\r\n")) assert.ok(new TextEncoder().encode(l).length <= 75, l);
  // Desdobrar as linhas devolve o texto original.
  assert.match(texto.replace(/\r\n /g, ""), /DESCRIPTION:(Imposto de cripto\\, pelos seus lançamentos\. ){4}/);
});

import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

test("motor: /api/calendario junta o DARF dos lançamentos e entrega o .ics; sem chave da brapi, explica", async () => {
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 15, 15), __fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 1000, preco: 30, data: "2026-01-05", moeda: "BRL" });
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "venda", quantidade: 1000, preco: 40, data: "2026-12-02", moeda: "BRL" });
  const r = await pedir("GET", "/api/calendario");
  assert.equal(r.status, 200);
  const darf = r.json.eventos.find((e) => e.tipo === "darf");
  assert.equal(darf.data, "2027-01-29");
  assert.ok(darf.valor > 1400);
  assert.match(r.json.ics, /UID:darf-2026-12-6015-[0-9a-f]{8}@koiward\.com/);
  assert.ok(r.json.notas.some((n) => /chave grátis da brapi/.test(n)));
});

test("revisão: dois proventos no mesmo dia não fundem, data-com aparece uma vez, título vencendo hoje aparece, controle sai do .ics", () => {
  const r = montarCalendario({ hoje, proventos: [
    { ativo: "ITUB4", tipo: "jcp", dataCom: "2026-12-20", pagamento: "2027-01-02", quantidade: 1, liquido: 0.85, valorPorUnidade: 1, seMantiverAteADataCom: true },
    { ativo: "ITUB4", tipo: "jcp", dataCom: "2026-12-20", pagamento: "2027-01-02", quantidade: 1, liquido: 0.42, valorPorUnidade: 0.5, seMantiverAteADataCom: true },
    { ativo: "ITUB4", tipo: "dividendo", dataCom: "2026-12-20", pagamento: "2027-01-02", quantidade: 1, liquido: 0.42, valorPorUnidade: 0.5, seMantiverAteADataCom: true },
  ], rendaFixa: [{ id: 9, nome: "CDB A\rB\u0007C", tipo: "cdb", vencimento: hoje, liquido: 1000, venceu: true }] });
  assert.equal(r.eventos.filter((e) => e.tipo === "data-com").length, 1);
  assert.match(r.eventos.find((e) => e.tipo === "data-com").detalhe, /^JCP e Dividendo anunciados/);
  const chaves = r.eventos.map((e) => e.chave);
  assert.equal(new Set(chaves).size, chaves.length);
  assert.equal(r.eventos.filter((e) => e.tipo === "renda-fixa").length, 1);
  const texto = ics(r.eventos, { sufixo: "abc12345" });
  assert.ok(!/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(texto.replace(/\r\n/g, "")));
  assert.match(texto, /SUMMARY:CDB A\\nBC vence/);
  assert.match(texto, /UID:rf-9-2026-12-15-abc12345@koiward\.com/);
  assert.match(texto, /BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:PT9H/);
});
