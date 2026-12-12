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
// Ficha MCP: troca "http" por { "mcp": { "servidor": "https://...", "ferramenta": "...",
//   "argumentos": { "ticker": "{ativo}" } } }.

// Nomes de ferramentas MCP que mexem em dinheiro ou na conta: nunca entram numa ficha.
const FERRAMENTA_PROIBIDA = /(order|ordem|trade|buy|sell|compra|venda|transfer|withdraw|saque|send|envi|cancel|place|stake|convert|pay|pag)/i;
const CAMINHO = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/;
const ATIVO = /^[A-Za-z0-9.\-^=_]{1,24}$/;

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
    else if (FERRAMENTA_PROIBIDA.test(f.mcp.ferramenta)) erros.push(`ferramenta proibida numa ficha: ${f.mcp.ferramenta}`);
    for (const v of Object.values(f.mcp?.argumentos ?? {})) {
      if (typeof v === "string" && /\{[^}]*\}/.test(v) && v !== "{ativo}") erros.push("argumentos só aceitam a marca {ativo}");
    }
  }
  if (docs && endereco && !mesmoDominio(docs.hostname, endereco.hostname)) {
    erros.push(`o endereço (${endereco.hostname}) não é do mesmo domínio da documentação (${docs.hostname})`);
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
  if (!["iso", "epoch_s", "epoch_ms"].includes(r.formatoHora)) erros.push("resposta.formatoHora deve ser iso, epoch_s ou epoch_ms");

  if (!Array.isArray(f.tipos) || !f.tipos.length) erros.push("tipos é obrigatório");
  if (!Number.isFinite(f.atrasoDeclaradoMs) || f.atrasoDeclaradoMs < 0) erros.push("atrasoDeclaradoMs inválido");
  if (!f.licenca || typeof f.licenca.redistribuir !== "boolean") erros.push("licenca.redistribuir é obrigatório");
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

  let corpo;
  if (f.tipo === "http") {
    const url = new URL(f.http.url.replaceAll("{ativo}", encodeURIComponent(ativo)));
    const cabecalhos = { accept: "application/json" };
    const c = f.chave ?? { onde: "nenhuma" };
    if (c.onde !== "nenhuma" && !chave) throw new Error("esta fonte precisa de chave");
    if (c.onde === "query") url.searchParams.set(c.nome, chave);
    if (c.onde === "header") cabecalhos[c.nome] = chave;
    if (c.onde === "bearer") cabecalhos.authorization = `Bearer ${chave}`;
    const resp = await fetch(url, { method: "GET", headers: cabecalhos });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    corpo = await resp.json();
  } else {
    if (!chamarMcp) throw new Error("sem cliente MCP");
    const args = Object.fromEntries(Object.entries(f.mcp.argumentos ?? {})
      .map(([k, v]) => [k, v === "{ativo}" ? ativo : v]));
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
    item = r.campoAtivo ? lista.find((x) => String(pegar(x, r.campoAtivo)).toUpperCase() === ativo.toUpperCase()) : lista[0];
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
 */
export class Quarentena {
  constructor({ necessarias = 20 } = {}) {
    this.necessarias = necessarias;
    this.seguidas = new Map(); // fonte -> acertos seguidos
    this.liberadas = new Set();
  }
  entrar(id) { this.seguidas.set(id, 0); this.liberadas.delete(id); }
  emQuarentena(id) { return this.seguidas.has(id) && !this.liberadas.has(id); }
  registrar(id, concordou) {
    if (!this.emQuarentena(id)) return;
    const n = concordou ? this.seguidas.get(id) + 1 : 0;
    this.seguidas.set(id, n);
    if (n >= this.necessarias) this.liberadas.add(id);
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

// Mesmo domínio registrável: compara as duas últimas partes (brapi.dev) ou as
// três quando a penúltima é genérica num país (exemplo.com.br).
export function mesmoDominio(a, b) {
  const base = (h) => {
    const p = h.toLowerCase().split(".");
    const generico = ["com", "net", "org", "gov", "edu", "co"].includes(p[p.length - 2]) && p[p.length - 1].length === 2;
    return p.slice(generico ? -3 : -2).join(".");
  };
  return base(a) === base(b);
}

function pegar(obj, caminho) {
  return caminho.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function lerHora(v, formato) {
  if (v == null) return NaN;
  if (formato === "iso") return Date.parse(v);
  if (formato === "epoch_s") return Number(v) * 1000;
  return Number(v);
}
