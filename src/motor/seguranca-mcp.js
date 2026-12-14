// Segurança dos MCPs de terceiros (servidores MCP que a pessoa liga como fonte).
//
// O que já existia: a ficha só lê (nome de ferramenta de leitura, readOnlyHint),
// o endereço é do mesmo domínio da documentação, nada de redirecionamento, e
// do MCP de fora só sai número (preço, hora, moeda), nunca texto para a IA.
// Toda escrita que uma IA de fora pede pelo MCP do Koiward vira pedido que a
// pessoa confirma no app.
//
// O que este arquivo acrescenta:
//   1. assinatura da definição da ferramenta (SHA-256): a pessoa aprova uma
//      definição; se o servidor trocar a descrição, o esquema ou as anotações,
//      a fonte congela até ela aprovar de novo ("rug pull" de MCP);
//   2. endereços proibidos (IP, localhost, rede interna) e, se configurada,
//      uma lista de domínios permitidos para servidores MCP;
//   3. máscara de tokens e chaves em mensagens de erro que voltam ao app ou a
//      uma IA de fora (um servidor pode ecoar a chave da pessoa num erro).
// A marca de "sessão contaminada" fica no Coordenador (precisa do banco).

/** SHA-256 (hex) da definição da ferramenta, com as chaves em ordem fixa. */
export async function assinaturaDaFerramenta(def) {
  const essencial = {
    name: def?.name ?? null,
    description: def?.description ?? null,
    inputSchema: def?.inputSchema ?? null,
    outputSchema: def?.outputSchema ?? null,
    annotations: def?.annotations ?? null,
  };
  const bytes = new TextEncoder().encode(canonico(essencial));
  const h = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function canonico(v) {
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/**
 * Endereço que uma ficha pode usar. Nunca IP, localhost ou nome de rede
 * interna (o Worker não deve ser usado para sondar a rede de ninguém).
 * Com `permitidos` (lista de domínios), o host precisa ser um deles ou subdomínio.
 */
export function hostPermitido(host, permitidos = []) {
  const h = String(host ?? "").toLowerCase().replace(/\.$/, "");
  if (!h || !h.includes(".")) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.startsWith("[") || h.includes(":")) return false; // IPv4 e IPv6
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain)$/.test(h)) return false;
  const lista = permitidos.map((d) => String(d).trim().toLowerCase()).filter(Boolean);
  if (!lista.length) return true;
  return lista.some((d) => h === d || h.endsWith(`.${d}`));
}

/** Lê a lista de domínios permitidos de uma variável do Worker ("a.com, b.com"). */
export function listaDeDominios(texto) {
  return String(texto ?? "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);
}

const MASCARA = "••••";

/**
 * Esconde segredos num texto que vai sair (erro, motivo de falha).
 * `segredos`: valores exatos conhecidos (a chave da pessoa); os demais são
 * reconhecidos pelo formato. Não é para usar em dados (preço, id), só em mensagens.
 */
export function mascarar(texto, segredos = []) {
  let t = String(texto ?? "");
  for (const s of segredos) {
    if (typeof s === "string" && s.length >= 6) t = t.split(s).join(MASCARA);
  }
  return t
    .replace(/\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{8,}/gi, `$1 ${MASCARA}`)
    .replace(/\b(kw[icpar])\.[A-Za-z0-9._-]{8,}/g, `$1.${MASCARA}`) // tokens do próprio Koiward
    .replace(/\b(sk|pk|rk)-(ant-)?[A-Za-z0-9_-]{12,}/g, `$1-${MASCARA}`) // chaves de IA e de pagamento
    .replace(/\bCG-[A-Za-z0-9]{10,}/g, `CG-${MASCARA}`) // CoinGecko
    .replace(/\b(gh[pousr]_)[A-Za-z0-9]{20,}/g, `$1${MASCARA}`) // GitHub
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, MASCARA) // JWT
    .replace(/((?:api[_-]?key|apikey|access[_-]?token|token|key|chave|senha|password|secret|auth)["']?\s*[=:]\s*["']?)[^\s&"',;}]{4,}/gi, `$1${MASCARA}`)
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, MASCARA); // tira qualquer sequência longa que pareça chave
}
