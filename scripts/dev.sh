#!/usr/bin/env bash
# Starts Nexus on this computer. Stop it with Ctrl+C; add --reset to start from an empty database.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "${1:-}" = "--reset" ]; then
  docker compose down --volumes
fi

echo "Portal   http://localhost:5180"
echo "API      http://localhost:8180/api/docs"
exec docker compose up --build
