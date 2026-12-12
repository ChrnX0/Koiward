# Tickwell contra os apps grátis: brainstorm (12/12/2026)

Base: os dois mapas desta pasta, brasil.md (13 apps) e global.md (22 apps), com o link de cada fato lá. Onde escrevo "não verifiquei", é ideia ou suposição minha.

## 1. Onde o Tickwell já fica na frente, se entregar o que está no doc

- **Alerta por regra própria, grátis e sem teto.** No Brasil nenhum app tem regra personalizada grátis. O Status Invest dá 1 alerta. Lá fora: TradingView grátis dá 3 alertas que vencem em 1 mês, Koyfin dá 5. O melhor grátis do mundo é o Stock Events, com alertas de preço ilimitados, mas sem regra composta.
- **Aviso por WhatsApp.** Nenhum app pesquisado avisa por WhatsApp. Por Telegram, a 2ª pesquisa achou um: o Quantic, da Espanha, com bot no grátis e alertas no Pro de 2 €/mês (mundo-pago-e-queixas.md).
- **Freios contra vieses, grátis.** Só o Investboard tem camada comportamental de verdade, e o diário e as revisões dele são pagos.
- **B3, EUA e cripto numa carteira grátis, com real e dólar lado a lado.** O myProfit chega perto, mas cobra pela rentabilidade.
- **Aviso da isenção dos R$ 20 mil antes de vender, grátis.** Correção da 2ª pesquisa: o Investidor10 PRO tem o "Isentômetro" e o Grana calcula a isenção, ambos pagos (brasil-pago-e-queixas.md). O que só o Tickwell faz é avisar antes da venda, de graça.
- **Sem limite de ativos e sem anúncio.** Delta, Snowball, Sharesight, Simply Wall St e Kinvo param em 10 ativos; Stock Events em 15; Investboard em 50. Só o Parqet tem ações ilimitadas no grátis.
- **Tempo real.** EUA (bolsa IEX, pela Alpaca) e cripto em tempo real, grátis. Nenhum app brasileiro dá tempo real grátis. Na B3 o Tickwell também vai ter atraso (brapi grátis: 30 min), então aí é empate.

## 2. Lacunas: onde algum grátis hoje faz melhor que o nosso doc

1. **Montar a carteira por print, PDF ou frase.** Google Finance (jun/2026) e Stock Events (print). Temos lançar por frase e nota de corretagem; falta o print. Ler print pede IA de visão, que só fica grátis rodando no aparelho ou com a chave do próprio usuário (não verifiquei qual modelo roda bem no celular).
2. **Importar da B3 sem digitar.** Gorila faz grátis. O site da B3 proíbe coleta automatizada (verificado em 11/12). Caminho: importar a planilha que a Área do Investidor exporta, como o Carteira Invest faz (formato não verifiquei).
3. **DARF do mês e prejuízo a compensar.** A B3 com o ReVar faz grátis, só para mercado à vista. Nosso painel de imposto precisa calcular DARF, prejuízo acumulado, day trade e FIIs (escopo já é personalizável).
4. **Agenda de proventos futuros e aviso de data-com e de pagamento.** Investidor10 e Gorila têm agenda grátis; getquin e Stock Events avisam.
5. **Comparar com 120% do CDI ou IPCA + 3%.** Gorila grátis, até 5 séries.
6. **Separar o retorno em preço, proventos e câmbio.** Sharesight.
7. **Retrospectiva visual do mês.** Stock Events.
8. **Dizer o método do cálculo (TWR e TIR).** Portfolio Performance mostra os dois. Vamos mostrar os dois e dizer qual é qual.
9. **Várias carteiras.** Gorila dá 3 grátis. Tickwell: sem limite.
10. **Widget na tela do celular.** TradingView e CoinGecko têm. Risco: PWA não tem widget de tela inicial; precisa de código Android no app da Play Store (não verifiquei o esforço).
11. **Explicar por que uma ação se mexeu.** Google Finance faz grátis, com IA. Versão sem custo: mostrar o fato relevante da CVM e a notícia do dia ligados ao movimento.
12. **Funcionar sem conta e com dados só no aparelho.** Fólio e Wealthfolio. Tickwell: modo sem login, com tudo local, e login Google só para sincronizar.
13. **Separar "o preço mudou" de "você corrigiu o valor".** Kubera (pago).
14. **Controlar a frequência de cada alerta.** Delta repete no máximo 1 vez por hora; Stock Events oferece "uma vez por dia".

## 3. O que só o Tickwell faria

- **O "normal" de cada ativo.** Alerta só quando o ativo sai da faixa dele. Nenhum dos 35 faz isso.
- **"Nada de anormal hoje."** O resumo diz o que não precisa da sua atenção, em vez de listar tudo que mexeu.
- **Toque em qualquer número e veja de onde veio**: fonte, atraso e fórmula. Correção da 2ª pesquisa: o Sharpyield, de Portugal, já tem mais de 450 explicações de números, mas é pago.
- **Tela de conciliação**: B3, notas e lançamentos lado a lado, com as diferenças apontadas. É a maior reclamação dos apps brasileiros.
- **Antes de vender**: "vender isto agora passa dos R$ 20 mil do mês" e o IR estimado.
- **Painel que se acalma na crise, nota de crise escrita por você antes, e a carteira fantasma "se você não tivesse mexido"**, tudo grátis (no Investboard parte é paga).
- **Pausa antes de vender que mostra o que aconteceu da última vez que você vendeu numa queda**, tirado do seu diário.
- **Saúde das fontes**: estado de cada fonte, chamadas da brapi usadas no dia, vagas de tempo real ocupadas.
- **Comparar com o CDI parado**: quanto você teria se tivesse deixado tudo rendendo CDI.
- **Promessa pública de que o grátis nunca encolhe e exportação completa a qualquer hora.** Lição do Delta, que cortou o grátis para 10 ativos em jan/2026 e revoltou os usuários antigos.

## 4. O limite honesto do "tudo grátis"

- No grátis da Cloudflare cabem cerca de 60 pessoas com alertas conferidos a cada minuto, ou cerca de 300 a cada 5 minutos (conta feita em 12/12, não refeita agora). Acima disso alguém paga. Saídas possíveis, decisão do Paulo mais adiante: cada pessoa usa a própria conta grátis da Cloudflare, o app confere alertas no próprio aparelho, ou doações.
- IA (ler print, explicar movimento) só fica grátis no aparelho ou com a chave da própria pessoa.
- Tempo real da B3 grátis e legal não existe hoje. Não prometer.

## 5. O que entra no protótipo completo

Tudo das seções 1 a 3, menos o widget de tela inicial (fica anotado para o app Android). Nada disso depende de dado real: o protótipo usa dados fictícios.
