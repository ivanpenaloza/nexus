#!/usr/bin/env bash
# Starts Nexus on this computer. Stop it with Ctrl+C.
#   --reset   start from empty databases
#   --seed    also create the sample project (the same as scripts/seed.sh)
set -euo pipefail
cd "$(dirname "$0")/.."

. scripts/secrets.sh

SEED=no
for choice in "$@"; do
  case "$choice" in
    --reset) docker compose down --volumes ;;
    --seed) SEED=yes ;;
    *) echo "Unknown option: $choice" && exit 1 ;;
  esac
done

echo "Portal   http://localhost:5180"
echo "API      http://localhost:8180/api/docs"
echo "MLflow   http://localhost:8281 (user nexus-service, password in .env)"
if [ "$SEED" = yes ]; then
  docker compose up --build --detach
  scripts/seed.sh
fi
exec docker compose up --build
