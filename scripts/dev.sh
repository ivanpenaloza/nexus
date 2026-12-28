#!/usr/bin/env bash
# Starts Nexus on this computer. Stop it with Ctrl+C.
#   --reset   start from empty databases
#   --seed    also create the sample project (the same as scripts/seed.sh)
set -euo pipefail
cd "$(dirname "$0")/.."

. scripts/secrets.sh
. scripts/assistant-keys.sh

# Only one at a time: the first one that ended would take the keys of the assistant from the other.
RUNNING=$KEYS/running
other=$(cat "$RUNNING" 2>/dev/null || true)
if [ -n "$other" ] && ps -p "$other" -o args= 2>/dev/null | grep -q "dev\.sh"; then
  echo "Nexus is already running: http://localhost:5180"
  echo "To start it again, press Ctrl+C where it runs, or: kill $other"
  exit 1
fi
echo $$ >"$RUNNING"

SEED=no
for choice in "$@"; do
  case "$choice" in
    --reset) docker compose --profile editor down --volumes ;;
    --seed) SEED=yes ;;
    *) echo "Unknown option: $choice" && exit 1 ;;
  esac
done

if [ ! -f portal/public/maps/streets.pmtiles ]; then
  echo "Downloading the street map, once (about 165 MB)..."
  scripts/maps.sh || echo "The maps will have no streets until scripts/maps.sh works."
fi

# VS Code comes from GitHub and Open VSX, and Kiro from AWS. A company can close any of them. The
# rest of Nexus works without it, but it is the only editor.
echo "Preparing VS Code (the first time takes some minutes)..."
vscode() { docker compose --profile editor build --quiet editor; }
if vscode || { echo "Trying again without Kiro..." && NEXUS_EDITOR_KIRO=no vscode; }; then
  export COMPOSE_PROFILES=editor
else
  export NEXUS_EDITOR_DOOR=
  echo "VS Code could not be prepared. Until it is, the files of the models can be read and not changed."
  echo "Look at what failed above, and start this again. The rest of Nexus works."
fi

echo "Portal   http://localhost:5180"
echo "API      http://localhost:8180/api/docs"
echo "MLflow   http://localhost:8281 (user nexus-service, password in .env)"
echo "Airflow  http://localhost:8280 (user nexus, password in .env)"

finish() {
  trap - EXIT INT TERM
  if [ -n "${VIEW:-}" ]; then pkill -KILL -P "$VIEW" || true; kill -KILL "$VIEW" || true; fi 2>/dev/null
  forget_assistant_keys
  echo "Stopping Nexus..."
  docker compose stop
  rm -f "$RUNNING"
}
trap finish EXIT
trap 'exit 130' INT TERM
keep_assistant_keys

START=$(date -u +%Y-%m-%dT%H:%M:%SZ)
if ! docker compose up --build --detach; then
  docker compose logs --tail 40
  echo "Nexus could not start. The reason is above."
  exit 1
fi
[ "$SEED" = no ] || scripts/seed.sh

# What the containers say is only shown here. It is apart from what keeps Nexus and the keys of the
# assistant on, because Docker Compose can fail while it shows it, and that must not end them.
while [ -n "$(docker compose ps --quiet --status running)" ]; do
  # Beside this script, which waits: some versions of Docker Compose do not end with Ctrl+C here.
  docker compose logs --follow --since "$START" &
  VIEW=$!
  wait "$VIEW" || true
  VIEW=
  START=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  sleep 2
done
