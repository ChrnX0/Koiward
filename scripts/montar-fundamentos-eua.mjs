// Monta app/fundamentos-eua.json: números das empresas listadas nos EUA, dos dados da SEC
// (XBRL "frames", data.sec.gov; domínio público). Um arquivo por conceito traz o valor de todas
// as empresas no mesmo período, então bastam poucos downloads.
//   - Último ano fiscal que a SEC alinha ao ano civil anterior (CY<ano>): receita, lucro, resultado
//     operacional, ações (média ponderada diluída) e o mesmo do ano anterior para o crescimento.
//   - Balanço no fim desse ano (CY<ano>Q4I): patrimônio e ativo total.
// Sem preço: P/L e P/VP o app calcula com a cotação que a pessoa já tem.
//
// Uso (precisa de acesso a data.sec.gov e sec.gov):
//   node scripts/montar-fundamentos-eua.mjs [pasta]
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";

const pasta = process.argv[2] ?? "dados-fundamentos";
mkdirSync(pasta, { recursive: true });
// A SEC pede que quem baixa se identifique; usamos o contato público do app.
const UA = "Koiward privacidade@koiward.com";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function baixar(url, nome) {
  const destino = join(pasta, nome);
  if (existsSync(destino) && Date.now() - statSync(destino).mtimeMs < 20 * 3600e3) return JSON.parse(readFileSync(destino, "utf8"));
  await espera(250); // a SEC pede no máximo 10 pedidos por segundo
  const r = await fetch(url, { headers: { "user-agent": UA } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const t = await r.text();
  writeFileSync(destino, t);
  return JSON.parse(t);
}

/** Um conceito num período: Map(cik -> {val, start, end, accn}). */
async function frame(tax, conceito, unidade, periodo) {
  const j = await baixar(`https://data.sec.gov/api/xbrl/frames/${tax}/${conceito}/${unidade}/${periodo}.json`, `sec-${conceito}-${periodo}.json`);
  return new Map((j?.data || []).map((d) => [d.cik, d]));
}
/** O primeiro conceito que a empresa usou, na ordem dada (receita tem vários nomes); diz qual foi. */
async function primeiro(tax, conceitos, unidade, periodo) {
  const mapas = [];
  for (const c of conceitos) mapas.push([c, await frame(tax, c, unidade, periodo)]);
  return (cik, so) => { for (const [c, m] of mapas) if ((!so || so === c) && m.has(cik)) return { ...m.get(cik), conceito: c }; return null; };
}
const dias = (a, b) => Math.abs(new Date(a + "T12:00:00Z") - new Date(b + "T12:00:00Z")) / 864e5;

// O último ano que já tem relatórios anuais de quase todas as empresas: o ano civil anterior
// a partir de abril (os 10-K de dezembro saem até março).
const hoje = new Date();
const ANO = hoje.getUTCMonth() >= 3 ? hoje.getUTCFullYear() - 1 : hoje.getUTCFullYear() - 2;
const RECEITA = ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet", "RevenuesNetOfInterestExpense"];
const rec = await primeiro("us-gaap", RECEITA, "USD", "CY" + ANO);
const recAnt = await primeiro("us-gaap", RECEITA, "USD", "CY" + (ANO - 1));
const luc = await frame("us-gaap", "NetIncomeLoss", "USD", "CY" + ANO);
const lucAnt = await frame("us-gaap", "NetIncomeLoss", "USD", "CY" + (ANO - 1));
const ebit = await frame("us-gaap", "OperatingIncomeLoss", "USD", "CY" + ANO);
const acoes = await primeiro("us-gaap", ["WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfSharesOutstandingBasic"], "shares", "CY" + ANO);
// Balanço no fim do ano fiscal de cada empresa: o trimestre civil que fecha mais perto dele
// (a Apple fecha em setembro, a Microsoft em junho). Só vale se a data bater com a do lucro.
const QUARTOS = [];
for (const ano of [ANO, ANO + 1]) for (const q of [1, 2, 3, 4]) QUARTOS.push({ p: "CY" + ano + "Q" + q + "I", fim: ano + "-" + ["03-31", "06-30", "09-30", "12-31"][q - 1] });
const quartoDe = (fim) => QUARTOS.reduce((m, q) => (dias(q.fim, fim) < dias(m.fim, fim) ? q : m)).p;
const plPor = {}, atPor = {};
async function balanco(periodo) {
  if (!plPor[periodo]) {
    plPor[periodo] = await primeiro("us-gaap", ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"], "USD", periodo);
    atPor[periodo] = await frame("us-gaap", "Assets", "USD", periodo);
  }
  return { pl: plPor[periodo], at: atPor[periodo] };
}

const sec = await baixar("https://www.sec.gov/files/company_tickers_exchange.json", "company_tickers_exchange.json");
const iC = sec.fields.indexOf("cik"), iT = sec.fields.indexOf("ticker"), iN = sec.fields.indexOf("name"), iE = sec.fields.indexOf("exchange");
const porCik = new Map();
for (const l of sec.data) {
  const t = String(l[iT] || "").toUpperCase().replace(".", "-");
  if (!/^(NYSE|Nasdaq|CBOE)$/i.test(l[iE] || "") || !/^[A-Z][A-Z-]{0,5}$/.test(t)) continue;
  // Preferenciais, warrants, units e direitos não são a ação comum: os números por ação não valem para eles.
  if (/-(P[A-Z]?|WS?|U|R|RT)$/.test(t)) continue;
  if (!porCik.has(l[iC])) porCik.set(l[iC], { n: l[iN], c: [] });
  const emp = porCik.get(l[iC]), raiz = (x) => x.split("-")[0];
  // O primeiro código da SEC é o principal; outro só entra se for classe da mesma raiz (GOOG e GOOGL,
  // BRK-A e BRK-B). Um ETN ou outro papel do mesmo emissor (AMJB do JPMorgan) fica de fora.
  const p = emp.c[0];
  if (!p || raiz(t) === raiz(p) || raiz(t).startsWith(raiz(p)) || raiz(p).startsWith(raiz(t))) emp.c.push(t);
}

const pctCresc = (a, b) => (a == null || b == null || b <= 0 ? null : Math.round(((a - b) / b) * 1000) / 10);
const sinal = (a, b) => (a == null || b == null ? null : a < 0 && b > 0 ? "prejuizo" : a > 0 && b <= 0 ? "lucro" : null);
// Linha compacta: [nome, códigos, início, fim, receita, lucro, resultado operacional, patrimônio, ativo,
//  ações, crescimento da receita %, crescimento do lucro %, sinal do lucro, início e fim do ano anterior, cik,
//  data do balanço, ações diluídas (1) ou básicas (0), código SIC do setor]
const linhas = [];
const M = (v) => (v == null ? null : Math.round(v / 1e3) * 1e3); // arredonda ao milhar: o arquivo fica menor e nada muda na tela
for (const [cik, emp] of porCik) {
  const L = luc.get(cik), R = rec(cik);
  if (!L || !R || !(R.val > 0)) continue;
  // Tudo do mesmo ano fiscal: a receita tem de fechar na mesma data do lucro.
  if (R.end !== L.end) continue;
  const E = ebit.get(cik), S = acoes(cik);
  const { pl, at } = await balanco(quartoDe(L.end));
  const P = pl(cik), A = at.get(cik);
  const Pok = P && dias(P.end, L.end) <= 7 ? P : null, Aok = A && dias(A.end, L.end) <= 7 ? A : null;
  // Ano anterior: o mesmo tipo de receita, fechando um ano antes, na mesma data do lucro anterior.
  const La0 = lucAnt.get(cik), Ra0 = recAnt(cik, R.conceito);
  const antOk = La0 && Math.abs(dias(La0.end, L.end) - 365) <= 20;
  const La = antOk ? La0 : null, Ra = antOk && Ra0 && Ra0.end === La0.end ? Ra0 : null;
  linhas.push([emp.n, emp.c, L.start, L.end, M(R.val), M(L.val), E && E.end === L.end ? M(E.val) : null, Pok ? M(Pok.val) : null, Aok ? M(Aok.val) : null,
    S && S.end === L.end && S.val > 0 ? Math.round(S.val) : null,
    Ra && Ra.val > 0 ? pctCresc(R.val, Ra.val) : null, La ? pctCresc(L.val, La.val) : null, La ? sinal(L.val, La.val) : null,
    La ? La.start : null, La ? La.end : null, cik, Pok ? Pok.end : null,
    S && S.end === L.end && S.val > 0 ? (S.conceito.includes("Diluted") ? 1 : 0) : null]);
}
// Setor: o código SIC que a SEC dá a cada empresa (data.sec.gov/submissions). Um pedido por empresa,
// então guarda só o código num cache próprio (o arquivo inteiro de cada empresa tem a lista de entregas).
const cacheSic = join(pasta, "sic-cache.json");
const sics = existsSync(cacheSic) ? JSON.parse(readFileSync(cacheSic, "utf8")) : {};
let novos = 0, falhas = 0;
/** O SIC de uma empresa; undefined se a SEC não respondeu depois das tentativas (fica para a próxima vez). */
async function sicDe(cik) {
  for (const pausa of [0, 2000, 10000, 60000]) {
    await espera(Math.max(150, pausa)); // abaixo dos 10 pedidos por segundo que a SEC pede
    try {
      const r = await fetch(`https://data.sec.gov/submissions/CIK${cik.padStart(10, "0")}.json`, { headers: { "user-agent": UA } });
      if (r.status === 404) return null;
      if (r.ok) { const j = await r.json(); return /^\d{3,4}$/.test(String(j.sic || "")) ? Number(j.sic) : null; }
      const depois = Number(r.headers.get("retry-after"));
      if (depois > 0) await espera(Math.min(depois, 120) * 1000);
    } catch { /* rede ou JSON quebrado: tenta de novo */ }
  }
  return undefined;
}
try {
  for (const l of linhas) {
    const cik = String(l[15]);
    if (!(cik in sics)) {
      const sic = await sicDe(cik);
      if (sic === undefined) falhas++; else sics[cik] = sic;
      if (++novos % 200 === 0) { writeFileSync(cacheSic, JSON.stringify(sics)); console.log(`SIC: ${novos} empresas`); }
    }
    l.push(sics[cik] ?? null);
  }
} finally {
  writeFileSync(cacheSic, JSON.stringify(sics));
}
if (falhas) console.log(`SIC: ${falhas} empresas sem resposta da SEC; ficam sem setor até a próxima rodada`);

writeFileSync(new URL("../app/fundamentos-eua.json", import.meta.url), JSON.stringify({
  v: 2, gerado: hoje.toISOString().slice(0, 10), ano: ANO,
  fontes: ["SEC, dados XBRL das empresas (data.sec.gov, API frames), código SIC do setor (data.sec.gov/submissions) e lista de códigos (sec.gov), domínio público"],
  campos: ["n", "c", "ini", "fim", "rec", "luc", "ebit", "pl", "at", "acoes", "crescRec", "crescLuc", "lucSinal", "iniAnt", "fimAnt", "cik", "ref", "diluida", "sic"],
  l: linhas,
}).replace(/\],\[/g, "],\n["));
console.log(`app/fundamentos-eua.json: ${linhas.length} empresas (ano CY${ANO})`);
