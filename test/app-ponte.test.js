// Partes do app que rodam no navegador: leitura dos números digitados e as cotações
// que o próprio aparelho busca quando o motor não traz (app/aparelho.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";

const raiz = new URL("../", import.meta.url);
const html = readFileSync(new URL("app/index.html", raiz), "utf8");

function carregarAparelho() {
  const caixa = { setTimeout, clearTimeout, AbortController };
  vm.runInNewContext(readFileSync(new URL("app/aparelho.js", raiz), "utf8"), caixa);
  return caixa.KoiwardAparelho;
}
const resposta = (corpo, ok = true) => async () => ({ ok, json: async () => corpo });

test("número digitado: vírgula é decimal; ponto só é milhar no formato 1.234", () => {
  const codigo = /function num\(s\)\{.*?\}(?=\n|function |const |let )/.exec(html)?.[0];
  assert.ok(codigo, "achei a função num no app");
  const num = vm.runInNewContext(`(${codigo.replace("function num", "function")})`);
  const casos = [
    ["0,01", 0.01], ["0.01", 0.01], ["0.001", 0.001], ["1.00", 1], ["1.5", 1.5], ["0.5", 0.5],
    ["10", 10], ["96.400", 96400], ["96.400,50", 96400.5], ["1.234.567", 1234567], ["268.000,00", 268000],
    [" 2,5 ", 2.5], ["0.100", 0.1],
  ];
  for (const [entrada, esperado] of casos) assert.equal(num(entrada), esperado, entrada);
});

test("o app carrega aparelho.js antes da ponte com o motor", () => {
  const a = html.indexOf('<script src="/aparelho.js">'), d = html.indexOf('<script src="/dados.js">');
  assert.ok(a > 0 && d > a);
  assert.match(readFileSync(new URL("app/sw.js", raiz), "utf8"), /"\/aparelho\.js"/);
});

test("cripto direto da CoinPaprika: pede o código dela, sem cookie, e lê o preço em dólar", async () => {
  const ap = carregarAparelho();
  const pedidos = [];
  const fetch = async (url, opcoes) => {
    pedidos.push({ url, opcoes });
    return { ok: true, json: async () => ({ id: "btc-bitcoin", quotes: { USD: { price: 46396.15 } } }) };
  };
  const r = await ap.cripto("BTC-USD", fetch);
  assert.deepEqual({ ...r }, { preco: 46396.15, moeda: "USD", atribuicao: "Powered by Coinpaprika" });
  assert.equal(pedidos[0].url, "https://api.coinpaprika.com/v1/tickers/btc-bitcoin?quotes=USD");
  assert.equal(pedidos[0].opcoes.credentials, "omit");
  assert.equal(pedidos[0].opcoes.redirect, "error");
  assert.equal(await ap.cripto("PETR4", fetch), null); // fora da lista: nem pede
  assert.equal(pedidos.length, 1);
});

test("cripto: limite estourado, resposta de outra moeda ou preço estranho viram 'sem cotação'", async () => {
  const ap = carregarAparelho();
  assert.equal(await ap.cripto("BTC", resposta({ type: "payment_required" }, false)), null);
  assert.equal(await ap.cripto("BTC", resposta({ id: "eth-ethereum", quotes: { USD: { price: 3000 } } })), null);
  assert.equal(await ap.cripto("BTC", resposta({ id: "btc-bitcoin", quotes: { USD: { price: -1 } } })), null);
  assert.equal(await ap.cripto("BTC", async () => { throw new Error("sem rede"); }), null);
});

test("dólar direto do Banco Central (série 1), com faixa de bom senso", async () => {
  const ap = carregarAparelho();
  const r = await ap.dolar(resposta([{ data: "11/12/2026", valor: "5.7407" }, { data: "14/12/2026", valor: "5.7686" }]));
  assert.equal(r.preco, 5.7686);
  assert.equal(r.atribuicao, "Fonte: Banco Central do Brasil (ODbL)");
  assert.equal(await ap.dolar(resposta([{ data: "14/12/2026", valor: "576.86" }])), null);
  assert.equal(await ap.dolar(resposta("<html>"), null), null);
  assert.equal(await ap.dolar(resposta([], false)), null);
});

test("sem cotação, a posição vale o preço de compra, nunca um preço de exemplo", () => {
  const ap = carregarAparelho();
  assert.equal(ap.precoProvisorio({ ativo: "BTC", quantidade: 0.01, precoMedio: 46000, moeda: "USD" }), 46000);
  assert.equal(ap.precoProvisorio({ ativo: "BTC", quantidade: 1 }), 0);
});

test("com os dados da pessoa, o 'ao vivo' de mentira do protótipo não mexe nos preços", () => {
  assert.match(html, /setInterval\(\(\)=>\{if\(ST\.state!=='normal'\|\|document\.hidden\|\|ST\.real\)return;/);
});

test("a ponte manda alerta de cripto em dólar e só confere alerta no app quando não há chave", () => {
  const ponte = readFileSync(new URL("app/dados.js", raiz), "utf8");
  assert.match(ponte, /ativo: ehCripto && !ativo\.endsWith\("-USD"\) \? ativo \+ "-USD" : ativo/);
  assert.match(ponte, /if \(temChaveCripto \|\| !Array\.isArray\(ST\.rAl\)\) return;/);
  assert.match(ponte, /catalogo: "coingecko-usd", chave/);
});

test("dólar: Banco Central com 304 sem corpo no endereço de 3 dias, tenta o de 1", async () => {
  const ap = carregarAparelho();
  const pedidos = [];
  const fetch = async (url) => {
    pedidos.push(url);
    if (url.includes("/ultimos/3")) return { ok: false, status: 304, json: async () => null };
    return { ok: true, json: async () => [{ data: "14/12/2026", valor: "5.7686" }] };
  };
  assert.equal((await ap.dolar(fetch)).preco, 5.7686);
  assert.deepEqual(pedidos.map((u) => u.match(/ultimos\/(\d)/)[1]), ["3", "1"]);
});

test("a ponte corrige e apaga lançamentos pelas rotas do motor, com desfazer depois de apagar", () => {
  const ponte = readFileSync(new URL("app/dados.js", raiz), "utf8");
  assert.match(ponte, /api\("PATCH", "\/api\/lancamentos\/" \+ l\.id, \{ tipo: v\.tipo, data: v\.data, quantidade: v\.quantidade, preco: v\.preco/);
  // apagar não pergunta antes: apaga e oferece desfazer, refazendo o mesmo lançamento
  // desfazer volta pelo lote (o motor refaz a posição em ordem de data) e guarda a origem de antes
  assert.match(ponte, /api\("DELETE", "\/api\/lancamentos\/" \+ l\.id\)[\s\S]{0,400}toast\("Apagado: "[\s\S]{0,120}api\("POST", "\/api\/lancamentos\/lote", \{ lancamentos: \[[^\]]*\], origem: l\.origem \|\| "app", carteira: l\.carteira/);
});

test("a Carteira mostra a estimativa de IR do motor e deixa a pessoa dizer a classe de ativo final 11", () => {
  const ponte = readFileSync(new URL("app/dados.js", raiz), "utf8");
  assert.match(ponte, /api\("GET", "\/api\/ir"\)/);
  assert.match(ponte, /api\("POST", "\/api\/ir\/classe", \{ ativo, classe \}\)/);
  assert.match(ponte, /cabecalho\("Imposto de renda", "estimativa"\)/);
  assert.match(ponte, /api\("POST", "\/api\/darf\/pago", \{ mes: d\.mes, codigo: d\.codigo \}\)/);
});

test("o app carrega xlsx.js antes da ponte e importa o extrato da B3 em lote", () => {
  const a = html.indexOf('<script src="/xlsx.js">'), d = html.indexOf('<script src="/dados.js">');
  assert.ok(a > 0 && d > a);
  const ponte = readFileSync(new URL("app/dados.js", raiz), "utf8");
  assert.match(ponte, /api\("POST", "\/api\/lancamentos\/lote", \{ lancamentos, origem: "b3", carteira: carteiraDeLancar\(\), porInstituicao \}\)/);
  assert.match(ponte, /await window\.KW\.confirmar\(insts\.length > 1/);
});

test("a ponte guarda a foto do dia só com tudo cotado e mostra a carteira contra CDI, IPCA e dólar", () => {
  assert.match(html, /totais:\(\)=>totals\(\)/); // a porta entrega o total que o desenho calcula
  const ponte = readFileSync(new URL("app/dados.js", raiz), "utf8");
  assert.match(ponte, /if \(Object\.keys\(POS\)\.some\(\(t\) => !A\[t\] \|\| A\[t\]\.porCusto\)\) return;/); // sem cotação, sem foto
  assert.match(ponte, /api\("POST", "\/api\/historico", \{ valor, investido \}\)/);
  assert.match(ponte, /api\("GET", "\/api\/historico"\)/);
  assert.match(ponte, /Sua carteira contra CDI, IPCA e dólar/);
});

test("a Carteira mostra a rentabilidade por período e pede o histórico de novo depois da foto do dia", () => {
  const ponte = readFileSync(new URL("app/dados.js", raiz), "utf8");
  assert.match(ponte, /if \(h\.periodos\) caixa\.append\(quadroPeriodos\(h\.periodos\)\);/);
  assert.match(ponte, /Desde o início/);
  assert.match(ponte, /if \(velho\) \{ velho\.remove\(\); quadroHistorico\(\); \}/);
});

test("a Carteira mostra proventos, deixa lançar e apagar, e importa a Movimentação da B3", () => {
  const ponte = readFileSync(new URL("app/dados.js", raiz), "utf8");
  assert.match(ponte, /api\("GET", "\/api\/proventos"\)/);
  assert.match(ponte, /api\("POST", "\/api\/proventos\/lote", \{ proventos: lista, origem: "b3", carteira: carteiraDeLancar\(\) \}\)/);
  assert.match(ponte, /if \(window\.KoiwardXlsx\.tipoDeExtrato\(abas\) === "movimentacao"\) \{ await importarProventos\(abas\); return; \}/);
  assert.match(ponte, /api\("DELETE", "\/api\/proventos\/" \+ x\.id\)[\s\S]{0,400}api\("POST", "\/api\/proventos\/lote", \{ proventos: \[[^\]]*\], origem: x\.origem \|\| "app", carteira: x\.carteira/);
  // desfazer um provento recém-lançado apaga pelo id que o motor devolveu, nunca por busca
  assert.match(ponte, /const id = r\.res && r\.res\.ids && r\.res\.ids\[0\];[\s\S]{0,300}api\("DELETE", "\/api\/proventos\/" \+ id\)/);
});

test("a Carteira deixa escolher e criar carteiras; lançar vai para a escolhida; a foto do dia é só de todas juntas", () => {
  const ponte = readFileSync(new URL("app/dados.js", raiz), "utf8");
  assert.match(ponte, /api\("GET", "\/api\/posicoes\?carteira=" \+ encodeURIComponent\(carteiraAtual\)\)/);
  assert.match(ponte, /carteira: carteiraDeLancar\(\) \}\);/);
  assert.match(ponte, /if \(carteiraAtual !== "todas"\) return; \/\/ a foto do dia é da carteira inteira/);
  assert.match(ponte, /api\("POST", "\/api\/carteiras", \{ nome: v\.nome, instituicao: v\.instituicao \|\| undefined \}\)/);
  assert.match(ponte, /porInstituicao \}\);/);
});

test("a Carteira deixa levar os dados em planilha e CSV, montados no aparelho", () => {
  const a = html.indexOf('<script src="/exportar.js">'), d = html.indexOf('<script src="/dados.js">');
  assert.ok(a > 0 && d > a);
  const ponte = readFileSync(new URL("app/dados.js", raiz), "utf8");
  assert.match(ponte, /api\("GET", "\/api\/exportar"\)/);
  assert.match(ponte, /koiward-" \+ dia \+ "\.xlsx"/);
});

test("a Carteira mostra metas com a simulação do motor e deixa criar e apagar", () => {
  const ponte = readFileSync(new URL("app/dados.js", raiz), "utf8");
  assert.match(ponte, /api\("GET", "\/api\/metas"\)/);
  assert.match(ponte, /api\("POST", "\/api\/metas", \{ nome: v\.nome, alvo: v\.alvo, prazo: v\.prazo/);
  assert.match(ponte, /É conta, não promessa\./);
});

test("a Carteira tem busca de ativos que abre a página do ativo escolhido", () => {
  const ponte = readFileSync(new URL("app/dados.js", raiz), "utf8");
  assert.match(ponte, /api\("GET", "\/api\/busca\?q=" \+ encodeURIComponent\(q\)\)/);
  assert.match(ponte, /location\.hash = "ativo-" \+ x\.ativo\.toLowerCase\(\);/);
});

test("a Carteira mostra o espelho das decisões nos dois sentidos, sem sugerir compra", () => {
  const ponte = readFileSync(new URL("app/dados.js", raiz), "utf8");
  assert.match(ponte, /api\("GET", "\/api\/espelho"\)/);
  assert.match(ponte, /\(dif >= 0 \? " a mais" : " a menos"\)/);
  assert.match(ponte, /É o retrovisor, não um conselho/);
});

test("a Carteira compara com a pessoa seguindo os próprios alvos, com os alvos do desenho", () => {
  assert.match(html, /nf:\(v,d\)=>nf\(v,d\),CLS,/); // a porta entrega os alvos por classe do desenho
  const ponte = readFileSync(new URL("app/dados.js", raiz), "utf8");
  assert.match(ponte, /api\("GET", "\/api\/disciplina\?alvos=" \+ encodeURIComponent\(alvos\.join\(","\)\)\)/);
  assert.match(ponte, /Não é recomendação/);
});

test("nenhuma janela do navegador (prompt, confirm, alert): tudo em folhas do app", () => {
  for (const arq of ["app/dados.js", "app/social.js", "app/facil.js", "app/aporte.js", "app/exportar.js"].filter((a) => existsSync(new URL("../" + a, import.meta.url)))) {
    const src = readFileSync(new URL("../" + arq, import.meta.url), "utf8");
    assert.doesNotMatch(src, /(^|[^.\w$])(prompt|confirm|alert)\(|window\.(prompt|confirm|alert)\(/, arq);
  }
});
