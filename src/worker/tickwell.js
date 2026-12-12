// Worker de entrada do Tickwell (docs/arquitetura.md, seção 2).
// Confere o login (token do Firebase) e passa o pedido ao Coordenador da pessoa.
// Rotas:
//   /api/...  API do app (cotação, fontes, chave de IA, alertas, carteira, conversa, pedidos, avisos)
//   /mcp      servidor MCP (JSON-RPC por POST). [não feito ainda] o login OAuth que o
//             Claude e o ChatGPT pedem para conectores; por ora, aceita o mesmo token do app.
//   /saude    responde "ok" sem login (para monitorar)

import { conferirToken, chavesDoGoogle } from "./auth.js";
import { Coordenador } from "./coordenador.js";

export { Coordenador };

export function criarWorker({ obterChaves } = {}) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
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
    },
  };
}

export default criarWorker();
