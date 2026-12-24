#!/usr/bin/env bash
# Creates the sample project in the Nexus of this computer, which must be running.
# Running it again changes nothing. See the options with scripts/seed.sh --help.
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/secrets.sh

docker compose --profile seed build --quiet seed
echo "Waiting for Nexus..."
for _ in $(seq 90); do
  curl -sf http://localhost:8180/api/health > /dev/null && READY=yes && break
  sleep 1
done
[ "${READY:-}" = yes ] || { echo "Nexus is not running. Start it with scripts/dev.sh"; exit 1; }

docker compose --profile seed run --rm --no-deps seed --profile local "$@"
echo "Portal http://localhost:5180"
echo "Sample people: lucia.demo, diego.demo, marta.demo, raul.demo (password: NEXUS_SEED_PASSWORD in .env)"
