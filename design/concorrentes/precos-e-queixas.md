# Tickwell: preços, queixas e preço mínimo (2ª pesquisa, 12/12/2026)

Resumo dos quatro estudos desta pasta. Cada fato tem a fonte no arquivo de origem:
- brasil-pago-e-queixas.md: 14 apps brasileiros, mais os apps das corretoras.
- eua-pago-e-queixas.md: 20 apps vendidos nos EUA.
- mundo-pago-e-queixas.md: 27 apps de outros países.
- custo-e-preco.md: custo por usuário e preço mínimo do Tickwell.

Tudo foi lido em 12/12/2026. O câmbio usado é a PTAX de venda de 11/12/2026: US$ 1 = R$ 5,7407 e € 1 = R$ 6,1919.

## Quanto os concorrentes cobram

| Onde | Mensal (mediana) | Anual (mediana) | Faixa anual |
|---|---|---|---|
| Brasil, 10 apps | R$ 34,90 | R$ 239,35 | R$ 94,40 a R$ 689,90 |
| EUA, só rastreadores | US$ 12,47 (R$ 72) | US$ 131,40 (R$ 754) | US$ 40 a US$ 348, no plano de entrada |
| Resto do mundo | R$ 53,56 | R$ 446,28 | R$ 148,61 a R$ 1.314,62 |

No Brasil, o mercado gira em torno de R$ 20 por mês pago no plano anual, e 4 dos 10 apps nem vendem plano mensal.

O que quase todo pago oferece:
- integração com a corretora ou com a B3;
- imposto (DARF, prejuízo e informe);
- proventos futuros e alertas melhores;
- várias carteiras e comparação com índices;
- IA e fim dos anúncios.

## O que os usuários mais reclamam

Contagem de apps com pelo menos uma queixa com fonte, em cada estudo:

| Queixa | Brasil | EUA | Mundo |
|---|---|---|---|
| Número errado (rentabilidade, preço médio, câmbio, provento) | 11 | 10 | 16 |
| Sincronização com corretora ou B3 que falha | 7 | 9 | 15 |
| Suporte que não responde | 10 | não contado | 14 |
| Bug ou redesenho que tira função | 9 | 10 | 13 |
| Cobrança abusiva ou cancelamento difícil | 7 | 9 | 10 |
| Plano grátis que encolhe | não contado | 7 | 7 |
| Câmbio ou cobertura fora do país mal tratados | não contado | 7 | 8 |
| Gráfico que conta aporte como ganho | não contado | 6 | não contado |

Lições:
- A queixa número um no mundo todo é confiança no número.
  - Isso reforça três coisas: o "toque no número e veja de onde veio", a tela Conferir (B3, notas e lançamentos) e a rentabilidade por cotas separada da TIR.
- Edição por frase precisa de prévia e confirmação. O Google Finance mudou 300 ações para 400 numa edição feita por IA.
- O Kinvo apagou histórico de assinantes em 2026, e o Meus Dividendos e a NuInvest também deixaram usuários sem histórico. A promessa "o grátis nunca encolhe" e a exportação de tudo atraem quem ficou sem casa.
- Integração automática com a B3: não confirmado se a API exige contrato ou custo. Não prometer "B3 automática" antes de confirmar.

## Ideias de fora que valem para o Tickwell

1. **Câmbio separado da ação:** mostrar quanto da alta do dia veio do câmbio e quanto veio da ação (Miw).
2. **IA presa ao extrato:** a IA nunca mostra um número que não está no extrato (Miw).
3. **Anualizado só com prazo longo:** não mostrar retorno anualizado quando o prazo ainda é curto (Zerodha).
4. **"Ignorar este ativo":** tirar um ativo dos totais sem apagá-lo.
5. **Medida de disciplina:** acompanhar se os aportes seguem o plano (Kuvera).
6. **Telegram já existe lá fora:** o Quantic tem bot. O WhatsApp continua sem concorrente.

## Custo do Tickwell por usuário (servidor, por mês)

Os valores supõem um Durable Object por usuário, 0,5 s por checagem e uma mistura de usuários que eu supus, sem medir.

| Perfil | Custo por mês |
|---|---|
| Leve (a cada 15 min) | R$ 0,04 |
| Médio (a cada 5 min) | R$ 0,11 |
| Pesado (a cada 1 min) | R$ 0,53 |
| Pesado com 100 mensagens de WhatsApp | R$ 4,57, sendo 88% do WhatsApp |

Em escala, com 80% leve, 18% médio e 2% pesado:

| Usuários | Custo total por mês |
|---|---|
| 1 mil | US$ 19 |
| 10 mil | US$ 195 |
| 100 mil | US$ 2.363 |

Impostos e taxas:
- MEI não pode vender software. A conta usa ME no Simples, Anexo III, com 6%.
- A Play cobra 15% em assinaturas no Brasil até 30/09/2027.

## Preço mínimo com pelo menos 1% de lucro

Proposta do estudo de custo, com 2% a 5% de pagantes:

| Plano | Preço |
|---|---|
| Grátis | Checagem no servidor a cada 15 min. Todo o resto do app. |
| "Minuto" | Checagem a cada 1 min. R$ 1,99 por mês na Play, ou R$ 19,90 por ano no Pix. |
| WhatsApp | Pacote de 100 mensagens, a partir de R$ 4,39 no Pix. |

Comparação:
- O "Minuto" anual custa 8% da mediana anual brasileira e menos de 3% da americana.
- Fica de fora o custo do contador, que não pesquisei.
- Também fica de fora se a receita da Play conta como exportação. Essa pergunta vai para o contador.

O intervalo do grátis é o que mais pesa no preço. Com 2% de pagantes:
- cada pagante carrega R$ 1,95 por mês se o grátis checar a cada 15 min;
- e R$ 5,57 por mês se checar a cada 5 min.
