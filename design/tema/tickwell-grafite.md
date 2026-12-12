# Tickwell Grafite

Um instrumento de medição no turno da noite: superfícies grafite e calmas, e o âmbar só como luz de aviso. É o tema do Tickwell para o app, os docs e as apresentações.

## Paleta de cores

- **Fundo**: `#111317` - fundo das telas
- **Superfície 1**: `#171a1f` - cartões e folhas
- **Superfície 2**: `#1f2329` - campos, botões secundários e marcas de ativo
- **Superfície 3**: `#2a2f36` - item selecionado e hover
- **Linha**: `rgba(236,238,240,.08)` - divisórias finas
- **Tinta**: `#eceef0` - texto principal e botão principal
- **Secundário**: `#a3a9b0` - texto de apoio
- **Apagado**: `#8a9198` - legendas e rótulos pequenos
- **Âmbar**: `#f5c542` - só para "fora do normal" e "fora do alvo"; nunca para alta ou queda comum

Gráficos:

- **Dentro do normal**: `#8b929a` - barras e linhas dentro da faixa
- **Fora do normal**: `#5f666e` - barras fora da faixa (só sobre o fundo ou a superfície 1)
- **Faixa do normal**: `#6a7179` - a faixa com o ponto de hoje
- **Alocação**: `#757c84` - preenchimento das barras de alocação

## Tipografia

- **Títulos**: Geist Medium (500), letras um pouco mais juntas nos tamanhos grandes (-0,015em)
- **Corpo**: Geist Regular (400)
- **Números**: Geist com algarismos de largura fixa (`tabular-nums`)
- **Rótulos pequenos e datas**: Geist Mono

## Regras do tema

- Alta e queda usam a mesma cor neutra. Só o que sai do normal ganha âmbar.
- Sem gradiente colorido, brilho, sombra colorida ou emoji.
- Movimento: curva `cubic-bezier(.23,1,.32,1)`; toque 160 ms com o botão afundando para 0,97; folhas sobem com `cubic-bezier(.32,.72,0,1)` em 420 ms e descem em 240 ms. Nenhum preço pisca e nenhum número conta.
- Escuro é o padrão. Claro e automático ainda não foram desenhados.

## Contraste medido (fórmula WCAG)

| Cor | sobre Fundo | sobre Superfície 1 | sobre Superfície 2 |
|---|---|---|---|
| Tinta | 15,99 | 15,00 | 13,57 |
| Secundário | 7,84 | 7,36 | 6,66 |
| Apagado | 5,83 | 5,47 | 4,95 |
| Âmbar | 11,46 | 10,75 | 9,73 |
| Dentro do normal | 5,91 | 5,54 | 5,02 |
| Faixa do normal | 3,76 | 3,53 | 3,19 |
| Alocação | 4,40 | 4,13 | 3,74 |
| Fora do normal | 3,20 | 3,00 | 2,71 (não usar aqui) |

## Melhor uso

Telas do Tickwell, docs do produto, apresentações e qualquer material que mostre dados de carteira com calma.
