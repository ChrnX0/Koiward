// Peças puras do montar-fundamentos.mjs (testadas em test/fundamentos.test.js).
import { inflateRawSync } from "node:zlib";

/** Lê um arquivo de dentro de um .zip (sem biblioteca: diretório central + inflate). */
export function doZip(zip, nome) {
  let fim = zip.length - 22;
  while (fim >= 0 && zip.readUInt32LE(fim) !== 0x06054b50) fim--;
  if (fim < 0) throw new Error("zip inválido");
  let p = zip.readUInt32LE(fim + 16);
  const n = zip.readUInt16LE(fim + 10);
  for (let i = 0; i < n; i++) {
    const metodo = zip.readUInt16LE(p + 10), tam = zip.readUInt32LE(p + 20);
    const lNome = zip.readUInt16LE(p + 28), lExtra = zip.readUInt16LE(p + 30), lCom = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const este = zip.toString("latin1", p + 46, p + 46 + lNome);
    if (este === nome) {
      const ini = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const dados = zip.subarray(ini, ini + tam);
      return metodo === 0 ? dados : inflateRawSync(dados);
    }
    p += 46 + lNome + lExtra + lCom;
  }
  return null;
}

/** CSV da CVM (";" e Windows-1252). `manter(linha)` filtra antes de montar o objeto. */
export function csv(buf, manter) {
  if (!buf) return [];
  const linhas = new TextDecoder("windows-1252").decode(buf).split(/\r?\n/);
  const cab = linhas.shift().split(";");
  const out = [];
  for (const l of linhas) {
    if (!l) continue;
    const c = l.split(";");
    const o = Object.fromEntries(cab.map((h, i) => [h, c[i] ?? ""]));
    if (!manter || manter(o)) out.push(o);
  }
  return out;
}

// ---------- contas que interessam (o plano de contas da CVM é fixo nos dois primeiros níveis)
const CONTA_DRE = /^3\.(\d\d(\.01)?|99\.01\.0[12])$/;
const CONTA_BPA = /^1(\.0[12](\.0[1-3])?)?$/;
const CONTA_BPP = /^2(\.0\d(\.\d\d)?)?$/;
const escala = (r) => (r.ESCALA_MOEDA === "MIL" ? 1000 : 1);
const valor = (r) => Math.round(Number(r.VL_CONTA) * escala(r));
const SEM_ACENTO = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Guarda, por empresa, só a versão mais nova de cada documento (a CVM mantém as reapresentações). */
export function porDocumento(linhas) {
  const versao = new Map();
  for (const r of linhas) {
    const k = r.CNPJ_CIA + "|" + r.DT_REFER;
    if ((versao.get(k) ?? -1) < +r.VERSAO) versao.set(k, +r.VERSAO);
  }
  const docs = new Map(); // cnpj -> Map(dt_refer -> linhas)
  for (const r of linhas) {
    if (+r.VERSAO !== versao.get(r.CNPJ_CIA + "|" + r.DT_REFER)) continue;
    if (!docs.has(r.CNPJ_CIA)) docs.set(r.CNPJ_CIA, new Map());
    const m = docs.get(r.CNPJ_CIA);
    if (!m.has(r.DT_REFER)) m.set(r.DT_REFER, []);
    m.get(r.DT_REFER).push(r);
  }
  return docs;
}

/** Lê as demonstrações de um zip (DFP ou ITR): consolidado quando existe, senão individual. */
export function lerDemonstracoes(zip, tipo, ano) {
  if (!zip) return { dre: new Map(), bpa: new Map(), bpp: new Map(), cap: new Map(), links: new Map() };
  const ler = (parte, conta) => {
    const con = csv(doZip(zip, `${tipo}_cia_aberta_${parte}_con_${ano}.csv`), (r) => conta.test(r.CD_CONTA) && /LTIMO$/.test(r.ORDEM_EXERC));
    const ind = csv(doZip(zip, `${tipo}_cia_aberta_${parte}_ind_${ano}.csv`), (r) => conta.test(r.CD_CONTA) && /LTIMO$/.test(r.ORDEM_EXERC));
    const temCon = new Set(con.filter((r) => Number(r.VL_CONTA)).map((r) => r.CNPJ_CIA + "|" + r.DT_REFER));
    return porDocumento(con.concat(ind.filter((r) => !temCon.has(r.CNPJ_CIA + "|" + r.DT_REFER)).map((r) => ({ ...r, ind: 1 }))));
  };
  const cap = new Map();
  for (const r of csv(doZip(zip, `${tipo}_cia_aberta_composicao_capital_${ano}.csv`))) {
    const k = r.CNPJ_CIA + "|" + r.DT_REFER;
    const velho = cap.get(k);
    if (velho && +velho.VERSAO >= +r.VERSAO) continue;
    cap.set(k, r);
  }
  const links = new Map();
  for (const r of csv(doZip(zip, `${tipo}_cia_aberta_${ano}.csv`))) {
    const k = r.CNPJ_CIA + "|" + r.DT_REFER;
    const velho = links.get(k);
    if (velho && +velho.VERSAO >= +r.VERSAO) continue;
    links.set(k, r);
  }
  return { dre: ler("DRE", CONTA_DRE), bpa: ler("BPA", CONTA_BPA), bpp: ler("BPP", CONTA_BPP), cap, links };
}

/** Período da DRE: { ini, fim, contas } do exercício ÚLTIMO ou PENÚLTIMO, o mais longo (no ITR há o trimestre e o acumulado). */
export function periodoDre(linhas, ordem) {
  const deOrdem = linhas.filter((r) => (ordem === "U" ? /^.LTIMO$/ : /^PEN.LTIMO$/).test(r.ORDEM_EXERC) && !(ordem === "U" && /^PEN/.test(r.ORDEM_EXERC)));
  if (!deOrdem.length) return null;
  const fim = deOrdem.map((r) => r.DT_FIM_EXERC).sort().at(-1);
  const ini = deOrdem.filter((r) => r.DT_FIM_EXERC === fim).map((r) => r.DT_INI_EXERC).sort()[0];
  const contas = new Map();
  for (const r of deOrdem) if (r.DT_FIM_EXERC === fim && r.DT_INI_EXERC === ini) contas.set(r.CD_CONTA, r);
  return { ini, fim, contas };
}

/** Os números que o app usa, a partir das contas de um período da DRE. */
export function numerosDre(p) {
  if (!p) return null;
  const c = p.contas;
  const desc = (k) => SEM_ACENTO(c.get(k)?.DS_CONTA || "");
  const v = (k) => (c.has(k) ? valor(c.get(k)) : null);
  // Lucro: o atribuído aos donos da controladora, quando a DRE separa; senão o do período. O código
  // da linha muda entre empresas comuns (3.11) e bancos (3.09), então ela é achada pelo nome. Se a
  // empresa deixou a parte da controladora em zero com o total preenchido (a Taesa no 3º tri de 2026),
  // vale o total. Sem a linha do período: continuadas mais descontinuadas.
  const nivel2 = [...c.keys()].filter((k) => /^3\.\d\d$/.test(k)).sort();
  const kTot = nivel2.find((k) => /(lucro|prejuizo).*(periodo|exercicio)/.test(desc(k)) && !/antes|continuad|por acao/.test(desc(k)));
  let lucro = null;
  if (kTot) {
    const total = v(kTot), ctrl = /controlador/.test(desc(kTot + ".01")) ? v(kTot + ".01") : null;
    lucro = ctrl != null && (ctrl !== 0 || total === 0) ? ctrl : total;
  } else {
    const kCont = nivel2.find((k) => /resultado liquido das operacoes continuadas/.test(desc(k)));
    const kDesc = nivel2.find((k) => /descontinuad/.test(desc(k)));
    if (kCont) lucro = v(kCont) + (kDesc ? v(kDesc) || 0 : 0);
  }
  // Holding que só tem equivalência patrimonial declara receita zero: sem receita, sem margem.
  const receita = /receita|intermediacao|premios/.test(desc("3.01")) && v("3.01") ? v("3.01") : null;
  // Lucro por ação ON básico, como a empresa declarou (em reais, sem a escala do resto da DRE).
  const lpaOn = c.has("3.99.01.01") ? Number(c.get("3.99.01.01").VL_CONTA) : null;
  const ebit = /antes do resultado financeiro/.test(desc("3.05")) ? v("3.05") : null;
  return { ini: p.ini, fim: p.fim, receita, lucro, ebit, lpaOn };
}

/** Balanço: ativo, patrimônio dos donos, dívida e caixa, na data mais nova do documento. */
export function numerosBalanco(bpa, bpp) {
  const ult = (ls) => {
    const u = (ls || []).filter((r) => /^.LTIMO$/.test(r.ORDEM_EXERC) && !/^PEN/.test(r.ORDEM_EXERC));
    return new Map(u.map((r) => [r.CD_CONTA, r]));
  };
  const a = ult(bpa), p = ult(bpp);
  const d = (m, k) => SEM_ACENTO(m.get(k)?.DS_CONTA || "");
  const v = (m, k) => (m.has(k) ? valor(m.get(k)) : 0);
  const kPl = [...p.keys()].find((k) => /^2\.\d\d$/.test(k) && /patrimonio liquido/.test(d(p, k)));
  if (!kPl || !a.has("1")) return null;
  const kMin = [...p.keys()].find((k) => k.startsWith(kPl + ".") && /nao controlador/.test(d(p, k)));
  const financeira = !/passivo circulante/.test(d(p, "2.01"));
  let divida = null, caixa = null;
  if (!financeira) {
    divida = ["2.01.04", "2.02.01"].filter((k) => /emprestimo/.test(d(p, k))).reduce((s, k) => s + v(p, k), 0);
    caixa = ["1.01.01", "1.01.02"].filter((k) => /caixa|aplicac/.test(d(a, k))).reduce((s, k) => s + v(a, k), 0);
  }
  return { ativo: v(a, "1"), pl: v(p, kPl) - (kMin ? v(p, kMin) : 0), divida, caixa, financeira };
}

/** Junta o ano fechado (DFP) com o acumulado do ano corrente (ITR) em 12 meses. */
export function dozeMeses(anual, ytd, ytdAnt) {
  if (!ytd || !ytdAnt || !anual) return anual ? { ...anual, tipo: "ano" } : null;
  // O ano fechado tem de terminar onde o acumulado do ano anterior termina o exercício.
  const fimAnual = new Date(anual.fim + "T12:00:00Z");
  const iniYtd = new Date(ytd.ini + "T12:00:00Z");
  if (Math.abs(iniYtd - fimAnual - 864e5) > 2 * 864e5) return { ...anual, tipo: "ano" };
  const soma = (k) => (anual[k] == null || ytd[k] == null || ytdAnt[k] == null ? null : anual[k] + ytd[k] - ytdAnt[k]);
  return { ini: null, fim: ytd.fim, receita: soma("receita"), lucro: soma("lucro"), ebit: soma("ebit"), tipo: "12m" };
}

export const pctCresc = (a, b) => (a == null || b == null || b <= 0 ? null : Math.round(((a - b) / b) * 1000) / 10);


/**
 * Quantidade de ações. Algumas empresas preenchem a composição do capital em milhares sem dizer;
 * o lucro por ação que elas mesmas declaram revela a escala certa (lucro / LPA = ações).
 */
export function acoesCorrigidas(acoes, anual, pl) {
  if (!(acoes > 0)) return null;
  const implicito = anual && anual.lucro && anual.lpaOn && Math.abs(anual.lpaOn) > 1e-4 ? anual.lucro / anual.lpaOn : null;
  if (implicito > 0) {
    const dist = (f) => Math.abs(Math.log((acoes * f) / implicito));
    const f = dist(1000) < dist(1) ? 1000 : 1;
    return dist(f) < Math.log(3) ? acoes * f : acoes;
  }
  if (pl > 0 && pl / acoes > 5000 && pl / (acoes * 1000) >= 0.05) return acoes * 1000;
  return acoes;
}

/** Crescimento do lucro: % só quando os dois períodos têm lucro; senão diz se virou prejuízo ou saiu dele. */
export function crescLucro(atual, antes) {
  if (atual == null || antes == null) return { pct: null, sinal: null };
  if (atual < 0 && antes > 0) return { pct: null, sinal: "prejuizo" };
  if (atual > 0 && antes <= 0) return { pct: null, sinal: "lucro" };
  return { pct: pctCresc(atual, antes), sinal: null };
}
