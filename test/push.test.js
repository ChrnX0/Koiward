// Avisos no celular (Web Push): a mensagem sai cifrada para a inscrição do
// navegador e assinada com VAPID. O teste faz o papel do navegador e do serviço
// de push, com a criptografia do Node (createECDH, hkdfSync, createDecipheriv).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createECDH, createDecipheriv, hkdfSync, randomBytes, generateKeyPairSync, createPublicKey, verify } from "node:crypto";
import { cifrarParaInscricao, tokenVapid, enviarAviso, inscricaoValida } from "../src/worker/push.js";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

const agora = Date.UTC(2026, 11, 14, 19, 0);

function navegador() {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const auth = randomBytes(16);
  return {
    ua, auth,
    inscricao: { endpoint: "https://fcm.googleapis.com/fcm/send/abc123", keys: { p256dh: ua.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } },
  };
}

/** O que o navegador faz ao receber (RFC 8291), escrito à parte com o Node. */
function decifrar(corpo, { ua, auth }) {
  const b = Buffer.from(corpo);
  const sal = b.subarray(0, 16);
  const rs = b.readUInt32BE(16);
  const idlen = b[20];
  const asPublica = b.subarray(21, 21 + idlen);
  const cifrado = b.subarray(21 + idlen);
  assert.equal(rs, 4096);
  const ecdh = ua.computeSecret(asPublica);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), asPublica]);
  const ikm = Buffer.from(hkdfSync("sha256", ecdh, auth, info, 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, sal, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, sal, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(cifrado.subarray(cifrado.length - 16));
  const claro = Buffer.concat([d.update(cifrado.subarray(0, cifrado.length - 16)), d.final()]);
  assert.equal(claro[claro.length - 1], 2); // marca de último registro
  return claro.subarray(0, claro.length - 1).toString();
}

function chavesVapid() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = privateKey.export({ format: "jwk" });
  const publica = Buffer.from(publicKey.export({ format: "der", type: "spki" })).subarray(-65).toString("base64url");
  return { privadaJwk: JSON.stringify(jwk), publica, publicKey };
}

test("o navegador decifra o aviso; cada aviso usa chave e sal novos", async () => {
  const nav = navegador();
  const a = await cifrarParaInscricao('{"titulo":"PETR4 passou de 40"}', nav.inscricao);
  const b = await cifrarParaInscricao('{"titulo":"PETR4 passou de 40"}', nav.inscricao);
  assert.equal(decifrar(a, nav), '{"titulo":"PETR4 passou de 40"}');
  assert.notDeepEqual(Buffer.from(a).subarray(0, 16), Buffer.from(b).subarray(0, 16));
  const outro = navegador();
  assert.throws(() => decifrar(a, outro)); // só o navegador dono abre
});

test("VAPID: token ES256 com a origem do serviço de push, assinatura confere", async () => {
  const v = chavesVapid();
  const jwt = await tokenVapid("https://fcm.googleapis.com/fcm/send/abc", { privadaJwk: v.privadaJwk, sujeito: "https://koiward.com", agora });
  const [cab, corpo, sig] = jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(cab, "base64url")), { typ: "JWT", alg: "ES256" });
  const c = JSON.parse(Buffer.from(corpo, "base64url"));
  assert.equal(c.aud, "https://fcm.googleapis.com");
  assert.equal(c.sub, "https://koiward.com");
  assert.ok(c.exp > agora / 1000);
  assert.ok(verify("sha256", Buffer.from(`${cab}.${corpo}`), { key: v.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url")));
});

test("só serviços de push conhecidos e chaves do tamanho certo", () => {
  const { inscricao } = navegador();
  assert.equal(inscricaoValida(inscricao), true);
  assert.equal(inscricaoValida({ ...inscricao, endpoint: "https://web.push.apple.com/QG9" }), true);
  assert.equal(inscricaoValida({ ...inscricao, endpoint: "https://atacante.exemplo/push" }), false);
  assert.equal(inscricaoValida({ ...inscricao, endpoint: "http://fcm.googleapis.com/x" }), false);
  assert.equal(inscricaoValida({ ...inscricao, keys: { p256dh: "curta", auth: inscricao.keys.auth } }), false);
});

test("enviarAviso: cabeçalhos certos; 410 do serviço quer dizer que a pessoa desligou", async () => {
  const v = chavesVapid();
  const nav = navegador();
  let pedido;
  const fetch = async (url, init) => { pedido = { url, init }; return { ok: true, status: 201 }; };
  const r = await enviarAviso(nav.inscricao, { titulo: "Oi" }, { ...v, sujeito: "https://koiward.com", fetch, agora });
  assert.equal(r, "ok");
  assert.equal(pedido.init.headers["content-encoding"], "aes128gcm");
  assert.match(pedido.init.headers.authorization, new RegExp(`^vapid t=[^,]+, k=${v.publica}$`));
  assert.equal(JSON.parse(decifrar(pedido.init.body, nav)).titulo, "Oi");
  assert.equal(await enviarAviso(nav.inscricao, {}, { ...v, sujeito: "x", fetch: async () => ({ ok: false, status: 410 }), agora }), "sumiu");
});

test("ponta a ponta no Coordenador: alerta dispara e o aviso vai para o celular inscrito", async () => {
  const v = chavesVapid();
  const nav = navegador();
  const enviados = [];
  let preco = 39;
  const fetchExterno = async (url, init) => {
    if (String(url).startsWith("https://fcm.googleapis.com")) { enviados.push(decifrar(init.body, nav)); return { ok: true, status: 201 }; }
    return { ok: true, status: 200, type: "basic", json: async () => ({ results: [{ symbol: "PETR4", regularMarketPrice: preco, regularMarketTime: new Date(agora - 60_000).toISOString(), currency: "BRL" }] }) };
  };
  const env = { SEGREDO_COFRE: "c".repeat(40), VAPID_PUBLICA: v.publica, VAPID_PRIVADA_JWK: v.privadaJwk, VAPID_SUJEITO: "https://koiward.com",
    __relogio: () => agora, __fetch: fetchExterno };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, {
      method: metodo, headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  assert.equal((await pedir("POST", "/api/push", { inscricao: { ...nav.inscricao, endpoint: "https://atacante.exemplo/x" } })).status, 400);
  assert.equal((await pedir("POST", "/api/push", { inscricao: nav.inscricao })).json.ok, true);
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "k" });
  await pedir("POST", "/api/alertas", { ativo: "PETR4", lado: "acima", limite: 40 });
  await pedir("GET", "/api/cotacao/PETR4");
  assert.equal(enviados.length, 0);
  preco = 41;
  await co.buscar("PETR4");
  assert.equal(enviados.length, 1);
  const aviso = JSON.parse(enviados[0]);
  assert.match(aviso.titulo, /PETR4 passou de 40/);
  assert.equal(aviso.url, "/");
  // a pessoa desliga no navegador: o serviço responde 410 e a inscrição sai
  await pedir("DELETE", "/api/push", { endpoint: nav.inscricao.endpoint });
  assert.equal((await pedir("GET", "/api/push")).json.inscricoes, 0);
});
