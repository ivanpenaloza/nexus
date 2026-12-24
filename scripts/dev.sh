#!/usr/bin/env bash
# Starts Nexus on this computer. Stop it with Ctrl+C; add --reset to start from empty databases.
set -euo pipefail
cd "$(dirname "$0")/.."

# Passwords between the containers: made once, kept in .env, never in git.
secret() {
  grep -qs "^$1=" .env || echo "$1=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')" >> .env
}
touch .env && chmod 600 .env
secret NEXUS_MLFLOW_DB_PASSWORD
secret NEXUS_MLFLOW_ADMIN_PASSWORD
secret NEXUS_MLFLOW_SECRET_KEY

if [ "${1:-}" = "--reset" ]; then
  docker compose down --volumes
fi

echo "Portal   http://localhost:5180"
echo "API      http://localhost:8180/api/docs"
echo "MLflow   http://localhost:8281 (user nexus-service, password in .env)"
exec docker compose up --build
