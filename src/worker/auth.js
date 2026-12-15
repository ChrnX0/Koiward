// Login com Google pelo Firebase: o app manda o "ID token" do Firebase e o
// Worker confere se ele é verdadeiro antes de saber quem é a pessoa (uid).
//
// Regras do Firebase (verificado em 12/12/2026 na página "Verify ID Tokens"):
// - cabeçalho: alg = RS256; kid = uma das chaves públicas publicadas pelo Google;
// - exp no futuro; iat e auth_time no passado;
// - aud = id do projeto Firebase; iss = https://securetoken.google.com/<projeto>;
// - sub não vazio: é o uid da pessoa;
// - chaves em CHAVES_GOOGLE (certificados X.509), guardadas pelo tempo do
//   Cache-Control: max-age da resposta.

export const CHAVES_GOOGLE = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
const FOLGA_S = 60; // tolerância de relógio

let cache = { ate: 0, chaves: null };

/** Busca as chaves públicas do Google (com cache). `fetch` pode ser trocado nos testes. */
export async function chavesDoGoogle({ fetch = globalThis.fetch, agora = Date.now() } = {}) {
  if (cache.chaves && agora < cache.ate) return cache.chaves;
  const resp = await fetch(CHAVES_GOOGLE);
  if (!resp.ok) throw new Error(`chaves do Google indisponíveis (HTTP ${resp.status})`);
  const certificados = await resp.json(); // { kid: "-----BEGIN CERTIFICATE-----..." }
  const chaves = new Map();
  for (const [kid, pem] of Object.entries(certificados)) chaves.set(kid, await chaveDoCertificado(pem));
  const maxAge = Number(/max-age=(\d+)/.exec(resp.headers?.get?.("cache-control") ?? "")?.[1] ?? 3600);
  cache = { ate: agora + maxAge * 1000, chaves };
  return chaves;
}

export function limparCacheDeChaves() {
  cache = { ate: 0, chaves: null };
}

/**
 * Confere o token e devolve { uid, email, emailVerificado }. Lança erro se qualquer regra falhar.
 * @param obterChaves  async () => Map(kid -> CryptoKey)
 */
export async function conferirToken(token, { projeto, obterChaves, agora = Date.now() }) {
  if (!projeto) throw new Error("FIREBASE_PROJECT_ID não configurado");
  const partes = String(token ?? "").split(".");
  if (partes.length !== 3) throw new Error("token malformado");
  const cab = jsonDe(partes[0]);
  const dados = jsonDe(partes[1]);
  if (cab.alg !== "RS256") throw new Error("algoritmo do token não aceito");
  const chave = (await obterChaves()).get(cab.kid);
  if (!chave) throw new Error("chave do token desconhecida");
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", chave, bytesDe(partes[2]), new TextEncoder().encode(`${partes[0]}.${partes[1]}`));
  if (!ok) throw new Error("assinatura do token inválida");

  const s = Math.floor(agora / 1000);
  if (!(dados.exp > s - FOLGA_S)) throw new Error("token vencido");
  if (!(dados.iat <= s + FOLGA_S)) throw new Error("token emitido no futuro");
  if (!(dados.auth_time <= s + FOLGA_S)) throw new Error("login no futuro");
  if (dados.aud !== projeto) throw new Error("token de outro projeto");
  if (dados.iss !== `https://securetoken.google.com/${projeto}`) throw new Error("emissor do token errado");
  if (typeof dados.sub !== "string" || !dados.sub || dados.sub.length > 128) throw new Error("token sem uid");
  return { uid: dados.sub, email: dados.email ?? null, emailVerificado: dados.email_verified === true };
}

/**
 * Tira a chave pública de um certificado X.509 (PEM). O WebCrypto não lê
 * certificado, só a chave ("spki"), então percorremos a estrutura DER:
 * Certificado → tbsCertificate → [versão], série, algoritmo, emissor,
 * validade, titular, **chave pública**.
 */
export async function chaveDoCertificado(pem) {
  const der = bytesDePem(pem);
  const cert = lerTLV(der, 0);
  const tbs = lerTLV(der, cert.inicio);
  let pos = tbs.inicio;
  let campo = lerTLV(der, pos);
  if (der[pos] === 0xa0) { pos = campo.fim; campo = lerTLV(der, pos); } // versão (opcional)
  for (let i = 0; i < 5; i++) { pos = campo.fim; campo = lerTLV(der, pos); } // série, alg., emissor, validade, titular
  const spki = der.slice(pos, campo.fim);
  return crypto.subtle.importKey("spki", spki, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
}

// Lê um elemento DER (tipo, tamanho, conteúdo) que começa em `pos`.
function lerTLV(der, pos) {
  let tam = der[pos + 1];
  let inicio = pos + 2;
  if (tam & 0x80) {
    const n = tam & 0x7f;
    tam = 0;
    for (let i = 0; i < n; i++) tam = tam * 256 + der[pos + 2 + i];
    inicio = pos + 2 + n;
  }
  if (inicio + tam > der.length) throw new Error("certificado malformado");
  return { inicio, fim: inicio + tam };
}

function bytesDePem(pem) {
  const b64 = String(pem).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function bytesDe(b64url) {
  const b64 = b64url.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
}

function jsonDe(b64url) {
  try {
    return JSON.parse(new TextDecoder().decode(bytesDe(b64url)));
  } catch {
    throw new Error("token malformado");
  }
}
