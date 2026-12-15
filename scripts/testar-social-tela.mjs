import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
// Teste da tela da parte social em jsdom, com o motor social de verdade em memória.
// Rodar: npm i --no-save jsdom@25 && node --no-warnings scripts/testar-social-tela.mjs
const R = new URL("../", import.meta.url).pathname;
const { Social } = await import(R + "src/worker/social.js");
const { criarSqlDeTeste } = await import(R + "test/apoio/sqlite-do.js");
let t = Date.UTC(2026, 11, 14, 15);
const S = new Social({ storage: { sql: criarSqlDeTeste() } }, { __relogio: () => t });
let uid = "u-paulo";
async function chamar(u, metodo, caminho, corpo) {
  const r = await S.fetch(new Request("https://x" + caminho, { method: metodo, headers: { "x-koiward-uid": u }, body: corpo ? JSON.stringify(corpo) : undefined }));
  const j = await r.json(); if (!r.ok) throw new Error(j.erro); return j;
}
let html = readFileSync(R + "app/index.html", "utf8").replace(/<script src="[^"]*"><\/script>/g, "");
const erros = [];
const dom = new JSDOM(html, { url: "https://koiward.com/", runScripts: "dangerously", pretendToBeVisual: true,
  beforeParse(w) {
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {} });
    w.HTMLElement.prototype.animate = function () { return { onfinish: null, cancel() {}, finished: Promise.resolve() }; };
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.scrollTo = () => {}; w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }; w.requestIdleCallback = (f) => setTimeout(f, 1);
    w.SVGElement && (w.SVGElement.prototype.animate = w.HTMLElement.prototype.animate);
    w.addEventListener("error", (e) => erros.push(e.message));
    w.console.error = (...a) => erros.push(a.join(" "));
  } });
const w = dom.window, d = w.document;
const espera = (ms = 30) => new Promise((r) => setTimeout(r, ms));
// login falso: modo real ligado e a api da ponte apontando para o Social em memória
w.TW.ST.real = true;
w.KoiwardApi = { api: (m, c, b) => chamar(uid, m, c, b), logado: () => true, nome: () => "Paulo Eduardo" };
// prompt/confirm falsos
const respostas = [];
w.prompt = () => { throw new Error("prompt do navegador não deve aparecer"); }; w.confirm = () => { throw new Error("confirm do navegador não deve aparecer"); };
w.navigator.clipboard = { writeText: async () => {} };
w.eval(readFileSync(R + "app/social.js", "utf8"));
w.location.hash = "social"; await espera(80);
const main = () => d.getElementById("main").textContent;
const clicar = async (sel) => { const el = d.querySelector(sel); if (!el) throw new Error("não achei " + sel + "\n" + main().slice(0, 400)); el.dispatchEvent(new w.MouseEvent("click", { bubbles: true })); await espera(80); };
const ok = (c, m) => { if (!c) { console.log("FALHOU:", m); process.exitCode = 1; } else console.log("ok:", m); };

ok(main().includes("Crie o seu perfil"), "sem perfil mostra a criação");
ok(d.getElementById("kw-criar").disabled && main().includes("só para maiores de 18"), "criar perfil fica desligado até marcar 18 anos, e diz por quê");
ok(main().includes("Exemplo do que um amigo vê de você") || main().includes("O que os amigos veriam da sua carteira hoje"), "prévia do retrato diz se é exemplo ou a carteira de verdade");
d.getElementById("kw-18").checked = true; d.getElementById("kw-18").dispatchEvent(new w.Event("change", { bubbles: true })); await espera(20);
ok(!d.getElementById("kw-criar").disabled, "marcou 18 anos: botão liga");
await clicar('[data-kws="criar-perfil"]');
ok(main().includes("Crie um círculo") && main().includes("Recebeu um convite?"), "perfil criado: criar círculo e usar convite lado a lado");
// convite colado como link vira código e liga o Entrar
await chamar("u-dani", "POST", "/perfil", { nome: "Dani", maior18: true });
const cd = await chamar("u-dani", "POST", "/convites", {});
{ const i = d.getElementById("kw-conv"); i.value = "oi, entra aqui: https://koiward.com/?convite=" + cd.codigo; i.dispatchEvent(new w.Event("input", { bubbles: true }));
  ok(i.value === `KW-${cd.codigo.slice(0, 4)}-${cd.codigo.slice(4)}` && !d.getElementById("kw-conv-ok").disabled, "link colado vira KW-XXXX-XXXX e liga o Entrar"); }
{ const i = d.getElementById("kw-conv"); const tecla = (v) => { i.value = v; i.setSelectionRange(v.length, v.length); i.dispatchEvent(new w.Event("input", { bubbles: true })); };
  i.value = ""; for (const ch of "abcd2345") tecla(i.value + ch);
  ok(i.value === "KW-ABCD-2345" && !d.getElementById("kw-conv-ok").disabled, "digitado tecla a tecla vira KW-ABCD-2345 (era KW-KWKW-…)");
  tecla(i.value.slice(0, -1));
  ok(i.value === "KW-ABCD-234" && d.getElementById("kw-conv-ok").disabled, "apagar uma letra tira só ela");
  tecla("KW-ABCD-2340");
  ok(d.getElementById("kw-conv-ok").disabled && d.getElementById("kw-conv-por").textContent.includes("0, O, 1 nem I"), "zero no código: avisa e não deixa entrar");
  tecla("oi, entra aqui: https://koiward.com/?convite=" + cd.codigo); }
await clicar('[data-kws="usar-convite"]'); await espera(60);
ok((await chamar("u-paulo", "GET", "/")).amigos.some((a) => a.nome === "Dani"), "convite pelo campo: virou amigo da Dani");
await clicar('[data-kws="sugestao"][data-n="Família"]');
ok(d.getElementById("kw-ncirc").value === "Família" && !d.getElementById("kw-ncirc-ok").disabled, "sugestão preenche o nome do círculo");
await clicar('[data-kws="criar-circulo"]'); await espera(100);
ok(d.getElementById("shp").textContent.includes("KW-"), "folha de convite com código");
const cod = d.getElementById("kw-cod").textContent.match(/KW-([A-Z0-9]{4})-([A-Z0-9]{4})/);
ok(!!cod, "código no formato KW-XXXX-XXXX");
w.TW.fechar(); await espera(20);
ok(main().includes("Convidar a primeira pessoa") && main().includes("Por enquanto, só você") && !main().includes("do círculo0"), "círculo só comigo: convite em destaque e quanto falta para 3");
ok(!main().includes("Você e a mediana") && !main().includes("já aportaram"), "sozinho: sem mediana nem meta do mês");
// duas pessoas entram pelo código
await chamar("u-bia", "POST", "/perfil", { nome: "Bia Nunes", maior18: true });
await chamar("u-bia", "POST", "/entrar", { codigo: cod[0] });
await chamar("u-bia", "POST", "/retrato", { classes: { "Ações BR": 40, EUA: 40, Caixa: 20 } });
const c2 = await chamar("u-paulo", "POST", "/convites", { circulo: (await chamar("u-paulo", "GET", "/")).circulos[0].id });
await chamar("u-caio", "POST", "/perfil", { nome: "Caio", maior18: true });
await chamar("u-caio", "POST", "/entrar", { codigo: c2.codigo });
await chamar("u-caio", "POST", "/retrato", { classes: { Cripto: 60, Caixa: 40 } });
await chamar("u-caio", "POST", "/itens", { circulo: c2.circulo, tipo: "pergunta", texto: "Ibovespa acima de 140 mil pontos?", ate: "2027-03-31", p: 0.6 });
await chamar("u-paulo", "POST", "/retrato", { classes: { "Ações BR": 70, Cripto: 30 } });
t += 7 * 3600_000;
w.location.hash = "inicio"; await espera(50); w.location.hash = "social"; await espera(150);
ok(main().includes("Bia Nunes") && main().includes("Caio"), "círculo mostra as 3 pessoas");
ok(main().includes("Você e a mediana") && /pontos a mais/.test(main()), "comparação com a mediana");
ok(main().includes("Média do círculo") === false && main().includes("Votar"), "pergunta cega esconde a média antes do voto");
await clicar('[data-kws="votar"]'); await espera(80);
ok(main().includes("Média do círculo"), "média aparece depois do voto");
// escrever tese
await clicar('[data-kws="escrever"]');
d.getElementById("kw-a").value = "taee11"; d.getElementById("kw-t").value = "Contrato longo corrigido pela inflação; compro para receber.";
await clicar('[data-kws="publicar"]'); await espera(80);
ok(main().includes("tese de TAEE11") && main().includes("o círculo vê às 18h"), "tese publicada com aviso das 18h");
// palpite
await clicar('[data-kws="escrever"]'); await clicar('[data-kws="tipo"][data-k="palpite"]');
d.getElementById("kw-a").value = "PETR4"; d.getElementById("kw-v").value = "40,00";
await clicar('[data-kws="publicar"]'); await espera(80);
ok(main().includes("PETR4 acima de R$ 40,00"), "palpite publicado na aba de palpites");
await clicar('[data-kws="aba"][data-k="voce"]');
ok(main().includes("O que os amigos veem") && main().includes("Ações BR 70%"), "aba Você com retrato");
await clicar('[data-kws="partilha"][data-k="ativos"]');
ok(d.querySelector('[data-kws="partilha"][data-k="ativos"]').getAttribute("aria-pressed") === "true", "liga peso por ativo");
await clicar('[data-kws="aba"][data-k="circ"]');
ok(!/R\$ ?\d/.test(main().replace(/PETR4 acima de R\$ 40,00[^.]*/g, "")), "nenhum valor em reais na tela (fora o preço do palpite)");
ok(erros.length === 0, "sem erros no console: " + erros.slice(0, 3).join(" | "));

// o outro lado
const cid = (await chamar("u-paulo", "GET", "/")).circulos[0].id;
const tb = await chamar("u-bia", "POST", "/itens", { circulo: cid, tipo: "tese", ativo: "WEGE3", texto: "Empresa com caixa líquido e crescimento constante há décadas." });
const minha = (await chamar("u-paulo", "GET", "/")).circulos[0].itens.find((i) => i.meu && i.tipo === "tese");
t += 24 * 3600_000;
await chamar("u-bia", "POST", `/itens/${minha.id}/contraponto`, { texto: "Taxa de juros alta derruba o valor de quem paga dividendo." });
w.location.hash = "inicio"; await espera(50); w.location.hash = "social"; await espera(150);
ok(main().includes("Escrever o outro lado"), "botão do outro lado na tese de outra pessoa");
await clicar('[data-kws="contrapor"]');
d.getElementById("kw-op").value = "Crescimento já está no preço, qualquer tropeço pesa.";
await clicar('[data-kws="contrapor-salvar"]'); await espera(80);
ok(main().includes("Crescimento já está no preço"), "meu outro lado aparece");
ok(main().includes("Taxa de juros alta") && !!d.querySelector('[data-kws="considerei"]'), "na minha tese, vejo o outro lado da Bia e o botão Considerei");
await clicar('[data-kws="considerei"]');
ok(main().includes("considerado"), "marcado como considerado");
ok(!!d.querySelector('[data-kws="tirar-contraponto"]'), "na minha tese aparece Tirar no outro lado");
{ const antes = d.querySelectorAll('[data-kws="tirar-contraponto"]').length;
  await clicar('[data-kws="tirar-contraponto"]'); await espera(30);
  ok(d.getElementById("shp").textContent.includes("Tirar este outro lado?"), "pergunta antes numa folha do app, não no confirm do navegador");
  await clicar('[data-kws="confirmar-sim"]'); await espera(80);
  ok(d.querySelectorAll('[data-kws="tirar-contraponto"]').length === antes - 1, "Tirar remove o outro lado"); }
ok(erros.length === 0, "sem erros no fim: " + erros.slice(0, 3).join(" | "));
ok(/\d de \d já aportaram em dezembro/.test(main()), "mês do círculo aparece");
await clicar('[data-kws="aba"][data-k="voce"]');
const tog = d.querySelector('[data-kws="aviso"]');
ok(tog && tog.checked, "aviso das 18h começa ligado");
tog.dispatchEvent(new w.MouseEvent("click", { bubbles: true })); await espera(80);
ok((await chamar("u-paulo", "GET", "/")).perfil.aviso === false, "desligar o aviso grava no motor");
w.close(); process.exit(process.exitCode ?? 0);
