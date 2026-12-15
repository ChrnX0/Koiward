// Importar o extrato de Negociação da B3: leitura do .xlsx no aparelho (app/xlsx.js)
// e gravação em lote no motor (POST /api/lancamentos/lote).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateRawSync, crc32 } from "node:zlib";
import vm from "node:vm";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

const raiz = new URL("../", import.meta.url);
function carregar() {
  const caixa = { TextDecoder, Blob, Response, DecompressionStream, Uint8Array, DataView };
  vm.runInNewContext(readFileSync(new URL("app/xlsx.js", raiz), "utf8"), caixa);
  return caixa.KoiwardXlsx;
}

// Zip mínimo (o que um .xlsx é), com arquivos comprimidos em deflate como o Excel faz.
function zip(arquivos) {
  const partes = [], indice = [];
  let pos = 0;
  for (const [nome, texto] of Object.entries(arquivos)) {
    const dados = Buffer.from(texto, "utf8"), comp = deflateRawSync(dados), n = Buffer.from(nome);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(dados), 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(dados.length, 22); local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc32(dados), 16); central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(dados.length, 24);
    central.writeUInt16LE(n.length, 28); central.writeUInt32LE(pos, 42);
    partes.push(local, n, comp); indice.push(central, n);
    pos += 30 + n.length + comp.length;
  }
  const dir = Buffer.concat(indice), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(Object.keys(arquivos).length, 8); fim.writeUInt16LE(Object.keys(arquivos).length, 10);
  fim.writeUInt32LE(dir.length, 12); fim.writeUInt32LE(pos, 16);
  const b = Buffer.concat([...partes, dir, fim]);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}

// Planilha no formato que os importadores de código aberto descrevem (aba "Negociação").
function extrato(linhas, { numerosComoTexto = false } = {}) {
  const textos = [];
  const s = (t) => { let i = textos.indexOf(t); if (i < 0) { textos.push(t); i = textos.length - 1; } return i; };
  // A data (coluna A) fica número mesmo quando os outros números vêm como texto.
  const cel = (ref, v) => typeof v === "number" && (!numerosComoTexto || ref.startsWith("A")) ? `<c r="${ref}"><v>${v}</v></c>`
    : `<c r="${ref}" t="s"><v>${s(typeof v === "number" ? v.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : v)}</v></c>`;
  const cab = ["Data do Negócio", "Tipo de Movimentação", "Mercado", "Prazo/Vencimento", "Instituição", "Código de Negociação", "Quantidade", "Preço", "Valor"];
  const todas = [cab, ...linhas];
  const sheet = `<?xml version="1.0"?><worksheet><sheetData>${todas.map((l, r) =>
    `<row r="${r + 1}">${l.map((v, c) => cel(String.fromCharCode(65 + c) + (r + 1), v)).join("")}</row>`).join("")}</sheetData></worksheet>`;
  const sst = `<?xml version="1.0"?><sst>${textos.map((t) => `<si><t>${t.replace(/&/g, "&amp;")}</t></si>`).join("")}</sst>`;
  return zip({
    "[Content_Types].xml": "<Types/>",
    "xl/workbook.xml": `<workbook><sheets><sheet name="Negociação" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": sheet,
    "xl/sharedStrings.xml": sst,
  });
}

const LINHAS = [
  ["12/12/2026", "Venda", "Mercado à Vista", "-", "XP INVESTIMENTOS CCTVM S/A", "PETR4", 100, 40.5, 4050],
  ["11/12/2026", "Compra", "Mercado Fracionário", "-", "XP INVESTIMENTOS CCTVM S/A", "ITSA4F", 37, 10.12, 374.44],
  ["10/12/2026", "Compra", "Mercado à Vista", "-", "XP INVESTIMENTOS CCTVM S/A", "PETR4", 300, 38, 11400],
  ["10/12/2026", "Compra", "Opção de Compra sobre Ações", "19/12/2026", "XP INVESTIMENTOS CCTVM S/A", "PETRL400", 1000, 0.5, 500],
];

test("lê o extrato de Negociação: à vista e fracionário (sem o F); opções ficam de fora", async () => {
  const x = carregar();
  const { lancamentos, ignoradas } = JSON.parse(JSON.stringify(x.lerNegociacao(await x.lerXlsx(extrato(LINHAS)))));
  assert.deepEqual(lancamentos.map((l) => [l.data, l.tipo, l.ativo, l.quantidade, l.preco]), [
    ["2026-12-12", "venda", "PETR4", 100, 40.5],
    ["2026-12-11", "compra", "ITSA4", 37, 10.12],
    ["2026-12-10", "compra", "PETR4", 300, 38],
  ]);
  assert.equal(ignoradas.length, 1);
  assert.equal(lancamentos[0].moeda, "BRL");
});

test("números em texto brasileiro e data como número de série do Excel também valem", async () => {
  const x = carregar();
  const linhas = [[46366, "Compra", "Mercado à Vista", "-", "BTG", "VALE3", 1000, 61.25, 61250]];
  const { lancamentos } = x.lerNegociacao(await x.lerXlsx(extrato(linhas, { numerosComoTexto: true })));
  assert.equal(lancamentos[0].data, "2026-12-10"); // 46366 dias depois de 30/12/1899
  assert.equal(lancamentos[0].quantidade, 1000);
  assert.equal(lancamentos[0].preco, 61.25);
  assert.equal(x.numero("R$ 1.234,56"), 1234.56);
});

test("arquivo que não é o extrato de Negociação é recusado com motivo", async () => {
  const x = carregar();
  await assert.rejects(x.lerXlsx(new ArrayBuffer(10)), /não é um arquivo .xlsx/);
  const outro = zip({ "xl/workbook.xml": `<workbook><sheets><sheet name="Movimentação" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Entrada/Saída</t></is></c></row></sheetData></worksheet>` });
  assert.throws(() => x.lerNegociacao({ Movimentação: [["Entrada/Saída", "Data"]] }), /Data do Negócio/);
  assert.ok((await x.lerXlsx(outro)).Movimentação);
});

// --- motor: gravação em lote ---------------------------------------------------------

function coordenador() {
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 14) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  return pedir;
}

test("lote: grava em ordem de data mesmo vindo do mais novo para o mais velho; repetidos não entram de novo", async () => {
  const pedir = coordenador();
  const x = carregar();
  const { lancamentos } = x.lerNegociacao(await x.lerXlsx(extrato(LINHAS)));
  const r = (await pedir("POST", "/api/lancamentos/lote", { lancamentos, origem: "b3" })).json;
  const { ids, carteirasNovas, ...resto } = r;
  assert.deepEqual(resto, { ok: true, importados: 3, repetidos: 0, ativos: ["ITSA4", "PETR4"] });
  assert.equal(ids.length, 3);
  const pos = (await pedir("GET", "/api/posicoes")).json.posicoes;
  assert.deepEqual(pos.map((p) => [p.ativo, p.quantidade, p.precoMedio]), [["ITSA4", 37, 10.12], ["PETR4", 200, 38]]);
  // Importar o mesmo arquivo de novo não duplica nada.
  const de_novo = (await pedir("POST", "/api/lancamentos/lote", { lancamentos, origem: "b3" })).json;
  assert.equal(de_novo.importados, 0);
  assert.equal(de_novo.repetidos, 3);
  const lista = (await pedir("GET", "/api/lancamentos")).json.lancamentos;
  assert.equal(lista.length, 3);
  assert.ok(lista.every((l) => l.origem === "b3"));
});

test("lote com venda maior que a posição é recusado inteiro, sem gravar nada", async () => {
  const pedir = coordenador();
  const r = await pedir("POST", "/api/lancamentos/lote", { lancamentos: [
    { ativo: "BBAS3", tipo: "compra", quantidade: 10, preco: 20, data: "2026-12-01" },
    { ativo: "WEGE3", tipo: "venda", quantidade: 5, preco: 40, data: "2026-12-02" }, // nunca comprou WEGE3
  ] });
  assert.equal(r.status, 409);
  assert.match(r.json.erro, /^WEGE3:/);
  assert.equal((await pedir("GET", "/api/lancamentos")).json.lancamentos.length, 0);
  assert.equal((await pedir("POST", "/api/lancamentos/lote", { lancamentos: [{ ativo: "X Y", tipo: "compra", quantidade: 1, preco: 1, data: "2026-12-01" }] })).status, 400);
});
