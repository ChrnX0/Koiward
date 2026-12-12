# Arquitetura do motor de dados do Tickwell

Versão 1, 12/12/2026. Este documento descreve como o Tickwell busca, confere,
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
| **Conversa** | Dentro do Coordenador | Recebe a pergunta, chama ferramentas determinísticas, pede à IA só a redação, e confere cada número da resposta. |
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
  escopo: "usuario",     // "app" = chave do Tickwell; "usuario" = chave da pessoa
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
Tickwell não tiver uma fonte que permita redistribuir, **nenhuma** cotação de
ação pode ser compartilhada entre pessoas: cada uma traz a própria chave, e o
custo do servidor cresce com o número de pessoas. A busca adaptativa (seção 8)
é o que segura esse custo, porque o servidor só busca de verdade quando um
alerta está perto. [não verificado] Quais fontes grátis permitem redistribuir
(Coinbase, câmbio do Banco Central, FRED) é a próxima pesquisa.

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
| `ts_chegada` | hora em que o Tickwell recebeu |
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
observações. A fonte que destoa da mediana perde nota de acerto.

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
confere: só `https`, o domínio da ficha é o mesmo da documentação de onde ela
veio, a chave só vai no lugar declarado, os caminhos dos campos existem.

**Com IA:** quando a pessoa cola a chave de uma API nova e o endereço da
documentação, a IA lê a documentação e propõe a ficha. A IA nunca vê a chave.
A ficha nova entra em **quarentena**: seus números aparecem como `fonte_unica`
de origem nova e não disparam alertas, até concordar com as fontes conhecidas
em 20 comparações seguidas.

## 11. Agente noturno

Um programa (`scripts/agente-noturno.js`) roda cada ficha contra uma chamada de
teste e confere o contrato: os campos existem, os tipos batem, o preço está na
faixa dos últimos dias. Se uma ficha quebrou, ele escreve o diagnóstico e,
com IA, propõe a ficha corrigida e os testes. Depois abre um PR no repo
Tickwell. Ninguém junta nada sem o Paulo.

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
PETR4 está em dúvida?") e o app responde com os dados do sistema.

### Como funciona

1. **Atalho sem IA.** Um reconhecedor de frases resolve as perguntas mais comuns
   (preço de um ativo, carteira hoje, alertas ativos), em português e inglês,
   sem custo.
2. **IA com ferramentas.** O resto vai para a IA, que só pode chamar
   ferramentas determinísticas: `cotacao`, `carteira`, `historico`, `alertas`,
   `origem_do_numero`, `estado_das_fontes`. Cada resultado volta com uma
   referência (`ref`) que guarda fonte e hora.
3. **Conferência dos números.** Antes de mostrar, o motor confere cada número
   da resposta contra os números que as ferramentas devolveram. Número que não
   veio de ferramenta faz a resposta ser recusada e refeita uma vez. Se falhar
   de novo, o app mostra só os dados das ferramentas, sem texto da IA.
4. **Fonte e hora em todo número.** A tela troca cada `[ref]` pela fonte e a
   hora ("R$ 37,42, brapi, 14h02, 30 min de atraso").

A IA nunca calcula: somas, variações e médias vêm das ferramentas.

### Quanto custa

Premissas [estimativa]: uma pergunta usa 2 chamadas à IA, somando 6.000 tokens
de entrada e 400 de saída.

| Opção | Preço [verificado 12/12] | Por pergunta [estimativa] | Grátis por dia [estimativa] |
| --- | --- | --- | --- |
| Workers AI, `llama-3.1-8b-instruct-fp8-fast` | US$ 0,045 / 0,384 por milhão (entrada/saída) | US$ 0,00042 | ~260 perguntas para o app inteiro |
| Workers AI, `qwen3-30b-a3b-fp8` | US$ 0,051 / 0,335 | US$ 0,00044 | ~250 |
| Workers AI, `gemma-4-26b-a4b-it` | US$ 0,10 / 0,30 | US$ 0,00072 | ~150 |
| Workers AI, `gpt-oss-120b` | US$ 0,35 / 0,75 | US$ 0,0024 | ~45 |
| Claude Haiku 5.5 (chave da pessoa) | US$ 0,10 / 0,50 | US$ 0,0008 | 0 (paga a pessoa) |
| Zero local | luz e máquina do Paulo | 0 | só para o Paulo, com a máquina ligada |

- O Workers AI dá **10.000 neurons por dia** grátis, para a conta inteira, nos
  dois planos; acima disso, US$ 0,011 por 1.000 neurons, só no plano pago
  ([verificado] 12/12). A coluna "grátis por dia" converte os preços em
  neurons por essa tabela.
- [estimativa] Com 1.000 pessoas fazendo 3 perguntas por dia: cerca de
  US$ 38 por mês no `llama-3.1-8b`, ou US$ 72 por mês se todas usassem o
  Haiku.
- [não verificado] Quais modelos do Workers AI aceitam ferramentas: a página
  de "function calling" cita só o `hermes-2-pro-mistral-7b` e manda ver o
  catálogo. Isso precisa de teste antes de escolher.
- [não verificado] Se um modelo de 8B acerta a escolha de ferramentas com
  frequência suficiente. A conferência dos números protege contra número
  inventado, mas não contra resposta fraca.
- [não verificado] O preço mínimo do plano pago do Workers.

### Ordem de uso (a conversa também é roteada)

A conversa usa a mesma ideia do roteador de dados: começa pela opção mais
barata que serve.
1. Atalho sem IA.
2. Chave de IA da própria pessoa, se ela cadastrou.
3. Cota grátis do Workers AI do app, com limite de perguntas por pessoa por
   dia e limite total do app.
4. Para o Paulo: o Zero local, quando a máquina estiver ligada.

Quando a cota grátis do dia acaba, a pessoa vê o atalho sem IA funcionando e o
aviso de quando a conversa volta.

**Privacidade:** a pergunta e os dados da carteira vão ao provedor de IA
escolhido. Pelo Workers AI ficam na Cloudflare; pela chave da pessoa, vão ao
provedor dela. A política de privacidade precisa dizer isso.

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
| 4 | Adaptadores declarativos (e a proposta por IA), agente noturno, conversa com conferência de números, banco de falhas |
| depois | Ligar tudo nos Durable Objects do Worker e publicar, com o sim do Paulo |

## 16. Riscos

- **Nenhuma fonte grátis redistribuível para B3.** Sem ela, cada pessoa
  precisa da própria chave para ações brasileiras. É o maior risco de
  produto.
- **Cota de linhas escritas.** O registro em blocos é obrigatório, não
  otimização.
- **Qualidade da IA barata.** Testar os modelos com ferramentas antes de
  prometer a conversa a todo mundo.
- **Estimativa vista como cotação.** Protegido por tipo no código e por teste.

## Fontes consultadas em 12/12/2026

- [Preços do Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [Function calling no Workers AI](https://developers.cloudflare.com/workers-ai/features/function-calling/)
- [Preços dos Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing)
- [Limites do Workers](https://developers.cloudflare.com/workers/platform/limits/)
- [Preços do D1 (como índices contam linhas escritas)](https://developers.cloudflare.com/d1/platform/pricing/)
- [Preços da API do Claude](https://platform.claude.com/docs/en/about-claude/pricing)
- Fatos de 11/12 (brapi, Alpaca, B3): memória do projeto, conferidos naquele dia.
