# Koiward sem esforço: o app trabalhando pela pessoa

Pedido do Paulo (15/12/2026): "Eu sinto falta de facilidade em tudo. Tipo começar a digitar e ter auto completar e essas coisas... O sistema tem q trabalhar para o user", "excepcionalidade ao extremo" e "Absolutamente tudo".

Este arquivo tem o plano, o que já foi feito e o inventário completo (cada tela, cada campo, o que a pessoa digita ou decide à toa e o que o app pode fazer sozinho). A ordem segue o uso: busca e lançamento primeiro.

## Como trabalhamos

- Cada mudança de tela começa pelas skills de design (design-elevation, no-ai-design-slop, interfaces:better-ui, emil:emil-design-eng) e por referências do Mobbin.
- Fotos de antes e depois no Edge, computador e celular, com `scripts/palco-fotos.mjs` (motor de verdade em memória e login falso, ver `scripts/palco.mjs`). Com `--testar`, as mesmas cenas conferem o resultado e falham se algo quebrar.
- Revisão independente antes de juntar e `npm test` passando.

## Rodada 1 (15/12): busca e lançamento

Feito:
- **Lista de ativos sem chave** (`app/ativos.json`, 8.488 ativos): ações e units da B3 e fundos imobiliários pela CVM (dados abertos, licença ODbL), EUA pela SEC (domínio público), cripto, ETFs da B3 e câmbio escritos à mão. Montada por `scripts/montar-ativos.mjs`. Só código e nome; não é cotação.
- **Autocompletar em todo campo de ativo** (Lançar, Novo alerta, busca da Carteira; Ctrl+K, Adicionar ativo e primeiro uso usam a mesma busca): código, código parcial, nome, apelido ("magalu", "banco do brasil") e erro de digitação ("petrobas", "nvidea"). Antes de digitar, mostra a carteira e os usados há pouco. Com a chave da brapi ou do CoinGecko da pessoa, soma o que essas fontes acham. Setas, Enter, Esc e Tab funcionam.
- **Lançamento que se preenche sozinho**: no modo real, nada de exemplo (PETR4 × 10 × preço fictício); o preço vem da cotação de agora, ou do último preço lançado daquele ativo, com a origem escrita embaixo; quantidade aceita "R$ 1.000" e calcula; datas rápidas (Hoje, Ontem, Anteontem); conta lembrada; "Repetir: compra de 100 PETR4"; taxas vão para o motor (antes eram ignoradas).
- **Frase livre** entende datas (dd/mm, anteontem, dia da semana, "dia 10"), "metade" e "tudo" pela posição, nome da empresa, "10 mil", valor total ("R$ 1000 de bitcoin") e várias operações numa linha; diz o que faltou.
- **Nota de corretagem colada** (padrão SINACOR): acha o código pela especificação ("PETROBRAS PN N2" vira PETR4), a data do pregão e divide as taxas da nota pelo valor de cada operação; lança tudo de uma vez.
- **Salvar de verdade**: a folha só fecha quando o motor aceita; se recusar, o que foi digitado fica e o erro oferece o conserto ("Vender as 50"). Depois de lançar, "Desfazer" (o motor devolve o id do lançamento). Acabou o toast "No protótipo nada é gravado" no modo real.
- **Enter avança** em qualquer folha e, no último campo, salva. Atalhos: `/` busca, `N` lança, `A` novo alerta, `G` e `I/C/L/A` trocam de tela, `?` mostra os atalhos.
- **"Vigiar o dólar"** cria o alerta em USDBRL (antes ia como "USD", um código dos EUA). Alerta criado oferece Desfazer.
- Contagem "Os N ativos que você acompanha" no modo real conta carteira e listas (antes contava tudo o que o app já tinha visto).

## Rodada 2 (15/12): nenhuma janela do navegador

Feito:
- **As 16 janelas do navegador viraram folhas do app** (`KW.formulario` e `KW.confirmar`). Um teste garante que nenhuma volta.
- **Lançar provento**: uma folha só (antes eram 4 perguntas em sequência), com busca de ativo, tipo que se marca sozinho (fundo imobiliário vira Rendimento), data de hoje, moeda pelo mercado e Desfazer pelo id que o motor devolve.
- **Nova meta**: uma folha com sugestões de nome, prazo já em 5 anos (campo de mês), dicas fixas; Enter vai de campo em campo e cria.
- **Corrigir lançamento**: agora corrige tipo, data, quantidade, preço, taxas e carteira (antes só quantidade e preço).
- **Nova carteira**: nome e corretora com sugestões; renomear numa folha.
- **Apagar sem perguntar, com Desfazer**: lançamento (volta pelo lote: o motor refaz a posição na ordem das datas e guarda a origem), provento, carteira vazia e meta. Meta com prazo vencido pergunta antes, porque o motor não recria meta vencida.
- **Perguntas que sobraram são folhas claras**: importar extrato da B3 com uma pergunta só (importar e como separar as corretoras), DARFs pagos, proventos faltando, renda fixa, tirar chave.
- **Detalhes**: o aviso com Desfazer fica 10 s e não some com o dedo ou o mouse em cima; o foco volta para o botão que abriu a folha; fechar a folha no meio do envio não perde o envio; dica fixa de um campo volta depois de um erro; escolhas funcionam com as setas.

## Rodada 3 (15/12): o modo real não finge

A tela de Fontes em Ajustes, que era a rodada 3, outra frente já tinha feito; não refiz. Conferi o inventário com o código de hoje e ataquei o que ainda mostrava exemplo a quem está logado:
- **Prévia da venda pelo motor**: a frente do freio anti-pânico fez ao mesmo tempo (PR #54) e ficou a versão dela; tirei a minha para não haver duas.
- **Novo alerta honesto**: só "abaixo de" e "acima de" (o que o motor guarda); sem Urgente, Repetir, Onde avisar e Motivo; a prévia diz o que acontece de verdade (confere a cada 15 minutos, avisa uma vez e desliga). "Vigiar o dólar" sugere 3% abaixo do dólar de agora. Apagar alerta tem Desfazer (só para o que ainda não disparou).
- **Primeiro uso de verdade**: o passo das fontes leva à chave da brapi em Ajustes e ao importador da Carteira; o preço médio começa vazio e o mês é perguntado; sem preço médio, o ativo não entra com o preço de hoje (fica para lançar); os alertas sugeridos viram alertas no motor.
- **Fonte e hora reais** em "De onde vem o preço" e no patrimônio (sem o Caixa de R$ 8.000 e as fontes de exemplo).
- **Escondido no modo real** o que não salva (marca `data-so-exemplo`): Vendido, Emprestar, Futuro, Opção e Termo; Desdobramento; Por que acompanho; Manter ao vivo; canais, Telegram, resumo, fuso, limite e Silêncio; "O que entra no imposto".
- **Autocompletar nos Círculos** (tese, palpite, pacto).

## Rodada 4 (15/12): menos digitação nos números

- **Agenda**: "Lançar os N" põe cada provento na carteira que tinha o ativo na data-com (dividido pela quantidade, se mais de uma tinha). Antes ia tudo para a principal.
- **Imposto**: um ativo terminado em 11 sem classe vem com a sugestão da lista da CVM ("é um FII") e um botão para confirmar.
- **Aporte** começa vazio no modo real (era 3.000) e aceita "R$ 1.000"; todo número do app aceita "R$" e "US$" na frente.
- **Peso alvo**: a parte "por ativo" (com ativos de exemplo e que não salva) fica escondida no modo real.
- "Por que acompanho" já existe de verdade como "Por que você tem" (feito pela frente do freio).

## Rodada 5 (15/12, madrugada): zona de compra e desdobramento de verdade

- **Zona de compra**: "Avisar quando chegar à zona" cria um alerta no motor para o topo da faixa e põe o ativo em Quero comprar, com Desfazer. Faixa acima do preço de agora é recusada com o motivo. "Comprar em partes", que prometia um aviso por nível e não guardava nada, some no modo real.
- **Desdobramento e grupamento**: a folha pergunta "cada X virou Y" e a data ex; o motor (`POST /api/lancamentos/desdobramento`) ajusta os lançamentos antes da data (quantidade × Y/X, preço × X/Y, custo igual) e refaz a posição. Desfazer aplica o contrário.

## Rodada 6 (15/12, madrugada): primeiro uso com o extrato da B3

- O primeiro passo do primeiro uso tem "Escolher o extrato": importa o arquivo da B3 ali mesmo, com o mesmo importador da Carteira.

## Rodada 7 (15/12, madrugada): peso alvo na conta

- Os alvos por classe saem do aparelho e vão para a conta (`GET/PUT /api/alvos`): o celular e o computador mostram os mesmos.
- Por ativo, se a pessoa quiser: alvo e faixa (ex.: 10% ±2) para cada posição de verdade. Quem sai da faixa aparece em Precisa de você e na página do ativo, com o peso de hoje. Só mede com Todas as carteiras e só com cotação real.
- Salvar tem Desfazer. Salvar dentro de uma carteira mantém o alvo dos ativos das outras. Logout limpa os alvos do aparelho.
- Depois de um desdobramento, o aviso lembra que os alertas de preço do ativo continuam no valor de antes (não ajusto sozinho: o alerta pode ter sido criado já no valor novo).

## Rodada 8 (15/12, madrugada): extrato da B3 com prévia e pelo Compartilhar

- **Prévia**: antes de importar, a folha mostra as 6 operações mais novas (compra ou venda, data, quantidade, preço) e quais ativos entram na carteira. Nada vai ao motor antes do toque em Importar.
- **Desfazer a importação inteira**: o motor devolve os ids importados e `POST /api/lancamentos/desfazer-lote` apaga só eles, tudo ou nada (recusa se uma venda lançada depois depende das compras).
- **Compartilhar do celular** (Android, com o app instalado): no gerenciador de arquivos ou no e-mail, Compartilhar > Koiward abre a mesma prévia. O service worker guarda o arquivo por até 30 minutos, limpa a cada envio e some ao sair da conta. No iPhone o Safari não oferece isso.
- **Teclado**: conferido no código, já estava no ar desde a rodada 1: "/" busca, N lança, A cria alerta, G e I/C/L navegam, "?" mostra os atalhos, ↑↓ e Enter nas listas, Enter avança na folha, `enterkeyhint` no celular.

## Rodada 9 (15/12, madrugada): alertas no desdobramento

- Depois de um desdobramento ou grupamento, uma folha lista os alertas de preço ligados do ativo, com o valor de antes e o novo, todos marcados. A pessoa desmarca o que não deve mudar. A zona de compra acompanha o alerta dela.
- Desfazer volta os valores exatos (guardados, não recalculados: em 1 para 3, recalcular perde centavos) e tira o desdobramento primeiro.
- Desfazer uma importação "uma carteira por corretora" apaga as carteiras que ela criou, se ficaram vazias.

## Rodada 10 (15/12, madrugada): as telas novas da noite

Inventário das 12 telas que outras frentes puseram no ar (comparador, carteira simulada, nota em PDF, resumo da semana, números das empresas, filtro, DARF, aporte, simulador de venda, calendário, guardião, estresse): 50 atritos. Entraram os mais úteis e baratos:

- **Nota e frases em lote**: lançar tem Desfazer (só as operações daquele lote).
- **DARF**: "Já paguei" e "Já paguei os vencidos" têm Desfazer. Quando o DARF já tinha um pagamento antes (só faltava a diferença), não há Desfazer, para não apagar o pagamento antigo.
- **Antes de vender**: "Lançar esta venda" abre a folha já com a venda e as taxas; "Simular com N" quando a venda estoura a isenção do mês.
- **Compra simulada**: o preço de agora entra ao escolher o ativo; numa data passada com esse preço, a folha pede o preço daquele dia.
- **Comparador**: "Comparar com" acha pelo nome, como as outras buscas.
- **Conserto**: a carteira simulada e o simulador de venda usavam o mesmo id de quadro.

## Rodada 11 (15/12, madrugada): guardião, avisos, proventos, aporte, filtro, estresse, DARF

- **Guardião**: cola a mensagem inteira do convite e o app tira o código (só com as letras que o motor gera: sem 0/O, 1/I/L, para um código impossível não gastar tentativa). Erro no próprio campo; Enter vai do código ao nome e depois aceita.
- **Resumo**: tocar em "Toda segunda" ou "Todo dia 1" já pede a permissão e inscreve o aparelho. Cada espera tem prazo (20 s para o pedido do navegador, 8 s para o resto); fechar o pedido sem responder não é chamado de bloqueio.
- **Proventos em lote** (extrato de movimentação da B3 e "Lançar os N" da agenda): Desfazer numa ida só ao motor (`POST /api/proventos/apagar`), que conta à parte os que já tinham saído.
- **Aporte**: lembra o último valor, preso à conta que o digitou (outra conta no mesmo aparelho começa do zero).
- **Filtro** aceita "15%"; **estresse** tem botão ± em cada campo; **DARF** tem "Copiar dados" (código, período de apuração, vencimento e valor) para colar no Sicalc.

## Rodada 12 (15/12, madrugada): notas em PDF

- **Várias de uma vez**: "Ler notas em PDF" aceita até 20 arquivos. As folhas são lidas juntas; a mesma nota em dois arquivos entra uma vez só. A senha digitada vale para as outras notas do mesmo envio (só na memória, até o fim da leitura); se não servir, o app pergunta de novo, dizendo de qual arquivo.
- **Pelo Compartilhar do celular** (Android, app instalado): PDFs mandados ao Koiward abrem a folha de lançar já lida, com a mesma conferência antes de lançar. Até 20 notas, 15 MB cada, 60 MB juntas.
- **Completar na linha**: linha sem quantidade ou sem preço ganha o campo ali mesmo; Enter grava e passa para o próximo que falta, ou para Lançar. Na nota, com o valor da operação, o outro número sai da conta.

## Rodada 13 (15/12, madrugada): DARF vencido com multa e juros, e o resto do levantamento

- **DARF vencido**: mostra quanto fica se pagar hoje: multa de 0,33% por dia (até 20%) e juros pela soma da Selic dos meses de atraso, mais 1% no mês do pagamento (regra lida na Receita). A Selic vem do Ipeadata (série BM12_TJOVER12, dados do Banco Central), conferida com a tabela do Sicalc. "Copiar dados" leva também multa, juros e total. O Sicalc continua dando o valor oficial.
- **Frase com duas operações**: "comprei 100 PETR4 e 50 VALE3 a 61,40" vira duas linhas; a sem preço ganha o campo na linha. A parte sem verbo herda o da anterior.
- **Guardião**: a mensagem do convite leva um link que abre o Modo guardião com o código no campo (a pessoa confere o nome e aceita; nada é aceito sozinho). Quem convidou recebe um aviso no celular quando alguém aceita, sem nome nem e-mail na tela travada.
- **Estresse** lembra o último cenário neste aparelho, só para a mesma conta. **Filtro** ganhou atalhos que preenchem critérios com números redondos.

## Rodada 14 (15/12, manhã): feriados no DARF e o fim do levantamento

- **Vencimento do DARF com feriados**: o último dia útil agora pula os feriados nacionais e os dias sem banco (31/12, Carnaval, Sexta-feira da Paixão, Corpus Christi). Conferido na Agenda Tributária da Receita: o DARF de novembro de 2026 vence em 30/12/2026, não em 31/12.
- **Comparador**: atalhos com as empresas do mesmo setor na base da CVM (as de maior receita primeiro); um toque põe na comparação.
- **Calendário**: cada data leva aonde se age: "Abrir PETR4" para data-com, provento e resultado; "Ver o DARF", "Ver a renda fixa" e "Ver a declaração" para os quadros da Carteira.
- **Filtro**: em cada linha, "+ Favoritas" (com Desfazer, como nas listas) e "Comparar"; com duas ou três marcadas, "Comparar N" abre a página da primeira já com as outras no gráfico.

## Ainda falta (do inventário de 15/12)

- Nada do levantamento de 15/12. Ficou de fora de propósito o atalho "usar o caixa" no aporte (a conta trataria o caixa como dinheiro novo).

---

# Inventário completo (15/12/2026)

Data: 15/12/2026. Repositório lido em `/home/user/koiward` (commit `5d4f4a2`).

## Como ler

- **Origem das afirmações.** Tudo aqui foi **lido no código**, com `arquivo:linha`. Onde rodei alguma coisa, está marcado **verifiquei (rodei)**. Onde não fui atrás, está marcado **não verifiquei**.
- **Linhas.** `P:` é `prototipo/completo.html`, `D:` é `app/dados.js`, `S:` é `app/social.js`, `M:` é `scripts/montar-app.js`. O `app/index.html` gerado é o protótipo **com 6 linhas a mais** no começo. Conferi isso em 4 pontos: `sheet` P:726 → index:732, `parseNL` P:794 → index:800, `keydown` P:962 → index:968 e o toast `d.saved` P:916 → index:922.
- **Modo real.** O modo real é `ST.real=1`, ligado por `ST.ativarReal` (P:817-827) depois do login (D:135). **"Só no protótipo"** quer dizer que a parte some ou fica atrás do portão "Exemplo" (`exGate`/`gateView`, P:411-413) no modo real.
- **Frequência / esforço.** São estimativas minhas: **A**lta, **M**édia ou **B**aixa. A frequência é quantas vezes a pessoa passa por ali. O esforço é o quanto custa hoje.

---

## 0. Achados que valem para o app inteiro (ler antes)

1. **O lançamento no modo real mostra um toast falso.** O ouvinte de D:1566 roda na captura e é `async`. No primeiro `await` (D:1589 → D:33), o clique segue para o ouvinte do protótipo, P:916. Esse ouvinte fecha a folha e mostra *"Operação lançada. No protótipo nada é gravado de verdade."* Se o motor recusa, a folha já fechou e o que a pessoa digitou se perde (o erro chega depois, em D:1592). O mesmo vale para "Alerta criado" (D:1595-1608).
2. **Preços fictícios entram nos campos do modo real.** `ativarReal` marca `A[t].nd=1`, mas **não zera `A[t].p`** (P:824). Por isso os padrões que usam `A[t].p` trazem os preços de exemplo de P:356-376: Lançar (P:734, `fp`), Novo alerta (P:741, `alv`), Zona de compra (P:547, placeholders), primeiro uso (P:943, preço médio pré-preenchido) e `alDefault` (P:773).
3. **O ativo padrão é fixo.** A folha Lançar abre com `PETR4` (P:727), e Novo alerta abre com `ITUB4` (P:741), sempre que ninguém passa `data-t`.
4. **São 4 buscas de ativo diferentes, e só uma fala com o motor.** O Ctrl+K (P:795), "Adicionar ativo" (P:774) e o primeiro uso (P:508) filtram só os ~21 ativos de exemplo de `A`. A única busca real é a da Carteira (D:384-440, `/api/busca`). Sem a chave da brapi, essa busca não acha ação da B3 nem dos EUA: só posições e as fichas do catálogo, que são cripto e câmbio (`src/worker/coordenador.js:617-657`, `src/worker/catalogo.js:19-20`).
5. **A chave da brapi não tem onde entrar no modo real.** Ajustes > Fontes diz "numa próxima versão" (P:673). Mas a Agenda manda a pessoa justamente para lá: *"A chave entra em Ajustes, em Fontes de dados"* (D:1026). A folha "Conectar fonte" (P:747, P:767) só abre pelo passo 0 do primeiro uso (P:510), e ela é falsa: o teste passa com qualquer texto de 8 caracteres (P:859) e o Salvar só mostra um toast (P:916). A rota `POST /api/fontes` existe (`coordenador.js:183`), mas só é usada para a chave do CoinGecko, por `window.prompt` (D:208).
6. **Várias telas parecem salvar e não salvam no modo real** (esforço jogado fora): Nova lista (P:739-740, `data-saved`), Desdobramento (P:761), Zona de compra (P:547, os inputs não têm handler), "Por que acompanho" (P:550, sem handler), Conectar Telegram (P:759, código `TW-4821` fixo e `tgok` só local, P:850), Silêncio (P:603, `type=time` sem handler), "O que entra no imposto" (P:670, o quadro de IR do motor em D:648-726 não lê `ST.cfg.imp`), e os canais, a urgência, a repetição e o motivo do alerta (P:742-745; o motor só recebe `ativo, lado, limite`, D:1603).
7. **"Vigiar o dólar" cria alerta no ticker errado.** O chip `data-aldol` põe `USD` no campo (P:858). A ponte manda `ativo:"USD"` (D:1597-1603), e o motor só faz `toUpperCase` (`coordenador.js:339-345`). `USD` vira um código dos EUA (`mercadoDoAtivo`, `catalogo.js:26-33`), não `USDBRL`. Achei isso lendo o código. **Não verifiquei** rodando contra o motor.
8. **A porta não deixa a ponte usar o Desfazer.** O `toast(t, undo)` do protótipo aceita desfazer (P:803), mas a porta expõe só `toast:(t)=>toast(t)` (M:50). Por isso a ponte não consegue oferecer Desfazer e usa `window.confirm`.
9. **A prévia da venda usa vendas do mês fixas.** O valor é R$ 14.300 (P:790 `14300+vv`, P:717 `prejTxt`), inclusive no modo real, embora o motor já entregue `ir.isencaoDoMes` (D:679-693).
10. **`num()` é ambíguo.** **Verifiquei (rodei)** a versão do app (M:39): `"1.234"` vira **1234**, o que pega quantidade de cripto. `"R$ 38,20"` vira **NaN**, o que acontece quando a pessoa cola. `"1,234.56"` vira **1,23456**. Só a renda fixa limpa o `R$` antes (D:1268).

---

## 1. Busca de ativo (as 4)

### 1a. Ctrl+K / lupa do topo: folha `cmd`
Abre pela lupa `#srch` (P:337, `data-open="cmd"`) e por Ctrl/Cmd+K (P:962). O rodapé da lateral anuncia "Ctrl+K busca e comandos" (P:810).

| Campo | Onde | Tipo / atributos | Padrão |
|---|---|---|---|
| `#cq` | P:764 | text, `autocomplete=off`, sem `inputmode`/`enterkeyhint`/`autocapitalize` | vazio |

- **Como lê:** o evento `input` (P:924) chama `cmdRes` (P:795). `cmdRes` filtra `Object.keys(A)` por código ou nome, até 6 resultados, e junta 4 ações fixas: Lançar operação, Adicionar ativo, Nova lista e Novo alerta. Antes, `cmdNL` (P:718-723) tenta `parseNL`, "abrir lista X" e "adicionar X à lista Y".
- **À toa:**
  - **Enter não faz nada.** O único Enter tratado é o de `#nt` (P:962). A pessoa digita "PETR4", aperta Enter e nada acontece. Precisa tocar no resultado.
  - Não há navegação por setas.
  - No modo real, só acha os ativos de exemplo e os que já viraram `stub`. Não usa `/api/busca` (D:406).
  - `cmdNL` só sugere lançar se `A[p.t]` existir (P:719). "comprei 100 KLBN11 a 4" não oferece nada.
  - "Nada encontrado." não oferece próximo passo (P:795).
- **O app poderia:** usar uma busca universal (catálogo local mais o motor); com Enter, executar o primeiro resultado; navegar por ↑↓; mostrar primeiro os recentes e a carteira; quando o texto parece código (`/^[A-Z]{4}\d{1,2}$/`), oferecer "Abrir PETR4", "Lançar PETR4" e "Alertar PETR4"; entender "lançar provento", "nova meta" e "importar B3".
- **Freq. A · Esforço M** (a busca é rápida; o Enter morto e os resultados de exemplo pesam).

### 1b. Folha "Adicionar ativo" (`add`)
Abre por P:473 (bloco Favoritas), P:525, P:527 e P:530 (Listas) e pelo Ctrl+K.

| Campo | Onde | Tipo | Padrão |
|---|---|---|---|
| `#aq` | P:738 | text, `autocomplete=off` | vazio |

- **Como lê:** P:931 chama `addRes` (P:774). Filtra `A` por código ou nome, até 8 resultados. No modo real, se o texto casa `/^[A-Z0-9]{2,10}$/` e não está em `A`, põe o código digitado no topo como "Código digitado" (P:774).
- **Ações por linha:** estrela (`data-tg`, P:898, com toast e Desfazer), "Tenho" (abre Lançar com `data-t`) e sino (abre Novo alerta).
- **À toa:**
  - A busca por nome só cobre os exemplos.
  - A mensagem "Na versão real, a busca cobre todas as ações da B3 e dos EUA" (P:774) aparece no modo real, onde não é verdade.
  - Para um código fora de `A`, a linha não traz nome nem preço.
  - A estrela só põe nas Favoritas. Para outras listas, a pessoa vai à página do ativo.
- **O app poderia:** usar o mesmo autocompletar universal; trazer nome e cotação; deixar escolher a lista ali mesmo; com Enter, favoritar o primeiro resultado.
- **Freq. M · Esforço M.**

### 1c. Busca da Carteira (real, `#tw-busca`)

| Campo | Onde | Tipo | Padrão |
|---|---|---|---|
| input sem id dentro de `#tw-busca` | D:391-395 | `type=search`, `aria-label`, **sem** `autocomplete`, `inputmode`, `enterkeyhint` ou `autocapitalize` | vazio |

- **Como lê:** o evento `input` espera 350 ms e chama `/api/busca?q=` (D:399-410). Ignora textos com menos de 2 letras (D:402). Ao tocar num resultado, cota o ativo e navega para a página dele (D:430-435).
- **À toa:**
  - Só existe na tela Carteira (D:385).
  - Enter não abre o primeiro resultado.
  - O resultado só navega: não tem "Lançar", "Favoritar" nem "Alerta" ali.
  - Sem a chave da brapi, não acha B3. EUA nunca é buscado pelo motor (`coordenador.js:617-657`).
  - Um erro vira texto cru (D:408).
- **O app poderia:** ser a mesma busca do Ctrl+K, acessível de qualquer tela; ter um catálogo local de tickers (B3, FII, BDR, ETF, EUA e cripto) que funcione sem chave; dar ações rápidas por linha.
- **Freq. M · Esforço M.**

### 1d. Primeiro uso, passo 1 (`#obq`)

| Campo | Onde | Tipo | Padrão |
|---|---|---|---|
| `#obq` | P:511 | text, `autocomplete=off` | `ST.obq` |
| chips de mercado `data-obm` | P:511, handler P:900 | botões | Todos |
| tiles `data-pick` | P:508, handler P:899 | toggle | — |

- **À toa:** só mostra os ~21 exemplos de `A` (P:508). No modo real, aparece "Na versão real, a busca cobre todas…" (P:508).
- **O app poderia:** usar a busca universal; sugerir os mais negociados; detectar o que a pessoa já tem a partir da importação da B3.
- **Freq. B (uma vez) · Esforço A** (é o primeiro contato).

---

## 2. Lançar operação (folha `lanc`): o fluxo mais usado

**Por onde abre:** botão lateral (P:810), FAB do celular (P:811), "Sua carteira começa aqui" (P:486), primeiro uso (P:512), ativo (P:540, P:546), Carteira vazia (P:562), Posições (P:569), Ctrl+K com NL (P:719) e "Tenho" (P:774).

| Campo | Onde | Tipo / atributos | Padrão atual | Lido no modo real? |
|---|---|---|---|---|
| `#nl` "Escreva do seu jeito" | P:728 | text, `autocomplete=off` | vazio; placeholder `comprei 10 ${tk} a ${A[tk].p} ontem` (preço de exemplo) | só preenche os outros campos (P:920) |
| Tipo `data-tp` c/v/s/e/f/o/t | P:730, P:914 | seg de 7 botões | Compra | só c/v; o resto é barrado com toast em D:1586 |
| `#fct` contrato | P:731 | select WIN/IND/WDO/DOL | WIN | não |
| Lado `data-fd` | P:731, P:913 | seg | Vendido | não |
| `data-ot` call/put, `data-od` | P:732, P:909 | seg | Call / Compra | não |
| `#fsk` strike | P:732 | `inputmode=decimal` | vazio (P:911 preenche ao escolher Opção) | não |
| `#fvc` vencimento | P:732 | `type=date` | **2027-01-15 fixo** | não |
| `#ftd` prazo termo | P:733 | select | 90 dias | não |
| `#ftk` Ativo | P:734 | text, **sem** `autocomplete`, `autocapitalize`, `maxlength` ou lista | `t` ou **`PETR4`** (P:727) | sim, `.trim().toUpperCase()` (D:1583) |
| `#fdt` Data | P:734 | `type=date` | `today()` (P:775) | sim (D:1585) |
| `#fq` Quantidade | P:734 | `inputmode=decimal` | **`10`** | sim, `num()` (D:1584) |
| `#fp` Preço | P:734 | `inputmode=decimal` | **`nf(A[tk].p)`**, preço de exemplo se o ativo não foi cotado | sim, `num()` (D:1584) |
| Taxas | P:734 | `inputmode=decimal`, **sem id** | `0,00` | **não** (ninguém lê) |
| `#ftx` aluguel % | P:734 | decimal | `1,0` | não |
| Conta | P:734 | select **sem id**, com "Corretora principal / Conta nos EUA" fixos | 1ª opção | **não**: vai `carteiraDeLancar()` (D:305, D:1589) |
| Por quê? | P:736 | text **sem id** | vazio | **não** |
| Botão Lançar | P:737 | `data-saved="Operação lançada"` | — | ouvido em D:1581 |

**Prévia** (`#prev`, `prevLanc` P:777-790): mostra o novo preço médio na compra e o resultado na venda, mais os freios. Se `A[t]` não existe (um código novo digitado em `#ftk`), fica em *"Complete ativo, quantidade e preço"* (P:779) mesmo com tudo preenchido. Isso acontece porque um `stub` só nasce com `data-t` (P:845).

**À toa / riscos:**
- O preço não acompanha o ativo. Trocar `#ftk` não mexe em `#fp`: o handler de P:921 só redesenha a prévia. O preço só é refeito ao tocar em Compra, Venda ou Vendido (P:912). Pelo NL sem preço, continua o preço do ativo anterior (P:920).
- O padrão do modo real é `PETR4`, 10 unidades, R$ 37,42 (exemplo, P:356). Quem lança rápido grava um dado inventado.
- O campo Conta é decorativo e não mostra as carteiras reais. A carteira vem da tela Carteira (`carteiraAtual`, D:303-305), e a folha não mostra qual é.
- As taxas são ignoradas: o preço médio fica sem corretagem.
- Enter não lança: não há `<form>` e o keydown só trata `#nt` (P:962).
- 5 dos 7 tipos aparecem e só falham no fim (D:1586).
- A folha fecha e mostra o toast falso antes de o motor responder (ver §0.1). Não há Desfazer depois de lançar.
- A data só entende "hoje"/"ontem" no NL (P:794, P:920).
- No celular, `#ftk` não tem `autocapitalize="characters"` nem `autocorrect=off`. O teclado pode trocar "petr4" por "Petr4" ou por outra palavra.

**Como é salvo no modo real** (D:1581-1594):
1. Ouvinte de captura em `document` (D:1566, `true` em D:1633). `if (d.saved === "Operação lançada")`.
2. `tipo` vem de `[data-tp][aria-pressed=true]`: `c` vira compra, `v` vira venda. Qualquer outro tipo cai em `stopImmediatePropagation` mais o toast *"Por enquanto, só compra e venda vão para a sua carteira."* (D:1582, D:1586).
3. Lê `#ftk` (trim, maiúscula), `#fq` e `#fp` com `num()` e `#fdt` (D:1583-1585). **Não valida** ativo vazio nem quantidade e preço > 0 no aparelho: deixa para o motor.
4. `garantirAtivo(ativo)` adivinha o mercado pelo código (D:49-61). `api("POST","/api/lancamentos",{ativo,tipo,quantidade,preco,data,moeda,carteira})` (D:1589). Depois apaga o cache de lançamentos do ativo e chama `carregar()` (D:1590-1591).
5. Erro: toast *"O motor não aceitou: …"* (D:1592). A folha **já fechou** pelo P:916.

**`parseNL`** (P:794). **Verifiquei (rodei)** a regex em Node com 24 frases:
- Regex: `(comprei|vendi)\s+([\d.,]+)\s+([a-z]{3,5}\d{0,2})\s*(?:a|por|@)?\s*(?:r\$|us\$|\$)?\s*([\d.,]+)?\s*(hoje|ontem)?`.
- **Entende:** "comprei 10 PETR4 a 38,20", "vendi 50 TAEE11 @ 35,10", "comprei 100 HGLG11 a 160 hoje", "Comprei 0,015 BTC a 96.400" e o "ontem" no fim.
- **Ignora sem avisar:**
  - **"em 10/12"**: em "comprei 100 petr4 por 38,20 em 10/12", a data fica hoje.
  - "anteontem".
  - Taxa e corretora: "com taxa de 4,90 na XP".
  - O 2º ativo em "comprei 10 PETR4 a 38,20 e 5 VALE3 a 60".
  - O "F" do fracionário: "PETR4F" vira PETR4 e perde o preço.
- **Erra:** "comprei 10 mil PETR4" vira **ativo MIL**, quantidade 10. "comprei 1 BRK.B" vira ativo BRK com preço ".".
- **Não entende (null):** "vendi metade de VALE3", "vendi tudo de VALE3", "comprei 100 ações de PETR4 a 38", "comprei PETR4 100 a 38" (ordem invertida), "comprei 10 B3SA3 a 12" (código com dígito no meio), "comprei 5 V a 300" (ticker de 1-2 letras), "comprei R$ 1.000 de ITUB4" (valor total), "compra 100 PETR4 38,20" (outra conjugação), "bought 10 AAPL at 200", nota de corretagem colada ("C VISTA PETR4 PN N2 100 38,20 3.820,00 D") e "recebi 0,50 de dividendo de ITUB4" (provento).
- No modo real, o `cmdNL` do Ctrl+K só oferece lançar se o ativo estiver em `A` (P:719).

**O app poderia:**
- Autocompletar `#ftk` e trazer a cotação para `#fp` assim que o ativo é escolhido, mostrando "cotação de agora, 14h02".
- Deixar a quantidade vazia, ou com a última quantidade usada naquele ativo.
- Lembrar a última carteira usada e mostrar as carteiras reais no lugar de "Conta".
- Mandar as taxas ao motor, ou tirar o campo.
- Fazer Enter lançar.
- Esconder os tipos que o motor não aceita.
- Manter a folha aberta até o OK e então mostrar *"Lançado: 100 PETR4 a R$ 38,20 · Desfazer"*.
- Num NL ampliado, entender:
  - datas: dd/mm, "anteontem", "segunda" e "dia 10";
  - "metade/tudo/um terço", usando `POS`;
  - "ações de", ordem livre e valor total ("R$ 1.000 de ITUB4", com a quantidade calculada pela cotação);
  - "mil", "compra/comprar/comprou" e várias operações por linha;
  - a nota de corretagem colada, com "C/V", ticker, quantidade e preço por linha;
  - "recebi … de dividendo/JCP", abrindo o provento.
- Mostrar no `#nlok` o que **não** entendeu.

**Freq. A · Esforço A.**

---

## 3. Página do ativo (`ativo-xxx`, `vAtivo` P:532-553)

| Campo / controle | Onde | Tipo | Padrão | Salva onde (modo real) |
|---|---|---|---|---|
| Preço (botão `origa`) | P:538 | `role=button tabindex=0` | — | abre folha `origa` (P:749) com texto de exemplo ("brapi … 14h02") |
| Favoritar `data-tg="fav:T"` | P:540, P:898 | botão | — | localStorage `koiward-listas` (P:815-816), **só neste aparelho** |
| Lançar / Eu tenho | P:540 | `data-open=lanc data-t` | — | §2 |
| Criar alerta | P:540, P:549 | `data-open=newalert data-t` | — | §4 |
| Ignorar nos totais `data-ign` | P:545, P:940 | checkbox | off | `ST.ign`, local |
| Desdobramento ou grupamento | P:545 → folha P:761 | botão | — | **nada** (`data-saved`, P:916): só no protótipo, mas aparece no real |
| Zona de compra De/Até | P:547 | 2× `inputmode=decimal`, **sem id/handler** | placeholder 90%/95% do preço de exemplo | **nada** |
| `zonaExtra`: Comprar em partes `data-partes`, níveis, 52 sem. `data-relon`/`data-rel`, validade `data-val` | P:690-695, P:950-953 | toggles/inputs/selects | níveis calculados do preço | `ST.cfg.zx` local; não gera alerta no motor |
| Listas, chips `data-tg="lista:T"` | P:548 | toggle | — | local |
| Por que acompanho | P:550 | textarea **sem handler** | vazio no real | **nada** |
| Manter ao vivo `data-fixo` (EUA) | P:551, P:949 | checkbox | off | local; sem efeito no motor |
| Notas: `#nd` data, `#nh` hora, `#nt` texto | P:560 | date (hoje) / time (agora) / text | — | `ST.notas` local (P:864); **Enter anota** (P:962) |
| Apagar nota `data-ndel` | P:559, P:865 | botão | — | local, com Desfazer |
| Avisos pelo preço médio (`pmCard`) | P:698-703 | — | — | só no protótipo (`RL?'':pmCard(t)`, P:545) |

**Quadro real "Seus lançamentos de T"** (D:231-287): cada linha tem **Corrigir** e **Apagar**.
- Corrigir usa **2 `window.prompt`**, quantidade (D:266) e preço (D:268). Só corrige quantidade e preço. Data, tipo e carteira não dá.
- Apagar usa `window.confirm` "Não dá para desfazer" (D:278).
- O quadro só aparece depois do GET (D:239-242) e some se não há lançamento (D:244).

**À toa:**
- 4 controles da página parecem salvar e não salvam (desdobramento, zona, por quê, ao vivo).
- Corrigir pede, em caixas de navegador, dois números que já estão na linha.
- Não se pode corrigir data nem tipo.
- O gráfico diz que "aparece quando o Koiward passar a guardar o histórico" (P:541), e o histórico da carteira já existe no motor (D:461-511).

**O app poderia:**
- Editar o lançamento ali mesmo (linha vira campos, Enter salva, Esc cancela) e corrigir também data, tipo e carteira.
- Apagar com Desfazer em vez de confirm: o motor recria o lançamento, se a porta expuser o undo (M:50).
- Mandar a zona de compra como dois alertas ao motor.
- Buscar desdobramentos e grupamentos nas fontes e só pedir confirmação.

**Freq. M · Esforço M.**

---

## 4. Alertas

### 4a. Folha "Novo alerta" (`newalert`, P:741-745)

| Campo | Onde | Tipo | Padrão | Vai ao motor? |
|---|---|---|---|---|
| `#alt` Ativo (ou USD) | P:741 | text, `autocomplete=off`, sem `autocapitalize` | `t` ou **`ITUB4`** | sim (D:1597) |
| Vigiar o dólar `data-aldol` | P:741, P:858 | chip | põe `USD`, `5,20` e o motivo "para a mudança" | vira **`USD`** (bug §0.7) |
| Tipo `data-alk` (6: abaixo, acima, sem, pm, zona, fora) | P:741, P:768, P:908 | chips | abaixo | só abaixo/acima; o resto é barrado no fim (D:1599) |
| `#alv` Preço | P:741 | `inputmode=decimal` | `nf(A[tk].p*.95)` (exemplo se não cotado) | sim, `num()` (D:1598) |
| `#alu` Urgente | P:742 | checkbox | off | **não** |
| Repetir `data-alrep` | P:743, P:861 | seg | `ST.alrep` (`1h`) | **não** |
| Onde avisar (Telegram/No app/Notificação) `data-tgl` | P:744 | chips | Telegram | **não** |
| `#alm` Motivo | P:745 | text | vazio | **não** |

- **À toa:**
  - Trocar `#alt` não refaz o valor padrão. Só trocar o tipo chama `alDefault` (P:908). O handler de input (P:922) só redesenha a prévia.
  - Se o ativo não está em `A`, a prévia diz *"Escolha um ativo da lista"* (P:770), mas não há lista.
  - 4 dos 6 tipos e 4 dos 8 campos não fazem nada no modo real.
  - Enter não cria o alerta.
- **O app poderia:**
  - Autocompletar o ativo.
  - Padrão = cotação real ±5%, refeito ao trocar o ativo.
  - Sugerir preço médio −10%, a máxima de 52 semanas e números redondos próximos.
  - Mandar `USDBRL`.
  - Esconder ou ligar os campos mortos.
  - Fazer Enter criar o alerta.
- **Freq. M · Esforço M.**

### 4b. Tela Alertas (P:594-604)
- **"Seus alertas" no modo real (P:601):** cada linha tem Apagar (`data-alx` → D:1610-1615, **sem confirmação e sem Desfazer**). Não há como editar o limite: é apagar e criar de novo.
- **"Hoje" (P:597):** lista `ST.rAv`. Um aviso não oferece "ver ativo", "rearmar" nem "lançar" a partir dele (`avisoItem`, P:416).
- **"Onde e quando" (P:603):** `prefRows(0)`, igual a Ajustes > Avisos (§12). Silêncio De/Até `type=time` vem com 22:00 e 07:00 e **não tem handler**.
- **O app poderia:** editar o limite ali mesmo; Apagar com Desfazer; no aviso disparado, ter "rearmar ±5%", "ver ativo" e "lançar compra a este preço".
- **Freq. M · Esforço B-M.**

---

## 5. Listas (P:524-531) e folhas `newlist` / `cols`

| Controle | Onde | Tipo | Salva |
|---|---|---|---|
| chips de lista `data-lst` | P:528, P:884 | botões | — |
| Colunas: `data-col` ×3 e `data-bias=semana` | P:746, P:939, P:941 | checkbox | local |
| Nova lista: Nome (input sem id, P:739), Cor e Ícone (`data-tgl=radio`), Escolho/Por regra (`data-rule`), regra (2 selects e input `−5%`, P:740) | P:739-740 | — | **nada** (`data-saved="Lista criada"`, P:916) |

- As listas são só locais (`koiward-listas`, P:815-821). Não sincronizam entre celular e computador, embora o login prometa sincronizar (P:606).
- A lista por regra "Caíram mais de 5%" fica vazia no real (P:530).
- **O app poderia:** criar a lista de verdade e guardá-la no motor; nomear a lista pelo primeiro ativo ou pela regra; arrastar para reordenar.
- **Freq. M · Esforço M** (a Nova lista é um beco sem saída).

---

## 6. Início (`vInicio` P:489-505)

- No modo real ficam só os blocos `acao`, `lista`, `aloc` e `risco` (P:488).
- **Controles:**
  - Risco: `select data-cfg=risco` (P:479, P:946), local.
  - "Arrumar esta tela": `data-edit/mv/hide/show/reset` (P:503, P:879-883), local.
  - O patrimônio abre a folha `orig` (P:495, P:748), que no real mostra **"Caixa R$ 8.000"** (constante `CAIXA`, P:383) e fontes de exemplo, embora `cx()` seja 0 no real (P:409).
- Sem posições: `vComeco` (P:486) com Lançar e Criar alerta.
- **O app poderia:** mostrar o histórico real no lugar do "gráfico aparece quando…" (P:496), usando o mesmo `/api/historico` da Carteira; corrigir a folha `orig`; mostrar as pendências reais no bloco "Precisa de você": DARF que vence, proventos não lançados (D:1037), pacto e tese vencendo.
- **Freq. A · Esforço B.**

---

## 7. Carteira (P:561-591 mais os quadros reais de dados.js)

### 7a. Seletor de carteiras (D:308-381)
- Um `<select class="btn sm">` (D:329) com "Todas juntas", as carteiras e "Nova carteira ou conta…".
- **Nova:** 2 `window.prompt`, nome (D:340) e corretora (D:342).
- **Renomear:** `prompt` (D:353).
- **Apagar** (só se vazia): `confirm` (D:362).
- A escolha fica em localStorage `koiward-carteira` (D:302-303, D:379).
- No real, os chips do protótipo somem (P:565 `hidden`).
- **À toa:** a carteira escolhida aqui decide para onde vão lançamentos, proventos e renda fixa (D:305), e as folhas não mostram isso. A corretora é digitada à mão, embora a importação da B3 já saiba a instituição (D:857).
- **O app poderia:** criar uma carteira por corretora sozinho na importação (já pergunta, D:858); usar uma folha com sugestões de corretora; mostrar "vai para: Principal ▾" dentro de cada folha de lançamento.
- **Freq. B · Esforço M.**

### 7b. Posições, peso alvo e aporte

| Campo | Onde | Tipo | Padrão | Salva |
|---|---|---|---|---|
| Moeda BRL/USD `data-cur` | P:564, P:895 | seg | `ST.cur` | — |
| Editar alvos → folha `alvos`: `data-alvo` por classe | P:763 | `inputmode=numeric` | `CLS[c].alvo` | `ST.cfg.alvos` local (P:856) |
| `data-tola` / `data-tolb` por ativo | P:763 | numeric | `TOL` fixo **VOO, AAPL, PETR4, ITUB4** (P:686), que aparecem no real mesmo sem a pessoa ter | local |
| `#aporte` | P:573, P:923 | `inputmode=numeric` (**sem centavos**) | 3000 (P:392) | local |

- **O app poderia:** listar na tolerância os ativos da carteira; sugerir o aporte pela média dos aportes dos lançamentos; com "Aportar", gerar os lançamentos sugeridos de uma vez.
- As abas Desempenho, Proventos, Imposto e Conferir são portão "Exemplo" no real (P:590). Os quadros reais são acrescentados no fim da página em qualquer aba (D:1500).
- **Freq. M · Esforço B.**

### 7c. Importar da B3 (D:822-868)
- `input type=file accept=.xlsx` (D:837-840). Detecta Negociação ou Movimentação (D:847).
- `confirm` com o resumo (D:856) e outro `confirm` "separar por corretora?" (D:858). Na Movimentação, `confirm` (D:741).
- **À toa:** 2 a 3 caixas de navegador seguidas. "Cancelar" no 2º confirm põe tudo numa carteira, e esse sentido não é óbvio. Só existe na Carteira. Não aceita arrastar e soltar nem "compartilhar para o Koiward".
- **O app poderia:**
  - Mostrar a prévia numa folha, com a tabela de operações, as que já existem e as ignoradas, e botões "Importar 42" e "Separar por corretora".
  - Mostrar o resultado com "Desfazer importação".
  - Aceitar o arquivo pelo `share_target` do PWA.
  - Lembrar a data do último extrato e sugerir o período seguinte.
- **Freq. B-M · Esforço M.**

### 7d. Proventos (D:748-818)
- **Lançar provento:** **4 `window.prompt` seguidos**: código (D:806), tipo por extenso (D:808), data `dd/mm/aaaa` (D:811, padrão hoje) e valor (D:814).
- Apagar: `confirm` (D:792).
- **À toa:**
  - O ativo é digitado sem lista, embora o app saiba os ativos da pessoa.
  - O tipo é digitado ("dividendo, JCP, rendimento ou juros"), embora FII seja quase sempre rendimento.
  - Um erro em qualquer passo perde os anteriores (D:810, D:813).
  - A moeda é sempre BRL (D:816).
- **O app poderia:** usar uma folha com o ativo escolhido entre os da carteira; inferir o tipo (FII → rendimento; banco → JCP); trazer valor e data da agenda da brapi; deixar a pessoa lançar o valor por cota × quantidade na data-com.
- **Freq. M · Esforço A.**

### 7e. Agenda de proventos (D:1003-1069)
- Sem chave, só um texto mandando para Ajustes > Fontes (D:1025-1026), um **beco sem saída** (§0.5).
- Com chave: "Lançar os N" faltando, por `confirm` (D:1040). Manda sempre para a carteira `"principal"` (D:1043), mesmo quando a pessoa separou carteiras por corretora.
- **O app poderia:** ter um botão "Colar chave da brapi" ali mesmo; Desfazer em vez de confirm; mandar cada provento para a carteira que tinha o ativo.
- **Freq. M · Esforço B** (quando há chave).

### 7f. Imposto de renda / DARF (D:632-726)
- **Já paguei:** um botão por DARF (D:656-660), sem confirmação. Para os vencidos, `confirm` (D:671).
- **Classe que falta:** seg FII/ETF/Unit para cada ativo terminado em 11 (D:695-703).
- **À toa:** a classe é perguntada um a um, embora a busca da brapi devolva `tipo` (`coordenador.js:640`).
- **O app poderia:** pré-marcar a classe pela fonte e só pedir confirmação; mostrar o valor do DARF já com multa e juros calculados; copiar o código 6015 e o valor; criar o lembrete na agenda.
- **Freq. B (mensal) · Esforço B.**

### 7g. Declaração anual (D:1074-1138)
- Botão "Montar o rascunho" (D:1094), seg do ano-base (D:1099-1100) e "Copiar discriminação" por bem (D:1103-1109).
- **O app poderia:** ter um "Copiar tudo" (todas as discriminações em sequência); exportar no formato do programa da Receita; abrir já no ano-base certo entre janeiro e maio.
- **Freq. B (anual) · Esforço B.**

### 7h. Renda fixa (D:1146-1287): o formulário mais bem feito do app

| Campo | Onde | Tipo | Padrão |
|---|---|---|---|
| `#rf-tipo` | D:1227 | select com 16 tipos | CDB |
| emissor | D:1228 | text, `autocomplete=off`, placeholder "ex.: Banco Inter" | vazio |
| indexador | D:1229 | select | % do CDI |
| taxa | D:1230 | `inputmode=decimal` | vazio (100 automático no Tesouro Selic, D:1247) |
| aplicado | D:1231 | `inputmode=decimal` | vazio |
| data | D:1232 | `type=date`, `max=hoje` | hoje |
| vencimento | D:1233 | `type=date` | vazio |

- **O que já funciona:** é um `<form>`, então Enter envia (D:1252, D:1259). Valida campo a campo com foco no erro (D:1262-1276). Esconde campos conforme o tipo (D:1239-1249). Limpa R$ e % (D:1268-1269).
- Apagar: `confirm` (D:1188), só no modo Editar (D:1191, D:1199).
- **À toa:** o emissor é digitado livre, e o FGC agrupa pelo nome, o que pede o mesmo nome para o mesmo grupo (D:1214). Não há lista de bancos. A carteira é a atual, sem mostrar qual.
- **O app poderia:** autocompletar o emissor com a lista de instituições e grupos do FGC; ler o informe ou o print; sugerir o vencimento padrão por tipo (LCI 90 dias etc.).
- **Freq. B · Esforço M.**

### 7i. Metas (D:875-963)
- **Nova meta:** **5 `window.prompt`**: nome (D:952), alvo (D:954), prazo `mm/aaaa` (D:956), aporte (D:958, padrão 0) e "quanto já tem" (D:959).
- Apagar: `confirm` (D:931). Não dá para editar a meta.
- **O app poderia:** usar uma folha com o prazo em seletor de mês; sugerir o aporte pela média dos aportes reais; resolver o aporte que fecha a conta (o motor já calcula `aporteNecessario`, D:923); deixar editar.
- **Freq. B · Esforço A** (5 caixas seguidas).

### 7j. Histórico, Espelho, Disciplina (D:445-630, D:1292-1396)
- Só leitura, sem campos.
- A Disciplina usa os alvos locais do desenho (D:1353).

### 7k. Exportar (D:1460-1497)
- Botões "Planilha (.xlsx)" e "CSV (.zip)". Sem campos, sem confirmação. Está bom.
- O protótipo tinha "Exportar tudo" em Ajustes (P:674), escondido no real.
- **Freq. B · Esforço B.**

---

## 8. Ajustes (`vDados` P:660-682 mais D:1401-1456)

| Seção | Controles | Onde | Salva (real) |
|---|---|---|---|
| Conta | Sair `data-logout` | P:665, D:1578 | motor/login |
| Aparência | Tema `data-tema`, Cores `data-paleta`, Espaço `data-dens`, Colunas `data-colunas`, Idioma `data-lang` (recarrega a página, P:874) | P:666, P:870-874 | local |
| Avisos (`prefRows`) | canais `data-canal`, Telegram (folha falsa P:759), Resumo `type=time data-cfg=resumo`, Fuso `select data-cfg=fuso`, Limite ± `data-lim` | P:518-522, P:903-904, P:945, P:948 | **só local; o motor não lê** |
| Carteira | Moeda base `data-moeda`, Margem `range data-cfg=margem` (1-15), "O que entra no imposto" `data-imp` | P:668-670, P:905-906, P:937, P:956 | local; os chips de imposto **não afetam** o IR real |
| Plano | Assinar `data-plano` | P:671, P:852 | toast "Proposta" |
| Fontes de dados | só texto no real ("próxima versão"); "ao vivo" `data-aovivo` | P:673, P:848 | **sem lugar para chave** |
| Freios | 10 toggles `data-bias`, nota `textarea data-nota` | P:675, P:930, P:941 | local |
| Sistema e limites grátis | `select data-freq=cart/list`; números de exemplo (47 consultas, 23 de 60 pessoas) | P:676-681, P:942 | fictício no real |
| Apagar a conta (real) | input "escreva APAGAR" + botão | D:1401-1456 | motor |

- **Apagar a conta:**
  - O input tem `autocomplete=off` e `autocapitalize=characters` (D:1419). O botão só liga quando o texto é exatamente `APAGAR` (D:1425). É um bom freio.
  - No fim, um `window.alert` (D:1444).
  - O prototype `apagar` (P:760) fica escondido no real (P:665).
- **O app poderia:**
  - Mandar canais, resumo, fuso e silêncio ao motor, ou esconder esses controles.
  - Ter Fontes de dados de verdade: colar a chave, testar com `/api/cotacao` e salvar com `POST /api/fontes`, mostrando só os 4 últimos caracteres.
  - Detectar o fuso pelo aparelho (`Intl.DateTimeFormat().resolvedOptions().timeZone`) e não perguntar.
  - Trocar o `alert` final por uma tela própria.
- **Freq. B · Esforço M.**

---

## 9. Avisos do celular e chave do CoinGecko (faixa do topo, D:19-29)

- **"Receber alertas no celular"** (D:1513-1532): um toque, e o navegador pede a permissão. Está bom. Só é oferecido uma vez por carregamento (D:1505).
- **"Alertas de cripto com o app fechado"** (D:203-222): **`window.prompt`** com instruções longas e o endereço `coingecko.com/en/api/pricing` em texto (D:208-210). A validação é uma regex (D:212).
- **O app poderia:** usar uma folha com o passo a passo, um botão "Abrir CoinGecko", colar e testar antes de guardar; perguntar pela permissão de notificação logo depois de criar o 1º alerta, que é o momento em que faz sentido.
- **Freq. B · Esforço M.**

---

## 10. Primeiro uso (onboarding, `vVazio` P:506-523; real em D:1616-1632)

Passos: Fontes → Ativos → Posições → Alertas → Avisos (P:507).

| Passo | Campos | Onde | Real |
|---|---|---|---|
| 0 Fontes | "Conectar" brapi/Alpaca → folha `fonte` (`#fk1` text `autocomplete=off`, `#fk2` password) | P:510, P:747, P:767 | **falso** (P:859, P:916) |
| 1 Ativos | `#obq`, chips de mercado, tiles | P:511 | só os ~21 exemplos |
| 2 Posições | `data-have` (toggle), `data-hq` quantidade e `data-hp` preço médio, ambos `inputmode=decimal` | P:512, P:933-934, P:943 | o preço médio vem **pré-preenchido com o preço de exemplo** (P:943) |
| 3 Alertas | `data-obal` (sugestões de `obSug`, P:517) | P:513, P:944 | **não vão ao motor** (D:1616-1632 só lança posições) |
| 4 Avisos | `prefRows(1)` mais moeda | P:514, P:518-523 | local |
| Concluir | `data-obdone` | P:516, P:902, P:841; D:1616 | lança cada posição com `data: hoje()` (D:1627) |

- **À toa / risco:**
  - A pessoa pode concluir com o preço médio inventado. Se o preço está vazio, a ponte busca a cotação e usa-a como preço médio (D:1622-1625), o que é **errado**: preço de hoje ≠ preço médio.
  - Todas as posições entram com a data de hoje. Isso distorce o IR, o histórico e o Espelho.
  - Os alertas escolhidos somem.
  - O passo 0 promete conectar e não conecta.
  - Não oferece "Importar da B3" como caminho principal. Só há um link "Prefiro escrever" (P:512).
- **O app poderia:**
  - Começar por "Importe o extrato da B3 (2 min) ou escreva suas posições".
  - Usar o autocompletar universal.
  - Deixar o preço médio vazio, com a pergunta "não sabe? use o da corretora / importe".
  - Perguntar "desde quando" (mês/ano) para não lançar tudo com a data de hoje.
  - Criar os alertas escolhidos no motor.
- **Freq. B (uma vez) · Esforço A.** É a primeira impressão.

---

## 11. Login (`vLogin` P:606; D:1545-1577)

- "Entrar com Google" `data-login`: popup do Firebase (D:1574). "Usar sem conta" `data-nologin` (P:866, D:1646-1649).
- Sem campos. Popup fechado não gera aviso (D:1575). Está bom.
- **O app poderia:** usar `signInWithRedirect` no PWA instalado do iPhone, onde popup costuma falhar (**não verifiquei** no aparelho); lembrar "Continuar como Paulo".
- **Freq. B · Esforço B.**

---

## 12. Círculos (social.js; o protótipo social P:608-658 é portão "Exemplo" no real, P:834)

O social.js já usa uma confirmação dentro do app, `confirmar()` (S:41-52), em vez de `window.confirm`. O foco vai para Cancelar, e Esc, X ou tocar fora contam como Cancelar. **É o padrão a copiar para dados.js.**

| Folha / tela | Campos | Onde | Tipo / atributos | Padrão |
|---|---|---|---|---|
| Criar perfil | `#kw-nome` | S:239 | text, `maxlength=40`, `autocomplete=name` | nome do Google |
| | `#kw-18` | S:240 | checkbox | off (botão desligado até marcar, S:496-499) |
| Novo círculo | chips de sugestão `data-kws=sugestao` | S:436, S:552 | botões (Família, Amigos da faculdade, …) | — |
| | `#kw-ncirc` | S:437 | text, `maxlength=40`, `autocomplete=off`; **Enter cria** (S:524-530) | vazio |
| Usar convite | `#kw-conv` | S:441 | text, `autocapitalize=characters`, `spellcheck=false`; formata KW-XXXX-XXXX enquanto digita e aceita link ou texto colado (S:25-36, S:502-517); **Enter entra** | vazio (ou vem do `?convite=`, S:59-65) |
| Convidar | `#kw-cc` | S:416 | select (Só amizade / círculos) | círculo atual |
| | código | S:422-431 | gerado sozinho; "Mandar convite" usa `navigator.share`, "Copiar link" usa a área de transferência (S:568-573) | — |
| Mudar nome | `#kw-novonome` | S:447 | text, `autocomplete=name`, **Enter salva** | nome atual |
| Pôr na lista do círculo | `#kw-oat` **(ticker)** | S:450 | text, `autocapitalize=characters`, `maxlength=16`, `autocomplete=off` | vazio |
| | `#kw-omot` | S:451 | text, `maxlength=200` | vazio |
| Escrever: círculo | `#kw-c` | S:481 | select | círculo atual |
| Tese | `#kw-a` **(ticker)**, `#kw-t` textarea, `#kw-m` | S:463-465 | `autocapitalize=characters`, `maxlength` | vazio |
| Palpite | `#kw-a` **(ticker)**, `#kw-l` acima/abaixo, `#kw-v` preço `inputmode=decimal`, `#kw-d` date, `#kw-p` range | S:467-469 | — | preço **vazio** (placeholder 40,00); data = hoje+90 dias (a variável se chama `amanha`, S:460); chance 60% |
| Pergunta | `#kw-t`, `#kw-d`, `#kw-p` | S:471-473 | — | +90 dias, 50% |
| Pacto | `#kw-a` **(ticker)**, `#kw-d` (+180 dias), `#kw-m` | S:475-476 | — | — |
| Votar | range `data-kwr` | S:211, S:601-604 | 5-95 | 50% |
| Rever tese | textarea `data-kwt` | S:328, S:606 | — | vazio |
| O outro lado | `#kw-op` | S:608, S:610 | textarea, `maxlength=300` | vazio |
| Denunciar | lista de 7 motivos | S:614-618 | botões | — |
| Partilha | chips `data-kws=partilha` | S:338, S:344, S:550 | toggle | do servidor |
| Aviso das 18h | checkbox `data-kws=aviso` | S:346, S:548 | toggle, volta atrás se falhar | ligado |

- **À toa:**
  - Os 4 campos de ticker são texto livre, sem autocompletar nem conferência. O servidor só confere o formato (`src/worker/social.js:94-98`).
  - O preço do palpite vem vazio, embora a cotação seja conhecida (é usada como dica em S:333).
  - A moeda do palpite é adivinhada pelo formato do código (S:592).
  - A pessoa precisa escolher o tipo (Tese/Palpite/Pergunta/Pacto) antes de escrever (S:480, S:585).
- **O app poderia:**
  - Usar o autocompletar universal nos `#kw-a`/`#kw-oat`.
  - Começar o palpite com a cotação ±5%.
  - Na tese, oferecer os ativos da carteira primeiro.
  - Detectar o tipo pelo texto ("PETR4 acima de 40 até março 70%" vira palpite).
  - No pacto, sugerir os ativos que a pessoa vendeu no pânico antes (pelo Espelho).
- **Freq. M (para quem usa) · Esforço B-M.**

---

## Anexo A: todos os `window.prompt`, `window.confirm` e `alert`

**Verifiquei (rodei)** `grep -nE 'prompt\(|confirm\(|alert\('` em `app/*.js` e no protótipo. O protótipo (`prototipo/completo.html` e o `app/index.html` gerado) **não tem nenhum**. O `app/social.js` não tem nenhum (usa `confirmar()`, S:41-52). Todos estão em `app/dados.js`:

| # | Tipo | Linha | Para quê |
|---|---|---|---|
| 1 | prompt | D:208 | chave do CoinGecko |
| 2 | prompt | D:266 | Corrigir lançamento: quantidade |
| 3 | prompt | D:268 | Corrigir lançamento: preço |
| 4 | confirm | D:278 | Apagar lançamento |
| 5 | prompt | D:340 | Nova carteira: nome |
| 6 | prompt | D:342 | Nova carteira: corretora |
| 7 | prompt | D:353 | Renomear carteira |
| 8 | confirm | D:362 | Apagar carteira vazia |
| 9 | confirm | D:671 | Marcar DARFs vencidos como pagos |
| 10 | confirm | D:741 | Importar proventos (Movimentação B3) |
| 11 | confirm | D:792 | Apagar provento |
| 12 | prompt | D:806 | Lançar provento: código |
| 13 | prompt | D:808 | Lançar provento: tipo |
| 14 | prompt | D:811 | Lançar provento: data dd/mm/aaaa |
| 15 | prompt | D:814 | Lançar provento: valor |
| 16 | confirm | D:856 | Importar negociação B3 |
| 17 | confirm | D:858 | Separar uma carteira por corretora |
| 18 | confirm | D:931 | Apagar meta |
| 19 | prompt | D:952 | Nova meta: nome |
| 20 | prompt | D:954 | Nova meta: alvo |
| 21 | prompt | D:956 | Nova meta: prazo mm/aaaa |
| 22 | prompt | D:958 | Nova meta: aporte mensal |
| 23 | prompt | D:959 | Nova meta: quanto já tem |
| 24 | confirm | D:1040 | Lançar proventos que faltam (agenda) |
| 25 | confirm | D:1188 | Apagar título de renda fixa |
| 26 | alert | D:1444 | Conta apagada |

Total: **15 prompts, 10 confirms, 1 alert.**

---

## Anexo B: todos os campos de ticker/ativo (candidatos ao autocompletar universal)

| # | Campo | Onde | Como é lido | Real? |
|---|---|---|---|---|
| 1 | `#cq` Ctrl+K | P:764 | `input` → `cmdRes` (P:795, filtra `A`) e `cmdNL` (P:718) | sim, só com `A` |
| 2 | `#aq` Adicionar ativo | P:738 | `input` → `addRes` (P:774, filtra `A` mais o código digitado) | sim, só com `A` |
| 3 | `#obq` primeiro uso | P:511 | `input` → `obTiles` (P:508, filtra `A`) | sim, só com `A` |
| 4 | busca da Carteira | D:391 | `input` com 350 ms → `/api/busca` (D:406) | sim, motor |
| 5 | `#nl` NL do lançamento | P:728 | `input` → `parseNL` (P:920) → `#ftk` | sim |
| 6 | `#ftk` Ativo do lançamento | P:734 | `prevLanc` (P:777); salvar: `.trim().toUpperCase()` (D:1583) | sim |
| 7 | `#alt` Ativo do alerta | P:741 | `alPrev` (P:769); salvar: `.trim().toUpperCase()` (D:1597) | sim |
| 8 | prompt "Código do ativo" | D:806 | `.trim().toUpperCase()` | sim |
| 9 | `#kw-oat` lista do círculo | S:450 | `val().toUpperCase()` (S:625) | sim |
| 10 | `#kw-a` tese | S:463 | `val()` (S:588); o servidor põe em maiúscula | sim |
| 11 | `#kw-a` palpite | S:467 | `val().toUpperCase()` (S:590) | sim |
| 12 | `#kw-a` pacto | S:475 | `val()` (S:597) | sim |
| 13 | `#pvt` Lançar provento (folha) | P:762 | `pvPrev` (P:706) | só no protótipo (aba Proventos é portão) |
| 14 | `#pt` palpite do protótipo | P:754 | **`<select>` fixo** de 7 ativos | só no protótipo |
| 15 | hash `#ativo-xxx` | P:840 | regex `ativo-[a-z0-9]+` | sim (URL) |

Hoje são **4 implementações de busca** (1-4) e **8 campos de texto livre sem sugestão** (5-12).

---

## Anexo C: atalhos de teclado que existem

| Atalho | Onde | Faz |
|---|---|---|
| Ctrl/Cmd+K | P:962 | abre a folha `cmd` |
| Esc | P:962 | fecha a folha |
| Esc | S:56 | cancela o `confirmar()` social |
| Enter em `#nt` | P:962 | anota (clica `[data-nadd]`) |
| Enter/Espaço em `[role=button][data-open]` | P:962 | abre o patrimônio (P:495) ou o preço (P:538) |
| Enter em `#kw-ncirc` / `#kw-conv` / `#kw-novonome` | S:524-530 | cria o círculo / entra / salva o nome |
| Enter no formulário de renda fixa | D:1252, D:1259 | envia (é `<form>`) |

**Faltam:** Enter em `#cq`, `#aq`, busca da Carteira, `#nl`/folha Lançar, Novo alerta, `#kw-oat` e Escrever; ↑↓ nos resultados; "/" para buscar; atalho para lançar (ex.: N); Tab/Enter avançando de campo nas folhas. Também falta `enterkeyhint` ("search", "next", "done") nos campos do celular.

---

## Resumo: 15 melhorias de maior impacto (frequência × esforço poupado)

1. **Autocompletar universal de ativo** (Anexo B, os 12 campos): um componente só, com catálogo local de tickers B3/FII/BDR/ETF/EUA/cripto que funcione **sem chave**, mais o `/api/busca` quando houver chave. Mostra nome, cotação e "na sua carteira". Recentes e carteira vêm primeiro. Substitui as 4 buscas (P:795, P:774, P:508, D:384). *Freq. A, esforço poupado A.*
2. **Lançamento com preço e ativo de verdade:** cotação real em `#fp` ao escolher ou trocar o ativo e ao interpretar o NL sem preço. Acabar com o padrão `PETR4` × 10 × R$ 37,42 (P:727, P:734, P:824). Quantidade vazia ou a última usada. "Conta" com as carteiras reais, lembrando a última (P:734, D:305). *A/A.*
3. **Salvar o lançamento direito:** folha aberta até o OK do motor, sem o toast "No protótipo nada é gravado" (P:916 depois do `await` de D:1589), e toast *"Lançado: … · Desfazer"*. Para isso, expor `undo` na porta (M:50, P:803). *A/M.*
4. **`parseNL` ampliado e com Enter:** datas dd/mm, "anteontem" e dias da semana; "metade/tudo" pela `POS`; "ações de"; ordem livre; valor total; "mil"; várias operações por linha; **nota de corretagem colada**; "recebi … de dividendo" vira provento. Mostrar o que não entendeu (P:794, P:920). *A/A.*
5. **Ctrl+K como centro:** Enter executa o 1º resultado, ↑↓ navegam, busca real, ações rápidas por ativo (abrir/lançar/alertar/favoritar). Disponível também no celular, além da lupa (P:764, P:795, P:962). *A/M.*
6. **Trocar os 15 prompts e 10 confirms** (Anexo A) por folhas do app, no padrão `confirmar()` de S:41-52, e usar Desfazer no lugar de confirm onde o motor permite recriar (lançamento, provento, meta, renda fixa). *M/A.*
7. **Lançar provento em uma folha** em vez de 4 prompts (D:806-814): ativo entre os da carteira, tipo inferido (FII → rendimento), data hoje, valor sugerido pela agenda e pela quantidade na data-com. *M/A.*
8. **Novo alerta inteligente e honesto:** autocompletar, padrão refeito ao trocar o ativo (hoje só ao trocar o tipo, P:908), corrigir `USD` → `USDBRL` (D:1597-1603), esconder ou ligar urgência/repetição/canal/motivo e os 4 tipos não suportados (P:742-745, D:1599). Enter cria. *M/M.*
9. **Tela de chaves de fontes no modo real:** colar, testar e salvar com `POST /api/fontes` (`coordenador.js:183`). Hoje é um beco sem saída: Agenda → Ajustes (D:1026 vs P:673), onboarding falso (P:859) e CoinGecko por prompt (D:208). Destrava a busca B3 e a agenda. *M/A.*
10. **Primeiro uso real:** começar por "Importar extrato da B3", busca universal, preço médio sem valor fictício (P:943), perguntar "desde quando" (não lançar tudo com a data de hoje, D:1627), criar no motor os alertas escolhidos (P:513 vs D:1616-1632) e não usar a cotação como preço médio (D:1622-1625). *B/A (primeira impressão).*
11. **Ligar ou esconder o que parece salvar e não salva:** Nova lista (P:739), Desdobramento (P:761), Zona de compra (P:547), Por que acompanho (P:550), Telegram (P:759), Silêncio (P:603), chips de imposto (P:670), canais/resumo/fuso (P:518-522). A zona de compra pode virar dois alertas no motor. *M/M.*
12. **Editar o lançamento ali mesmo** (data, tipo, quantidade, preço, carteira) no quadro do ativo, em vez de 2 prompts que só mexem em quantidade e preço (D:265-274). *M/M.*
13. **Importação B3 numa folha de prévia**, com a decisão por corretora explícita e Desfazer. Hoje são 2-3 confirms (D:856-858, D:741). Aceitar o arquivo por `share_target` do PWA. *B-M/M.*
14. **Nova meta numa folha** em vez de 5 prompts (D:952-959): prazo por seletor de mês, aporte sugerido pela média real, "resolver o aporte" com o `aporteNecessario` que o motor já calcula (D:923). *B/A.*
15. **Teclado e números no celular:** `autocapitalize=characters` + `autocorrect=off` + `enterkeyhint` em `#ftk`/`#alt`/`#cq`/`#aq`; `#aporte` com `decimal` (P:573); `num()` sem ambiguidade (aceitar "R$", decidir "1.234" pelo contexto: quantidade de cripto ≠ milhar), verificado em M:39. Na prévia da venda, as vendas do mês do motor no lugar do 14.300 fixo (P:790, P:717). *A/B por uso, somando muito.*
