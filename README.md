# Koiward

Nome escolhido em 12/12/2026 no lugar de Tickwell. Endereços: o app em https://koiward.vercel.app (e koiward.com e koiward.app quando o DNS apontar para a Vercel) e o motor em https://api.koiward.com, na conta pessoal do Cloudflare. A chave `tickwell-completo`, onde o protótipo guarda as preferências no aparelho, ficou com o nome antigo para não apagar o que já está salvo.

## Motor de dados (em construção)

O desenho completo está em [docs/arquitetura.md](docs/arquitetura.md). O código fica em `src/motor`, `src/conversa` e `src/mcp`, e os testes rodam com:

```
npm test
```

Só precisa do Node 22 ou mais novo; nenhum pacote extra.

O Worker do app é o `wrangler.koiward.toml` (separado do `wrangler.toml`, que é o vigia pessoal). Para testar no computador, sem publicar:

```
npx wrangler dev -c wrangler.koiward.toml
```

---

### App (PWA) em app/

A tela do app é o protótipo da thread de design (prototipo/completo.html), sem mudar o desenho,
mais uma ponte com o motor (app/dados.js). Para gerar de novo depois que o protótipo mudar:

    node scripts/montar-app.js

- app/config.js: endereço do motor e a configuração web do Firebase (vazia até o projeto existir).
- app/dados.js: login com Google, carrega posições, cotações e alertas do motor e manda lançamentos e alertas.
- app/sw.js e app/manifest.webmanifest: app instalável, abre sem rede.
- No Worker, ORIGENS_APP diz qual endereço do app pode ler a /api pelo navegador.

# Vigia de ações (versão pessoal, protótipo)

Um Worker com um único Durable Object na Cloudflare (plano grátis). Ele:

- mantém conexões em tempo real com a Alpaca (ações dos EUA, feed IEX, até 30 ações) e a Coinbase (cripto, sem chave);
- confere os gatilhos de preço e avisa no Telegram;
- mede quanto tempo cada conexão ficou online, offline, com mercado fechado ou sem registro, e a porcentagem de cada estado em 24 h, 7 dias e 30 dias;
- serve um painel para computador e celular, protegido por senha;
- conversa com a planilha "Ações: fontes e acompanhamento" pela ponte em `apps-script/Ponte.gs`.

O banco do vigia já tem tabelas de ativos, listas (Favoritas e Acompanhando criadas), ativos por lista e lançamentos da carteira, para o que for decidido no brainstorm. O painel ainda só mostra conexões, tempos, cotações, alertas e gatilhos.

## O que foi testado e o que não foi

Testado em 11/12/2026, com `wrangler dev` 4.173.1 e um simulador local que imita Alpaca, Coinbase e Telegram:

- login do painel (senha errada recusada, cookie de 30 dias) e as rotas protegidas;
- gatilhos salvos pelo painel e pela ponte, com validação (mercado só EUA ou Cripto, vírgula decimal aceita);
- alerta ao cruzar o limite, um só por cruzamento, enviado ao Telegram pelo alarme do minuto seguinte;
- queda das duas conexões, aviso de queda, religação automática e aviso de volta;
- vigia parado por 4 minutos: o tempo aparece como "sem registro" e chega o aviso;
- falha do Telegram sem derrubar o vigia;
- cron chamando o vigia;
- pacote do deploy montado (`wrangler deploy --dry-run`).

Não testado: as conexões reais com a Alpaca, a Coinbase e o Telegram, porque esta máquina de teste não alcança esses endereços. O primeiro deploy é o teste real: veja o log (`npm run logs`).

## Arquivos

| Arquivo | O que é |
| --- | --- |
| `wrangler.toml` | Configuração: o Durable Object em SQLite, o cron a cada 5 minutos e os endereços das fontes |
| `src/index.js` | O vigia e as rotas do Worker |
| `src/painel.js` | As páginas de login e do painel |
| `apps-script/Ponte.gs` | Script para colar na planilha |
| `.dev.vars.example` | Modelo dos segredos, só para teste local |

## Montagem (quem monta no Dell)

Na pasta `C:\vigia-acoes`, que já tem o Wrangler 4.173.1:

1. Copiar estes arquivos para a pasta, sem apagar `node_modules`.
2. `npm install`
3. `npx wrangler login` — abre o navegador; o Paulo aprova.
4. Guardar os segredos, um comando por vez. Cada comando pede o valor, e quem digita é o Paulo:
   - `npx wrangler secret put ALPACA_KEY_ID`
   - `npx wrangler secret put ALPACA_SECRET_KEY`
   - `npx wrangler secret put TELEGRAM_TOKEN`
   - `npx wrangler secret put TELEGRAM_CHAT_ID`
   - `npx wrangler secret put PAINEL_SENHA`
   - `npx wrangler secret put PONTE_CHAVE`
5. `npx wrangler deploy` — no fim ele mostra o endereço, no formato `https://vigia-acoes.<subdominio>.workers.dev`.
6. `npm run logs` e abrir `https://vigia-acoes.<subdominio>.workers.dev/painel` em outra janela. No log, não pode aparecer "falha ao conectar".
7. No painel, entrar com a senha e cadastrar os gatilhos.

Para desligar: `npx wrangler delete` (o `--dry-run` mostra antes o que seria apagado).

## Limites que importam

- Só pode existir **um** vigia. A conexão de saída não hiberna, então o objeto conta tempo o dia inteiro: cerca de 11.059 de 13.000 GB-s grátis por dia. Um segundo objeto estouraria a cota.
- A Alpaca grátis aceita uma conexão por chave. Não use a mesma chave em outro programa, ou o vigia recebe o erro 406.
- O mercado fechado é calculado pelo relógio (9h30 às 16h de Nova York, dias úteis). Feriados ainda não estão incluídos.
- Ações da B3 ficam fora do tempo real.
