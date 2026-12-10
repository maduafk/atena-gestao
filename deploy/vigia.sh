#!/usr/bin/env bash
# Vigia do Cash.exe: roda a cada 2 minutos pelo cron.
# - App parado no servidor: sobe de novo.
# - Site fora do ar por fora (túnel caiu, cabo/internet voltou e o túnel não reconectou): reinicia o túnel.
# - Avisa no Telegram (Agiogato) quem é admin quando o site cai e quando volta.
# Só escreve no log quando acontece alguma coisa.
set -uo pipefail
cd "$(dirname "$0")"

STATE="$HOME/.cash-vigia"          # "falhas seguidas" e "fora desde"
FAILS=0; DOWN_SINCE=""
[ -f "$STATE" ] && . "$STATE"

env_value() { grep -E "^$1=" .env 2>/dev/null | head -1 | cut -d= -f2- | tr -d '\r'; }
APP_URL="$(env_value APP_URL)"; APP_URL="${APP_URL%/}"
TOKEN="$(env_value TELEGRAM_BOT_TOKEN)"
now() { date '+%d/%m %H:%M'; }
log() { echo "$(date '+%F %T') $*"; }
save() { printf 'FAILS=%s\nDOWN_SINCE=%q\n' "$FAILS" "$DOWN_SINCE" > "$STATE"; }

notify() {
  [ -n "$TOKEN" ] || return 0
  local chats
  chats="$(docker compose exec -T db psql -U cash -d cash -tAc \
    "select t.chat_id from telegram_links t join users u on u.id = t.user_id where u.is_admin and t.chat_id is not null" 2>/dev/null)"
  for chat in $chats; do
    # A chave vai pela entrada do curl, não pela linha de comando (não aparece no "ps").
    printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$TOKEN" |
      curl -s -m 15 -o /dev/null -K - --data-urlencode "chat_id=$chat" --data-urlencode "text=$1" || true
  done
}

# 1) O app responde aqui dentro?
if ! curl -fs -m 10 -o /dev/null http://127.0.0.1:3000/login; then
  log "app sem resposta: subindo de novo"
  docker compose up -d db app bot >/dev/null 2>&1
  sleep 30
fi

# 2) O site responde por fora (pela Cloudflare)?
[ -n "$APP_URL" ] || exit 0
code="$(curl -s -m 20 -o /dev/null -w '%{http_code}' "$APP_URL/login" || true)"
if [[ "$code" =~ ^[23] ]]; then
  if [ -n "$DOWN_SINCE" ]; then
    log "site voltou (fora desde $DOWN_SINCE)"
    notify "✅ O Cash.exe voltou ao ar. Ficou fora de $DOWN_SINCE até $(now). O Agiogato religou sozinho. 🐱"
  fi
  FAILS=0; DOWN_SINCE=""; save; exit 0
fi

FAILS=$((FAILS + 1))
log "site fora (HTTP $code), falha $FAILS"
if [ "$FAILS" -eq 2 ]; then
  DOWN_SINCE="$(now)"
  notify "🚨 O Cash.exe está fora do ar desde $DOWN_SINCE (erro $code). Estou reiniciando o túnel; aviso quando voltar."
fi
# Depois de 2 falhas seguidas (~4 min), reinicia o túnel; se continuar fora, de novo a cada ~10 min.
if [ "$FAILS" -ge 2 ] && [ $(((FAILS - 2) % 5)) -eq 0 ]; then
  log "reiniciando o túnel"
  docker compose --profile tunnel up -d tunnel >/dev/null 2>&1
  docker compose restart tunnel >/dev/null 2>&1
fi
save
