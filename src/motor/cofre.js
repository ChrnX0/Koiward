// Cofre das chaves da pessoa (chaves de fontes e de IA), dentro do Coordenador
// dela (docs/arquitetura.md, seção 14).
//
// Cifra com AES-GCM. A chave de cifra de cada pessoa é derivada (HKDF) de um
// segredo do Worker + o uid dela: se o banco de uma pessoa vazar, o conteúdo
// não abre sem o segredo do Worker; e a chave de uma pessoa não abre o cofre
// de outra. Usa só o WebCrypto, que existe no Worker e no Node.

const enc = new TextEncoder();
const dec = new TextDecoder();

async function chaveDaPessoa(segredoDoWorker, uid) {
  if (!segredoDoWorker || segredoDoWorker.length < 32) throw new Error("segredo do Worker precisa de 32 caracteres ou mais");
  if (!uid) throw new Error("uid obrigatório");
  const base = await crypto.subtle.importKey("raw", enc.encode(segredoDoWorker), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: enc.encode("tickwell-cofre-v1"), info: enc.encode(uid) },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** Cifra um texto. Devolve "v1.<iv>.<cifrado>" em base64url. */
export async function cifrar(texto, { segredoDoWorker, uid, contexto }) {
  if (!contexto) throw new Error("contexto obrigatório (ex.: o id da fonte)");
  const k = await chaveDaPessoa(segredoDoWorker, uid);
  const iv = crypto.getRandomValues(new Uint8Array(12)); // um número novo a cada cifra
  // `contexto` (ex.: o id da fonte) vai como dado autenticado: o texto cifrado
  // de uma fonte não pode ser trocado de lugar com o de outra.
  const c = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(contexto) }, k, enc.encode(texto));
  return `v1.${b64(iv)}.${b64(new Uint8Array(c))}`;
}

export async function decifrar(guardado, { segredoDoWorker, uid, contexto }) {
  if (!contexto) throw new Error("contexto obrigatório (ex.: o id da fonte)");
  const [versao, iv, c] = String(guardado).split(".");
  if (versao !== "v1" || !iv || !c) throw new Error("formato do cofre desconhecido");
  const k = await chaveDaPessoa(segredoDoWorker, uid);
  try {
    const t = await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64(iv), additionalData: enc.encode(contexto) }, k, deB64(c));
    return dec.decode(t);
  } catch {
    throw new Error("não foi possível abrir: segredo, pessoa ou contexto errado");
  }
}

function b64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function deB64(texto) {
  const s = atob(texto.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
