import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
// Teste da tela das listas (criar, editar, apagar e desfazer) em jsdom, no modo real.
// Rodar: npm i --no-save jsdom@25 && node --no-warnings scripts/testar-listas-tela.mjs
const R = new URL("../", import.meta.url).pathname;
const html = readFileSync(R + "app/index.html", "utf8").replace(/<script src="[^"]*"><\/script>/g, "");
const erros = [];
const dom = new JSDOM(html, { url: "https://koiward.com/", runScripts: "dangerously", pretendToBeVisual: true,
  beforeParse(w) {
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {} });
    w.HTMLElement.prototype.animate = function () { return { onfinish: null, cancel() {}, finished: Promise.resolve() }; };
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.scrollTo = () => {}; w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }; w.requestIdleCallback = (f) => setTimeout(f, 1);
    w.addEventListener("error", (e) => erros.push(e.message));
    w.console.error = (...a) => erros.push(a.join(" "));
  } });
const w = dom.window, d = w.document, ST = w.TW.ST;
const espera = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const salvas = [];
ST.aoSalvarListas = (v) => salvas.push(JSON.parse(JSON.stringify(v)));
w.localStorage.setItem("koiward-listas", JSON.stringify([{ id: "fav", itens: ["PETR4"] }, { id: "l-velha1", nome: "Antiga", cor: "var(--c3)", itens: ["VALE3"] }]));
ST.ativarReal(); ST.state = "normal";
w.location.hash = "listas"; await espera(80);
const clicar = async (sel) => { const el = d.querySelector(sel); if (!el) throw new Error("não achei " + sel); el.dispatchEvent(new w.MouseEvent("click", { bubbles: true })); await espera(80); };
const ok = (c, m) => { if (!c) { console.log("FALHOU:", m); process.exitCode = 1; } else console.log("ok:", m); };
const nomes = () => [...d.querySelectorAll("[data-lst]")].map((b) => b.textContent.trim());

ok(nomes().includes("Antiga") && nomes().indexOf("Antiga") < nomes().indexOf("Caíram mais de 5% na semana"), "lista criada antes volta do aparelho, antes da lista por regra");
await clicar("[data-open=newlist]");
ok(d.querySelector("#nlnome"), "folha de nova lista do app de verdade (com campo de nome)");
await clicar("[data-nlcriar]");
ok(d.querySelector("#nlerro").textContent.includes("nome"), "sem nome: pede o nome");
d.querySelector("#nlnome").value = "favoritas";
await clicar("[data-nlcriar]");
ok(d.querySelector("#nlerro").textContent.includes("Já existe"), "nome repetido (sem diferenciar maiúsculas) é recusado");
d.querySelector("#nlnome").value = "Dividendos <b>";
await clicar("[data-nlcor='var(--c4)']");
await clicar("[data-nlcriar]");
const nova = ST && w.TW.LISTS().find((l) => l.nome === "Dividendos b");
ok(nova && nova.cor === "var(--c4)" && nova.minha, "lista criada com nome limpo e a cor escolhida");
ok(ST.lst === nova.id && nomes().includes("Dividendos b"), "abre a lista nova");
ok(salvas.at(-1).some((l) => l.id === nova.id && l.nome === "Dividendos b"), "a ponte recebe a lista nova para guardar na conta");
await clicar(`[data-open=newlist][data-t='${nova.id}']`);
ok(d.querySelector("#sht").textContent === "Editar lista" && d.querySelector("#nlnome").value === "Dividendos b", "editar abre com o nome atual");
d.querySelector("#nlnome").value = "Renda";
await clicar(`[data-nlcriar='${nova.id}']`);
ok(nomes().includes("Renda") && !nomes().includes("Dividendos b"), "renomear troca o nome");
await clicar(`[data-open=newlist][data-t='${nova.id}']`);
await clicar(`[data-lstdel='${nova.id}']`);
ok(nomes().includes("Renda") && d.querySelector(`[data-lstdel='${nova.id}']`).textContent.includes("Toque de novo"), "apagar pede um segundo toque");
await clicar(`[data-lstdel='${nova.id}']`);
ok(!nomes().includes("Renda") && ST.lst === "fav", "segundo toque apaga e volta às Favoritas");
ST.aplicarListas([{ id: "fav", nome: "Favoritas", itens: ["WEGE3"] }, { id: "l-outro1", nome: "Do celular", cor: "var(--c1)", itens: ["BTC"] }]);
w.TW.render(); await espera();
ok(w.TW.LISTS().find((l) => l.id === "fav").itens.join() === "WEGE3" && nomes().includes("Do celular") && !nomes().includes("Antiga"), "listas da conta substituem as do aparelho");
ST.aplicarListas([]); w.TW.render(); await espera();
ok(w.TW.LISTS().every((l) => !l.itens || l.itens.length === 0) && !nomes().includes("Do celular"), "lista vazia da conta limpa tudo (outra pessoa no mesmo aparelho)");
ok(!erros.length, "sem erro no console: " + erros.join(" | "));
w.close(); process.exit(process.exitCode ?? 0);
