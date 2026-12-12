// Catálogo de fontes que o Tickwell mantém (as fichas em fontes/*.json).
// Fontes do catálogo não entram em quarentena; fichas que a pessoa ou a IA
// trouxerem, entram. Para pôr uma ficha nova aqui, importe o JSON e acrescente.

import brapiCotacao from "../../fontes/brapi-cotacao.json" with { type: "json" };
import brapiMcp from "../../fontes/brapi-mcp.json" with { type: "json" };

export const CATALOGO = new Map([brapiCotacao, brapiMcp].map((f) => [f.id, f]));
