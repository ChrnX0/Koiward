// Cotações que o próprio aparelho da pessoa busca nas fontes abertas.
//
// Por que existe: a CoinPaprika (sem chave) limita 60 pedidos por hora POR ENDEREÇO,
// e os endereços de saída da Cloudflare são divididos com muita gente; lá o limite
// já vem estourado (HTTP 402). O Banco Central recusa pedidos vindos da Cloudflare
// (HTTP 403). As duas fontes aceitam pedido direto do navegador (CORS liberado).
// Então, quando o motor não traz o preço, o app pede direto, do celular da pessoa:
// o limite passa a ser o da internet dela, e o dado vai da fonte para ela, sem o
// Koiward repassar nada.
//
// Arquivo comum (sem import/export) para o navegador e os testes lerem igual.
(function (raiz) {
  "use strict";
  // Código no app -> código na CoinPaprika (os mesmos da ficha coinpaprika-usd do motor).
  const PAPRIKA = {
    BTC: "btc-bitcoin", ETH: "eth-ethereum", SOL: "sol-solana", ADA: "ada-cardano",
    XRP: "xrp-xrp", DOGE: "doge-dogecoin", USDT: "usdt-tether", USDC: "usdc-usd-coin",
  };
  const CREDITO_PAPRIKA = "Powered by Coinpaprika";
  const CREDITO_BCB = "Fonte: Banco Central do Brasil (ODbL)";
  const ESPERA_MS = 8000;

  async function pedir(fetch, url) {
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), ESPERA_MS) : null;
    try {
      // credentials "omit": nada de cookie ou login do Koiward vai para a fonte.
      const r = await fetch(url, { credentials: "omit", redirect: "error", signal: ctl?.signal });
      if (!r.ok) return null;
      return await r.json();
    } catch { return null; } finally { if (t) clearTimeout(t); }
  }
  const valido = (n) => typeof n === "number" && Number.isFinite(n) && n > 0;

  // Cripto em dólar (o desenho converte para reais pelo dólar do dia).
  async function cripto(ativo, fetch) {
    const id = PAPRIKA[String(ativo).toUpperCase().replace(/-USD$/, "")];
    if (!id) return null;
    const j = await pedir(fetch, `https://api.coinpaprika.com/v1/tickers/${id}?quotes=USD`);
    const preco = j && j.id === id && j.quotes && j.quotes.USD ? j.quotes.USD.price : null;
    return valido(preco) ? { preco, moeda: "USD", atribuicao: CREDITO_PAPRIKA } : null;
  }

  // Dólar comercial de venda (PTAX, série 1 do SGS), o mesmo da ficha bcb-cambio do motor.
  async function dolar(fetch) {
    const j = await pedir(fetch, "https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados/ultimos/1?formato=json");
    const preco = Array.isArray(j) && j[0] ? parseFloat(j[0].valor) : null;
    // Faixa de bom senso: um número fora dela é erro da resposta, não o dólar.
    return valido(preco) && preco > 1 && preco < 20 ? { preco, data: String(j[0].data || ""), atribuicao: CREDITO_BCB } : null;
  }

  // Sem cotação, a posição vale o que custou: nunca um preço de exemplo do desenho.
  function precoProvisorio(posicao) {
    return valido(posicao && posicao.precoMedio) ? posicao.precoMedio : 0;
  }

  raiz.KoiwardAparelho = { cripto, dolar, precoProvisorio, PAPRIKA };
})(typeof window !== "undefined" ? window : globalThis);
