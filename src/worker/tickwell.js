// Worker de entrada do Tickwell (docs/arquitetura.md, seção 2).
// Confere o login (token do Firebase) e passa o pedido ao Coordenador da pessoa.
// Rotas:
//   /api/...  API do app (cotação, fontes, chave de IA, alertas, carteira, conversa, pedidos, avisos)
//   /mcp      servidor MCP (JSON-RPC por POST). [não feito ainda] o login OAuth que o
//             Claude e o ChatGPT pedem para conectores; por ora, aceita o mesmo token do app.
//   /saude    responde "ok" sem login (para monitorar)
//
// CORS: o navegador só deixa uma página de outro endereço (o app na Vercel) ler as
// respostas da /api se o Worker disser que aquele endereço pode. A lista fica em
// ORIGENS_APP (separada por vírgula). Endereço fora da lista não recebe permissão,
// e o /mcp nunca recebe (quem usa o MCP são servidores de IA, não páginas).

import { conferirToken, chavesDoGoogle } from "./auth.js";
import { Coordenador } from "./coordenador.js";

export { Coordenador };

/** Lê ORIGENS_APP ("https://a.app, https://b.app") e devolve a lista limpa. */
export function origensPermitidas(env) {
  return String(env.ORIGENS_APP ?? "").split(",").map((o) => o.trim()).filter(Boolean);
}

/** Cabeçalhos CORS para esta origem, ou null se ela não estiver na lista. */
export function cabecalhosCors(origem, env) {
  if (!origem || !origensPermitidas(env).includes(origem)) return null;
  return {
    "access-control-allow-origin": origem, // a origem exata, nunca "*"
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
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

export function criarWorker({ obterChaves } = {}) {
  // Função comum (e não método): o Cloudflare não garante o "this" do objeto exportado.
  async function atender(request, env, url) {
      if (url.pathname === "/saude") return new Response("ok");
      if (!url.pathname.startsWith("/api/") && url.pathname !== "/mcp") return Response.json({ erro: "não encontrado" }, { status: 404 });

      const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
      let pessoa;
      try {
        pessoa = await conferirToken(token, {
          projeto: env.FIREBASE_PROJECT_ID,
          obterChaves: obterChaves ?? (() => chavesDoGoogle({ fetch: env.__fetch ?? fetch })),
          agora: (env.__relogio ?? Date.now)(),
        });
      } catch (e) {
        return Response.json({ erro: `login: ${e.message}` }, { status: 401, headers: { "www-authenticate": "Bearer" } });
      }

      // Um Coordenador por pessoa, achado pelo uid. O cabeçalho interno é
      // sempre reescrito aqui: o que vier do cliente é descartado.
      const id = env.COORDENADOR.idFromName(pessoa.uid);
      const cabecalhos = new Headers(request.headers);
      cabecalhos.delete("authorization");
      cabecalhos.set("x-tickwell-uid", pessoa.uid);
      return env.COORDENADOR.get(id).fetch(new Request(request, { headers: cabecalhos }));
  }

  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      const ehApi = url.pathname.startsWith("/api/");
      const cors = ehApi ? cabecalhosCors(request.headers.get("origin"), env) : null;
      // Pergunta prévia do navegador ("posso mandar este pedido?"): responde sem login.
      if (ehApi && request.method === "OPTIONS") return new Response(null, { status: cors ? 204 : 403, headers: cors ?? {} });
      return comCors(await atender(request, env, url), cors);
    },
  };
}

export default criarWorker();
