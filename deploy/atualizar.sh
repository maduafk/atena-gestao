#!/usr/bin/env bash
# Atualiza o Cash.exe no servidor com a versão mais nova do GitHub.
# Faz um backup antes; as migrações só adicionam coisas, nunca apagam dados.
set -euo pipefail
cd "$(dirname "$0")"
./backup.sh
git -C .. pull --ff-only
docker compose up -d --build app
docker image prune -f >/dev/null
echo "Atualizado."
