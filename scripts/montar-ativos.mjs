// Monta app/ativos.json: a lista de ativos que o autocompletar usa sem chave nenhuma.
// Só código e nome (não é cotação), de arquivos públicos que permitem reuso:
//   - B3, ações e units: CVM, Formulário Cadastral (FCA), valores mobiliários negociados,
//     com o nome comercial do cadastro de companhias abertas. Licença ODbL (dados.cvm.gov.br).
//   - B3, fundos imobiliários: CVM, informe mensal dos FII, os negociados em bolsa. O código
//     vem do ISIN (BRHGLGCTF004 -> HGLG11); é o padrão da B3 para cotas, mas não está escrito
//     no arquivo, então pode haver exceção. Licença ODbL.
//   - EUA: SEC, company_tickers_exchange.json (NYSE, Nasdaq e Cboe; sem balcão). Domínio público.
//   - Cripto, ETFs da B3 e câmbio: lista curta escrita à mão (nome e código são fatos públicos).
// A ODbL pede atribuição e que a lista derivada fique sob a mesma licença: os dois vão no arquivo.
//
// Uso (precisa de acesso a dados.cvm.gov.br e sec.gov):
//   node scripts/montar-ativos.mjs            baixa tudo e grava app/ativos.json
//   node scripts/montar-ativos.mjs <pasta>    usa os arquivos já baixados nessa pasta
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";

const ANO = new Date().getFullYear();
const ANOS = [ANO - 1, ANO];
const pasta = process.argv[2] ?? "dados-ativos";
mkdirSync(pasta, { recursive: true });
// A SEC pede que quem baixa se identifique; usamos o contato público do app.
const UA = "Koiward privacidade@koiward.com";

async function baixar(url, nome) {
  const destino = join(pasta, nome);
  if (existsSync(destino)) return readFileSync(destino);
  const r = await fetch(url, { headers: { "user-agent": UA } });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  writeFileSync(destino, b);
  return b;
}

/** Lê um arquivo de dentro de um .zip (sem biblioteca: diretório central + inflate). */
function doZip(zip, nome) {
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
  throw new Error("não achei " + nome + " no zip");
}

/** CSV da CVM: separado por ";" e em Latin-1 (Windows-1252). */
function csv(buf) {
  const linhas = new TextDecoder("windows-1252").decode(buf).split(/\r?\n/).filter(Boolean);
  const cab = linhas.shift().split(";");
  return linhas.map((l) => { const c = l.split(";"); return Object.fromEntries(cab.map((h, i) => [h, c[i] ?? ""])); });
}

const CVM = "https://dados.cvm.gov.br/dados";
const cad = csv(await baixar(`${CVM}/CIA_ABERTA/CAD/DADOS/cad_cia_aberta.csv`, "cad_cia_aberta.csv"));
const nomeComercial = new Map();
for (const c of cad) if (c.SIT === "ATIVO" && c.DENOM_COMERC) nomeComercial.set(c.CNPJ_CIA, c.DENOM_COMERC);

// A classe sai do final do código (padrão da B3). O campo Valor_Mobiliario da CVM às vezes
// discorda (MGLU3 aparece como preferencial classe A), e o código é o que a pessoa vê.
const TIPO_ACAO = (vm, cod) => {
  const fim = cod.match(/\d+$/)[0];
  return { 3: "ON", 4: "PN", 5: "PNA", 6: "PNB", 7: "PN", 8: "PN", 11: "UNT" }[fim] || "";
};
const b3 = new Map(); // código -> [código, nome, tipo, data de referência]
for (const ano of ANOS) {
  let zip;
  try { zip = await baixar(`${CVM}/CIA_ABERTA/DOC/FCA/DADOS/fca_cia_aberta_${ano}.zip`, `fca_cia_aberta_${ano}.zip`); } catch { continue; }
  for (const v of csv(doZip(zip, `fca_cia_aberta_valor_mobiliario_${ano}.csv`))) {
    const cod = v.Codigo_Negociacao.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9]{3}\d{1,2}$/.test(cod) || v.Mercado !== "Bolsa" || v.Data_Fim_Negociacao) continue;
    const tipo = TIPO_ACAO(v.Valor_Mobiliario, cod);
    if (!tipo) continue;
    const velho = b3.get(cod);
    if (velho && velho[3] >= v.Data_Referencia) continue;
    b3.set(cod, [cod, nomeComercial.get(v.CNPJ_Companhia) || v.Nome_Empresarial, tipo, v.Data_Referencia]);
  }
}
const fii = new Map();
for (const ano of ANOS) {
  let zip;
  try { zip = await baixar(`${CVM}/FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_${ano}.zip`, `inf_mensal_fii_${ano}.zip`); } catch { continue; }
  for (const f of csv(doZip(zip, `inf_mensal_fii_geral_${ano}.csv`))) {
    const isin = f.Codigo_ISIN.trim().toUpperCase();
    if (f.Mercado_Negociacao_Bolsa !== "S" || !/^BR[A-Z]{4}CTF\d{3}$/.test(isin)) continue;
    const cod = isin.slice(2, 6) + "11";
    if (b3.has(cod)) continue;
    const velho = fii.get(cod);
    if (velho && velho[3] >= f.Data_Referencia) continue;
    fii.set(cod, [cod, f.Nome_Fundo_Classe, "FII", f.Data_Referencia]);
  }
}

const sec = JSON.parse(await baixar("https://www.sec.gov/files/company_tickers_exchange.json", "company_tickers_exchange.json"));
const iT = sec.fields.indexOf("ticker"), iN = sec.fields.indexOf("name"), iE = sec.fields.indexOf("exchange");
const eua = [];
const vistosEua = new Set();
for (const l of sec.data) {
  const t = String(l[iT] || "").toUpperCase();
  if (!/^(NYSE|Nasdaq|CBOE)$/i.test(l[iE] || "") || !/^[A-Z][A-Z.-]{0,5}$/.test(t) || vistosEua.has(t)) continue;
  vistosEua.add(t);
  eua.push([t.replace(".", "-"), l[iN], "EUA"]);
}

// Escrito à mão: cripto mais conhecidas, ETFs da B3 e câmbio.
const MAO = [
  ["BTC", "Bitcoin", "CRIPTO"], ["ETH", "Ethereum", "CRIPTO"], ["SOL", "Solana", "CRIPTO"], ["USDT", "Tether", "CRIPTO"], ["USDC", "USD Coin", "CRIPTO"],
  ["BNB", "BNB", "CRIPTO"], ["XRP", "XRP", "CRIPTO"], ["ADA", "Cardano", "CRIPTO"], ["DOGE", "Dogecoin", "CRIPTO"], ["TRX", "TRON", "CRIPTO"],
  ["AVAX", "Avalanche", "CRIPTO"], ["DOT", "Polkadot", "CRIPTO"], ["LINK", "Chainlink", "CRIPTO"], ["LTC", "Litecoin", "CRIPTO"], ["POL", "Polygon", "CRIPTO"],
  ["SHIB", "Shiba Inu", "CRIPTO"], ["TON", "Toncoin", "CRIPTO"], ["XLM", "Stellar", "CRIPTO"], ["BCH", "Bitcoin Cash", "CRIPTO"], ["UNI", "Uniswap", "CRIPTO"],
  ["ATOM", "Cosmos", "CRIPTO"],
  ["BOVA11", "iShares Ibovespa", "ETF"], ["IVVB11", "iShares S&P 500", "ETF"], ["SMAL11", "iShares Small Cap", "ETF"], ["HASH11", "Hashdex Nasdaq Crypto Index", "ETF"],
  ["BOVV11", "It Now Ibovespa", "ETF"], ["SPXI11", "It Now S&P 500", "ETF"], ["DIVO11", "It Now IDIV", "ETF"], ["NASD11", "Trend ETF Nasdaq 100", "ETF"],
  ["GOLD11", "Trend ETF LBMA Ouro", "ETF"], ["BITH11", "Hashdex Bitcoin", "ETF"], ["QBTC11", "QR Bitcoin", "ETF"], ["IMAB11", "It Now IMA-B", "ETF"],
  ["B5P211", "It Now IMA-B5 P2", "ETF"], ["FIXA11", "Mirae Renda Fixa Pré", "ETF"], ["XINA11", "Trend ETF MSCI China", "ETF"], ["WRLD11", "Trend ETF Mundo", "ETF"],
  ["BPAC11", "BTG Pactual", "UNT"],
  ["USDBRL", "Dólar comercial", "CAMBIO"], ["EURBRL", "Euro comercial", "CAMBIO"],
];

const lista = [...b3.values(), ...fii.values()].map(([c, n, t]) => [c, n.trim().replace(/\s+/g, " "), t])
  .concat(MAO.filter(([c]) => !b3.has(c)), eua.filter(([c]) => !b3.has(c) && !MAO.some((m) => m[0] === c)));
const saida = {
  v: 1,
  gerado: new Date().toISOString().slice(0, 10),
  fontes: [
    "CVM, dados abertos: Formulário Cadastral, cadastro de companhias abertas e informe mensal de FII (dados.cvm.gov.br), licença ODbL 1.0",
    "SEC, company_tickers_exchange.json (sec.gov), domínio público",
    "Lista escrita à mão pelo Koiward: cripto, ETFs da B3 e câmbio",
  ],
  licenca: "Esta lista é distribuída sob a Open Database License (ODbL) 1.0: https://opendatacommons.org/licenses/odbl/1-0/",
  l: lista,
};
writeFileSync(new URL("../app/ativos.json", import.meta.url), JSON.stringify(saida).replace(/\],\[/g, "],\n["));
console.log(`app/ativos.json: ${b3.size} ações e units, ${fii.size} FII, ${eua.length} EUA, ${MAO.length} à mão; ${lista.length} no total`);
