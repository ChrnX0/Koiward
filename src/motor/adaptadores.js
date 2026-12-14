// Fichas de fontes: cada fonte de dados é descrita por uma ficha (JSON), sem
// código. Um executor só lê qualquer ficha (docs/arquitetura.md, seção 10).
//
// Por que fichas e não código: uma ficha nova (escrita por uma pessoa ou
// proposta pela IA) não consegue fazer nada além de buscar um preço num
// endereço conferido. Código novo poderia fazer qualquer coisa.
//
// Exemplo de ficha HTTP:
// {
//   "id": "brapi-cotacao", "tipo": "http", "docs": "https://brapi.dev/docs",
//   "http": { "url": "https://brapi.dev/api/quote/{ativo}" },
//   "chave": { "onde": "query", "nome": "token" },
//   "resposta": { "lista": "results", "preco": "regularMarketPrice",
//                 "hora": "regularMarketTime", "formatoHora": "iso", "moeda": "currency" },
//   "tipos": ["cotacao"], "mercados": ["B3"], "atrasoDeclaradoMs": 1800000,
//   "licenca": { "redistribuir": false, "escopo": "usuario" }, "cota": { "porDia": 47 }
// }
// Campo opcional "ativos": a lista do que a fonte cobre, com o código do app e
// o código da fonte, ex.: { "BTC": "btc-bitcoin" }. Com ele, a fonte só é
// chamada para esses ativos, e a marca {ativo} recebe o código da fonte.
// Ficha MCP: troca "http" por { "mcp": { "servidor": "https://...", "ferramenta": "...",
//   "argumentos": { "ticker": "{ativo}" } } }.


import { hostPermitido } from "./seguranca-mcp.js";

// Ferramentas MCP numa ficha: só nomes de leitura (lista de permitidos) e,
// por garantia, nenhuma palavra de ordem ou dinheiro (lista de proibidos).
const FERRAMENTA_LEITURA = /^(get|list|search|quote|read|fetch|lookup|consultar|buscar|listar|obter|ler)[_-]/i;
const PALAVRA_PROIBIDA = new Set(["order", "orders", "ordem", "trade", "buy", "sell", "compra", "venda", "transfer", "withdraw",
  "saque", "send", "enviar", "cancel", "place", "stake", "unstake", "convert", "pay", "pagar", "close", "liquidate", "exercise",
  "swap", "wrap", "mint", "deploy", "redeem", "resgatar", "aplicar", "deposit", "position", "positions"]);
// Hospedagens onde cada subdomínio é de um dono diferente: aí só vale o mesmo endereço exato.
const HOSPEDAGEM_COMPARTILHADA = ["github.io", "gitbook.io", "readme.io", "vercel.app", "netlify.app", "workers.dev",
  "pages.dev", "herokuapp.com", "web.app", "firebaseapp.com", "azurewebsites.net", "cloudfront.net", "onrender.com",
  "fly.dev", "glitch.me", "repl.co", "ngrok.io", "ngrok-free.app", "blogspot.com", "wordpress.com", "notion.site"];
const CAMINHO = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/;
const ATIVO = /^[A-Za-z0-9.\-^=_]{1,24}$/;
export const MERCADOS = ["B3", "EUA", "Cripto", "Cambio"];
const FORMATOS_HORA = ["iso", "epoch_s", "epoch_ms", "dd/mm/aaaa"];

/** Confere uma ficha. Devolve a lista de problemas (vazia = ficha boa). */
export function validarFicha(f) {
  const erros = [];
  if (!f || typeof f !== "object") return ["ficha não é um objeto"];
  if (!/^[a-z0-9-]{2,40}$/.test(f.id ?? "")) erros.push("id deve ter letras minúsculas, números e hífen");
  if (!["http", "mcp"].includes(f.tipo)) erros.push("tipo deve ser http ou mcp");

  const docs = lerUrl(f.docs);
  if (!docs) erros.push("docs deve ser um endereço https");

  let endereco;
  if (f.tipo === "http") {
    endereco = lerUrl(f.http?.url?.replaceAll("{ativo}", "X"));
    if (!endereco) erros.push("http.url deve ser um endereço https");
    const marcas = (f.http?.url ?? "").match(/\{[^}]*\}/g) ?? [];
    if (marcas.some((m) => m !== "{ativo}")) erros.push("http.url só aceita a marca {ativo}");
    if (f.http?.metodo && f.http.metodo !== "GET") erros.push("só GET: uma ficha só lê");
  }
  if (f.tipo === "mcp") {
    endereco = lerUrl(f.mcp?.servidor);
    if (!endereco) erros.push("mcp.servidor deve ser um endereço https");
    if (!f.mcp?.ferramenta) erros.push("mcp.ferramenta é obrigatória");
    else if (!ferramentaDeLeitura(f.mcp.ferramenta)) erros.push(`ferramenta proibida numa ficha (só leitura): ${f.mcp.ferramenta}`);
    for (const v of Object.values(f.mcp?.argumentos ?? {})) {
      if (typeof v === "string" && /\{[^}]*\}/.test(v) && v !== "{ativo}") erros.push("argumentos só aceitam a marca {ativo}");
    }
  }
  if (endereco && !hostPermitido(endereco.hostname)) erros.push(`endereço não permitido numa ficha (IP, localhost ou rede interna): ${endereco.hostname}`);
  if (docs && endereco && !mesmoDominio(docs.hostname, endereco.hostname)) {
    erros.push(`o endereço (${endereco.hostname}) não é do mesmo domínio da documentação (${docs.hostname})`);
  }
  if (f.resposta?.escala !== undefined) {
    // Só potência de 10 (centavos para reais, por exemplo). Outro número mudaria todos os preços.
    const e = f.resposta.escala;
    if (!(e > 0) || !Number.isInteger(Math.round(Math.log10(e) * 1e9) / 1e9)) erros.push("resposta.escala só aceita potência de 10");
  }

  const chave = f.chave ?? { onde: "nenhuma" };
  if (!["nenhuma", "query", "header", "bearer"].includes(chave.onde)) erros.push("chave.onde inválido");
  if (["query", "header"].includes(chave.onde) && !/^[A-Za-z0-9_-]{1,40}$/.test(chave.nome ?? "")) erros.push("chave.nome inválido");

  const r = f.resposta ?? {};
  for (const campo of ["preco", "hora"]) {
    if (!CAMINHO.test(r[campo] ?? "")) erros.push(`resposta.${campo} deve ser um caminho (ex.: results.0.preco)`);
  }
  if (r.lista && !CAMINHO.test(r.lista)) erros.push("resposta.lista inválida");
  if (r.campoAtivo && !CAMINHO.test(r.campoAtivo)) erros.push("resposta.campoAtivo inválido");
  if (!r.moeda && !r.moedaFixa) erros.push("resposta precisa de moeda ou moedaFixa");
  if (!FORMATOS_HORA.includes(r.formatoHora)) erros.push(`resposta.formatoHora deve ser ${FORMATOS_HORA.join(", ")}`);

  if (f.ativos !== undefined) {
    const pares = f.ativos && typeof f.ativos === "object" && !Array.isArray(f.ativos) ? Object.entries(f.ativos) : null;
    if (!pares || !pares.length || pares.length > 200) erros.push("ativos deve ser um objeto com 1 a 200 pares");
    else if (pares.some(([app, fonte]) => !/^[A-Z0-9.\-^=_]{1,24}$/.test(app) || typeof fonte !== "string" || !ATIVO.test(fonte))) {
      erros.push("ativos: código do app em maiúsculas e código da fonte com letras, números, ponto ou hífen");
    }
  }

  if (!Array.isArray(f.tipos) || !f.tipos.length) erros.push("tipos é obrigatório");
  if (f.mercados !== undefined && (!Array.isArray(f.mercados) || f.mercados.some((m) => !MERCADOS.includes(m)))) {
    erros.push(`mercados só aceita ${MERCADOS.join(", ")}`);
  }
  if (!Number.isFinite(f.atrasoDeclaradoMs) || f.atrasoDeclaradoMs < 0) erros.push("atrasoDeclaradoMs inválido");
  if (!f.licenca || typeof f.licenca.redistribuir !== "boolean") erros.push("licenca.redistribuir é obrigatório");
  if (f.licenca?.comercial !== undefined && typeof f.licenca.comercial !== "boolean") erros.push("licenca.comercial deve ser true ou false");
  if (f.licenca?.atribuicao !== undefined && !(typeof f.licenca.atribuicao === "string" && f.licenca.atribuicao.length <= 120)) {
    erros.push("licenca.atribuicao deve ser um texto de até 120 letras");
  }
  return erros;
}

/**
 * Busca o preço de um ativo usando a ficha.
 * @param ctx.chave        a chave da pessoa (decifrada só para esta chamada)
 * @param ctx.fetch        o fetch (nos testes, um falso)
 * @param ctx.chamarMcp    (servidor, ferramenta, argumentos) => resultado da ferramenta
 * @param ctx.agora        para recusar hora do futuro
 */
export async function executarFicha(f, ativo, { chave, fetch = globalThis.fetch, chamarMcp, agora = Date.now() } = {}) {
  const erros = validarFicha(f);
  if (erros.length) throw new Error(`ficha inválida: ${erros.join("; ")}`);
  if (!ATIVO.test(ativo)) throw new Error("código de ativo inválido");
  // Com a lista "ativos", a fonte só cobre o que está nela, e com o código dela.
  // Object.hasOwn: "toString" e afins não contam como ativo da lista.
  if (f.ativos && !Object.hasOwn(f.ativos, ativo.toUpperCase())) throw new Error("esta fonte não cobre este ativo");
  const codigo = f.ativos ? f.ativos[ativo.toUpperCase()] : ativo;

  let corpo;
  if (f.tipo === "http") {
    const url = new URL(f.http.url.replaceAll("{ativo}", encodeURIComponent(codigo)));
    const cabecalhos = { accept: "application/json" };
    const c = f.chave ?? { onde: "nenhuma" };
    if (c.onde !== "nenhuma" && !chave) throw new Error("esta fonte precisa de chave");
    if (c.onde === "query") url.searchParams.set(c.nome, chave);
    if (c.onde === "header") cabecalhos[c.nome] = chave;
    if (c.onde === "bearer") cabecalhos.authorization = `Bearer ${chave}`;
    // redirect "manual": um redirecionamento poderia levar a chave para outro endereço.
    const resp = await fetch(url, { method: "GET", headers: cabecalhos, redirect: "manual" });
    if (resp.type === "opaqueredirect" || (resp.status >= 300 && resp.status < 400)) throw new Error(`redirecionamento recusado (HTTP ${resp.status})`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    corpo = await resp.json();
  } else {
    if (!chamarMcp) throw new Error("sem cliente MCP");
    // Se o cliente MCP trouxe a descrição da ferramenta, ela precisa se declarar só de leitura.
    if (f.mcp.anotacoes && (f.mcp.anotacoes.readOnlyHint !== true || f.mcp.anotacoes.destructiveHint === true)) {
      throw new Error("a ferramenta MCP não se declara só de leitura");
    }
    const args = Object.fromEntries(Object.entries(f.mcp.argumentos ?? {})
      .map(([k, v]) => [k, v === "{ativo}" ? codigo : v]));
    const res = await chamarMcp(f.mcp.servidor, f.mcp.ferramenta, args);
    if (res?.isError) throw new Error("a ferramenta MCP devolveu erro");
    // Resultado MCP: usa o conteúdo estruturado; senão, o primeiro texto em JSON.
    corpo = res?.structuredContent ?? JSON.parse(res?.content?.find((c) => c.type === "text")?.text ?? "null");
  }

  const r = f.resposta;
  let item = corpo;
  if (r.lista) {
    const lista = pegar(corpo, r.lista);
    if (!Array.isArray(lista) || !lista.length) throw new Error("resposta sem a lista esperada");
    item = r.campoAtivo ? lista.find((x) => String(pegar(x, r.campoAtivo)).toUpperCase() === String(codigo).toUpperCase()) : lista[0];
    if (!item) throw new Error("ativo não veio na resposta");
  }
  const preco = Number(pegar(item, r.preco)) * (r.escala ?? 1);
  if (!(preco > 0)) throw new Error("preço ausente ou inválido na resposta");
  const tsBolsa = lerHora(pegar(item, r.hora), r.formatoHora);
  if (!Number.isFinite(tsBolsa)) throw new Error("hora ausente ou inválida na resposta");
  if (tsBolsa > agora + 5 * 60_000) throw new Error("hora no futuro: relógio da fonte errado");
  const moeda = r.moedaFixa ?? pegar(item, r.moeda);
  if (!/^[A-Z]{3}$/.test(moeda ?? "")) throw new Error("moeda ausente ou inválida");
  return { preco, tsBolsa, moeda };
}

/**
 * Quarentena de fontes novas: os números delas não disparam alerta até
 * concordarem com as fontes conhecidas N vezes seguidas (padrão 20).
 * Com `sql`, a contagem fica no banco e sobrevive quando o objeto sai da memória.
 */
export class Quarentena {
  constructor({ necessarias = 20, sql = null } = {}) {
    this.necessarias = necessarias;
    this.sql = sql;
    this.seguidas = new Map(); // fonte -> acertos seguidos (Infinity = liberada)
    if (sql) {
      sql.exec("CREATE TABLE IF NOT EXISTS quarentena (fonte TEXT PRIMARY KEY, seguidas INTEGER NOT NULL, liberada INTEGER NOT NULL DEFAULT 0)");
      for (const l of sql.exec("SELECT * FROM quarentena").toArray()) this.seguidas.set(l.fonte, l.liberada ? Infinity : l.seguidas);
    }
  }
  entrar(id) {
    if (this.seguidas.has(id)) return; // já está (ou já foi liberada): não recomeça sozinha
    this.gravar(id, 0);
  }
  emQuarentena(id) { const n = this.seguidas.get(id); return n !== undefined && n !== Infinity; }
  registrar(id, concordou) {
    if (!this.emQuarentena(id)) return;
    const n = concordou ? this.seguidas.get(id) + 1 : 0;
    this.gravar(id, n >= this.necessarias ? Infinity : n);
  }
  gravar(id, n) {
    this.seguidas.set(id, n);
    this.sql?.exec(
      "INSERT INTO quarentena (fonte, seguidas, liberada) VALUES (?, ?, ?) ON CONFLICT(fonte) DO UPDATE SET seguidas = excluded.seguidas, liberada = excluded.liberada",
      id, n === Infinity ? this.necessarias : n, n === Infinity ? 1 : 0);
  }
}

// --- auxiliares ---------------------------------------------------------------

function lerUrl(texto) {
  try {
    const u = new URL(texto);
    return u.protocol === "https:" && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
}

/** Nome de ferramenta MCP aceito numa ficha: começa como leitura e não tem palavra de ordem ou dinheiro. */
export function ferramentaDeLeitura(nome) {
  if (!FERRAMENTA_LEITURA.test(nome ?? "")) return false;
  return !String(nome).toLowerCase().split(/[^a-z]+/).some((p) => PALAVRA_PROIBIDA.has(p));
}

/**
 * O endereço da API pode receber a chave? Só se for o mesmo endereço da
 * documentação ou um subdomínio da "base" dela, que é o endereço da
 * documentação sem um primeiro pedaço como docs., www., developers. ou api.
 * Em hospedagem compartilhada (github.io, vercel.app...) só vale o mesmo endereço.
 *   docs.exemplo.com.br → api.exemplo.com.br   aceito
 *   minha-api.github.io → atacante.github.io   recusado
 */
export function mesmoDominio(docsHost, apiHost) {
  const d = docsHost.toLowerCase(), a = apiHost.toLowerCase();
  if (d === a) return true;
  const partes = d.split(".");
  const base = ["docs", "www", "developer", "developers", "api", "dev", "dadosabertos"].includes(partes[0]) && partes.length > 2
    ? partes.slice(1).join(".") : d;
  if (HOSPEDAGEM_COMPARTILHADA.some((h) => base === h || base.endsWith(`.${h}`))) return false;
  if (base.split(".").length < 2) return false;
  return a === base || a.endsWith(`.${base}`);
}

/** Uma ficha com escopo "usuario" só vale ligada à pessoa dona da chave. */
export function fichaDaPessoa(ficha, uid) {
  if (!uid) throw new Error("uid obrigatório");
  return { ...ficha, licenca: { ...ficha.licenca, escopo: "usuario", dono: uid } };
}

function pegar(obj, caminho) {
  return caminho.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function lerHora(v, formato) {
  if (v == null) return NaN;
  if (formato === "iso") return Date.parse(v);
  if (formato === "epoch_s") return Number(v) * 1000;
  if (formato === "dd/mm/aaaa") {
    // Só a data, no horário de Brasília (UTC-3, sem horário de verão desde 2019): meia-noite de lá.
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(v));
    return m ? Date.UTC(+m[3], +m[2] - 1, +m[1], 3) : NaN;
  }
  return Number(v);
}
