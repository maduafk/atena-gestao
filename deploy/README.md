# Cash.exe no servidor próprio

App, banco e túnel da Cloudflare em Docker. Nenhuma porta do roteador é aberta: o túnel faz uma
conexão de saída até a Cloudflare, e o acesso de fora só chega ao app por ela.

## O que roda

| Serviço  | O que é | Exposto? |
|----------|---------|----------|
| `db`     | Postgres 17 com todos os dados | Não, só dentro do Docker |
| `app`    | Cash.exe (Next.js) | Só em `127.0.0.1:3000`, para teste no próprio servidor |
| `bot`    | Agiogato, o bot do Telegram (mesma imagem do app) | Não: só busca mensagens no Telegram |
| `tunnel` | cloudflared | Conexão de saída para a Cloudflare |

## Primeira instalação

1. Instale o Docker: `curl -fsSL https://get.docker.com | sh`
2. Clone o projeto e entre em `deploy/`.
3. `cp .env.example .env` e preencha. `AUTH_SECRET` pode ser novo (`openssl rand -base64 48`): só faz todo mundo entrar de novo.
4. Cole a URL do Neon em `~/.neon-url` e rode `chmod 600 ~/.neon-url`.
5. `docker compose up -d --build db app` sobe o banco e o app.
6. `./migrar-do-neon.sh` copia tudo do Neon. Só lê de lá e confere a contagem de cada tabela.
   Não use o app na Vercel durante a cópia.
7. Teste no servidor: `curl -I http://127.0.0.1:3000/login`.
8. Com o túnel criado na Cloudflare, coloque o token no `.env` e rode
   `docker compose --profile tunnel up -d`.
9. Apague `~/.neon-url`.

## Dia a dia

- **Atualizar para a versão nova:** `./atualizar.sh`. Faz backup antes.
- **Backup diário às 3h:** `crontab -e` e adicione
  `0 3 * * * /caminho/para/deploy/backup.sh >> /caminho/para/deploy/backups/backup.log 2>&1`
- **Restaurar um backup:**
  `docker compose exec -T db pg_restore -U cash -d cash --clean --if-exists < backups/ARQUIVO.dump`
- **Vigia (a cada 2 min):** religa o app ou o túnel se cair e avisa no Telegram quem é admin.
  `crontab -e` e adicione `*/2 * * * * /caminho/para/deploy/vigia.sh >> /caminho/para/deploy/backups/vigia.log 2>&1`
- **Ver os logs:** `docker compose logs -f app` (ou `bot`)
- **Bot do Telegram:** a chave do @BotFather vai em `TELEGRAM_BOT_TOKEN` no `.env`. Trocou a chave? `docker compose up -d bot`.

## Segurança

- Cloudflare Access na frente do domínio: um código no seu e-mail antes de abrir o app.
- SSH só com chave (`PasswordAuthentication no`) e firewall `ufw` sem portas abertas para fora.
- Atualizações automáticas do sistema: `unattended-upgrades`.
- Copie `deploy/backups` para fora do servidor de vez em quando.
