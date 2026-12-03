#!/usr/bin/env bash
# Backup diário do banco do Cash.exe. Guarda os últimos 30 dias em deploy/backups.
# Agendado pelo cron (ver deploy/README.md). Copie essa pasta para fora do servidor de vez em quando
# (Google Drive, HD externo): se o disco do servidor morrer, é isso que salva seus dados.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups
FILE="backups/cash_$(date +%Y-%m-%d_%H-%M).dump"
docker compose exec -T db pg_dump -U cash -d cash -Fc > "$FILE.tmp"
mv "$FILE.tmp" "$FILE"
find backups -name 'cash_*.dump' -mtime +30 -delete
echo "Backup ok: $FILE ($(du -h "$FILE" | cut -f1))"
