// Catálogo de fontes que o Koiward mantém (as fichas em fontes/*.json).
// Fontes do catálogo não entram em quarentena; fichas que a pessoa ou a IA
// trouxerem, entram. Para pôr uma ficha nova aqui, importe o JSON e acrescente.
//
// Fontes com licenca.escopo "app" e redistribuir true servem a todo mundo,
// sem chave. As de escopo "usuario" só servem com a chave da própria pessoa.
// Uma fonte licenciada (paga) entra do mesmo jeito: uma ficha com escopo "app",
// redistribuir true e comercial true.

import brapiCotacao from "../../fontes/brapi-cotacao.json" with { type: "json" };
import brapiMcp from "../../fontes/brapi-mcp.json" with { type: "json" };
import coinpaprikaBrl from "../../fontes/coinpaprika-brl.json" with { type: "json" };
import coinpaprikaUsd from "../../fontes/coinpaprika-usd.json" with { type: "json" };
import bcbCambio from "../../fontes/bcb-cambio.json" with { type: "json" };
import ipeaCambio from "../../fontes/ipea-cambio.json" with { type: "json" };
import coingeckoUsd from "../../fontes/coingecko-usd.json" with { type: "json" };
import coingeckoBrl from "../../fontes/coingecko-brl.json" with { type: "json" };
import massiveEua from "../../fontes/massive-eua.json" with { type: "json" };

export const CATALOGO = new Map([brapiCotacao, brapiMcp, coinpaprikaBrl, coinpaprikaUsd, bcbCambio, ipeaCambio, coingeckoUsd, coingeckoBrl, massiveEua]
  .map((f) => [f.id, f]));

/**
 * Bolsa provável de um código: primeiro as listas de ativos das fichas do
 * catálogo (BTC → Cripto, USDBRL → Cambio); depois, 4 letras + número = B3;
 * o resto, EUA. Serve para o roteador não pedir PETR4 a uma fonte de cripto.
 */
export function mercadoDoAtivo(ativo) {
  const a = String(ativo).toUpperCase();
  for (const f of CATALOGO.values()) {
    if (f.ativos && Object.hasOwn(f.ativos, a)) return f.mercados[0];
  }
  // Mesmas regras do app (app/busca-ativos.js): cripto conhecida, câmbio, B3 (B3SA3 também), e só então EUA,
  // e EUA só com cara de ticker de lá (BRK.B sim; LTC, IBOV com número estranho ou lixo, não). O resto fica sem fonte.
  if (/^(BTC|ETH|SOL|ADA|XRP|DOGE|USDT|USDC|BNB|AVAX|DOT|LINK|LTC|TRX|MATIC|POL|SHIB|TON|XLM|BCH|UNI|ATOM)(-USD)?$/.test(a)) return "Cripto";
  if (/^(USD|EUR)BRL$/.test(a)) return "Cambio";
  if (/^[A-Z][A-Z0-9]{3}\d{1,2}F?$/.test(a)) return "B3";
  return /^[A-Z]{1,5}(\.[A-Z]{1,2})?$/.test(a) ? "EUA" : "Outro";
}
