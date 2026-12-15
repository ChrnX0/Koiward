// Nota de corretagem em PDF (app/nota-pdf.js): do texto das páginas às operações. O PDF em si é lido
// pelo pdf.js da Mozilla (app/pdf), conferido à parte com notas de teste (test/apoio/notas).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";

const raiz = new URL("../", import.meta.url);
const cx = { console }; cx.globalThis = cx;
vm.runInNewContext(readFileSync(new URL("app/nota-pdf.js", raiz), "utf8"), cx);
const cb = {}; cb.globalThis = cb;
vm.runInNewContext(readFileSync(new URL("app/busca-ativos.js", raiz), "utf8"), cb);
const KB = cb.KoiwardBusca;
const indice = KB.indexar(JSON.parse(readFileSync(new URL("app/ativos.json", raiz), "utf8")).l);
const NP = cx.KoiwardNotaPdf;

test("itens de texto viram linhas: mesma altura, da esquerda para a direita", () => {
  const it = (s, x, y) => ({ str: s, transform: [8, 0, 0, 8, x, y] });
  const l = NP.linhasDosItens([it("38,20", 430, 700), it("1-BOVESPA", 40, 700.6), it("C", 95, 700), it("Data pregão", 420, 800), it("03/12/2026", 480, 800.3), it(" ", 10, 10)]);
  assert.deepEqual([...l], ["Data pregão 03/12/2026", "1-BOVESPA C 38,20"]);
});

const pagina1 = "NOTA DE NEGOCIAÇÃO Nr. nota 123456 Data pregão 03/12/2026\n1-BOVESPA C VISTA PETROBRAS PN N2 100 38,20 3.820,00 D\n1-BOVESPA V VISTA VALE ON NM 50 61,40 3.070,00 C";
const pagina2 = "Nr. nota 123456 Data pregão 03/12/2026 Folha 2\nTaxa de liquidação 2,52\nEmolumentos 0,51";
const pagina3 = "NOTA DE NEGOCIAÇÃO Nr. nota 123457 Data pregão 05/12/2026\n1-BOVESPA C VISTA FII CSHG LOG HGLG11 CI 10 158,30 1.583,00 D\nTaxa de liquidação 0,39";

test("um PDF com duas notas: a primeira em duas folhas (taxas na segunda), a outra de outro dia", () => {
  const r = JSON.parse(JSON.stringify(NP.lerNotasDoPdf([pagina1, pagina2, pagina3], KB.lerNota, { indice })));
  assert.equal(r.notas, 2);
  assert.equal(r.data, null); // dois dias: cada operação leva a data da sua nota
  assert.deepEqual(r.operacoes.map((o) => [o.tipo, o.ativo, o.quantidade, o.preco, o.data]),
    [["compra", "PETR4", 100, 38.2, "2026-12-03"], ["venda", "VALE3", 50, 61.4, "2026-12-03"], ["compra", "HGLG11", 10, 158.3, "2026-12-05"]]);
  // Taxas da primeira nota (3,03) divididas pelo valor de cada operação; a segunda, 0,39.
  assert.equal(Math.round((r.operacoes[0].taxas + r.operacoes[1].taxas) * 100) / 100, 3.03);
  assert.equal(r.operacoes[2].taxas, 0.39);
  assert.equal(r.taxas, 3.42);
});

test("folha sem número de outra nota no mesmo dia (Folha 1) abre nota nova; folha só com taxas junta com a anterior", () => {
  const a = "NOTA DE NEGOCIAÇÃO Data pregão 03/12/2026 Folha 1\n1-BOVESPA C VISTA PETROBRAS PN N2 100 38,20 3.820,00 D\nTaxa de liquidação 1,00";
  const b = "NOTA DE NEGOCIAÇÃO Data pregão 03/12/2026 Folha 1\n1-BOVESPA C VISTA VALE ON NM 10 60,00 600,00 D\nTaxa de liquidação 0,20";
  const so = "Resumo financeiro impresso em 04/12/2026\nEmolumentos 0,10";
  const r = JSON.parse(JSON.stringify(NP.lerNotasDoPdf([a, b, so], KB.lerNota, { indice })));
  assert.equal(r.notas, 2);
  assert.equal(r.operacoes[0].taxas, 1); // a taxa da primeira nota não vai para a segunda
  assert.equal(r.operacoes[1].taxas, 0.3); // a folha solta de taxas ficou com a nota de antes
  assert.equal(r.taxas, 1.3);
});

test("PDF sem operações à vista não vira lote", () => {
  assert.equal(NP.lerNotasDoPdf(["Extrato de custódia\nSaldo 1.000,00"], KB.lerNota, { indice }), null);
});

test("número e data da nota", () => {
  assert.equal(NP.numeroDaNota("Nr. nota 987654 Folha 1"), "987654");
  assert.equal(NP.numeroDaNota("N° nota: 55512"), "55512");
  assert.equal(NP.numeroDaNota("Número da nota 4433"), "4433");
  assert.equal(NP.numeroDaNota("Nota de negociação Folha 2"), null);
  assert.equal(NP.dataDaNota("Data pregão 03/12/2026"), "2026-12-03");
});

test("o pdf.js da Mozilla vem com o app, com a licença, e só carrega quando pedem um PDF", () => {
  for (const f of ["app/pdf/pdf.min.mjs", "app/pdf/pdf.worker.min.mjs", "app/pdf/LICENSE.txt"]) assert.ok(existsSync(new URL(f, raiz)), f);
  const html = readFileSync(new URL("app/index.html", raiz), "utf8");
  assert.ok(!html.includes("pdf.min.mjs"));
  assert.match(readFileSync(new URL("app/nota-pdf.js", raiz), "utf8"), /import\("\/pdf\/pdf\.min\.mjs"\)/);
  assert.ok(existsSync(new URL("test/apoio/notas/nota-sinacor-senha.pdf", raiz)));
});
