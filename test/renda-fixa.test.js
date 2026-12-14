// Renda fixa na curva: contas conferidas à mão.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fator, avaliar, fgc, aliquotaIR, aliquotaIOF, normalizar, isentoPadrao } from "../src/motor/renda-fixa.js";

// CDI de 0,05% ao dia em todos os dias úteis de 2026 até 14/12.
const cdi = {};
for (let t = Date.UTC(2025, 0, 1); t < Date.UTC(2026, 11, 15); t += 86400000) { const d = new Date(t); if (d.getUTCDay() % 6) cdi[d.toISOString().slice(0, 10)] = 0.05; }
const ipca = {};
for (let m = 0; m < 23; m++) ipca[new Date(Date.UTC(2025, m, 1)).toISOString().slice(0, 10)] = 0.4; // até nov/2026
const ind = { cdi, ipca };

test("tabelas de IR e IOF", () => {
  assert.equal(aliquotaIR(180), 0.225); assert.equal(aliquotaIR(181), 0.2);
  assert.equal(aliquotaIR(361), 0.175); assert.equal(aliquotaIR(721), 0.15);
  assert.equal(aliquotaIOF(1), 0.96); assert.equal(aliquotaIOF(15), 0.5); assert.equal(aliquotaIOF(29), 0.03); assert.equal(aliquotaIOF(30), 0);
});

test("fator: 110% do CDI composto dia a dia; prefixado por dias úteis/252", () => {
  const de = "2026-01-02", ate = "2026-12-14";
  const n = Object.keys(cdi).filter((d) => d >= de && d < ate).length;
  const r = fator({ indexador: "cdi", taxa: 110, data: de, ate }, ind);
  assert.equal(r.du, n);
  assert.ok(Math.abs(r.f - (1 + 0.0005 * 1.1) ** n) < 1e-12);
  const p = fator({ indexador: "pre", taxa: 12, data: de, ate }, ind);
  assert.ok(Math.abs(p.f - 1.12 ** (n / 252)) < 1e-12);
});

test("fator: IPCA+ conta meses inteiros, fração do mês e estima o mês sem divulgação", () => {
  // De 1/1 a 1/3: dois meses inteiros de 0,4%, mais o juro real.
  const r = fator({ indexador: "ipca", taxa: 6, data: "2026-01-01", ate: "2026-03-01" }, ind);
  assert.ok(Math.abs(r.f - 1.004 ** 2 * 1.06 ** (r.du / 252)) < 1e-12);
  // Dezembro/2026 não tem IPCA: usa o último (0,4%) e avisa.
  const d = fator({ indexador: "ipca", taxa: 0, data: "2026-12-01", ate: "2026-12-14" }, ind);
  assert.ok(Math.abs(d.f - 1.004 ** (13 / 31)) < 1e-12);
  assert.ok(d.avisos.some((a) => a.includes("estimado")));
});

test("avaliar: CDB com IR regressivo; LCI isenta; vencido para no vencimento", () => {
  const cdb = avaliar({ tipo: "cdb", indexador: "cdi", taxa: 100, aplicado: 10000, data: "2026-01-02", vencimento: "2028-01-03", isento: false, emissor: "Banco X" }, ind, "2026-12-14");
  assert.equal(cdb.aliquotaIR, 0.2); // 346 dias
  assert.ok(Math.abs(cdb.ir - cdb.rendimento * 0.2) < 0.01);
  assert.ok(Math.abs(cdb.liquido - (cdb.bruto - cdb.ir)) < 0.015);
  assert.equal(cdb.coberto, true);
  const lci = avaliar({ tipo: "lci", indexador: "cdi", taxa: 90, aplicado: 10000, data: "2026-01-02", vencimento: null, isento: true }, ind, "2026-12-14");
  assert.equal(lci.ir, 0);
  const v = avaliar({ tipo: "cdb", indexador: "pre", taxa: 12, aplicado: 1000, data: "2026-01-02", vencimento: "2026-06-01", isento: false }, ind, "2026-12-14");
  assert.equal(v.venceu, true);
  assert.equal(v.dias, 150);
  // Resgate com 10 dias: IOF de 66% do rendimento e IR sobre o que sobra.
  const novo = avaliar({ tipo: "cdb", indexador: "cdi", taxa: 100, aplicado: 1000, data: "2026-12-04", vencimento: null, isento: false }, ind, "2026-12-14");
  assert.ok(Math.abs(novo.iof - novo.rendimento * 0.66) < 0.01);
  assert.equal(novo.dias, 10);
});

test("fgc: soma por instituição (nome normalizado), ignora Tesouro e vencidos, mostra o que passa de 250 mil", () => {
  const ts = [
    { tipo: "cdb", emissor: "Banco Inter S.A.", bruto: 200000, coberto: true, venceu: false },
    { tipo: "lci", emissor: "inter", bruto: 100000, coberto: true, venceu: false },
    { tipo: "tesouro-selic", emissor: "Tesouro", bruto: 500000, coberto: false, venceu: false },
    { tipo: "cdb", emissor: "Banco Y", bruto: 50000, coberto: true, venceu: true },
  ];
  const r = fgc(ts);
  assert.equal(r.grupos.length, 1);
  assert.equal(r.grupos[0].total, 300000);
  assert.equal(r.grupos[0].descoberto, 50000);
  assert.equal(r.garantido, 250000);
  assert.equal(normalizar("Banco Inter S.A."), "inter");
});

import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";
import { Compartilhado } from "../src/worker/compartilhado.js";

test("motor: cadastra títulos, avalia na curva com o CDI do cofre, soma o FGC e exporta", async () => {
  const agora = Date.UTC(2026, 11, 14, 22);
  const cdiS = [], ipcaS = [];
  for (let t = Date.UTC(2026, 0, 1); t <= agora; t += 86400000) { const d = new Date(t); if (d.getUTCDay() % 6) cdiS.push([d.toISOString().slice(0, 10), 0.05]); }
  for (let m = 0; m < 11; m++) ipcaS.push([new Date(Date.UTC(2026, m, 1)).toISOString().slice(0, 10), 0.4]);
  const SERIES = { SGS366_CDI366: cdiS, PRECOS12_IPCAG12: ipcaS, GM366_ERV366: [["2026-12-11", 5.74]] };
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora,
    __fetch: async (url) => {
      const cod = /SERCODIGO='([^']+)'/.exec(String(url))?.[1];
      const value = (SERIES[cod] ?? []).map(([d, v]) => ({ VALDATA: d + "T00:00:00-03:00", VALVALOR: v }));
      return { ok: true, status: 200, text: async () => JSON.stringify({ value }) };
    } };
  const cofre = new Compartilhado({ storage: { sql: criarSqlDeTeste() } }, env);
  env.COMPARTILHADO = { idFromName: (n) => n, get: () => cofre };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  assert.deepEqual((await pedir("GET", "/api/renda-fixa")).json, { titulos: [], totais: null, fgc: null, avisos: [] });
  assert.equal((await pedir("POST", "/api/renda-fixa", { tipo: "cdb", emissor: "Banco Inter", taxa: 110, aplicado: 200000, data: "2026-01-02", vencimento: "2028-01-03" })).status, 200);
  assert.equal((await pedir("POST", "/api/renda-fixa", { tipo: "lci", emissor: "Inter", taxa: 95, aplicado: 100000, data: "2026-03-02" })).status, 200);
  assert.equal((await pedir("POST", "/api/renda-fixa", { tipo: "tesouro-ipca", taxa: 7.2, aplicado: 50000, data: "2026-02-02", vencimento: "2035-05-15" })).status, 200);
  assert.equal((await pedir("POST", "/api/renda-fixa", { tipo: "acao", taxa: 1, aplicado: 1, data: "2026-02-02" })).status, 400);
  assert.equal((await pedir("POST", "/api/renda-fixa", { tipo: "cdb", taxa: 100, aplicado: 1, data: "2027-02-02" })).status, 400); // no futuro
  assert.equal((await pedir("POST", "/api/renda-fixa", { tipo: "cdb", taxa: 100, aplicado: 1, data: "2026-02-02", vencimento: "2026-01-01" })).status, 400);
  assert.equal((await pedir("POST", "/api/renda-fixa", { tipo: "cdb", taxa: 100, aplicado: 1, data: "2026-02-31" })).status, 400); // data impossível
  const r = (await pedir("GET", "/api/renda-fixa")).json;
  assert.equal(r.titulos.length, 3);
  const [cdb, tesouro, lci] = r.titulos;
  assert.equal(cdb.isento, false); assert.equal(lci.isento, true); assert.equal(tesouro.indexador, "ipca");
  assert.ok(cdb.bruto > 200000 && cdb.ir > 0);
  assert.equal(lci.ir, 0);
  assert.equal(tesouro.coberto, false);
  assert.equal(r.fgc.grupos.length, 1); // Banco Inter e Inter são a mesma instituição
  assert.ok(r.fgc.grupos[0].descoberto > 50000);
  assert.ok(r.totais.liquido < r.totais.bruto);
  const exp = (await pedir("GET", "/api/exportar")).json;
  assert.equal(exp.rendaFixa.length, 3);
  assert.equal((await pedir("DELETE", `/api/renda-fixa/${lci.id}`)).status, 200);
  assert.equal((await pedir("GET", "/api/renda-fixa")).json.titulos.length, 2);
});

test("correções da revisão: dias úteis depois do último CDI, IPCA sem divulgação, LCD isenta, poupança sem IOF, sem emissor não agrupa", () => {
  // CDI publicado só até 04/12: o prefixado conta segunda a sexta de 05/12 a 13/12 também.
  const curto = Object.fromEntries(Object.entries(cdi).filter(([d]) => d <= "2026-12-04"));
  const a = fator({ indexador: "pre", taxa: 12, data: "2026-01-02", ate: "2026-12-14" }, { cdi });
  const b = fator({ indexador: "pre", taxa: 12, data: "2026-01-02", ate: "2026-12-14" }, { cdi: curto });
  assert.equal(a.du, b.du);
  // Sem nenhum IPCA publicado: não finge que estimou.
  const sem = fator({ indexador: "ipca", taxa: 6, data: "2026-12-01", ate: "2026-12-14" }, { cdi, ipca: {} });
  assert.ok(sem.avisos.some((x) => x.includes("sem IPCA")));
  assert.ok(!sem.avisos.some((x) => x.includes("estimado")));
  const lcd = avaliar({ tipo: "lcd", indexador: "cdi", taxa: 100, aplicado: 1000, data: "2026-01-02", isento: undefined }, ind, "2026-12-14");
  assert.equal(lcd.coberto, true);
  assert.equal(isentoPadrao("lcd"), true); assert.equal(isentoPadrao("lh"), true); assert.equal(isentoPadrao("cdb"), false);
  const pp = avaliar({ tipo: "poupanca", indexador: "poupanca", taxa: 0, aplicado: 10000, data: "2026-12-04", isento: true }, ind, "2026-12-14");
  assert.equal(pp.iof, 0);
  const g = fgc([{ emissor: "", bruto: 200000, coberto: true }, { emissor: "Banco", bruto: 100000, coberto: true }]);
  assert.equal(g.grupos.length, 2);
  assert.ok(g.grupos.every((x) => x.descoberto === 0));
});
