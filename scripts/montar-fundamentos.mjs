// Monta app/fundamentos.json e app/fatos.json: números das empresas da B3 e os fatos
// relevantes que elas mandaram à CVM. Tudo de dados abertos que permitem reuso:
//   - CVM, dados abertos (dados.cvm.gov.br), licença ODbL 1.0:
//       DFP (demonstrações anuais) e ITR (trimestrais): receita, lucro, resultado antes
//       dos juros e impostos, patrimônio, dívida, caixa e quantidade de ações;
//       FCA: códigos de negociação de cada companhia;
//       IPE: fatos relevantes, com o link do documento original no sistema da CVM.
// Não há preço aqui. P/L e P/VP o app calcula na hora, com a cotação que a própria pessoa
// já tem na tela; o arquivo só traz o que a empresa declarou.
// A ODbL pede atribuição e que a base derivada fique sob a mesma licença: os dois vão no arquivo.
//
// Uso (precisa de acesso a dados.cvm.gov.br; o arquivo da CVM muda todo dia):
//   node scripts/montar-fundamentos.mjs            baixa e grava os dois arquivos
//   node scripts/montar-fundamentos.mjs <pasta>    usa a pasta para guardar o que baixou
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { doZip, csv, lerDemonstracoes, periodoDre, numerosDre, numerosBalanco, dozeMeses, pctCresc, acoesCorrigidas, crescLucro } from "./fundamentos-lib.mjs";

const HOJE = new Date();
const ANO = HOJE.getFullYear();
const pasta = process.argv[2] ?? "dados-fundamentos";
mkdirSync(pasta, { recursive: true });
const UA = "Koiward privacidade@koiward.com";
const CVM = "https://dados.cvm.gov.br/dados";
const DIAS_FATOS = 180;

async function baixar(url, nome, opcional) {
  const destino = join(pasta, nome);
  // A CVM refaz os arquivos todo dia; o que foi baixado há mais de 20 horas é baixado de novo.
  if (existsSync(destino) && Date.now() - statSync(destino).mtimeMs < 20 * 3600e3) return readFileSync(destino);
  const r = await fetch(url, { headers: { "user-agent": UA } });
  if (!r.ok) { if (opcional) return null; throw new Error(`${url}: ${r.status}`); }
  const b = Buffer.from(await r.arrayBuffer());
  writeFileSync(destino, b);
  return b;
}

// ---------- download
const cad = csv(await baixar(`${CVM}/CIA_ABERTA/CAD/DADOS/cad_cia_aberta.csv`, "cad_cia_aberta.csv"));
const nomeComercial = new Map(), setor = new Map();
for (const c of cad) if (c.SIT === "ATIVO") { nomeComercial.set(c.CNPJ_CIA, c.DENOM_COMERC || c.DENOM_SOCIAL); if (c.SETOR_ATIV) setor.set(c.CNPJ_CIA, c.SETOR_ATIV.trim()); }

const tickers = new Map(); // cnpj -> Set(código)
for (const ano of [ANO - 1, ANO]) {
  const zip = await baixar(`${CVM}/CIA_ABERTA/DOC/FCA/DADOS/fca_cia_aberta_${ano}.zip`, `fca_cia_aberta_${ano}.zip`, true);
  if (!zip) continue;
  for (const v of csv(doZip(zip, `fca_cia_aberta_valor_mobiliario_${ano}.csv`))) {
    const cod = v.Codigo_Negociacao.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9]{3}(3|4|5|6|7|8|11)$/.test(cod) || v.Mercado !== "Bolsa" || v.Data_Fim_Negociacao) continue;
    if (!tickers.has(v.CNPJ_Companhia)) tickers.set(v.CNPJ_Companhia, new Set());
    tickers.get(v.CNPJ_Companhia).add(cod);
  }
}

const dfps = [];
for (const ano of [ANO - 2, ANO - 1, ANO]) {
  const zip = await baixar(`${CVM}/CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_${ano}.zip`, `dfp_cia_aberta_${ano}.zip`, true);
  if (zip) dfps.push(lerDemonstracoes(zip, "dfp", ano));
}
const itrs = [];
for (const ano of [ANO - 1, ANO]) {
  const zip = await baixar(`${CVM}/CIA_ABERTA/DOC/ITR/DADOS/itr_cia_aberta_${ano}.zip`, `itr_cia_aberta_${ano}.zip`, true);
  if (zip) itrs.push(lerDemonstracoes(zip, "itr", ano));
}

/** O documento mais novo de uma empresa num conjunto de anos (retorna a data e de qual conjunto). */
function maisNovo(conjuntos, cnpj) {
  let melhor = null;
  for (const c of conjuntos) for (const dt of c.dre.get(cnpj)?.keys() || []) if (!melhor || dt > melhor.dt) melhor = { dt, c };
  return melhor;
}

const empresas = {};
const porTicker = {};
let semNumeros = 0;
for (const [cnpj, cods] of tickers) {
  const dfp = maisNovo(dfps, cnpj);
  if (!dfp) { semNumeros++; continue; }
  const anualP = periodoDre(dfp.c.dre.get(cnpj).get(dfp.dt), "U");
  const anualAntP = periodoDre(dfp.c.dre.get(cnpj).get(dfp.dt), "P");
  const anual = numerosDre(anualP), anualAnt = numerosDre(anualAntP);
  const itr = maisNovo(itrs, cnpj);
  const itrNovo = itr && itr.dt > dfp.dt ? itr : null;
  let ytd = null, ytdAnt = null;
  if (itrNovo) {
    const ls = itrNovo.c.dre.get(cnpj).get(itrNovo.dt);
    ytd = numerosDre(periodoDre(ls, "U"));
    ytdAnt = numerosDre(periodoDre(ls, "P"));
  }
  const doc = itrNovo || dfp;
  const bal = numerosBalanco(doc.c.bpa.get(cnpj)?.get(doc.dt), doc.c.bpp.get(cnpj)?.get(doc.dt));
  const doze = dozeMeses(anual, ytd, ytdAnt);
  if (!doze || !bal) { semNumeros++; continue; }
  const cap = doc.c.cap.get(cnpj + "|" + doc.dt) || dfp.c.cap.get(cnpj + "|" + dfp.dt);
  const acoes = acoesCorrigidas(cap ? (+cap.QT_ACAO_TOTAL_CAP_INTEGR || 0) - (+cap.QT_ACAO_TOTAL_TESOURO || 0) : 0, anual, bal.pl);
  // Documento mais novo com mais de 13 meses: a empresa parou de entregar (saiu da bolsa ou está irregular).
  if (Date.now() - new Date(doc.dt + "T12:00:00Z") > 400 * 864e5) { semNumeros++; continue; }
  const link = doc.c.links.get(cnpj + "|" + doc.dt);
  // Crescimento: o acumulado do ano contra o mesmo período do ano anterior; sem ITR novo, ano contra ano.
  const [atual, antes] = ytd && ytdAnt ? [ytd, ytdAnt] : [anual, anualAnt];
  const e = {
    n: nomeComercial.get(cnpj) || link?.DENOM_CIA || cnpj,
    c: [...cods].sort(),
    s: setor.get(cnpj) || null,
    ref: doc.dt,
    tipo: doze.tipo, // "12m" (últimos 12 meses) ou "ano" (último ano fechado)
    fimDre: doze.fim,
    rec: doze.receita, luc: doze.lucro, ebit: doze.ebit,
    cresc: atual && antes ? { ini: atual.ini, fim: atual.fim, iniAnt: antes.ini, fimAnt: antes.fim, rec: pctCresc(atual.receita, antes.receita), luc: crescLucro(atual.lucro, antes.lucro).pct, lucSinal: crescLucro(atual.lucro, antes.lucro).sinal } : null,
    at: bal.ativo, pl: bal.pl, div: bal.divida, cx: bal.caixa, fin: bal.financeira ? 1 : 0,
    acoes,
    doc: link && /^https?:\/\/www\.rad\.cvm\.gov\.br\//.test(link.LINK_DOC) ? { tipo: link.CATEG_DOC, data: link.DT_RECEB, url: link.LINK_DOC.replace(/^http:\/\//, "https://") } : null,
  };
  if (!e.fin) delete e.fin;
  empresas[cnpj] = e;
  for (const t of e.c) porTicker[t] = cnpj;
}

const fontes = [
  "CVM, dados abertos (dados.cvm.gov.br): DFP, ITR, FCA e cadastro de companhias abertas, licença ODbL 1.0",
];
const licenca = "Esta base é distribuída sob a Open Database License (ODbL) 1.0: https://opendatacommons.org/licenses/odbl/1-0/";
writeFileSync(new URL("../app/fundamentos.json", import.meta.url),
  JSON.stringify({ v: 1, gerado: HOJE.toISOString().slice(0, 10), fontes, licenca, e: empresas, t: porTicker }).replace(/\},"/g, '},\n"'));
console.log(`app/fundamentos.json: ${Object.keys(empresas).length} empresas, ${Object.keys(porTicker).length} códigos; ${semNumeros} sem números`);

// ---------- fatos relevantes (IPE)
const desde = new Date(HOJE - DIAS_FATOS * 864e5).toISOString().slice(0, 10);
const fatos = [];
// Calendário de Eventos Corporativos: as datas que a própria empresa marcou para o ano (resultados,
// assembleias). Fica o último entregue para cada ano de referência.
const calendarios = {};
for (const ano of [ANO - 1, ANO]) {
  const zip = await baixar(`${CVM}/CIA_ABERTA/DOC/IPE/DADOS/ipe_cia_aberta_${ano}.zip`, `ipe_cia_aberta_${ano}.zip`, true);
  if (!zip) continue;
  for (const r of csv(doZip(zip, `ipe_cia_aberta_${ano}.csv`), (r) => (r.Categoria === "Fato Relevante" && r.Data_Entrega >= desde || r.Categoria === "Calendário de Eventos Corporativos") && empresas[r.CNPJ_Companhia])) {
    const url = (r.Link_Download || "").replace(/^http:\/\//, "https://");
    if (!/^https:\/\/www\.rad\.cvm\.gov\.br\//.test(url)) continue;
    if (r.Categoria === "Calendário de Eventos Corporativos") {
      const anoRef = (r.Data_Referencia || "").slice(0, 4);
      if (!/^\d{4}$/.test(anoRef)) continue;
      const porAno = (calendarios[r.CNPJ_Companhia] ??= {});
      const atual = porAno[anoRef];
      if (!atual || r.Data_Entrega > atual[0] || (r.Data_Entrega === atual[0] && +r.Versao > atual[2])) porAno[anoRef] = [r.Data_Entrega, url, +r.Versao || 0];
      continue;
    }
    fatos.push({ cnpj: r.CNPJ_Companhia, d: r.Data_Entrega, a: (r.Assunto || r.Tipo || "Fato relevante").replace(/\s+/g, " ").trim().slice(0, 200), u: url, p: r.Protocolo_Entrega });
  }
}
const calPor = {};
for (const [cnpj, porAno] of Object.entries(calendarios)) for (const [a, [d, u]] of Object.entries(porAno)) (calPor[cnpj] ??= {})[a] = [d, u];
// A mesma entrega pode vir nos dois anos (reapresentação); fica a última por protocolo.
const unicos = [...new Map(fatos.map((f) => [f.p, f])).values()].sort((a, b) => (a.d < b.d ? 1 : -1));
const fatosPor = {};
for (const f of unicos) (fatosPor[f.cnpj] ??= []).push([f.d, f.a, f.u]);
writeFileSync(new URL("../app/fatos.json", import.meta.url),
  JSON.stringify({ v: 1, gerado: HOJE.toISOString().slice(0, 10), desde, fontes: ["CVM, dados abertos (dados.cvm.gov.br): IPE, licença ODbL 1.0. Cada link abre o documento no sistema da CVM."], licenca, f: fatosPor, cal: calPor }).replace(/\]\],"/g, ']],\n"'));
console.log(`app/fatos.json: ${unicos.length} fatos relevantes desde ${desde}; calendários de ${Object.keys(calPor).length} empresas`);
