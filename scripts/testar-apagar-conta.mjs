import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
// Teste do botão de apagar a conta (Ajustes) em jsdom, com motor e Firebase de mentira.
// Rodar: npm i --no-save jsdom@25 && node --no-warnings scripts/testar-apagar-conta.mjs
const R = new URL("../", import.meta.url).pathname;
let html = readFileSync(R + "app/index.html", "utf8").replace(/<script src="[^"]*"><\/script>/g, "");
const erros = [];
const dom = new JSDOM(html, { url: "https://koiward.com/", runScripts: "dangerously", pretendToBeVisual: true, beforeParse(w) {
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {} });
  w.HTMLElement.prototype.animate = function () { return { onfinish: null, cancel() {}, finished: Promise.resolve() }; };
  w.scrollTo = () => {}; w.ResizeObserver = class { observe() {} disconnect() {} }; w.IntersectionObserver = class { observe() {} disconnect() {} };
  w.addEventListener("error", (e) => erros.push(e.message)); } });
const w = dom.window, d = w.document;
const espera = (ms = 50) => new Promise((r) => setTimeout(r, ms));
const chamadas = [];
let falharApagar = true;
w.fetch = async (url, op = {}) => { chamadas.push(op.method + " " + url); const ok = !(String(url).endsWith("/api/conta") && falharApagar);
  return { ok, status: ok ? 200 : 502, json: async () => (ok ? { ok: true, posicoes: [], alertas: [], avisos: [], lancamentos: [], carteiras: [] } : { erro: "parte social fora" }) }; };
const auth = { mod: { getIdToken: async () => "t", deleteUser: async () => { chamadas.push("deleteUser"); const e = new Error("x"); e.code = "auth/requires-recent-login"; if (!auth.re) throw e; },
  reauthenticateWithPopup: async () => { auth.re = 1; chamadas.push("reauth"); }, GoogleAuthProvider: class {}, signOut: async () => chamadas.push("signOut") } };
w.__auth = auth; w.alert = (t) => chamadas.push("alert:" + t.slice(0, 20)); w.KOIWARD_CONFIG = { api: "https://api.koiward.com" };
let src = readFileSync(R + "app/dados.js", "utf8").replace("let auth = null;", "let auth = window.__auth;").replace("let usuario = null;", "let usuario = { uid: 'ana' };");
w.localStorage.setItem("kw-retrato", "x");
w.eval(src);
w.TW.ST.real = true; w.TW.ST.state = "normal";
w.location.hash = "dados"; await espera(150);
const caixa = d.getElementById("tw-apagar-conta");
const ok = (c, m) => console.log((c ? "ok: " : "FALHOU: ") + m);
ok(!!caixa, "quadro de apagar conta em Ajustes");
const campo = caixa.querySelector("input"), botao = caixa.querySelector("button");
ok(botao.disabled, "botão começa desligado");
campo.value = "apagar"; campo.dispatchEvent(new w.Event("input")); ok(botao.disabled, "minúsculo não libera");
campo.value = "APAGAR"; campo.dispatchEvent(new w.Event("input")); ok(!botao.disabled, "APAGAR libera");
botao.click(); await espera(100);
ok(!chamadas.includes("deleteUser") && w.localStorage.getItem("kw-retrato") === "x", "se o motor falha, o login e o aparelho ficam como estavam");
falharApagar = false; botao.click(); await espera(150);
ok(chamadas.includes("DELETE https://api.koiward.com/api/conta"), "chamou DELETE /api/conta");
ok(chamadas.includes("reauth") && chamadas.filter((c) => c === "deleteUser").length === 2, "pediu login de novo e apagou o login");
ok(w.localStorage.getItem("kw-retrato") === null, "limpou o aparelho");
ok(chamadas.some((c) => c.startsWith("alert:Conta apagada")), "avisou que a conta foi apagada");
ok(erros.length === 0, "sem erros: " + erros.join(" | "));
w.close(); process.exit(0);
