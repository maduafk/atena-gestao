#!/usr/bin/env bash
# Atualiza o Cash.exe no servidor com a versão mais nova do GitHub.
# Faz um backup antes; as migrações só adicionam coisas, nunca apagam dados.
# Tudo dentro de main(): o bash lê o script inteiro antes, então o "git pull" pode trocar este arquivo sem problema.
set -euo pipefail

main() {
  cd "$(dirname "$0")"
  ./backup.sh
  git -C .. pull --ff-only
  docker compose build app
  docker compose up -d app bot
  docker image prune -f >/dev/null
  echo "Atualizado."
}

main "$@"; exit
