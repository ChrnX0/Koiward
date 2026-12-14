// Avisos fora do app: notificação no celular e no computador (Web Push).
//
// Como funciona: o app pede permissão, o navegador dá uma "inscrição" (um
// endereço do serviço de push do Google, da Mozilla, da Apple ou da Microsoft,
// mais duas chaves). O Coordenador guarda a inscrição e, quando um alerta
// dispara, manda o texto cifrado para esse endereço. Só o navegador da pessoa
// consegue abrir. Não precisa de conta em serviço nenhum.
//
// Padrões (implementados só com WebCrypto, que existe no Worker e no Node):
//   - RFC 8291: cifra do conteúdo (ECDH P-256 + HKDF + AES-128-GCM, "aes128gcm");
//   - RFC 8292: VAPID, um token ES256 que prova que o aviso vem do Koiward.
// [não verificado] os textos dos RFCs foram seguidos de memória; os testes
// decifram a mensagem como um navegador faria, com a criptografia do Node.

const enc = new TextEncoder();

// Serviços de push aceitos (o endereço da inscrição vem do navegador, mas passa
// pelo app: só estes recebem, para o Worker não ser usado para chamar qualquer lugar).
const SERVICOS = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com",
  "web.push.apple.com", "notify.windows.com", "push.apple.com"];

/** A inscrição que o navegador deu é aceitável? */
export function inscricaoValida(i) {
  let u;
  try { u = new URL(i?.endpoint); } catch { return false; }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  if (!SERVICOS.some((s) => u.hostname === s || u.hostname.endsWith(`.${s}`))) return false;
  const p = i.keys?.p256dh, a = i.keys?.auth;
  try { return deB64(p).length === 65 && deB64(a).length === 16; } catch { return false; }
}

/** Token VAPID (RFC 8292): ES256, audiência = origem do serviço de push. */
export async function tokenVapid(endpoint, { privadaJwk, sujeito, agora }) {
  const chave = await crypto.subtle.importKey("jwk", JSON.parse(privadaJwk), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const cab = b64(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const corpo = b64(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(agora / 1000) + 12 * 3600, sub: sujeito })));
  // WebCrypto já devolve a assinatura no formato do JWT (r || s, 64 bytes).
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, chave, enc.encode(`${cab}.${corpo}`));
  return `${cab}.${corpo}.${b64(new Uint8Array(sig))}`;
}

async function hkdf(salt, ikm, info, bytes) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, bytes * 8));
}

/** Cifra o texto para a inscrição (RFC 8291, um registro só). Devolve o corpo do pedido. */
export async function cifrarParaInscricao(texto, inscricao) {
  const uaPublica = deB64(inscricao.keys.p256dh);
  const segredoAuth = deB64(inscricao.keys.auth);
  // Par de chaves novo a cada aviso (o lado do "servidor de aplicação").
  const par = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublica = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
  const chaveUa = await crypto.subtle.importKey("raw", uaPublica, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: chaveUa }, par.privateKey, 256));

  const infoChave = juntar(enc.encode("WebPush: info\0"), uaPublica, asPublica);
  const ikm = await hkdf(segredoAuth, ecdh, infoChave, 32);
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(sal, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(sal, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  const claro = juntar(enc.encode(texto), new Uint8Array([2])); // 2 = último registro
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, claro));

  const cabecalho = new Uint8Array(16 + 4 + 1 + 65);
  cabecalho.set(sal, 0);
  new DataView(cabecalho.buffer).setUint32(16, 4096); // tamanho do registro
  cabecalho[20] = 65;
  cabecalho.set(asPublica, 21);
  return juntar(cabecalho, cifrado);
}

/**
 * Manda um aviso para uma inscrição. Devolve "ok", "sumiu" (a pessoa desligou;
 * apagar a inscrição) ou "falhou".
 */
export async function enviarAviso(inscricao, dados, { publica, privadaJwk, sujeito, fetch, agora }) {
  if (!inscricaoValida(inscricao)) return "sumiu";
  const corpo = await cifrarParaInscricao(JSON.stringify(dados), inscricao);
  const jwt = await tokenVapid(inscricao.endpoint, { privadaJwk, sujeito, agora });
  const r = await fetch(inscricao.endpoint, {
    method: "POST",
    headers: {
      authorization: `vapid t=${jwt}, k=${publica}`,
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
      ttl: "86400",
      urgency: "high",
    },
    body: corpo,
    redirect: "manual",
  });
  if (r.status === 404 || r.status === 410) return "sumiu";
  return r.ok ? "ok" : "falhou";
}

// --- auxiliares ---------------------------------------------------------------------

function juntar(...partes) {
  const total = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of partes) { total.set(p, i); i += p.length; }
  return total;
}

export function b64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function deB64(texto) {
  const s = atob(String(texto).replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
