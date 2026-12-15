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
/** O primeiro conceito que a empresa usou, na ordem dada (receita tem vários nomes). */
async function primeiro(tax, conceitos, unidade, periodo) {
  const mapas = [];
  for (const c of conceitos) mapas.push(await frame(tax, c, unidade, periodo));
  return (cik) => { for (const m of mapas) if (m.has(cik)) return m.get(cik); return null; };
}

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
const pl = await primeiro("us-gaap", ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"], "USD", "CY" + ANO + "Q4I");
const at = await frame("us-gaap", "Assets", "USD", "CY" + ANO + "Q4I");
const acoes = await primeiro("us-gaap", ["WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfSharesOutstandingBasic"], "shares", "CY" + ANO);

const sec = await baixar("https://www.sec.gov/files/company_tickers_exchange.json", "company_tickers_exchange.json");
const iC = sec.fields.indexOf("cik"), iT = sec.fields.indexOf("ticker"), iN = sec.fields.indexOf("name"), iE = sec.fields.indexOf("exchange");
const porCik = new Map();
for (const l of sec.data) {
  const t = String(l[iT] || "").toUpperCase();
  if (!/^(NYSE|Nasdaq|CBOE)$/i.test(l[iE] || "") || !/^[A-Z][A-Z.-]{0,5}$/.test(t)) continue;
  if (!porCik.has(l[iC])) porCik.set(l[iC], { n: l[iN], c: [] });
  porCik.get(l[iC]).c.push(t.replace(".", "-"));
}

const pctCresc = (a, b) => (a == null || b == null || b <= 0 ? null : Math.round(((a - b) / b) * 1000) / 10);
const sinal = (a, b) => (a == null || b == null ? null : a < 0 && b > 0 ? "prejuizo" : a > 0 && b <= 0 ? "lucro" : null);
// Linha compacta: [nome, códigos, início, fim, receita, lucro, resultado operacional, patrimônio, ativo,
//  ações, crescimento da receita %, crescimento do lucro %, sinal do lucro, início e fim do ano anterior, cik, accn, data do balanço]
const linhas = [];
const M = (v) => (v == null ? null : Math.round(v / 1e3) * 1e3); // arredonda ao milhar: o arquivo fica menor e nada muda na tela
for (const [cik, emp] of porCik) {
  const L = luc.get(cik), R = rec(cik);
  if (!L || !R || !(R.val > 0)) continue;
  // Tudo do mesmo ano fiscal: a receita tem de fechar na mesma data do lucro.
  if (R.end !== L.end) continue;
  const La = lucAnt.get(cik), Ra = recAnt(cik), E = ebit.get(cik), P = pl(cik), A = at.get(cik), S = acoes(cik);
  linhas.push([emp.n, emp.c, L.start, L.end, M(R.val), M(L.val), E && E.end === L.end ? M(E.val) : null, P ? M(P.val) : null, A ? M(A.val) : null,
    S && S.end === L.end && S.val > 0 ? Math.round(S.val) : null,
    Ra && Ra.val > 0 ? pctCresc(R.val, Ra.val) : null, La ? pctCresc(L.val, La.val) : null, La ? sinal(L.val, La.val) : null,
    La ? La.start : null, La ? La.end : null, cik, L.accn, P ? P.end : null]);
}
writeFileSync(new URL("../app/fundamentos-eua.json", import.meta.url), JSON.stringify({
  v: 1, gerado: hoje.toISOString().slice(0, 10), ano: ANO,
  fontes: ["SEC, dados XBRL das empresas (data.sec.gov, API frames) e lista de códigos (sec.gov), domínio público"],
  campos: ["n", "c", "ini", "fim", "rec", "luc", "ebit", "pl", "at", "acoes", "crescRec", "crescLuc", "lucSinal", "iniAnt", "fimAnt", "cik", "accn", "ref"],
  l: linhas,
}).replace(/\],\[/g, "],\n["));
console.log(`app/fundamentos-eua.json: ${linhas.length} empresas (ano CY${ANO})`);
