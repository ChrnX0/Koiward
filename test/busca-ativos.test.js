// Busca de ativos, frase livre e nota de corretagem (app/busca-ativos.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import "../app/busca-ativos.js";

const B = globalThis.KoiwardBusca;
// Amostra do catálogo, no formato de app/ativos.json (nomes como vêm da CVM e da SEC).
const indice = B.indexar([
  ["PETR3", "PETROLEO BRASILEIRO S.A. PETROBRAS", "ON"], ["PETR4", "PETROLEO BRASILEIRO S.A. PETROBRAS", "PN"],
  ["VALE3", "VALE S.A.", "ON"], ["ITUB4", "ITAU UNIBANCO HOLDING S.A.", "PN"], ["ITUB3", "ITAU UNIBANCO HOLDING S.A.", "ON"],
  ["ITSA4", "ITAUSA S.A.", "PN"], ["BBAS3", "BCO BRASIL S.A.", "ON"], ["MGLU3", "MAGAZINE LUIZA S.A.", "ON"],
  ["WEGE3", "WEG S.A.", "ON"], ["TAEE11", "TRANSMISSORA ALIANCA DE ENERGIA ELETRICA S.A.", "UNT"],
  ["HGLG11", "CSHG LOGISTICA FUNDO DE INVESTIMENTO IMOBILIARIO", "FII"], ["MXRF11", "MAXI RENDA FUNDO DE INVESTIMENTO IMOBILIARIO", "FII"],
  ["AAPL", "Apple Inc.", "EUA"], ["NVDA", "NVIDIA CORP", "EUA"], ["MSFT", "MICROSOFT CORP", "EUA"], ["PBR", "PETROBRAS - PETROLEO BRASILEIRO SA", "EUA"],
  ["BTC", "Bitcoin", "CRIPTO"], ["ETH", "Ethereum", "CRIPTO"], ["SOL", "Solana", "CRIPTO"],
]);
const cods = (r) => r.map((x) => x.t);

test("código exato e código parcial vêm primeiro", () => {
  assert.equal(B.buscar(indice, "petr4")[0].t, "PETR4");
  assert.deepEqual(cods(B.buscar(indice, "petr")).slice(0, 2), ["PETR4", "PETR3"]); // PETR4 é a mais negociada
  assert.equal(B.buscar(indice, "aapl")[0].t, "AAPL");
});

test("nome, acento, apelido e várias palavras", () => {
  assert.ok(cods(B.buscar(indice, "petrobras")).slice(0, 2).includes("PETR4"));
  assert.equal(B.buscar(indice, "Itaú")[0].t, "ITUB4");
  assert.equal(B.buscar(indice, "magalu")[0].t, "MGLU3");
  assert.equal(B.buscar(indice, "banco do brasil")[0].t, "BBAS3");
  assert.equal(B.buscar(indice, "maxi renda")[0].t, "MXRF11");
  assert.equal(B.buscar(indice, "bitcoin")[0].t, "BTC");
});

test("erro de digitação ainda acha", () => {
  assert.equal(B.buscar(indice, "petrobas")[0].t.slice(0, 4), "PETR");
  assert.equal(B.buscar(indice, "nvidea")[0].t, "NVDA");
  assert.equal(B.buscar(indice, "magazine luisa")[0].t, "MGLU3");
  const r = B.buscar(indice, "nvidea")[0];
  assert.equal(r.fuzzy, true);
});

test("carteira e recentes sobem; sem texto, só eles", () => {
  const carteira = new Set(["ITSA4"]);
  assert.equal(B.buscar(indice, "ita", { carteira })[0].t, "ITSA4");
  assert.deepEqual(cods(B.buscar(indice, "", { carteira, recentes: ["WEGE3", "ITSA4"] })), ["ITSA4", "WEGE3"]);
  // o que está na carteira e não no catálogo também aparece
  assert.equal(B.buscar(indice, "klbn", { carteira: new Set(["KLBN11"]) })[0].t, "KLBN11");
});

test("filtro de mercado", () => {
  assert.ok(B.buscar(indice, "petro", { mercado: "EUA" }).every((x) => x.m === "EUA"));
});

test("números no jeito brasileiro, americano, com R$ e com 'mil'", () => {
  assert.equal(B.lerNumero("38,20"), 38.2);
  assert.equal(B.lerNumero("1.234,56"), 1234.56);
  assert.equal(B.lerNumero("1,234.56"), 1234.56);
  assert.equal(B.lerNumero("R$ 3.820"), 3820);
  assert.equal(B.lerNumero("US$ 1.5"), 1.5);
  assert.equal(B.lerNumero("10 mil"), 10000);
  assert.equal(B.lerNumero("1,5 mi"), 1500000);
  assert.equal(B.lerNumero("0.001"), 0.001);
  assert.equal(B.lerNumero("1.234", { fracao: true }), 1.234);
  assert.ok(Number.isNaN(B.lerNumero("abc")));
});

const hoje = new Date(2026, 11, 15); // terça, 15/12/2026
const ajuda = { indice, hoje, posicao: (t) => ({ VALE3: 200, BBAS3: 33 })[t] || 0 };

test("frase: o básico, com data, preço e sem palavra de preço", () => {
  let r = B.lerFrase("comprei 100 PETR4 a 38,20 ontem", ajuda);
  assert.deepEqual([r.tipo, r.ativo, r.quantidade, r.preco, r.data], ["compra", "PETR4", 100, 38.2, "2026-12-14"]);
  r = B.lerFrase("vendi 50 vale3 por R$ 61,10 em 10/12", ajuda);
  assert.deepEqual([r.tipo, r.ativo, r.quantidade, r.preco, r.data], ["venda", "VALE3", 50, 61.1, "2026-12-10"]);
  r = B.lerFrase("c 100 petr4 38,2", ajuda);
  assert.deepEqual([r.ativo, r.quantidade, r.preco], ["PETR4", 100, 38.2]);
  r = B.lerFrase("100 ações de itub4 a 30 na sexta", ajuda); // sexta 11/12
  assert.deepEqual([r.ativo, r.quantidade, r.preco, r.data], ["ITUB4", 100, 30, "2026-12-11"]);
  r = B.lerFrase("comprei 10 mil petr4 a 38", ajuda);
  assert.deepEqual([r.ativo, r.quantidade], ["PETR4", 10000]);
});

test("frase: nome da empresa, metade, tudo e valor total", () => {
  let r = B.lerFrase("comprei 100 petrobras a 38", ajuda);
  assert.equal(r.ativo.slice(0, 4), "PETR");
  r = B.lerFrase("vendi metade de vale3 a 60", ajuda);
  assert.deepEqual([r.tipo, r.ativo, r.quantidade, r.parte], ["venda", "VALE3", 100, "metade"]);
  r = B.lerFrase("vendi tudo de bbas3", ajuda);
  assert.deepEqual([r.quantidade, r.faltou], [33, ["preço"]]);
  r = B.lerFrase("comprei R$ 1000 de bitcoin a 500000", ajuda);
  assert.deepEqual([r.ativo, r.total, r.preco, r.quantidade], ["BTC", 1000, 500000, 0.002]);
  r = B.lerFrase("comprei 1000 reais de petr4 a 38", ajuda);
  assert.deepEqual([r.ativo, r.quantidade], ["PETR4", 26]); // B3: quantidade inteira
});

test("frase: diz o que faltou e ignora o que não é lançamento", () => {
  const r = B.lerFrase("comprei petr4", ajuda);
  assert.deepEqual(r.faltou, ["quantidade", "preço"]);
  assert.equal(B.lerFrase("bom dia", ajuda), null);
  assert.equal(B.lerFrases("comprei 10 petr4 a 38 e vendi 5 vale3 a 60", ajuda).length, 2);
  // "e" antes de quantidade e código também separa; a parte sem verbo herda o da anterior.
  const duas = B.lerFrases("vendi 100 PETR4 e 50 VALE3 a 61,40", ajuda).map((r) => [r.tipo, r.ativo, r.quantidade, r.preco]);
  assert.deepEqual(JSON.parse(JSON.stringify(duas)), [["venda", "PETR4", 100, null], ["venda", "VALE3", 50, 61.4]]);
  assert.equal(B.lerFrases("comprei 10 petr4 a 38,20 e 2 reais de taxa", ajuda).length, 1); // "2 reais" não é operação
  // Cada linha é lida sozinha: "compro" na segunda linha não herda o "vendi" da primeira.
  assert.deepEqual(B.lerFrases("vendi 10 petr4 a 40\ncompro 5 vale3 a 60", ajuda).map((r) => r.tipo), ["venda", "compra"]);
  // A data da primeira parte vale para a segunda, que não tem data.
  const dt = B.lerFrases("comprei 10/12/2026 100 PETR4 a 38 e 50 VALE3 a 61", ajuda).map((r) => r.data);
  assert.deepEqual(dt, ["2026-12-10", "2026-12-10"]);
});

test("datas: anteontem, dia da semana, dia do mês, data sem ano no futuro vira ano passado", () => {
  assert.equal(B.lerData("anteontem", hoje).iso, "2026-12-13");
  assert.equal(B.lerData("segunda", hoje).iso, "2026-12-14");
  assert.equal(B.lerData("terça", hoje)?.iso ?? B.lerData("terca", hoje).iso, "2026-12-08"); // hoje é terça: a da semana passada
  assert.equal(B.lerData("dia 20", hoje).iso, "2026-11-20");
  assert.equal(B.lerData("20/12", hoje).iso, "2025-12-20");
  assert.equal(B.lerData("31/02", hoje), null);
});

test("nota de corretagem SINACOR: código pelo nome e classe, data e taxas rateadas", () => {
  const nota = `NOTA DE NEGOCIAÇÃO
Nr. nota Folha Data pregão
123456 1 10/12/2026
Negócios realizados
Q Negociação C/V Tipo mercado Prazo Especificação do título Obs. (*) Quantidade Preço / Ajuste Valor Operação / Ajuste D/C
1-BOVESPA C VISTA PETROBRAS PN N2 100 38,20 3.820,00 D
1-BOVESPA C FRACIONARIO ITAUUNIBANCO PN EJ N1 # 7 30,00 210,00 D
1-BOVESPA V VISTA VALE ON NM 200 61,10 12.220,00 C
1-BOVESPA C VISTA FII CSHG LOG HGLG11 CI 10 160,00 1.600,00 D
Resumo dos Negócios
Taxa de liquidação 4,46
Emolumentos 0,89
`;
  const r = B.lerNota(nota, { indice });
  assert.equal(r.data, "2026-12-10");
  assert.deepEqual(r.operacoes.map((o) => [o.tipo, o.ativo, o.quantidade, o.preco]), [
    ["compra", "PETR4", 100, 38.2], ["compra", "ITUB4", 7, 30], ["venda", "VALE3", 200, 61.1], ["compra", "HGLG11", 10, 160]]);
  assert.equal(r.taxas, 5.35);
  assert.equal(Math.round(r.operacoes.reduce((a, o) => a + o.taxas, 0) * 100) / 100, 5.35);
  assert.ok(B.pareceNota(nota));
  assert.ok(!B.pareceNota("comprei 10 petr4"));
});

test("nota: especificação que não se acha fica marcada, sem inventar código", () => {
  const r = B.lerNota("1-BOVESPA C VISTA EMPRESA QUE NAO EXISTE ON NM 10 5,00 50,00 D", { indice });
  assert.equal(r.operacoes[0].ativo, "");
  assert.deepEqual(r.naoAchei, ["EMPRESA QUE NAO EXISTE ON NM"]);
});

test("revisão: 1.000 é mil na B3; palavras comuns não viram código; V e C soltos; metade inteira; dia N", () => {
  const ind = B.indexar([["PETR4", "PETROBRAS", "PN"], ["PARA", "Para Co", "EUA"], ["SO", "Southern Co", "EUA"], ["V", "Visa Inc.", "EUA"], ["AAPL", "Apple Inc.", "EUA"], ["NVDA", "NVIDIA CORP", "EUA"], ["BTC", "Bitcoin", "CRIPTO"], ["VALE3", "VALE", "ON"]]);
  const aj = { indice: ind, hoje, posicao: (t) => ({ VALE3: 101 })[t] || 0 };
  assert.equal(B.lerFrase("comprei 1.000 petr4 a 38", aj).quantidade, 1000);
  assert.equal(B.lerFrase("comprei 0.5 btc a 60000", aj).quantidade, 0.5);
  assert.equal(B.lerFrase("comprei 10 apple para aposentadoria", aj).ativo, "AAPL");
  assert.equal(B.lerFrase("comprei so 5 nvidia", aj).ativo, "NVDA");
  const v = B.lerFrase("comprei 10 V a 300", aj);
  assert.deepEqual([v.tipo, v.ativo], ["compra", "V"]);
  assert.equal(B.lerFrase("v 10 petr4 a 40", aj).tipo, "venda");
  assert.equal(B.lerFrase("vendi metade de vale3", aj).quantidade, 50);
  assert.equal(B.lerData("dia 31", new Date(2026, 3, 15)).iso, "2026-03-31");
  assert.equal(B.lerData("dia 30", new Date(2026, 2, 1)).iso, "2026-01-30");
  assert.equal(B.lerData("dia 40", hoje), null);
});
