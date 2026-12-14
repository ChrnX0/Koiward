// Login OAuth do servidor MCP (docs/arquitetura.md, seção 13, caminho 1).
//
// É o que deixa o Claude, o ChatGPT e outras IAs se ligarem à conta Koiward da
// pessoa sem ela colar token nenhum. Segue a especificação de autorização do MCP
// (versão 2026-07-28, lida via Context7 em 14/12/2026):
//   - metadados do recurso protegido (RFC 9728) e do servidor de autorização (RFC 8414);
//   - PKCE com S256 obrigatório;
//   - cliente identificado por um endereço com os dados dele (Client ID Metadata
//     Document) ou registrado na hora (Dynamic Client Registration, RFC 7591);
//   - token preso ao recurso (parâmetro "resource", RFC 8707).
//
// Tudo é assinado pelo próprio Worker (HMAC com chave derivada do SEGREDO_COFRE),
// então não precisa de banco para códigos e tokens. O que precisa ser lembrado
// (a concessão, para a pessoa poder revogar; o código já usado; a versão do token
// de renovação) fica no Coordenador da pessoa.
//
// A tela de consentimento fica no app (APP_URL/autorizar): lá a pessoa entra com
// o Google e diz sim ou não. O Worker confere o login dela de novo antes de dar o código.

const enc = new TextEncoder();
const MIN = 60_000;
export const ESCOPO = "koiward";
const VIDA = { pedido: 10 * MIN, codigo: 1 * MIN, acesso: 60 * MIN, renovacao: 60 * 24 * 60 * MIN };

// --- assinatura -------------------------------------------------------------------

const chaves = new Map(); // segredo -> chave HMAC (deriva uma vez por instância)

async function chaveHmac(segredo) {
  if (!segredo || segredo.length < 32) throw new Error("segredo do Worker precisa de 32 caracteres ou mais");
  if (!chaves.has(segredo)) {
    const base = await crypto.subtle.importKey("raw", enc.encode(segredo), "HKDF", false, ["deriveKey"]);
    chaves.set(segredo, await crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: enc.encode("koiward-oauth-v1"), info: enc.encode("assinar") },
      base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign", "verify"]));
  }
  return chaves.get(segredo);
}

/**
 * Assina dados com um tipo: "kwi" (cliente registrado), "kwp" (pedido de
 * autorização), "kwc" (código), "kwa" (acesso), "kwr" (renovação).
 * O tipo entra na assinatura: um código não passa por token de acesso.
 */
export async function assinar(tipo, dados, segredo) {
  const corpo = `${tipo}.${b64(enc.encode(JSON.stringify(dados)))}`;
  const sig = await crypto.subtle.sign("HMAC", await chaveHmac(segredo), enc.encode(corpo));
  return `${corpo}.${b64(new Uint8Array(sig))}`;
}

/** Abre um texto assinado do tipo esperado. Lança erro se a assinatura, o tipo ou o prazo não baterem. */
export async function abrir(tipo, texto, segredo, agora) {
  const partes = String(texto ?? "").split(".");
  if (partes.length !== 3 || partes[0] !== tipo) throw new Error("formato inválido");
  const ok = await crypto.subtle.verify("HMAC", await chaveHmac(segredo), deB64(partes[2]), enc.encode(`${partes[0]}.${partes[1]}`));
  if (!ok) throw new Error("assinatura inválida");
  const dados = JSON.parse(new TextDecoder().decode(deB64(partes[1])));
  if (dados.exp !== undefined && !(agora < dados.exp)) throw new Error("vencido");
  return dados;
}

// --- metadados ---------------------------------------------------------------------

export function metadadosRecurso(base) {
  return {
    resource: `${base}/mcp`,
    authorization_servers: [base],
    bearer_methods_supported: ["header"],
    scopes_supported: [ESCOPO],
    resource_name: "Koiward",
  };
}

export function metadadosServidor(base) {
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/autorizar`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/registrar`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [ESCOPO],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}

/** Cabeçalho do 401 do /mcp: diz à IA onde achar como fazer login. */
export function cabecalho401(base) {
  return `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource", scope="${ESCOPO}"`;
}

// --- clientes ----------------------------------------------------------------------

/**
 * Endereço de volta aceito: https, ou http só no próprio computador da pessoa
 * (localhost / 127.0.0.1 / [::1]), que é como apps de desktop recebem o código.
 * Sem pedaço depois de "#" e sem usuário/senha no endereço.
 */
export function enderecoDeVoltaValido(texto) {
  let u;
  try { u = new URL(texto); } catch { return false; }
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}

function nomeLimpo(nome) {
  return String(nome ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 80);
}

/** Registro na hora (RFC 7591): devolve um client_id assinado que já carrega os dados do cliente. */
export async function registrarCliente(corpo, { segredo, agora }) {
  const voltas = corpo?.redirect_uris;
  if (!Array.isArray(voltas) || !voltas.length || voltas.length > 10 || !voltas.every(enderecoDeVoltaValido)) {
    return { status: 400, json: { error: "invalid_redirect_uri", error_description: "redirect_uris precisa de 1 a 10 endereços https (ou http no localhost)" } };
  }
  const metodo = corpo.token_endpoint_auth_method ?? "none";
  if (metodo !== "none") {
    return { status: 400, json: { error: "invalid_client_metadata", error_description: "só clientes públicos (token_endpoint_auth_method none), com PKCE" } };
  }
  const nome = nomeLimpo(corpo.client_name) || "IA sem nome";
  const client_id = await assinar("kwi", { n: nome, r: voltas }, segredo);
  return {
    status: 201,
    json: {
      client_id, client_id_issued_at: Math.floor(agora / 1000), client_name: nome, redirect_uris: voltas,
      token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
    },
  };
}

const cacheDocumentos = new Map(); // endereço -> { ate, cliente }

/**
 * Acha o cliente pelo client_id: assinado por nós (registro na hora) ou um
 * endereço https com o documento de dados do cliente (CIMD).
 * Devolve { id, nome, voltas } ou lança erro.
 */
export async function acharCliente(clientId, { segredo, fetch, agora }) {
  if (String(clientId).startsWith("kwi.")) {
    const d = await abrir("kwi", clientId, segredo, agora);
    return { id: clientId, nome: d.n, voltas: d.r };
  }
  let u;
  try { u = new URL(clientId); } catch { throw new Error("client_id desconhecido"); }
  if (u.protocol !== "https:" || u.pathname === "/" || u.hash || u.username || u.password) throw new Error("client_id precisa ser um endereço https com caminho");

  const guardado = cacheDocumentos.get(clientId);
  if (guardado && guardado.ate > agora) return guardado.cliente;
  // redirect "manual": o documento tem de estar no próprio endereço do client_id.
  const r = await fetch(clientId, { headers: { accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`documento do cliente respondeu ${r.status}`);
  const texto = await r.text();
  if (texto.length > 20_000) throw new Error("documento do cliente grande demais");
  let doc;
  try { doc = JSON.parse(texto); } catch { throw new Error("documento do cliente não é JSON"); }
  if (doc.client_id !== clientId) throw new Error("client_id do documento não bate com o endereço");
  if (!Array.isArray(doc.redirect_uris) || !doc.redirect_uris.length || !doc.redirect_uris.every(enderecoDeVoltaValido)) {
    throw new Error("redirect_uris do documento inválidos");
  }
  const cliente = { id: clientId, nome: nomeLimpo(doc.client_name) || u.hostname, voltas: doc.redirect_uris, dominio: u.hostname };
  cacheDocumentos.set(clientId, { ate: agora + 5 * MIN, cliente });
  return cliente;
}

// --- autorização -------------------------------------------------------------------

function comParametros(endereco, params) {
  const u = new URL(endereco);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) u.searchParams.set(k, v);
  return u.toString();
}

/**
 * GET /oauth/autorizar: confere o pedido da IA e manda a pessoa para a tela de
 * consentimento do app, com o pedido assinado. Erro antes de saber o endereço de
 * volta vira página de erro (nunca redireciona para endereço não conferido).
 */
export async function autorizar(url, { base, appUrl, segredo, fetch, agora }) {
  const p = Object.fromEntries(url.searchParams);
  let cliente;
  try {
    cliente = await acharCliente(p.client_id, { segredo, fetch, agora });
  } catch (e) {
    return { status: 400, texto: `Pedido de login inválido: ${e.message}.` };
  }
  const volta = p.redirect_uri ?? (cliente.voltas.length === 1 ? cliente.voltas[0] : undefined);
  if (!volta || !cliente.voltas.includes(volta)) return { status: 400, texto: "Pedido de login inválido: endereço de volta não registrado para este cliente." };

  const erroPara = (error, descricao) => ({ redirecionar: comParametros(volta, { error, error_description: descricao, state: p.state, iss: base }) });
  if (p.response_type !== "code") return erroPara("unsupported_response_type", "só response_type=code");
  if (p.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(p.code_challenge ?? "")) {
    return erroPara("invalid_request", "PKCE com S256 é obrigatório");
  }
  const recurso = p.resource ?? `${base}/mcp`;
  if (recurso !== `${base}/mcp` && recurso !== base) return erroPara("invalid_target", "este servidor só emite token para o próprio /mcp");
  if (p.scope && !p.scope.split(" ").every((s) => s === ESCOPO)) return erroPara("invalid_scope", `escopo aceito: ${ESCOPO}`);

  const pedido = await assinar("kwp", {
    cid: cliente.id, n: cliente.nome, d: cliente.dominio ?? null, ru: volta, cc: p.code_challenge, st: p.state ?? null,
    res: `${base}/mcp`, exp: agora + VIDA.pedido,
  }, segredo);
  return { redirecionar: `${appUrl}/autorizar#pedido=${encodeURIComponent(pedido)}` };
}

/**
 * POST /oauth/aprovar (vem da tela do app, com o login da pessoa já conferido).
 * `registrarConcessao()` grava no Coordenador dela e devolve o id da concessão.
 */
export async function aprovar(corpo, { uid, base, segredo, agora, registrarConcessao }) {
  let p;
  try { p = await abrir("kwp", corpo?.pedido, segredo, agora); } catch (e) {
    return { status: 400, json: { erro: `pedido de login ${e.message}; peça para a IA começar de novo` } };
  }
  if (corpo.aprovar !== true) {
    return { status: 200, json: { redirecionar: comParametros(p.ru, { error: "access_denied", state: p.st, iss: base }) } };
  }
  const gid = await registrarConcessao({ cliente: p.cid, nome: p.n });
  const jti = crypto.randomUUID();
  const code = await assinar("kwc", { uid, gid, cid: p.cid, ru: p.ru, cc: p.cc, res: p.res, jti, exp: agora + VIDA.codigo }, segredo);
  return { status: 200, json: { redirecionar: comParametros(p.ru, { code, state: p.st, iss: base }) } };
}

async function sha256b64(texto) {
  return b64(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(texto))));
}

async function emitirTokens({ uid, gid, cid, res, ver }, { segredo, agora }) {
  return {
    access_token: await assinar("kwa", { uid, gid, cid, aud: res, exp: agora + VIDA.acesso }, segredo),
    token_type: "Bearer",
    expires_in: VIDA.acesso / 1000,
    refresh_token: await assinar("kwr", { uid, gid, cid, res, ver, exp: agora + VIDA.renovacao }, segredo),
    scope: ESCOPO,
  };
}

/**
 * POST /oauth/token (formulário). `coordenador(uid)` devolve as funções do
 * Coordenador da pessoa: usarCodigo({ jti, gid }) e renovar({ gid, ver }).
 */
export async function token(form, { base, segredo, agora, coordenador }) {
  const g = form.get("grant_type");
  const falha = (error, descricao) => ({ status: 400, json: { error, error_description: descricao } });
  try {
    if (g === "authorization_code") {
      const c = await abrir("kwc", form.get("code"), segredo, agora);
      if (form.get("client_id") !== c.cid) return falha("invalid_grant", "o código é de outro cliente");
      if (form.get("redirect_uri") !== null && form.get("redirect_uri") !== c.ru) return falha("invalid_grant", "endereço de volta diferente");
      const verificador = form.get("code_verifier") ?? "";
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verificador) || (await sha256b64(verificador)) !== c.cc) return falha("invalid_grant", "PKCE não confere");
      const recurso = form.get("resource");
      if (recurso !== null && recurso !== c.res && recurso !== base) return falha("invalid_target", "recurso diferente do pedido");
      const { ver } = await coordenador(c.uid).usarCodigo({ jti: c.jti, gid: c.gid, ate: c.exp });
      return { status: 200, json: await emitirTokens({ ...c, ver }, { segredo, agora }) };
    }
    if (g === "refresh_token") {
      const r = await abrir("kwr", form.get("refresh_token"), segredo, agora);
      if (form.get("client_id") !== null && form.get("client_id") !== r.cid) return falha("invalid_grant", "o token é de outro cliente");
      const { ver } = await coordenador(r.uid).renovar({ gid: r.gid, ver: r.ver });
      return { status: 200, json: await emitirTokens({ ...r, ver }, { segredo, agora }) };
    }
    return falha("unsupported_grant_type", "use authorization_code ou refresh_token");
  } catch (e) {
    return falha("invalid_grant", e.message);
  }
}

/** Confere um token de acesso do /mcp. Devolve { uid, gid } ou lança erro. */
export async function conferirAcesso(textoToken, { base, segredo, agora }) {
  const d = await abrir("kwa", textoToken, segredo, agora);
  if (d.aud !== `${base}/mcp`) throw new Error("token de outro recurso");
  return { uid: d.uid, gid: d.gid };
}

// --- auxiliares ---------------------------------------------------------------------

function b64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function deB64(texto) {
  const s = atob(String(texto).replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
