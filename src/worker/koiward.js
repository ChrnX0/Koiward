// Worker de entrada do Koiward (docs/arquitetura.md, seção 2).
// Confere o login (token do Firebase) e passa o pedido ao Coordenador da pessoa.
// Rotas:
//   /api/...  API do app (cotação, fontes, chave de IA, alertas, carteira, conversa, pedidos, avisos)
//   /mcp      servidor MCP (JSON-RPC por POST). Aceita o token do login OAuth (oauth.js),
//             que é o que o Claude e o ChatGPT usam em conectores, ou o mesmo token do app.
//   /.well-known/oauth-*, /oauth/*   o login OAuth do MCP (ver oauth.js)
//   /saude    responde "ok" sem login (para monitorar)
//
// CORS: o navegador só deixa uma página de outro endereço (o app na Vercel) ler as
// respostas da /api se o Worker disser que aquele endereço pode. A lista fica em
// ORIGENS_APP (separada por vírgula). Endereço fora da lista não recebe permissão,
// e o /mcp nunca recebe (quem usa o MCP são servidores de IA, não páginas).

import { conferirToken, chavesDoGoogle } from "./auth.js";
import { Coordenador } from "./coordenador.js";
import { Compartilhado } from "./compartilhado.js";
import { Social } from "./social.js";
import * as oauth from "./oauth.js";
import { normalizarCodigo, hashCodigo } from "./guardiao.js";

export { Coordenador, Compartilhado, Social };

/** Lê ORIGENS_APP ("https://a.app, https://b.app") e devolve a lista limpa. */
export function origensPermitidas(env) {
  return String(env.ORIGENS_APP ?? "").split(",").map((o) => o.trim()).filter(Boolean);
}

/** Cabeçalhos CORS para esta origem, ou null se ela não estiver na lista. */
export function cabecalhosCors(origem, env) {
  if (!origem || !origensPermitidas(env).includes(origem)) return null;
  return {
    "access-control-allow-origin": origem, // a origem exata, nunca "*"
    "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-max-age": "600",
    vary: "Origin",
  };
}

// Copia a resposta acrescentando os cabeçalhos CORS (a original pode ser imutável).
function comCors(resposta, cors) {
  if (!cors) return resposta;
  const r = new Response(resposta.body, resposta);
  for (const [k, v] of Object.entries(cors)) r.headers.set(k, v);
  return r;
}

// Endereços públicos do login OAuth (metadados, registro, token): não usam
// cookie nem login do navegador, então qualquer origem pode ler (CORS "*").
const CORS_PUBLICO = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version",
  "access-control-max-age": "600",
};
const PUBLICOS = new Set(["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp",
  "/.well-known/oauth-authorization-server", "/oauth/registrar", "/oauth/token"]);
const SEM_GUARDAR = { "cache-control": "no-store" };

/** Erro com status HTTP, para as rotas que o Worker atende sozinho. */
function erroHttp(status, mensagem) { const e = new Error(mensagem); e.status = status; return e; }

/**
 * Rotas do guardião que o Worker atende: aceitar um convite, ler as carteiras acompanhadas e
 * deixar de acompanhar. O uid de quem pede vem do login; o da dona, do índice de convites ou da
 * lista guardada no cofre de quem acompanha. Nada do que o app manda escolhe de quem ler.
 */
async function guardiaoDeQuemAcompanha(request, env, url, uid, email) {
  const eu = coordenadorDe(env, uid);
  const compartilhado = async (acao, corpo) => {
    const ns = env.COMPARTILHADO;
    if (!ns) throw erroHttp(503, "modo guardião desligado");
    const r = await ns.get(ns.idFromName("compartilhado")).fetch(new Request("https://compartilhado/guardiao/" + acao, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }));
    const j = await r.json();
    if (j.erro) throw erroHttp(502, j.erro);
    if (j.limite) throw erroHttp(429, "muitas tentativas; tente de novo em uma hora");
    return j;
  };
  if (request.method === "POST" && url.pathname === "/api/guardiao/aceitar") {
    const corpo = await request.json().catch(() => ({}));
    const codigo = normalizarCodigo(corpo?.codigo);
    // Formato errado também conta como tentativa (o hash de um texto qualquer não acha nada).
    const hash = await hashCodigo(codigo ?? "invalido:" + String(corpo?.codigo ?? "").slice(0, 40), env.SEGREDO_COFRE);
    const { dono } = await compartilhado("tentar", { hash, uid });
    if (!codigo) throw erroHttp(400, "o código tem o formato KG-XXXX-XXXX-XXXX");
    if (!dono) throw erroHttp(404, "código não encontrado ou vencido");
    if (dono === uid) throw erroHttp(400, "você não pode ser guardião da sua própria carteira");
    try { await eu.guardiao("vaga"); } catch (e) { throw erroHttp(400, e.message); } // antes de gastar o código
    let aceito;
    try { aceito = await coordenadorDe(env, dono).guardiao("aceitar", { hash, guardiaoUid: uid, nome: corpo?.nome, email }); }
    catch (e) { throw erroHttp(400, e.message); }
    await compartilhado("apagar", { hash }).catch(() => {}); // serve uma vez
    try { await eu.guardiao("acompanhar", { dono, nomeDono: aceito.nomeDono }); }
    catch (e) { await coordenadorDe(env, dono).guardiao("sair", { guardiaoUid: uid, apagou: true }).catch(() => {}); throw erroHttp(400, e.message); }
    return { ok: true, nomeDono: aceito.nomeDono };
  }
  if (request.method === "GET" && url.pathname === "/api/guardiao/acompanho") {
    const { lista } = await eu.guardiao("lista");
    // Até 10 carteiras, lidas ao mesmo tempo; cada cofre guarda o retrato por 5 minutos.
    const carteiras = await Promise.all(lista.map(async (a) => {
      let r;
      try { r = await coordenadorDe(env, a.dono).guardiao("leitura", { guardiaoUid: uid }); }
      catch (e) { r = /não encontrado/.test(e.message) ? { estado: "encerrado" } : { estado: "erro", erro: "não consegui ler agora" }; }
      // O uid da dona não vai para o app: a carteira é chamada pelo número da lista.
      return { id: a.id, nomeDono: r.nomeDono ?? a.nomeDono, desde: a.desde, ...r };
    }));
    return { carteiras };
  }
  const m = url.pathname.match(/^\/api\/guardiao\/acompanho\/(\d{1,12})$/);
  if (request.method === "DELETE" && m) {
    const { dono } = await eu.guardiao("esquecer", { id: Number(m[1]) });
    if (dono) await coordenadorDe(env, dono).guardiao("sair", { guardiaoUid: uid }).catch(() => {}); // cofre apagado: nada a avisar
    return { ok: true };
  }
  throw erroHttp(404, "não encontrado");
}

/** Fala com o Coordenador de uma pessoa por dentro (rotas /interno do Coordenador). */
function coordenadorDe(env, uid) {
  const obj = env.COORDENADOR.get(env.COORDENADOR.idFromName(uid));
  const chamar = async (caminho, corpo) => {
    const r = await obj.fetch(new Request(`https://interno${caminho}`, {
      method: "POST", headers: { "x-koiward-uid": uid, "content-type": "application/json" }, body: JSON.stringify(corpo),
    }));
    const j = await r.json();
    if (!r.ok) throw new Error(j.erro ?? `Coordenador respondeu ${r.status}`);
    return j;
  };
  return {
    criarConcessao: (c) => chamar("/interno/concessao", c),
    usarCodigo: (c) => chamar("/interno/codigo", c),
    guardiao: (acao, c = {}) => chamar("/interno/guardiao/" + acao, c),
    renovar: (c) => chamar("/interno/renovar", c),
  };
}

export function criarWorker({ obterChaves } = {}) {
  async function loginDoApp(request, env) {
    const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    return conferirToken(token, {
      projeto: env.FIREBASE_PROJECT_ID,
      obterChaves: obterChaves ?? (() => chavesDoGoogle({ fetch: env.__fetch ?? fetch })),
      agora: (env.__relogio ?? Date.now)(),
    });
  }

  async function atenderOauth(request, env, url) {
    const base = url.origin;
    const agora = (env.__relogio ?? Date.now)();
    const segredo = env.SEGREDO_COFRE;
    const p = url.pathname;
    if (request.method === "GET" && p.startsWith("/.well-known/oauth-protected-resource")) return Response.json(oauth.metadadosRecurso(base));
    if (request.method === "GET" && p === "/.well-known/oauth-authorization-server") return Response.json(oauth.metadadosServidor(base));
    if (request.method === "POST" && p === "/oauth/registrar") {
      const r = await oauth.registrarCliente(await request.json().catch(() => null), { segredo, agora });
      return Response.json(r.json, { status: r.status, headers: SEM_GUARDAR });
    }
    if (request.method === "GET" && p === "/oauth/autorizar") {
      const r = await oauth.autorizar(url, { base, appUrl: env.APP_URL, segredo, fetch: env.__fetch ?? fetch, agora });
      if (r.redirecionar) return new Response(null, { status: 302, headers: { location: r.redirecionar, ...SEM_GUARDAR } });
      return new Response(r.texto, { status: r.status, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    if (request.method === "POST" && p === "/oauth/aprovar") {
      const corpo = await request.json().catch(() => null);
      // Dizer "não" não pede login; dizer "sim" pede, e é o login que diz de quem é a conta.
      let uid = null;
      if (corpo?.aprovar === true) {
        try { uid = (await loginDoApp(request, env)).uid; } catch (e) {
          return Response.json({ erro: `login: ${e.message}` }, { status: 401 });
        }
      }
      const r = await oauth.aprovar(corpo, {
        uid, base, segredo, agora,
        registrarConcessao: async (c) => (await coordenadorDe(env, uid).criarConcessao(c)).gid,
      });
      return Response.json(r.json, { status: r.status, headers: SEM_GUARDAR });
    }
    if (request.method === "POST" && p === "/oauth/token") {
      const form = new URLSearchParams(await request.text());
      const r = await oauth.token(form, { base, segredo, agora, coordenador: (uid) => coordenadorDe(env, uid) });
      return Response.json(r.json, { status: r.status, headers: SEM_GUARDAR });
    }
    return Response.json({ erro: "não encontrado" }, { status: 404 });
  }

  // Função comum (e não método): o Cloudflare não garante o "this" do objeto exportado.
  async function atender(request, env, url) {
      if (url.pathname === "/saude") return new Response("ok");
      if (url.pathname.startsWith("/.well-known/oauth-") || url.pathname.startsWith("/oauth/")) return atenderOauth(request, env, url);
      if (!url.pathname.startsWith("/api/") && url.pathname !== "/mcp") return Response.json({ erro: "não encontrado" }, { status: 404 });

      const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
      const ehMcp = url.pathname === "/mcp";
      let uid, email = null, emailVerificado = false, concessao = null;
      try {
        if (ehMcp && token.startsWith("kwa.")) {
          // Token do login OAuth: só vale no /mcp, e só se foi emitido para este /mcp.
          ({ uid, gid: concessao } = await oauth.conferirAcesso(token, { base: url.origin, segredo: env.SEGREDO_COFRE, agora: (env.__relogio ?? Date.now)() }));
        } else {
          ({ uid, email, emailVerificado } = await loginDoApp(request, env));
        }
      } catch (e) {
        const www = ehMcp ? oauth.cabecalho401(url.origin) : "Bearer";
        return Response.json({ erro: `login: ${e.message}` }, { status: 401, headers: { "www-authenticate": www } });
      }

      // Modo guardião, do lado de quem acompanha: fala com o cofre de outra pessoa, por isso fica
      // aqui no Worker, que é quem sabe o uid de verdade de quem pede (guardiao.js).
      if (!ehMcp && (url.pathname === "/api/guardiao/aceitar" || url.pathname === "/api/guardiao/acompanho" || url.pathname.startsWith("/api/guardiao/acompanho/"))) {
        // O e-mail só vale como identidade se o Google disse que ele é da pessoa.
        try { return Response.json(await guardiaoDeQuemAcompanha(request, env, url, uid, emailVerificado ? email : null), { headers: SEM_GUARDAR }); }
        catch (e) { return Response.json({ erro: e.message }, { status: e.status ?? 400, headers: SEM_GUARDAR }); }
      }

      // Parte social (perfis, amigos, círculos): um objeto só para todo mundo (social.js).
      if (!ehMcp && (url.pathname === "/api/social" || url.pathname.startsWith("/api/social/"))) {
        if (!env.SOCIAL) return Response.json({ erro: "parte social desligada" }, { status: 503 });
        const cab = new Headers(request.headers);
        cab.delete("authorization");
        cab.set("x-koiward-uid", uid);
        return env.SOCIAL.get(env.SOCIAL.idFromName("social")).fetch(new Request(request, { headers: cab }));
      }

      // Um Coordenador por pessoa, achado pelo uid. Os cabeçalhos internos são
      // sempre reescritos aqui: o que vier do cliente é descartado.
      const id = env.COORDENADOR.idFromName(uid);
      const cabecalhos = new Headers(request.headers);
      cabecalhos.delete("authorization");
      cabecalhos.delete("x-koiward-concessao");
      cabecalhos.set("x-koiward-uid", uid);
      if (concessao) cabecalhos.set("x-koiward-concessao", concessao);
      const resposta = await env.COORDENADOR.get(id).fetch(new Request(request, { headers: cabecalhos }));
      // Concessão revogada: o /mcp devolve 401 com o caminho do login, para a IA pedir de novo.
      if (ehMcp && resposta.status === 401) {
        return new Response(resposta.body, { status: 401, headers: { "content-type": "application/json", "www-authenticate": oauth.cabecalho401(url.origin) } });
      }
      return resposta;
  }

  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      const ehApi = url.pathname.startsWith("/api/") || url.pathname === "/oauth/aprovar";
      const cors = ehApi ? cabecalhosCors(request.headers.get("origin"), env) : PUBLICOS.has(url.pathname) ? CORS_PUBLICO : null;
      // Pergunta prévia do navegador ("posso mandar este pedido?"): responde sem login.
      if (request.method === "OPTIONS" && (ehApi || PUBLICOS.has(url.pathname))) return new Response(null, { status: cors ? 204 : 403, headers: cors ?? {} });
      return comCors(await atender(request, env, url), cors);
    },
  };
}

export default criarWorker();
