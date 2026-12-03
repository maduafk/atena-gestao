#!/usr/bin/env bash
# Copia TODOS os dados do Neon (produção atual) para o banco do servidor.
# Só LÊ o Neon: nada lá é alterado ou apagado.
#
# Antes: coloque a URL do Neon (a mesma DATABASE_URL da Vercel) em ~/.neon-url
#   nano ~/.neon-url   (cole, salve)   e   chmod 600 ~/.neon-url
# Uso: cd deploy && ./migrar-do-neon.sh
set -euo pipefail
cd "$(dirname "$0")"

NEON_FILE="${HOME}/.neon-url"
[ -s "$NEON_FILE" ] || { echo "Falta a URL do Neon em $NEON_FILE"; exit 1; }
# Aceita a URL pura ou o comando "psql '...'" que o Neon mostra; usa a conexão direta (sem -pooler).
NEON_URL="$(sed -E "s/^psql +['\"]?//; s/['\"]? *$//" "$NEON_FILE" | tr -d '\r\n' | sed -E 's/-pooler\././')"

mkdir -p backups
STAMP="$(date +%Y-%m-%d_%H-%M-%S)"
DUMP="backups/neon_${STAMP}.dump"

echo "1/4 Parando o app (o banco continua no ar)..."
docker compose stop app >/dev/null 2>&1 || true
docker compose up -d db
until docker compose exec -T db pg_isready -U cash -d cash >/dev/null 2>&1; do sleep 1; done

echo "2/4 Copiando do Neon para $DUMP ..."
docker compose exec -T db pg_dump "$NEON_URL" --schema=public --no-owner --no-privileges -Fc > "$DUMP"
echo "    $(du -h "$DUMP" | cut -f1) baixados"

echo "3/4 Restaurando no banco do servidor..."
docker compose exec -T db pg_restore -U cash -d cash --no-owner --no-privileges --clean --if-exists --exit-on-error < "$DUMP"

echo "4/4 Conferindo linha por linha (Neon x servidor)..."
COUNT_SQL="select string_agg(format('%s=%s', table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text), ' ' order by table_name) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'"
NEON_COUNTS="$(docker compose exec -T db psql "$NEON_URL" -At -c "$COUNT_SQL")"
LOCAL_COUNTS="$(docker compose exec -T db psql -U cash -d cash -At -c "$COUNT_SQL")"
echo "$LOCAL_COUNTS" | tr ' ' '\n' | sed 's/^/    /'
if [ "$NEON_COUNTS" != "$LOCAL_COUNTS" ]; then
  echo "ATENÇÃO: as contagens não batem. Neon: $NEON_COUNTS"
  exit 1
fi
echo "Tudo igual ao Neon. Subindo o app..."
docker compose up -d app
echo "Pronto. Cópia do Neon guardada em deploy/$DUMP"
