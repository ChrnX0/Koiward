# Paridade com o plano grátis dos concorrentes

Pedido do Paulo (15/12/2026): o Koiward tem de fazer, no mínimo, tudo o que os concorrentes dão de graça, comparando com pelo menos 3 apps de cada um dos maiores mercados e no mínimo 20 no total.

- **Apps lidos:** 33, de 9 mercados. Todos lidos em 15/12/2026, nas páginas oficiais de planos, preços, recursos ou ajuda. As anotações completas, com o trecho citado de cada página, estão em:
  - [paridade/fontes-brasil.md](paridade/fontes-brasil.md)
  - [paridade/fontes-global.md](paridade/fontes-global.md)
  - [paridade/fontes-asia-europa-cripto.md](paridade/fontes-asia-europa-cripto.md)
- **O Koiward** foi conferido no código da main de 15/12 (commit 5d4f4a2), tela por tela, e não só nos docs.
- **Regra de contagem:** um recurso entra na lista quando pelo menos um concorrente o dá de graça, confirmado em página oficial. "Não confirmado" não conta. Recurso que só existe por causa do mercado de origem (imposto indiano, NISA japonês, DARF brasileiro) entra como referência e não conta como lacuna.

## Os 33 apps

| App | País | Página oficial lida (15/12/2026) | Tem plano grátis? |
|---|---|---|---|
| Kinvo | Brasil | https://www.kinvo.com.br/ | Sim, até 10 ativos |
| Investidor10 | Brasil | https://investidor10.com.br/gerenciador-de-carteiras/ | Sim |
| Status Invest | Brasil | https://lp.statusinvest.com.br/ao/cadastro-bear/ | Sim, 1 carteira |
| Gorila | Brasil | https://gorila.com.br/view | Sim, até 3 carteiras |
| myProfit | Brasil | https://www.myprofitweb.com/pricingpro.aspx | Sim |
| TradeMap | Brasil | https://trademap.com.br/loja | Não; só o portal público |
| Meus Dividendos | Brasil | https://www.meusdividendos.com/smartfolio | Sim, 1 carteira, com anúncios |
| Yahoo Finance | EUA | https://finance.yahoo.com/plus/compare-plans/ | Sim |
| Google Finance | EUA | https://support.google.com/websearch/answer/16490185?hl=en | Sim, tudo grátis |
| Stock Events | EUA | https://stockevents.app/en/pricing | Sim, 15 ativos |
| Empower | EUA | https://www.empower.com/tools/portfolio-analysis | Sim |
| Seeking Alpha | EUA | https://seekingalpha.com/subscriptions | Sim (Basic) |
| Investing.com | EUA/Israel, global | https://pro.investing-support.com/hc/en-us/articles/4408851945617 | Sim, com anúncios |
| Ghostfolio | Suíça, global | https://ghostfol.io/en/pricing | Sim (Basic na nuvem) |
| getquin | Alemanha | https://www.getquin.com/pricing/ | Sim |
| Parqet | Alemanha | https://parqet.com/en/pricing | Sim, 1 carteira |
| Finanzfluss Copilot | Alemanha | https://www.finanzfluss.de/copilot/preise/ | Sim |
| Delta (eToro) | Bélgica | https://delta.app/en/pro | Sim, 10 ativos visíveis |
| Snowball Analytics | Europa | https://snowball-analytics.com/pricing | Sim, 10 ativos |
| Sharesight | Nova Zelândia/Austrália | https://www.sharesight.com/pricing/ | Sim, 10 ativos |
| Simply Wall St | Austrália | https://simplywall.st/plans | Sim, 10 ativos, com anúncios |
| Navexa | Austrália | https://www.navexa.com/pricing | Não (só 14 dias de teste) |
| Wealthica | Canadá | https://wealthica.com/pricing/ | Não (só 14 dias de teste) |
| INDmoney | Índia | https://www.indmoney.com/ | Sim |
| Tickertape | Índia | https://www.tickertape.in/pricing | Sim, com anúncios |
| Moneycontrol | Índia | https://www.moneycontrol.com/promos/pro.php | Sim, com anúncios |
| moomoo (Futu) | China/Hong Kong | https://www.moomoo.com/us/ | Sim |
| Tiger Trade | China/Singapura | https://www.itiger.com/sg/ | Sim |
| Xueqiu (雪球) | China | https://xueqiu.com/about/faq/3/1 | Sim |
| Money Forward ME | Japão | https://moneyforward.com/pages/premium_features | Sim, 4 conexões, com anúncios |
| CoinGecko | Cripto, global | https://www.coingecko.com/en/premium/pricing | Sim, com anúncios |
| CoinMarketCap | Cripto, global | https://coinmarketcap.com/portfolio-tracker/ | Sim |
| CoinStats | Cripto, global | https://coinstats.app/pricing/ | Sim, 10 carteiras, com anúncios |

## A matriz

Legenda da coluna "Koiward hoje":
- **Tem:** a pessoa usa hoje no app publicado.
- **Parcial:** existe, mas com uma falta que a pessoa sente (dita ao lado).
- **Não:** não existe.

Legenda da coluna "Lacuna":
- **Construível:** dá para fazer agora, de graça, sem licença nova.
- **Licença:** depende de dado de mercado que nenhuma fonte grátis deixa repassar, ou de contrato (a B3 proíbe coleta automatizada e cobra R$ 320/mês por conjunto de dados; ver docs/decisoes.md).
- **CVM:** esbarra em recomendação, ranking de lucro ou copiar carteira (docs/social-cvm.md).
- **Fila da arquitetura:** já está na fila da thread de arquitetura; não refaço aqui.
- **Conta/dinheiro:** depende de o Paulo pagar ou abrir conta.

| # | Recurso | Quem dá de graça (confirmado) | Koiward hoje | Lacuna | O que faço |
|---|---|---|---|---|---|
| 1 | Carteira com lançamento manual | Quase todos com grátis (Investidor10, Status, myProfit, Yahoo, Investing, getquin, Stock Events, Ghostfolio, Parqet, CoinGecko, CoinMarketCap, Tickertape, Moneycontrol) | Tem | — | — |
| 2 | Mais de uma carteira | Gorila (3), CoinStats (10), CoinGecko (ilimitadas), CoinMarketCap, Finanzfluss (ilimitadas) | Tem (até 51) | — | — |
| 3 | Ativos sem limite baixo | Parqet (ilimitados), Ghostfolio; a maioria limita a 10 ou 15 | Tem (sem limite) | — | — |
| 4 | Preço médio / custo | Investidor10, Status, Gorila, Yahoo (FIFO), Investing, Google, Snowball | Tem | — | — |
| 5 | Cotação de ações do próprio país | Status (15 min), Gorila (diária), Google (B3 15 min), Sharesight (B3 fechamento), Yahoo, INDmoney, Moneycontrol, moomoo, Tiger, Xueqiu, Empower, Seeking Alpha | **Tem:** com a chave grátis da brapi da pessoa, colada em Ajustes (B3 com até 30 min de atraso) | Construível | Feito (item A, PR #44) |
| 6 | Cotação de ações dos EUA | Yahoo, Google, Sharesight (15 min), getquin, moomoo, Tiger, Empower, Seeking Alpha | **Parcial:** com a chave grátis do Massive (ex-Polygon) da pessoa, pelo fechamento do dia útil anterior; os concorrentes dão 15 min de atraso | Licença (atraso menor que um dia, no grátis, só Finnhub, que proíbe compartilhar o acesso) | Feito (item E, PR #53) |
| 7 | Cotação de cripto | Yahoo, Investing, Google, Delta, CoinStats, CoinGecko, CoinMarketCap | **Parcial:** 8 moedas, no aparelho | Construível (ampliar com a chave CoinGecko da pessoa) | Item A |
| 8 | Dólar e câmbio | Investing (moeda por ativo), Snowball (30+ moedas), Parqet (40+), moomoo | Parcial: real e dólar | Construível (outras moedas) | Depois |
| 9 | Importar planilha/CSV | Yahoo, Investing, Google, Snowball, getquin, Stock Events, Ghostfolio, Parqet | **Tem:** CSV ou Excel de outro app, com prévia e perguntas quando o arquivo não decide | Construível | Feito (item C, PR #49) |
| 10 | Importar nota de corretagem em PDF | myProfit | **Tem** (15/12): PDF no padrão Sinacor, com senha, várias notas por arquivo, taxas rateadas, lido no aparelho | — | Feito em 15/12 |
| 11 | Lançar por foto ou frase | Google (texto, foto, PDF), Gorila (IA), Stock Events (print) | Parcial: frase simples, sem foto | Construível com a IA da própria pessoa | Depois |
| 12 | Sincronizar com corretora, banco ou B3 | Gorila (B3), Yahoo (100+), getquin, CoinStats, Simply Wall St, INDmoney, Money Forward (4), Parqet (2), Finanzfluss (350+), Empower, CoinGecko (2 carteiras), CoinMarketCap | Não | Licença: Open Finance exige ser instituição autorizada pelo BCB; a API da B3 para a Área do Investidor exige contrato (não confirmei o custo). Cripto por endereço público ou chave de leitura da corretora é Construível | Cripto: depois. B3 e bancos: pergunta à B3 já rascunhada |
| 13 | Rentabilidade no tempo (TWR, TIR) | Status, Gorila, Kinvo, myProfit, Sharesight, Snowball (TIR), INDmoney (XIRR), Parqet, Ghostfolio | **Tem:** com as chaves, a foto diária sai com tudo cotado | Construível | Destravado pelos itens A e E |
| 14 | Comparar com índices | Gorila (5 séries), Snowball, INDmoney (Nifty), Tickertape, Empower | Parcial: CDI, IPCA e dólar; Ibovespa só com a chave | Fila da arquitetura (Ibovespa no gráfico) | Item A liga a chave |
| 15 | Gráfico do patrimônio | Meus Dividendos, Simply Wall St (12 meses), Money Forward (6 meses), Empower | **Tem:** mesma causa do item 13 | Construível | Destravado pelos itens A e E |
| 16 | Proventos recebidos | Investidor10, Status, Gorila, myProfit, Meus Dividendos, Yahoo, Sharesight, Snowball, getquin, Stock Events, Ghostfolio, INDmoney, Moneycontrol, Parqet | Tem | — | — |
| 17 | Agenda de proventos futuros | Gorila, Meus Dividendos, Snowball, getquin, Stock Events, Parqet | **Tem:** com a chave da brapi | Construível | Destravado pelo item A |
| 18 | Alocação por classe | Quase todos | Tem | — | — |
| 19 | Alocação por setor e por país | Google, Snowball, CoinStats, INDmoney, Parqet, Finanzfluss, Empower | **Tem** (15/12): por setor (ações da B3 pelo cadastro da CVM; ações dos EUA pelo código SIC da SEC, com os mesmos nomes de setor quando há equivalente) e por país (BDR e ETF da B3 de índice de fora contam como exterior), com caixa, renda fixa e bens fora da bolsa | ETFs e fundos sem setor: a composição deles não vem em dado aberto estruturado | Feito em 15/12 |
| 20 | Lista de acompanhamento (watchlist) | Status, Yahoo (ilimitadas), Investing, Google, Sharesight, Snowball (1), getquin, Stock Events, Simply Wall St (5 × 50), Moneycontrol, moomoo, Xueqiu, CoinGecko, CoinMarketCap, Parqet (1), Finanzfluss (1), Seeking Alpha | **Tem:** listas guardadas na conta, em todo aparelho, criar, renomear, apagar | Construível | Feito (item B, PR #46) |
| 21 | Alerta de preço | Yahoo (até 100), Investing, Sharesight (e-mail), Stock Events (ilimitados, push e e-mail), Tickertape, moomoo, Tiger, Xueqiu, CoinGecko, Seeking Alpha | **Parcial:** com as chaves, os de ações disparam; os dos EUA pelo fechamento do dia anterior | Licença (atraso menor) | Destravado pelos itens A e E |
| 22 | Alerta de variação %, volume ou evento | Investing (preço, %, resultado, volume), Yahoo (resultado, notícia, carteira) | **Parcial:** variação % a partir de agora e % abaixo do preço médio (15/12); volume e evento não | Volume pede dado de pregão que não temos de graça | Feito em 15/12 |
| 23 | Alerta por e-mail | Investing, Sharesight, Stock Events, Yahoo | Não (só push). Parado em 15/12: o envio grátis da Cloudflare só manda para endereço verificado na conta; para qualquer pessoa pede o plano pago Workers Paid (3.000 e-mails por mês inclusos, depois US$ 0,35 por mil; li em developers.cloudflare.com/email-service/platform/pricing). Resend e Brevo pedem conta nova | Conta/dinheiro | Decisão do Paulo |
| 24 | Ficha do ativo com gráfico histórico | Yahoo (40+ anos), Investing, Google, Snowball, getquin, Delta, Simply Wall St | **Tem:** fechamentos de 1 mês a 2 anos (o plano grátis de cada fonte decide), com a linha do preço médio | Construível | Feito (item D, PR #52) |
| 25 | Indicadores fundamentalistas | Investidor10, Status, Yahoo, Google, Snowball, Simply Wall St, INDmoney, Tickertape (8), moomoo, Tiger | **Tem** (15/12): B3 com receita, lucro, margens, ROE, dívida líquida, LPA, VPA, P/L e P/VP (dados abertos da CVM, ODbL, 12 meses até o último trimestre); EUA com os mesmos números do último ano fiscal, menos dívida (dados da SEC, domínio público). P/L e P/VP usam a cotação da pessoa | — | Feito em 15/12 |
| 26 | Notícias | Kinvo, Investidor10, Meus Dividendos, Yahoo, Investing, Google, Moneycontrol, Seeking Alpha, TradeMap (portal) | **Parcial** (15/12): fatos relevantes de 180 dias na página do ativo, com link para o documento na CVM; texto de notícias de terceiros, não | Texto de notícias: Licença | Feito em 15/12 (fatos relevantes) |
| 27 | Calendário de resultados e eventos | Status, Gorila, Meus Dividendos (fatos relevantes), Yahoo, Investing, Google, Snowball, Stock Events | **Tem** (15/12): o calendário junta DARF, renda fixa, proventos e, para as empresas da B3 que a pessoa tem, o prazo do próximo resultado pela Resolução CVM 80 (ITR em 45 dias, DFP em 3 meses), também no .ics; a página da ação liga ao Calendário de Eventos Corporativos que a empresa entregou à CVM (260 empresas). Ressalva: a data exata marcada pela empresa fica no documento dela, não vira evento no app | Data exata em evento: o documento da CVM é PDF livre, sem campo de data | Feito em 15/12 |
| 28 | Comparador de ativos | Investidor10, Status, Google (2) | **Tem** (15/12): variação de preço de até 3 ativos no mesmo gráfico e, embaixo, os números das empresas lado a lado (receita, lucro, margem, ROE, dívida, crescimento, P/L e P/VP), da CVM e da SEC | — | Feito em 15/12 |
| 29 | Filtro e ranking de ações | Investidor10, Status, Yahoo, Tickertape, Simply Wall St | **Parcial** (15/12): filtro das empresas da B3 por ROE, margem, crescimento do lucro, dívida e setor, com os números da CVM; sem filtro por preço (P/L, P/VP) | Filtro por preço: Licença (pede cotação de todo o mercado). Ranking de pessoas: CVM | Feito em 15/12 (sem preço) |
| 30 | Renda fixa e Tesouro | Investidor10, Status, myProfit, Moneycontrol (depósitos) | Tem (com FGC) | — | — |
| 31 | Metas | nenhum confirmado no grátis | Tem | — | — |
| 32 | Rebalancear pelos alvos | Snowball (só compras) | **Tem:** aporte que aproxima dos alvos só com compras (thread de arquitetura) | — | — |
| 33 | Exportar | Gorila (PDF e Excel), Meus Dividendos, Yahoo, Snowball (CSV), Stock Events, Delta (CSV), Ghostfolio, Tickertape, Finanzfluss | Tem (planilha e CSV); PDF não | Construível (PDF) | Depois |
| 34 | Conversa com IA sobre a carteira | Gorila, Google, Stock Events (5 por dia), Simply Wall St (2 por dia), CoinGecko (7) | **Tem:** pergunta no Início; sem IA entende perguntas simples; IA da própria pessoa em Ajustes | Construível | Feito (item F, PR #56) |
| 35 | Patrimônio fora da bolsa (conta, imóvel, outros bens) | getquin, Empower, Parqet (5 outros ativos), Moneycontrol (ouro, imóvel), Money Forward, Finanzfluss | **Tem** (15/12): conta e poupança, imóvel, veículo, previdência, FGTS, participação em empresa, outros bens e dívidas, com o valor que a pessoa informa e a data dele; "Patrimônio somando tudo" (investimentos + renda fixa + bens − dívidas), aviso de valor com mais de um ano, entra em "Onde está o seu dinheiro" e na exportação | Preço automático de imóvel ou carro: sem fonte aberta confiável | Feito em 15/12 |
| 36 | Carteira simulada | moomoo, Tiger, Xueqiu | **Tem** (15/12): até 10 carteiras de compras de mentira, com resultado por moeda, fora de total, imposto, metas e social | — | Feito em 15/12 |
| 37 | Resumo periódico | Simply Wall St (semanal por e-mail), Google (resumos agendados) | **Tem** (15/12): resumo de 7 e 30 dias no Início, com aviso no celular toda segunda ou todo dia 1 (por e-mail: ver linha 23) | — | Feito em 15/12 |
| 38 | App na loja (Android e iOS) | quase todos | Parcial: app instalável pelo navegador, com push | Conta/dinheiro: a conta da Play existe; a da Apple custa US$ 99/ano | Decisão do Paulo |
| 39 | Sem anúncios | Stock Events | Tem | — | — |
| 40 | Parte social | Yahoo, Snowball, getquin, Stock Events, Simply Wall St, moomoo, Tiger, Xueqiu, CoinGecko, CoinMarketCap, Seeking Alpha | Tem (só por convite) | Feed público e copiar carteira: CVM | — |
| 41 | Cotação em tempo real | moomoo (nível 1 dos EUA), Tiger, Empower, Seeking Alpha, CoinGecko, CoinMarketCap | Não (B3 com 30 min de atraso pela brapi grátis) | Licença | Não faço |

Referência, fora da contagem (só faz sentido no mercado de origem): imposto da Índia e do Japão, contas da família do INDmoney, Sharesight com relatórios fiscais australianos. Do lado do Brasil, o IR do Koiward (mês, DARF e declaração anual) já é mais do que qualquer plano grátis brasileiro dá: o mais perto é o simulador de declaração do Meus Dividendos.

## Contagem


- **Recursos na lista:** 41.
- **Antes desta rodada (main 5d4f4a2):** Tem 11 (itens 1, 2, 3, 4, 16, 18, 30, 31, 33, 39, 40); Parcial 16; Não 14.
- **Depois desta rodada (15/12/2026):** Tem 20 (itens 1, 2, 3, 4, 5, 9, 13, 15, 16, 17, 18, 20, 24, 30, 31, 32, 33, 34, 39, 40); Parcial 10 (6, 7, 8, 11, 14, 19, 21, 27, 35, 38); Não 11 (10, 12, 22, 23, 25, 26, 28, 29, 36, 37, 41). Itens 27 e 32 vieram da thread de arquitetura.
- **Depois da rodada da madrugada (15/12/2026, itens G a M):** Tem 24 (1, 2, 3, 4, 5, 9, 10, 13, 15, 16, 17, 18, 20, 24, 25, 30, 31, 32, 33, 34, 36, 37, 39, 40); Parcial 14 (6, 7, 8, 11, 14, 19, 21, 22, 26, 27, 28, 29, 35, 38); Não 3 (12, 23, 41). Entraram alerta de variação % (22), comparador (28), carteira simulada (36), nota em PDF (10), resumo (37) e, pelos dados abertos da CVM, indicadores das empresas da B3 e dos EUA (25, com a SEC), fatos relevantes (26) e filtro por números (29). O alerta por e-mail (23) parou no custo do envio.
- **Depois da noite de 15/12 (itens 28, 19 e 27):** Tem 27 (1, 2, 3, 4, 5, 9, 10, 13, 15, 16, 17, 18, 19, 20, 24, 25, 27, 28, 30, 31, 32, 33, 34, 36, 37, 39, 40); Parcial 11 (6, 7, 8, 11, 14, 21, 22, 26, 29, 35, 38); Não 3 (12, 23, 41). Entraram os números das empresas lado a lado no comparador (28), "Onde está o seu dinheiro" por setor e país (19) e o prazo do próximo resultado das empresas no calendário (27).
- **Depois do item 35 (15/12):** Tem 28; Parcial 10 (6, 7, 8, 11, 14, 21, 22, 26, 29, 38); Não 3 (12, 23, 41). Entrou o patrimônio fora da bolsa, com dívidas (35).
- **O que ficou de fora e por quê:**
  - **Licença:** sincronizar com corretora, banco ou B3 (12), indicadores fundamentalistas (25), texto de notícias (26), filtro e ranking de ações (29, que também esbarra na CVM), tempo real (41), e atraso menor que um dia nos EUA (6, 21).
  - **CVM:** ranking público de quem lucra mais e copiar carteira (parte do 29 e do 40).
  - **Conta/dinheiro:** app na loja da Apple (38, US$ 99 por ano).
  - **Construível, para a próxima rodada:** alerta de variação % (22), nota de corretagem em PDF (10), alerta por e-mail (23, precisa de um serviço de envio), comparador de ativos (28), carteira simulada (36) e resumo periódico (37).
- **Fora da contagem**, como diz a regra no topo: o que só faz sentido no mercado de origem (imposto da Índia e do Japão, contas da família do INDmoney, relatórios fiscais australianos do Sharesight).

## Por que esta ordem

As 3 primeiras coisas que todo concorrente com carteira grátis faz são cotar, mostrar quanto rendeu e listar o que a pessoa acompanha. No Koiward, as duas primeiras dependiam de uma chave que não tinha onde ser colada: sem ela, a B3 não cota, a foto diária não sai, e caem juntos rentabilidade, gráfico, risco, TIR, agenda e Ibovespa. Por isso o item A vem antes de tudo.

- **A.** Ajustes > Fontes de dados de verdade: colar, trocar e tirar a chave da brapi e do CoinGecko, com o estado real de cada fonte. Sai do modo real a lista de exemplo do protótipo (Alpaca, Coinbase).
- **B.** Listas de acompanhamento guardadas no motor, criar, renomear e apagar; alerta de variação %.
- **C.** Importar planilha ou CSV de outro app, com prévia antes de gravar.
- **D.** Gráfico de cotação na ficha do ativo.
- **E.** Ações dos EUA com a chave da própria pessoa, se os termos deixarem.
- **F.** Tela de conversa com a IA, com a chave da pessoa.
