# Arquitetura do motor de dados do Koiward

Versão 4, 12/12/2026 (sem o Zero; três caminhos para a conversa; MCP de mão dupla; catálogo de MCPs e importação da carteira). Este documento descreve como o Koiward busca, confere,
guarda e explica cada número que mostra, e como a pessoa conversa com o app em
linguagem natural.

**Etiquetas usadas aqui.** Cada fato traz a origem:
- **[verificado]**: li na página oficial na data indicada (links no fim);
- **[medido]**: um teste deste repositório mediu;
- **[estimativa]**: conta minha, com as premissas escritas ao lado;
- **[não verificado]**: o que ainda falta conferir.

---

## 1. A ideia em uma frase

Cada fonte de dados é tratada como um **sensor**: tem ruído, atraso, cota,
falhas e uma licença. O motor junta os sensores, confere uns contra os outros,
guarda a origem de cada número e só mostra como **cotação** o que foi
confirmado. O resto aparece como **faixa de confiança** ou como **em dúvida**.

## 2. As peças

```mermaid
flowchart LR
  subgraph Aparelho["Celular / navegador"]
    TR[Tempo real do aparelho<br/>IEX, Coinbase]
    UI[Telas e conversa]
  end
  subgraph Cloudflare
    W[Worker de entrada<br/>login, rotas]
    C[(Coordenador<br/>1 por usuário)]
    M[(Mercado<br/>roteador + agendador<br/>+ índice de alertas)]
    IA[Conversa<br/>IA com ferramentas]
  end
  F1[Fontes do app<br/>só as que permitem redistribuir]
  F2[Fontes do usuário<br/>chave dele]
  UI --> W --> C
  C <--> M
  M --> F1
  C --> F2
  C --> IA
  TR --> UI
```

| Peça | Onde roda | O que faz |
| --- | --- | --- |
| **Worker de entrada** | Worker sem estado | Confere o login (Firebase), manda cada pedido para o Coordenador certo. |
| **Coordenador** | 1 Durable Object por usuário (`getByName(uid)`) | Guarda as chaves cifradas, as cotas, as fontes próprias, os ativos, as posições e os alertas da pessoa. Busca com as chaves dela. É o único lugar onde os dados da chave dela existem. |
| **Mercado** | Durable Object compartilhado, um por grupo de ativos | Roteador com nota de saúde, agendador, consenso, Kalman, índice de alertas e registro de origem dos dados que podem ser compartilhados. |
| **Conversa** | Reconhecedor no aparelho; IA no Coordenador | Recebe a pergunta, chama ferramentas determinísticas, pede à IA só a redação, e confere cada número da resposta. |
| **Servidor MCP** | Worker | Deixa a IA que a pessoa já usa (Claude, por exemplo) ler os dados dela e propor alertas, notas e lançamentos, que ela confirma no app. |
| **Cliente MCP** | Coordenador | Liga ao Koiward os servidores MCP da pessoa (brapi, por exemplo) como fontes, só para leitura. |
| **Agente noturno** | GitHub Actions (manual até o Paulo ligar o agendamento) | Testa cada fonte contra o contrato dela e abre um PR quando uma fonte muda de formato. |

O orquestrador que o Paulo propôs vive **dentro** do Mercado, como o
agendador. Uma camada separada acrescentaria um salto de rede a cada cotação.

### Por que o tempo real fica no aparelho

Decisão já tomada (memória do projeto, 12/12): o tempo real roda no aparelho de
cada pessoa e o servidor só confere alertas. Dois motivos:
- a conexão de saída em tempo real impede o Durable Object de hibernar, e um
  único objeto assim já gasta cerca de 85% da duração grátis do dia
  ([verificado] 13.000 GB-s por dia no Workers Free; [estimativa] 86.400 s ×
  0,128 GB = 11.059 GB-s);
- a Alpaca grátis aceita 30 ativos por conexão ([verificado] em 11/12, memória
  do projeto), o que não escala para muita gente num servidor só.

## 3. A licença manda mais que a velocidade

Cada fonte tem uma ficha de licença:

```js
licenca: {
  redistribuir: false,   // posso mostrar o dado desta fonte a outra pessoa?
  escopo: "usuario",     // "app" = chave do Koiward; "usuario" = chave da pessoa
  dono: "uid-123",       // de quem é a chave
}
```

Regras que o roteador aplica em código, não por convenção:
1. Dado de fonte com `escopo: "usuario"` fica só no Coordenador daquela pessoa.
   Nunca entra no Mercado compartilhado.
2. O Mercado só aceita fonte do app com `redistribuir: true`.
3. "Uma busca serve muita gente" só vale para o item 2.

**Consequência que muda o plano grátis.** A brapi e a Alpaca proíbem
redistribuir ([verificado] em 11/12, memória do projeto). Então, enquanto o
Koiward não tiver uma fonte que permita redistribuir, **nenhuma** cotação de
ação pode ser compartilhada entre pessoas: cada uma traz a própria chave, e o
custo do servidor cresce com o número de pessoas. A busca adaptativa (seção 8)
é o que segura esse custo, porque o servidor só busca de verdade quando um
alerta está perto.

### Fontes abertas (pesquisa de 14/12/2026)

Li os termos de 14 fontes. Resultado:

| Fonte | Mercado | Pode repassar? | No catálogo |
|---|---|---|---|
| Banco Central (SGS: dólar 1, euro 21619) | Cambio | sim, ODbL, citando a fonte ([li em] dadosabertos.bcb.gov.br) | `bcb-cambio` |
| Tesouro Direto (CSV diário) | Tesouro | sim, ODbL ([li em] tesourotransparente.gov.br) | ainda não |
| BCB SGS: Selic 11, CDI 12, IPCA 433 | indicadores | sim, ODbL | ainda não (não é preço: precisa de tipo "indicador") |
| CoinPaprika Free | Cripto | só sem fins comerciais, com "Powered by Coinpaprika" ([li em] coinpaprika.com/api-terms-of-use) | `coinpaprika-brl`, `coinpaprika-usd` |
| B3, Yahoo, Alpha Vantage, Twelve Data, Tiingo, Polygon/Massive, FMP, EODHD, Coinbase, Kraken, CoinLore | ações e cripto | não | — |

Não existe fonte grátis que permita repassar cotação de **ações** (B3 e EUA).
Decisão do Paulo (14/12): agora, tudo o que é grátis: ações pela chave de cada
pessoa (escopo "usuario") e as fontes abertas acima para todo mundo. O motor
fica pronto para o pago:

- `licenca.comercial: false` marca fonte que só vale para app sem fins
  comerciais. Com `MODO_PAGO = "1"` no Worker, o roteador desliga essas fontes
  sozinho, inclusive fichas com a chave da pessoa (caso do TMDB no Sofaly: a
  chave do usuário não dispensa a licença comercial quando o app tem receita).
- Uma fonte licenciada (paga) entra como mais uma ficha: `escopo: "app"`,
  `redistribuir: true`, `comercial: true`.
- `licenca.atribuicao` é o crédito que a licença exige; a `/api/cotacao` devolve
  esse texto em `atribuicao` e o app mostra na faixa do topo.
- `ativos` na ficha é a lista do que a fonte cobre (código do app → código da
  fonte). O roteador só chama a fonte para esses ativos.

**Descoberto em 14/12/2026, com a primeira operação real:** as duas fontes
abertas não respondem ao motor quando o pedido sai da Cloudflare (verifiquei com
uma prévia `wrangler dev --remote`, nada publicado):

- CoinPaprika sem chave: HTTP 402, "60 requests per hour" por endereço. Os
  endereços de saída da Cloudflare são divididos com muita gente, e o limite já
  chega estourado.
- Banco Central (api.bcb.gov.br e olinda.bcb.gov.br): HTTP 403 para a Cloudflare.

Do Dell (internet de casa) as duas respondem, e as duas liberam CORS (`*`).
Correção: `app/aparelho.js`. Quando o motor não traz o preço, o celular da pessoa
pede direto à fonte. O limite passa a ser o da internet dela, e o dado vai da
fonte para ela, sem o Koiward repassar nada. Sem cotação nenhuma, a posição vale
o preço de compra (nunca o preço de exemplo do desenho) e a faixa avisa.

Para os alertas (que rodam no motor, com o app fechado):

- **Dólar:** ficha `ipea-cambio`. O Ipeadata republica a mesma PTAX de venda
  (série GM366_ERV366, origem Bacen/SGS) e responde à Cloudflare. Termos
  ([li em] ipeadata.gov.br/ajuda, "Direito de uso"): informação pública, livre
  para distribuir e copiar citando o Ipeadata. Fica um dia útil atrás, e a API
  ignora filtros (devolve a série inteira, ~1,8 MB). Por isso quem busca é o
  **cofre compartilhado** (`src/worker/compartilhado.js`, Durable Object
  `Compartilhado`, um só para o app inteiro): uma busca a cada 12 horas; se a
  fonte cair, vale o último valor bom, com a hora dele. Só ficha do catálogo usa
  o cofre (campo `compartilhado`); ficha da pessoa não consegue.
- **Cripto:** mesma decisão das ações, chave de cada pessoa. Fichas
  `coingecko-usd` e `coingecko-brl` (plano Demo, grátis, chave criada pela
  própria pessoa, 10 mil chamadas/mês). Termos lidos em 14/12: o Demo não dá
  direito comercial (support.coingecko.com, FAQ 1) e exige "Powered by
  CoinGecko" (api_terms 4.4). Com plano pago no Koiward, a CoinGecko exige plano
  pago do próprio Koiward mesmo com a chave da pessoa (FAQ 8): `comercial: false`.
  Sem chave, o app confere o alerta com o preço que o celular buscou, e só
  enquanto está aberto; o app diz isso ao criar o alerta.
- Descartadas: Coinbase (responde à Cloudflare, mas os termos de dados de
  mercado proíbem mostrar a terceiros, inclusive derivados); CoinPaprika (não há
  chave grátis; o grátis é só uso pessoal); CoinMarketCap com chave da pessoa
  (os termos proíbem compartilhar a chave). A chave Basic grátis do **próprio
  Koiward** na CoinMarketCap tem licença comercial para até 100 mil usuários com
  "Data provided by CoinMarketCap.com", mas pede conta do Paulo.

[atenção] A página de preços da CoinPaprika diz "Personal use only" para o
grátis, mais restrito do que a leitura de antes ("sem fins comerciais"). O app
ainda usa a CoinPaprika no celular da pessoa; decidir com o Paulo.

[não verificado] Se a chave de cada pessoa na brapi continua valendo quando o
Koiward tiver plano pago: a brapi respondeu em 12/12 que a chave da pessoa é
permitida, mas é preciso conferir se a resposta cobre app com receita antes de
ligar o modo pago.

## 4. Registro de origem (cada número sabe de onde veio)

Toda cotação entra como um **evento imutável**:

| Campo | Exemplo |
| --- | --- |
| `ativo` | `PETR4` |
| `fonte` | `brapi` |
| `dono` | `app` ou o `uid` |
| `preco` | `37.42` |
| `moeda` | `BRL` |
| `ts_bolsa` | hora em que a bolsa registrou o preço |
| `ts_chegada` | hora em que o Koiward recebeu |
| `atraso_declarado_ms` | `1800000` (30 min) |
| `licenca` | `{"redistribuir":false}` |

Imutável quer dizer: o banco **recusa** `UPDATE` e `DELETE` nessas tabelas
(gatilhos do SQLite que abortam). Erro de fonte se corrige com um **evento de
correção** que aponta para o original. A carteira e os gráficos são
recalculados a partir dos eventos, com as correções aplicadas.

Isso dá três coisas:
- tocar em qualquer número e ver a fonte, a hora e a conta;
- rever o passado como foi ("o que o app mostrava às 14h32");
- invalidar uma fonte num intervalo e recalcular tudo sem remendo.

### O limite que dita o formato

O Workers Free dá **100.000 linhas escritas por dia** e cada índice conta como
mais uma linha escrita ([verificado] em 12/12, páginas de preço dos Durable
Objects e do D1). Um evento por tique estoura isso rápido. Por isso:
- os tiques ficam na memória e são gravados em **blocos**: uma linha por
  ativo, por fonte, a cada 5 minutos, com os tiques compactados dentro;
- cada número continua tendo endereço próprio: `bloco_id` + posição no bloco;
- um tique só entra no bloco se o preço mudou ou se passou 1 minuto;
- a tabela de blocos tem um índice só (`ativo, inicio`).

[estimativa] 30 ativos × 2 fontes × 12 blocos por hora × 24 h = 17.280 linhas,
×2 pelo índice = 34.560 linhas por dia, um terço da cota grátis.

**Risco conhecido:** se o objeto for despejado da memória antes de gravar o
bloco, perdem-se até 5 minutos de tiques. A cotação mostrada não se perde,
porque o último preço confirmado é gravado à parte a cada mudança de estado.

## 5. Roteador com nota de saúde

Para cada tipo de dado (cotação B3, EUA, cripto, câmbio, proventos) há uma fila
de fontes. Cada fonte tem uma **nota de saúde** de 0 a 1, recalculada a cada
chamada:

| Medida | Como entra na nota |
| --- | --- |
| Latência | média móvel exponencial; mais lenta, nota menor |
| Taxa de erro | média móvel exponencial dos erros |
| Cota restante | abaixo de 10% derruba a nota |
| Atraso declarado | brapi 30 min pesa contra; IEX ao vivo pesa a favor |
| Acerto no consenso | probabilidade Beta de concordar com as outras (seção 6) |

**Disjuntor:** 3 falhas seguidas tiram a fonte da fila. Ela volta sozinha
depois de 30 s, 1 min, 2 min… (dobra a cada nova queda, até 30 min), com uma
chamada de teste antes de voltar de vez.

**Esquecimento:** um erro antigo pesa metade a cada 10 minutos. Sem isso, uma
fonte que errou duas vezes e perdeu o primeiro lugar quase nunca seria chamada
de novo e ficaria de castigo para sempre (o teste de caos mostrou isso).

**Exploração:** em 5% das buscas o roteador experimenta a segunda melhor fonte,
para a nota dela não ficar velha. É a ideia do "multi-armed bandit": quase
sempre usar a melhor, às vezes testar as outras. Custa pouco e evita ficar
preso numa fonte que piorou devagar.

## 6. Consenso e "em dúvida"

Quando há mais de uma fonte para o mesmo ativo, o motor alinha as observações
no tempo (descontando o atraso declarado de cada uma) e compara:

| Estado | Quando | O que o app mostra |
| --- | --- | --- |
| `confirmado` | 2 ou mais fontes concordam dentro da tolerância | o preço |
| `fonte_unica` | só uma fonte respondeu | o preço, com a marca "uma fonte" |
| `em_duvida` | as fontes discordam acima da tolerância | o último confirmado e o aviso "em dúvida" |
| `velho` | nada novo além do atraso esperado | o último confirmado, com a idade |

A **tolerância** é o maior de: 2 vezes o passo mínimo de preço, ou 0,3%, ou o
que a volatilidade do momento explica para a diferença de horário entre as
observações (comparadas duas a duas). A fonte que destoa da maioria perde nota
de acerto; sem maioria, ninguém é punido, porque não dá para saber quem errou.

## 7. Filtro de Kalman e faixa de confiança

Um filtro de Kalman junta medições com ruído num valor estimado e numa
incerteza, como num experimento com vários sensores.

- **Estado:** o logaritmo do preço. Trabalhar no log deixa a faixa
  proporcional ao preço.
- **Modelo:** passeio aleatório. A incerteza cresce com o tempo na proporção da
  volatilidade medida (média móvel dos retornos ao quadrado).
- **Medição atrasada:** uma cotação da brapi com 30 min de atraso mede o preço
  de 30 min atrás. O filtro a usa como medição do preço atual com a incerteza
  aumentada pelo que o preço pode ter andado nesses 30 min. É uma aproximação
  conservadora, escrita no código.
- **Ruído de cada fonte:** aprendido pelos resíduos de cada uma.

**Regra que não se quebra:** a estimativa nunca é mostrada como cotação. O
objeto da estimativa tem `tipo: "estimativa"`, e a função que formata preço
recusa esse tipo. A estimativa só alimenta a faixa ("entre 37,30 e 37,55, 95%")
e a decisão de "em dúvida".

## 8. Busca adaptativa

O agendador decide quando buscar cada ativo, conforme:
- **volatilidade** do momento (vinda do Kalman);
- **atenção**: quantas pessoas acompanham;
- **distância ao alerta mais próximo**, medida em desvios padrão.

Para cada ativo, ele calcula a **urgência**: a chance de o preço cruzar o
alerta mais próximo antes da próxima busca, multiplicada pela atenção. A cota
de cada fonte vira um orçamento do dia, repartido pelas horas de pregão, e vai
primeiro para os ativos mais urgentes.

Um ativo parado e longe de qualquer alerta é buscado a cada 15 min ou menos
vezes. Um ativo a meio desvio do alerta é buscado no intervalo mínimo da
fonte.

**Efeito na cota de duração.** [estimativa] Um objeto acordado por alarme a
cada minuto fica na memória o dia todo e gasta como uma conexão aberta. Com
buscas espaçadas quando nada está perto de um alerta, ele hiberna entre os
alarmes. [não verificado] Quanto tempo a Cloudflare leva para tirar da memória
um objeto ocioso: medir no primeiro teste publicado.

## 9. Índice de alertas

Os limites de todos os alertas de um ativo ficam em duas listas ordenadas:
"acima" em ordem crescente, "abaixo" em ordem decrescente. Quando o preço vai
de `p0` para `p1`, uma busca binária acha de uma vez todos os alertas "acima"
com limite entre `p0` e `p1`. O custo é proporcional ao logaritmo do número de
alertas mais os que dispararam, e não ao total.

- Cada alerta dispara uma vez por cruzamento e se rearma quando o preço volta
  além de uma margem (para não piscar em torno do limite).
- No banco, a mesma ordem é um índice `(ativo, lado, limite)`.
- Um alerta só dispara com preço `confirmado` ou `fonte_unica` (nunca com
  estimativa e nunca com `em_duvida`), salvo se a pessoa escolher o contrário.

## 10. Adaptadores declarativos

Cada fonte é descrita por uma ficha, sem código:

```json
{
  "id": "brapi-cotacao",
  "url": "https://brapi.dev/api/quote/{ativo}",
  "chave": { "onde": "query", "nome": "token" },
  "resposta": {
    "lista": "results",
    "preco": "regularMarketPrice",
    "hora": "regularMarketTime",
    "formato_hora": "iso",
    "moeda": "currency"
  },
  "atraso_declarado_ms": 1800000,
  "licenca": { "redistribuir": false },
  "cota": { "por_dia": 47 }
}
```

Um único executor lê qualquer ficha. Antes de aceitar uma ficha nova, o motor
confere: só `https`; o endereço da API é o da documentação ou um subdomínio da
base dela (em hospedagem compartilhada como github.io, só o mesmo endereço);
redirecionamento é recusado, para a chave não seguir para outro lugar; a chave
só vai no lugar declarado; os caminhos dos campos existem; `escala` só aceita
potência de 10; ferramenta MCP só de leitura (lista de nomes permitidos, mais a
anotação `readOnlyHint` do servidor quando ela vier).

**Com IA:** quando a pessoa cola a chave de uma API nova e o endereço da
documentação, a IA lê a documentação e propõe a ficha. A IA nunca vê a chave.
A ficha nova entra em **quarentena**: seus números aparecem como `fonte_unica`
de origem nova e não disparam alertas, até concordar com as fontes conhecidas
em 20 comparações seguidas.

### Fontes por MCP (o Koiward como cliente MCP)

A outra mão da via: a pessoa conecta ao Koiward os servidores MCP que ela já
usa (corretora, exchange, provedor de dados). Cada servidor vira uma fonte no
roteador, com as mesmas regras das fontes por chave:
- **escopo `usuario`**: os dados ficam só no Coordenador dela;
- **nota de saúde, disjuntor e cota** iguais aos das outras fontes;
- **quarentena e teste de consenso** antes de disparar alertas;
- **ficha declarativa**: a ficha diz qual ferramenta do servidor chamar e em
  que campo está o preço. A IA propõe a ficha lendo a lista de ferramentas do
  servidor, como faz com a documentação de uma API.

Regras de segurança:
- O Koiward só **lê** por MCP. Ferramentas que enviam ordem, transferem ou
  mudam a conta ficam fora da ficha, e o executor recusa chamar ferramenta que
  não está na ficha.
- O texto que o servidor devolve nunca vai para uma IA que tem ferramentas de
  escrita. O executor só extrai os campos numéricos da ficha.
- Só servidores remotos (HTTPS) servem, porque o Coordenador roda na nuvem. Um
  servidor que roda só no computador da pessoa não alcança o Koiward.

**No código (14/12/2026):** `src/motor/cliente-mcp.js` fala o transporte
Streamable HTTP das versões 2025-03-26 a 2025-11-25 ([li em] Context7):
initialize, aviso de iniciado, `tools/list` e `tools/call`, com resposta em JSON
ou SSE e o `Mcp-Session-Id` em todo pedido; reabre a sessão uma vez se o servidor
a esquecer. Além da ficha, o cliente só chama ferramenta que o servidor lista
e, se o servidor a descreve, ela precisa se dizer só de leitura
(`readOnlyHint: true`, sem `destructiveHint`). Não segue redirecionamento.
A chave da pessoa vai onde a ficha manda (bearer, cabeçalho ou query).

Ainda não: servidor MCP que pede login OAuth próprio (o caso da Belvo e de
corretoras). Para esses, o Koiward precisa ser cliente OAuth do servidor da
pessoa (abrir a tela de login dele e guardar o token no cofre). [não verificado]
os detalhes do login da Belvo. A versão 2026-07-28 do MCP, sem sessão, também
ainda não é falada.

### Catálogo de MCPs e agregadores que entram como fonte

| Provedor | O que traz | Grátis para a pessoa? | Exige contrato do Koiward? | Licença / observação | Plano do Koiward | Origem |
| --- | --- | --- | --- | --- | --- | --- |
| **brapi** (MCP oficial, remoto) | Cotação B3, câmbio, cripto, proventos, Selic, IPCA, CDI, FIIs, Tesouro, opções (92 ferramentas) | Sim, plano grátis com 1.000 requisições por mês, a mesma cota da API | Não: a pessoa entra com a conta brapi dela | Proíbe redistribuir: fica só com a pessoa | Grátis | [verificado] 12/12, documentação da brapi; licença [verificado] 11/12 |
| **Belvo** (Data Access MCP) | Contas e transações de bancos do Brasil (Open Finance); o conector tem uma ferramenta de investimentos | O conector da Belvo no Claude é para a pessoa consultar os próprios dados; preço para ela não informado | Sim, para um app usar em nome das pessoas: o MCP "não tem custo extra", paga-se a API por baixo | Consentimento da pessoa em cada acesso | Pago (contrato) | [verificado] 12/12, páginas da Belvo e do conector. [não verificado] dados de investimento e preço |
| **Pluggy** | Open Finance (contas, transações, investimentos) | Não se aplica | Sim. Um relato de desenvolvedor cita cerca de R$ 2.500 por mês (Belvo, R$ 6.000) | Só achei servidores MCP de terceiros | Pago (contrato) | [não verificado] preço oficial e MCP oficial; o relato é de junho/2026 no TabNews |
| **Banco MCP** (revenda que usa a Pluggy por baixo) | Open Finance | A partir de R$ 19,90 por mês por conta conectada | Não, se a pessoa assinar | Serviço de terceiro | Pago pela pessoa, fora do Koiward | [não verificado] fora do relato do TabNews |
| **Coinbase** | Cotação de cripto, saldos e ordens | Sim (conta Coinbase da pessoa) | [não verificado] | Ordens ficam fora da ficha | Grátis | [verificado] o conector existe nesta sessão |
| **Alpaca** | Cotação EUA e posições | Sim | Não | Roda no computador da pessoa: não alcança o Koiward na nuvem | Fora (não alcança a nuvem) | [verificado] 12/12, documentação da Alpaca |
| **Interactive Brokers, Binance, XP, BTG, Rico, Clear** | Posições e cotações | — | — | Só servidores de terceiros em diretórios | A decidir | [não verificado] |

O executor trata cada um como os outros: escopo `usuario`, só leitura,
ficha declarativa, quarentena e consenso.

### Importar a carteira sem pagar agregador

O pedido mais valioso é importar carteira e operações da B3 e da corretora
sozinho. O Open Finance por agregador custa caro para o Koiward (tabela
acima). Três caminhos grátis, do mais automático para o mais manual:
1. **Duas IAs, uma conversa.** A pessoa que já tem, no Claude dela, o conector
   da Belvo e o do Koiward pede: "importa meus investimentos para o
   Koiward". O Claude lê pela Belvo e propõe os lançamentos pelo MCP do
   Koiward, e ela confirma no app. Custo do Koiward: zero. [não verificado]
   Se o conector da Belvo devolve posições de investimento para uma pessoa
   física.
2. **Arquivo.** Extrato exportado da Área do Investidor da B3 ou nota de
   corretagem em PDF: um leitor determinístico para os formatos conhecidos e a
   IA (caminhos 2 e 3 da conversa) para os outros, sempre com confirmação.
3. **Digitação**, com o reconhecedor de frases ("comprei 100 PETR4 a 37,40
   ontem").

[não verificado] A B3 tem uma API para terceiros lerem a Área do Investidor;
precisa conferir as condições e o custo.

## 11. Agente noturno

Um programa (`scripts/agente-noturno.js`) roda cada ficha contra uma chamada de
teste e confere o contrato: os campos existem, os tipos batem, o preço está na
faixa dos últimos dias. Se uma ficha quebrou, ele escreve o diagnóstico e,
com IA, propõe a ficha corrigida e os testes. Depois abre um PR no repo
Koiward. Ninguém junta nada sem o Paulo.

Roda no GitHub Actions, na nuvem: não depende de nenhuma máquina ligada. A IA
dele é a reserva do Workers AI ou uma chave guardada nos segredos do repo. Sem
IA, ele ainda abre o PR com o diagnóstico e o teste que falhou.

O arquivo do GitHub Actions começa só com disparo manual. Ligar o agendamento
noturno e guardar as chaves nos segredos do repositório é escolha do Paulo,
porque gasta minutos de Actions de um repo privado e, com IA, gasta chamadas.

## 12. Banco de falhas (teste de caos)

Um simulador de fontes, determinístico, com cenários:
- fonte que **atrasa** (latência sobe aos poucos);
- fonte que **mente** (preço com desvio fixo);
- fonte que **cai** no meio do pregão e volta;
- fonte que fica **velha** (repete o mesmo preço);
- fonte que estoura a **cota** (erro 429);
- fonte que **muda de formato**.

Cada versão do motor passa por todos. As propriedades conferidas: nenhum
número errado aparece como `confirmado`; a fonte que mente vira `em_duvida` e
perde nota; o roteador troca de fonte e volta quando ela se recupera; nenhum
alerta dispara com dado em dúvida.

## 13. Conversa em linguagem natural

A pessoa pergunta ("quanto a minha carteira subiu esta semana?", "por que a
PETR4 está em dúvida?") e recebe a resposta com os dados do sistema. Há três
caminhos, e os três obedecem às mesmas regras:
- a IA só chama **ferramentas determinísticas** do Koiward (`cotacao`,
  `carteira`, `historico`, `alertas`, `origem_do_numero`, `estado_das_fontes`)
  e nunca calcula: somas, variações e médias vêm das ferramentas;
- cada resultado de ferramenta volta com uma referência (`ref`) que guarda a
  fonte e a hora;
- todo número na resposta leva a fonte e a hora.

### Caminho 1: a IA que a pessoa já usa conversa com o Koiward (servidor MCP)

O Koiward publica um **servidor MCP remoto** (o protocolo que Claude, ChatGPT e
outros usam para ligar ferramentas externas). A pessoa adiciona o endereço do
Koiward na IA dela e entra com a conta Google do Koiward. É uma via de mão
dupla:

- **Ler:** carteira, alertas, notas da linha do tempo, cotações com o estado
  (`confirmado`, `em_duvida`), fontes e a origem de cada número.
- **Escrever o que o app permite:** criar ou mudar alerta, anotar na linha do
  tempo de um ativo, lançar uma operação já feita na carteira. Cada escrita
  vira um **pedido pendente** no Coordenador da pessoa, e só vale depois que ela
  confirma dentro do app (aviso no celular com "Confirmar" e "Recusar"). Um
  pedido não confirmado em 24 h expira.
- **Nunca:** enviar ordem a corretora, mover dinheiro ou mudar chaves e fontes.
  Essas ferramentas não existem no servidor MCP do Koiward, então nenhuma IA
  consegue pedir isso.

Mais:
- **Vantagem:** usa a assinatura que a pessoa já paga (assinatura não é chave
  de API) e não custa nada ao Koiward além de algumas requisições do Worker.
- **Login:** OAuth com a mesma conta Google do app. Cada pessoa só vê e só
  escreve nos dados dela. Feito em `src/worker/oauth.js` (14/12/2026), pela
  especificação de autorização do MCP de 2026-07-28 ([li em] Context7):
  1. A IA chama o `/mcp` sem token e recebe 401 com
     `resource_metadata="https://api.koiward.com/.well-known/oauth-protected-resource"`.
  2. Lê os metadados (`/.well-known/oauth-authorization-server`): PKCE S256,
     cliente por documento (CIMD) ou registro na hora em `/oauth/registrar`.
  3. Manda a pessoa para `/oauth/autorizar`, que confere o pedido e leva à tela
     `https://koiward.com/autorizar`. Lá ela entra com o Google e diz sim ou não.
  4. A tela chama `/oauth/aprovar` com o login; o Worker cria uma concessão no
     Coordenador dela e devolve o código (vale 1 minuto, uma vez só).
  5. A IA troca o código em `/oauth/token` (confere PKCE, cliente, endereço de
     volta e recurso) e recebe um token de acesso de 1 hora, preso ao `/mcp`, e
     um de renovação de 60 dias, que gira a cada uso.
  - Tudo é assinado com HMAC de uma chave derivada do `SEGREDO_COFRE`; o que
    precisa de memória (concessão, código usado, versão da renovação) fica no
    Coordenador da pessoa.
  - Código usado duas vezes ou renovação antiga reusada derrubam a concessão.
  - A pessoa vê e desliga as IAs ligadas em `GET/DELETE /api/concessoes`; o
    acesso cai na hora. Os pedidos pendentes mostram o nome da IA que pediu.
- **Limite:** o Koiward não controla o texto final que a IA de fora escreve.
  Ele garante que os números das ferramentas venham com fonte, hora e estado;
  a conferência de números do caminho 2 não alcança uma IA de fora.

Quem aceita MCP remoto hoje:

| Produto | Situação | Origem |
| --- | --- | --- |
| Claude | Aceita em todos os planos, inclusive o grátis (o grátis com 1 conector próprio). Adiciona-se na web e no app de computador; depois funciona também no celular. OAuth, chave ou sem login. | [verificado] 12/12, central de ajuda do Claude |
| ChatGPT | Só nos planos Business e Enterprise/Edu, e só na web. | [verificado] 12/12, central de ajuda da OpenAI |
| Gemini (app) | Aceita, mas só para maiores de 18 anos nos EUA, com conta Google pessoal, histórico ligado e em inglês. | [verificado] 12/12, central de ajuda do Gemini |
| Grok | A API da xAI aceita MCP remoto. | [verificado] 12/12, documentação da xAI. [não verificado] o app do Grok |
| Perplexity | A API (Agent API) aceita MCP remoto. | [verificado] 12/12, documentação da Perplexity. [não verificado] o app da Perplexity |

Consequência para o Brasil hoje: pelo app de consumo, só o Claude atende a
qualquer pessoa. Os outros aceitam pela API, o que leva ao caminho 2.

### Caminho 2: a chave de IA da pessoa, dentro do chat do Koiward

A pessoa cadastra a chave de API dela (Anthropic, OpenAI, Gemini, Grok,
Perplexity e afins) e conversa com a IA dela dentro do Koiward.

- A chave fica cifrada no Coordenador dela, igual às chaves de fontes de dados,
  e só é usada nas chamadas daquela pessoa.
- Um adaptador por formato de API: o formato da Anthropic e o formato
  compatível com o da OpenAI. A xAI oferece uma API compatível com a da
  OpenAI ([verificado] 12/12, documentação da xAI). [não verificado] o formato
  e o suporte a ferramentas do Gemini e da Perplexity.
- Aqui o Koiward controla a resposta, então vale a **conferência de
  números**: antes de mostrar, o motor confere cada número do texto contra os
  números que as ferramentas devolveram. Número que não veio de ferramenta faz
  a resposta ser recusada e refeita uma vez. Se falhar de novo, o app mostra só
  os dados das ferramentas, sem o texto da IA.
- A tela troca cada `[ref]` pela fonte e a hora ("R$ 37,42, brapi, 14h02, 30
  min de atraso").
- Custo para o Koiward: zero. Paga a pessoa, no provedor dela.

### Caminho 3: o modelo simples do app

O Koiward responde um conjunto fechado de perguntas: preço, carteira,
variação, alertas, proventos, fontes. Para isso, o "modelo" do app é em
primeiro lugar um **reconhecedor de perguntas** sem IA generativa: ele acha a
intenção ("quanto está", "minha carteira", "por que em dúvida") e as entidades
(ativo, período, valor) com regras e um dicionário de tickers, em português e
inglês. Roda no aparelho, não custa nada, responde na hora e não inventa
número, porque a resposta é um modelo de frase preenchido pelas ferramentas.

Para perguntas que o reconhecedor não entende, há duas opções de IA pequena:

| Opção | Custo | Limites |
| --- | --- | --- |
| **Na nuvem: Workers AI**, modelo pequeno com ferramentas | Grátis até 10.000 neurons por dia para a conta inteira ([verificado] 12/12); acima disso US$ 0,011 por 1.000 neurons, só no plano pago | Cota grátis dividida entre todos (tabela abaixo) |
| **No aparelho: Prompt API do Chrome** (Gemini Nano) | Zero | Chrome 148 em diante, só Windows, Mac, Linux e ChromeOS; Android depois; sem ferramentas no lançamento ([verificado] 12/12, anúncio do Chrome de abr/2026). Não serve para celular hoje |
| **No aparelho: modelo baixado no navegador** (WebLLM, Transformers.js) | Zero | [não verificado] tamanho do download (algumas centenas de MB, pelo que sei) e se roda bem em celular comum. Precisa de WebGPU |

Por isso a escolha é: reconhecedor no aparelho para quase tudo, e Workers AI
como reserva para o que ele não entender, com limite de perguntas por pessoa
por dia. Quando a reserva do dia acaba, o reconhecedor continua funcionando e
o app diz quando a reserva volta.

Custo da reserva na nuvem. Premissas [estimativa]: uma pergunta usa 2
chamadas, somando 6.000 tokens de entrada e 400 de saída.

| Modelo do Workers AI | Preço [verificado 12/12] por milhão (entrada/saída) | Por pergunta [estimativa] | Grátis por dia [estimativa] |
| --- | --- | --- | --- |
| `llama-3.1-8b-instruct-fp8-fast` | US$ 0,045 / 0,384 | US$ 0,00042 | ~260 perguntas para o app inteiro |
| `qwen3-30b-a3b-fp8` | US$ 0,051 / 0,335 | US$ 0,00044 | ~250 |
| `gemma-4-26b-a4b-it` | US$ 0,10 / 0,30 | US$ 0,00072 | ~150 |
| `gpt-oss-120b` | US$ 0,35 / 0,75 | US$ 0,0024 | ~45 |

- A coluna "grátis por dia" converte os preços em neurons pela tabela da
  Cloudflare.
- [estimativa] Se o reconhecedor resolver a maior parte das perguntas, a
  reserva grátis aguenta bem mais gente. Medir a fração real quando houver uso.
- [não verificado] Quais modelos do Workers AI aceitam ferramentas: a página
  de "function calling" cita só o `hermes-2-pro-mistral-7b` e manda ver o
  catálogo. Testar antes de escolher.
- [não verificado] O preço mínimo do plano pago do Workers.

### Ordem de uso (a conversa também é roteada)

A conversa usa a mesma ideia do roteador de dados: começa pelo mais barato
que serve.
1. Reconhecedor sem IA, no aparelho.
2. Chave de IA da própria pessoa, se ela cadastrou.
3. Reserva do Workers AI do app, com limite por pessoa e limite total.

O servidor MCP (caminho 1) corre em paralelo: é a pessoa que pergunta na IA
dela, fora do app.

**Recomendação de investimento:** a conversa não recomenda comprar nem
vender. [não verificado] As regras da CVM sobre quem pode fazer recomendação de
investimento; conferir antes de mudar isso.

**Privacidade:** pelo caminho 2, a pergunta e os dados da carteira vão ao
provedor que a pessoa escolheu. Pelo caminho 3 na nuvem, ficam na Cloudflare.
Pelo caminho 1, a IA da pessoa recebe o que as ferramentas devolvem. A
política de privacidade precisa dizer isso.

## 14. Coordenador (por usuário)

- Chaves das fontes cifradas com AES-GCM. A chave de cifra é derivada (HKDF)
  de um segredo do Worker e do `uid`. O texto puro só existe durante a
  chamada à fonte.
- Cotas por fonte e por dia, para não estourar a conta grátis da pessoa na
  brapi (~47 chamadas por dia útil, [verificado] 11/12).
- Ativos, posições, alertas e histórico da conversa.
- Hiberna quando ninguém usa: não gasta duração parado.

## 15. Etapas de construção

Cada etapa funciona sozinha e tem testes que rodam com `npm test` (só o Node,
sem pacote extra).

| Etapa | Entrega |
| --- | --- |
| 1 | Registro de origem em blocos, índice de alertas, roteador com nota de saúde e disjuntor |
| 2 | Consenso e "em dúvida" |
| 3 | Kalman com faixa de confiança e busca adaptativa |
| 4 | Adaptadores declarativos (e a proposta por IA), agente noturno, conversa (reconhecedor, chave da pessoa, conferência de números, servidor MCP com pedidos pendentes, fontes por MCP), banco de falhas |
| depois | Ligar tudo nos Durable Objects do Worker e publicar, com o sim do Paulo |

## 16. Riscos

- **Nenhuma fonte grátis redistribuível para B3.** Sem ela, cada pessoa
  precisa da própria chave para ações brasileiras. É o maior risco de
  produto.
- **Cota de linhas escritas.** O registro em blocos é obrigatório, não
  otimização.
- **Qualidade da IA barata.** Testar os modelos com ferramentas antes de
  prometer a reserva na nuvem a todo mundo.
- **MCP fora do Brasil.** Hoje só o Claude aceita MCP remoto para qualquer
  pessoa no app de consumo; ChatGPT exige plano empresarial e o Gemini, os EUA.
- **Estimativa vista como cotação.** Protegido por tipo no código e por teste.

## 17. Plano grátis e plano pago

Regra do Paulo (12/12): o que cabe no grátis entra no plano grátis; o que tem
custo vai para o plano pago, com preço que cobre o custo e dá pelo menos 1% de
lucro.

**Grátis:** fontes por chave ou MCP da própria pessoa (brapi, Coinbase),
tempo real no aparelho, alertas, consenso, origem dos números, reconhecedor de
perguntas, conversa com a chave de IA da pessoa, servidor MCP do Koiward,
importação por arquivo e pelo "duas IAs, uma conversa", reserva de IA na nuvem
dentro da cota grátis.

**Pago:** o que custa ao Koiward por mês: Open Finance por agregador, licença
comercial de cotações, mais perguntas de IA na nuvem além da cota grátis, e o
plano pago da Cloudflare quando o grátis não couber.

**Preço mínimo por pessoa:**

    preço ≥ (custo fixo / pessoas pagantes + custo por pessoa) × 1,01
            ÷ (1 − taxa da loja − impostos)

[estimativa] Exemplos, com taxa da loja de 15% e sem impostos (os dois
[não verificado]):

| Item | Custo | 100 pagantes | 1.000 pagantes |
| --- | --- | --- | --- |
| Open Finance pela Pluggy | ~R$ 2.500 por mês fixo (relato do TabNews) | R$ 29,71 por mês | R$ 2,97 por mês |
| Open Finance revendido (Banco MCP) | ~R$ 19,90 por conta conectada por mês | R$ 23,65 por conta | R$ 23,65 por conta |
| Licença comercial de cotações | US$ 499 a 2.499 por mês (memória do projeto, 11/12) | US$ 5,93 a 29,69 | US$ 0,59 a 2,97 |
| IA na nuvem além da cota | US$ 0,00042 por pergunta (`llama-3.1-8b`) | 90 perguntas por mês: US$ 0,045 | igual |

O preço final soma os itens que o plano pago incluir. Os números de
agregadores vêm de um relato de desenvolvedor e precisam de cotação oficial
antes de qualquer decisão.

## 18. O que já está no código (branch motor-de-dados)

Tudo roda com `npm test`, só com o Node, sem pacote novo. 103 testes.

| Arquivo | O que faz |
| --- | --- |
| `src/motor/origem.js` | Registro de origem em blocos, imutável, com correções |
| `src/motor/alertas.js` | Índice ordenado de alertas, rearme com margem, guardado no banco |
| `src/motor/roteador.js` | Nota de saúde, disjuntor, esquecimento, exploração, licença |
| `src/motor/consenso.js` | Confirmado, fonte única, em dúvida, velho; último confirmado no banco |
| `src/motor/kalman.js` | Filtro de Kalman com faixa de confiança |
| `src/motor/exibir.js` | Trava: estimativa nunca sai como cotação |
| `src/motor/agendador.js` | Busca adaptativa e divisão da cota |
| `src/motor/adaptadores.js` | Fichas de fontes (HTTP e MCP) e quarentena |
| `src/motor/mercado.js` | Linha de montagem: busca, origem, Kalman, consenso, alertas |
| `src/motor/cofre.js` | Chaves da pessoa cifradas (AES-GCM com HKDF) |
| `src/motor/propor-ficha.js` | A IA propõe a ficha de uma API nova, com travas |
| `src/conversa/` | Ferramentas, reconhecedor, conferência de números, provedores de IA |
| `src/mcp/servidor.js` | Servidor MCP de mão dupla, com pedidos pendentes |
| `scripts/agente-noturno.js` | Confere as fichas e prepara o PR |
| `fontes/` | Fichas da brapi (REST e MCP), ainda não conferidas numa chamada real |
| `src/worker/koiward.js` | Worker de entrada: confere o login e chama o Coordenador da pessoa |
| `src/worker/auth.js` | Confere o token do Firebase (RS256, chaves públicas do Google) |
| `src/worker/coordenador.js` | Durable Object por pessoa: fontes, chaves, alertas, carteira, notas, conversa, MCP, pedidos, avisos e alarme adaptativo |
| `src/motor/seguranca-mcp.js` | Segurança dos MCPs de terceiros: assinatura SHA-256 da definição da ferramenta (a fonte congela e avisa se o servidor trocar a definição; salvar a fonte de novo aprova), endereços proibidos em ficha (IP, localhost, rede interna), lista opcional de domínios MCP (`MCP_DOMINIOS`), máscara de tokens e chaves nos erros que saem. No Coordenador: sessão contaminada (a concessão que leu dado de MCP de fora não cria pedido de escrita por 1 hora). Toda escrita pelo MCP continua sendo pedido que a pessoa confirma no app. |
| `src/motor/ir.js` | Imposto de renda estimado a partir dos lançamentos (`GET /api/ir`; `POST /api/ir/classe` para FII, ETF ou unit). Ações, ETF e BDR 15%; isenção de vendas de ações até R$ 20 mil no mês; day trade 20% (mesmo dia; supõe mesma corretora); FII 20%; potes de prejuízo separados (comum, day trade, FII) que não vencem; taxas no custo e na venda; IR na fonte 0,005% e 1%; DARF 6015 no último dia útil do mês seguinte (sem feriados), abaixo de R$ 10 soma no próximo. Cripto em corretora no Brasil: isenção até R$ 35 mil de vendas no mês, 15% a 22,5%, DARF 4600; operações em dólar convertidas pela PTAX de venda do dia (série guardada no cofre compartilhado desde 2015). Exterior (Lei 14.754/2023): 15% no ano, só informado. Fontes lidas em 14/12/2026: Lei 11.033/2004, IN RFB 1.585/2015, Lei 9.430/1996 art. 68, Lei 14.754/2023, P&R IRPF 2026 (perguntas 574, 653, 707-715, 730); MP 1.303/2025 perdeu a validade (ADC nº 67/2025). É estimativa, a pessoa confere. |
| `app/xlsx.js` + `POST /api/lancamentos/lote` | Importa o extrato de Negociação da Área do Investidor da B3 (.xlsx que a pessoa baixa; a B3 não tem API para pessoa física, [li em] developers.b3.com.br). O arquivo é lido no aparelho (zip + DecompressionStream + XML); só as compras e vendas do mercado à vista e fracionário (PETR4F → PETR4) vão ao motor. Colunas conferidas em 6 importadores de código aberto (não há documento oficial). O motor pula lançamentos iguais já existentes e recusa o lote inteiro se uma posição não fecha. Falta: extrato de Movimentação (proventos, desdobro, bonificação). |
| `src/worker/compartilhado.js` | Durable Object único, cofre de dados abertos para o app inteiro: dólar PTAX (GM366_ERV366), CDI diário (SGS366_CDI366, % ao dia) e IPCA mensal (PRECOS12_IPCAG12, % ao mês), todos do Ipeadata, uma busca por série a cada 12 horas; `GET /indices?de=&ate=` |
| Espelho das decisões (`GET /api/espelho`) | Retrovisor neutro, sem sugerir compra: cada ativo vendido (quanto e por quanto; o app compara com a cotação de agora, nos dois sentidos) e, com 30 dias ou mais de fotos, a TIR (pesa as datas em que o dinheiro entrou e saiu) contra o TWR anualizado. A diferença é o efeito das datas das decisões. |
| Você seguindo os seus alvos (`GET /api/disciplina?alvos=acoes:40,eua:40,cripto:10,caixa:10`) | Os mesmos aportes (e proventos e vendas), nas mesmas datas, divididos pelos alvos por classe do desenho, sem rebalancear. Ações BR seguem o Ibovespa (`^BVSP`) buscado com a chave da brapi da própria pessoa (a brapi confirmou por e-mail em 12/12/2026 o uso com a chave de cada um), guardado 24 h por pessoa para poupar a cota; a janela vai da que cobre tudo para 5y e 1y conforme o plano dela. Caixa segue o CDI. EUA e cripto seguem o dólar (sem índice americano ou de cripto ainda). Sem chave ou com janela curta demais, ações ficam de fora, os outros pesos são refeitos e o app diz isso. O Ibovespa do Ipeadata (GM366_IBVSP366, origem B3) não é usado. |
| Busca (`GET /api/busca?q=`) | Sem chave: o que o Koiward conhece (catálogo e carteira), sem nada sair para fora. Com a chave da brapi da pessoa: `brapi.dev/api/quote/list?search=` (nome, setor, último fechamento da B3). Com a chave CoinGecko: `/api/v3/search` (nome e ranking; marca se o Koiward já cota aquela moeda). Formatos conferidos em 14/12/2026. Os dados vêm pela chave da pessoa e voltam só para ela. |
| Metas (`/api/metas`, `src/motor/metas.js`) | Nome, valor, prazo (AAAA-MM), aporte por mês e, se quiser, quanto já tem (senão, o valor da última foto da carteira). Simula juros compostos por mês com o CDI acumulado dos últimos 12 meses (cofre compartilhado), sem imposto, e mostra o valor no prazo, o mesmo em dinheiro de hoje (IPCA de 12 meses), o aporte necessário e em que mês chega no ritmo atual. Sem 200 dias de CDI, não simula. |
| Exportar (`GET /api/exportar`, `app/exportar.js`) | Leva tudo embora: lançamentos, posições, proventos, carteiras, histórico e alertas, sem nenhuma chave guardada. O aparelho monta a planilha .xlsx (uma aba por assunto) e um .zip de CSVs (";", vírgula decimal e marca UTF-8, como o Excel em português abre), sem biblioteca de fora e sem passar por servidor. Conferido: o openpyxl abre a planilha e o zipfile do Python valida o zip. |
| Carteiras (`/api/carteiras`, `GET /api/posicoes?carteira=`) | Várias carteiras e contas (nome e corretora ou banco). Cada lançamento e provento leva a marca `carteira` (a Principal existe sempre; banco antigo ganha a coluna com 'principal'). As posições de uma carteira são refeitas só com os lançamentos dela; a tabela `posicoes` continua somando todas, porque o preço médio do imposto é um só por pessoa. O extrato da B3 pode ser separado por corretora (cada instituição vira uma carteira). Apagar só carteira vazia. A foto diária e o histórico são da carteira inteira. |
| Proventos (`/api/proventos`, `/api/proventos/lote`, `DELETE /api/proventos/:id`) | Dividendos, JCP, rendimentos e juros: à mão ou da aba Movimentação do extrato da B3 (lida no aparelho por `app/xlsx.js`; só créditos com valor; desdobro, bonificação e transferências ficam de fora). Repetido não entra de novo. Data futura aparece em "A receber". No histórico, provento recebido conta como dinheiro que saiu da carteira. Formato da Movimentação tirado de importadores abertos (a B3 não publica). |
| `src/motor/rentabilidade.js` | Histórico e comparação (`POST/GET /api/historico`). O app manda uma foto por dia (valor e custo da carteira, só com tudo cotado; data no fuso de Brasília; o passado não se reescreve). A comparação usa só os lançamentos: cada real posto na carteira, na mesma data, no CDI, corrigido pelo IPCA (variação do mês espalhada pelos dias; mês ainda não publicado não corrige) e em dólar pela PTAX. Funciona desde o primeiro lançamento, sem precisar do preço passado de cada ação. TWR (rentabilidade por tempo) entre fotos, com os fluxos entre duas fotos contados no início do trecho. |
| Lançamentos | `GET /api/lancamentos[?ativo=]`, `PATCH /api/lancamentos/:id` (corrige quantidade, preço, data, taxas ou tipo) e `DELETE /api/lancamentos/:id`. A posição é refeita de todos os lançamentos em ordem de data; se uma venda passaria da posição, a mudança é recusada (409) e nada muda. Só o app da pessoa; o MCP não apaga nem corrige. |
| `wrangler.koiward.toml` | Configuração do Worker "koiward" (separado do vigia pessoal) |

Medido nos testes ([medido]):
- a faixa de 95% contém o preço verdadeiro em 95,6% das vezes (simulação de
  40 pregões);
- a busca adaptativa fez 791 buscas num pregão simulado de 30 ativos, contra
  11.700 buscando a cada minuto, sem perder nenhum alerta;
- o índice de alertas deu o mesmo resultado que conferir um por um em 2.000
  alertas e 500 preços;
- no teste de caos, nenhuma cotação confirmada ficou a mais de 0,5% da verdade
  com uma fonte mentindo 3%.

Revisão independente (12/12): outro agente leu o código e achou 12 falhas
reais, todas corrigidas, cada uma com um teste em `test/revisao.test.js`. As
principais: um alerta podia disparar com o preço de uma fonte antes de a outra
fonte da mesma busca ser comparada; fontes novas não entravam em quarentena; a
chave podia ir para outro dono em hospedagem compartilhada ou seguir um
redirecionamento; e a conferência de números aceitava número com sinal trocado
ou citado com o id de outro número.

### No ar

O Worker "koiward" tem as rotas do app (`/api/...`) e do MCP (`/mcp`), com
um Coordenador por pessoa. Os testes de ponta a ponta (`test/worker.test.js`)
rodam o Worker inteiro no Node: login com token assinado, fonte do catálogo
com chave cifrada, cotação, alerta disparado pelo alarme, conversa, carteira
com preço médio, um pedido do MCP que só vale depois de confirmado e a
permissão do navegador (CORS) só para os endereços do app.

Onde fica cada parte:
- motor: Worker "koiward" na conta pessoal do Cloudflare, em `https://api.koiward.com`
  (endereço próprio, sem workers.dev);
- app: projeto "koiward" na Vercel, em `https://koiward.vercel.app`, e em
  koiward.com e koiward.app quando o DNS deles apontar para a Vercel;
- login: projeto Firebase "koiward" (Google); os endereços do app precisam
  estar em Authentication > Settings > Authorized domains.

Ainda não feito:
- servidor MCP de fonte que pede login OAuth próprio (Belvo, corretoras);
- o Mercado compartilhado (uma busca servindo muita gente) para as fontes
  abertas do catálogo; hoje cada Coordenador busca por si;
- a tela do app que lista e desliga as IAs ligadas (a API já existe);
- aviso por Telegram e WhatsApp: precisam de um bot ou conta do Koiward
  (o Paulo cria; o código entra depois).

Avisos no celular (14/12/2026): `src/worker/push.js` faz Web Push só com
WebCrypto: cifra RFC 8291 (aes128gcm) e assinatura VAPID (ES256). O app oferece
"Receber alertas no celular" na faixa do topo; a inscrição vai para
`POST /api/push` e fica no Coordenador (até 10 aparelhos, só serviços de push
conhecidos: Google, Mozilla, Apple, Microsoft). Quando um alerta dispara, o
aviso vai para todos os aparelhos; aparelho que desligou (404/410) sai da lista.
Sem `VAPID_PUBLICA` e `VAPID_PRIVADA_JWK` no Worker, nada é enviado e o aviso
fica só em `/api/avisos`. [não verificado] No iPhone, push na web só funciona
com o app adicionado à tela de início.

Para publicar o motor de novo (no Dell, com o Wrangler logado na conta pessoal):
1. `npx wrangler secret put SEGREDO_COFRE -c wrangler.koiward.toml` com um
   texto aleatório de 32 caracteres ou mais (só na primeira vez);
2. `npx wrangler deploy -c wrangler.koiward.toml`.

O app é gerado com `node scripts/montar-app.js` e publicado a partir da pasta `app/`.

## Fontes consultadas em 12/12/2026

- [Preços do Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [Function calling no Workers AI](https://developers.cloudflare.com/workers-ai/features/function-calling/)
- [Preços dos Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing)
- [Limites do Workers](https://developers.cloudflare.com/workers/platform/limits/)
- [Preços do D1 (como índices contam linhas escritas)](https://developers.cloudflare.com/d1/platform/pricing/)
- [Conectores próprios (MCP remoto) no Claude](https://support.claude.com/en/articles/11175166-custom-connectors)
- [MCP no ChatGPT](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-connectors)
- [Apps próprios no Gemini](https://support.google.com/gemini/answer/17209137)
- [MCP remoto na API da xAI](https://docs.x.ai/developers/tools/remote-mcp)
- [MCP na API da Perplexity](https://docs.perplexity.ai/docs/agent-api/tools/mcp)
- [Servidor MCP da brapi](https://brapi.dev/docs/mcp)
- [MCPs da Belvo](https://belvo.com/resources/mcps/)
- [Conector da Belvo no Claude](https://claude.com/connectors/belvo)
- [Relato de preços de Open Finance no TabNews, jun/2026](https://tabnews.com.br/GuilhermeVieira/resolvi-o-problema-do-open-finance-caro-que-postei-aqui-achei-uma-alternativa-e-ja-esta-em-producao)
- [Servidor MCP da Alpaca](https://docs.alpaca.markets/docs/alpaca-mcp-server)
- [Prompt API do Chrome, intenção de lançamento](https://groups.google.com/a/chromium.org/g/blink-dev/c/iR6R7-nQeHI)
- Fatos de 11/12 (brapi, Alpaca, B3): memória do projeto, conferidos naquele dia.
