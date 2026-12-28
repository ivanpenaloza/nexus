#!/usr/bin/env bash
# Every check that must pass before a pull request can merge or a pipeline can deploy.
# Runs the same way on a laptop and in CodeBuild. The parts do not depend on each other,
# so they run at the same time; each prints its output when it ends.
# Needs: python 3.11 or newer with uv, node 22 or newer with npm, and terraform.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
VENV=${NEXUS_VENV:-$ROOT/.venv}
LOGS=$(mktemp -d)
trap 'rm -rf "$LOGS"' EXIT

python_package() {
  cd "$ROOT/$1"
  "$VENV/bin/ruff" check .
  "$VENV/bin/ruff" format --check .
  "$VENV/bin/python" -m pytest -q -p no:cacheprovider
}
kpi() { python_package kpi; }
api() { python_package api; }
blocks() { python_package blocks; }
seed() { python_package seed; }
runner() {
  (python_package runner)
  if docker image inspect nexus-runner >/dev/null 2>&1; then
    "$ROOT/runner/tests/container.sh"
  else
    echo "Skipped: the image nexus-runner is not on this computer. scripts/dev.sh builds it."
  fi
}

editor() {
  (python_package editor)
  node --test "$ROOT"/editor/tests/*.test.js
  if docker image inspect nexus-editor >/dev/null 2>&1; then
    "$ROOT/editor/tests/container.sh"
  else
    echo "Skipped: the image nexus-editor is not on this computer. scripts/dev.sh builds it."
  fi
}

portal() {
  cd "$ROOT/portal"
  npm ci --no-audit --no-fund --silent
  npm run --silent lint
  npm run --silent typecheck
  npm run --silent format
  npm run --silent test
  npm run --silent build
}

terraform_stacks() {
  cd "$ROOT/infra/terraform"
  terraform fmt -check -recursive .
  local stack
  for stack in bootstrap stacks/server stacks/shared stacks/assistant stacks/mail envs/dev envs/prod; do
    cd "$ROOT/infra/terraform/$stack"
    terraform init -backend=false -input=false >/dev/null
    terraform validate
  done
}

# On the server nothing is built nor read from the repository, and only the API opens a door.
server_compose() {
  local all
  all=$(NEXUS_MLFLOW_DB_PASSWORD=x NEXUS_MLFLOW_ADMIN_PASSWORD=x NEXUS_MLFLOW_SECRET_KEY=x \
    NEXUS_AIRFLOW_DB_PASSWORD=x NEXUS_AIRFLOW_PASSWORD=x NEXUS_AIRFLOW_JWT_SECRET=x \
    NEXUS_ID_KEY=x NEXUS_EDITOR_PASSWORD=x NEXUS_DB_PASSWORD=x NEXUS_DB_HOST=database \
    NEXUS_IMAGES=images NEXUS_VERSION=1 NEXUS_DATA=/srv/nexus NEXUS_KEYS=/run/nexus/keys \
    NEXUS_CLUSTER=/run/nexus/cluster NEXUS_LONGEST_WORK_HOURS=168 \
    NEXUS_SERVER_ADDRESS=10.0.0.1 NEXUS_EDITOR_SCREEN=https://code.test NEXUS_EDITOR_HOST=code.test \
    NEXUS_PORTAL_URL=https://nexus.test \
    docker compose --env-file /dev/null -f "$ROOT/docker-compose.yml" \
    -f "$ROOT/deploy/server/compose.yml" --profile seed config --format json)
  "$VENV/bin/python" "$ROOT/scripts/tests/server_compose.py" "$ROOT" <<<"$all"
}

local_files() {
  "$VENV/bin/ruff" check --config "$ROOT/api/pyproject.toml" "$ROOT/scripts" "$ROOT/orchestration"
  "$VENV/bin/ruff" format --check --config "$ROOT/api/pyproject.toml" \
    "$ROOT/scripts" "$ROOT/orchestration"
  if command -v docker >/dev/null; then
    NEXUS_MLFLOW_DB_PASSWORD=x NEXUS_MLFLOW_ADMIN_PASSWORD=x NEXUS_MLFLOW_SECRET_KEY=x \
      NEXUS_AIRFLOW_DB_PASSWORD=x NEXUS_AIRFLOW_PASSWORD=x NEXUS_AIRFLOW_JWT_SECRET=x \
      NEXUS_ID_KEY=x NEXUS_EDITOR_PASSWORD=x \
      docker compose -f "$ROOT/docker-compose.yml" --profile '*' config --quiet
    server_compose
  fi
  node "$ROOT/docs/architecture/source/build.mjs" --check
  local script
  for script in dev maps seed secrets assistant-keys server check-computer; do bash -n "$ROOT/scripts/$script.sh"; done
  sh -n "$ROOT/scripts/db-setup.sh"
  sh -n "$ROOT/deploy/mlflow/start.sh"
  bash -n "$ROOT/orchestration/init.sh"
  bash -n "$ROOT/orchestration/api.sh"
  bash -n "$ROOT/runner/tests/container.sh"
  bash -n "$ROOT/editor/tests/container.sh"
  for script in nexus long cluster; do bash -n "$ROOT/deploy/server/$script.sh"; done
  "$ROOT/scripts/tests/dev.sh"
  "$ROOT/scripts/tests/server.sh"
  if docker image inspect "${NEXUS_GATE_IMAGE:-nexus-gate}" python:3.12-slim >/dev/null 2>&1; then
    "$ROOT/scripts/tests/gate.sh"
  else
    echo "Skipped: the image nexus-gate is not on this computer. deploy/server/gate/Dockerfile makes it."
  fi
}

orchestration() {
  if docker image inspect nexus-airflow >/dev/null 2>&1; then
    "$ROOT/orchestration/tests/run.sh"
  else
    echo "Skipped: the image nexus-airflow is not on this computer. scripts/dev.sh builds it."
  fi
}

printf '== Python environment\n'
[ -x "$VENV/bin/python" ] || uv venv --quiet --python 3.12 "$VENV"
# Compiled now, as in the images: a job of the runner never writes compiled files, so without this
# each one would compile PyTorch again.
uv pip install --quiet --compile-bytecode --python "$VENV/bin/python" \
  -e "$ROOT/kpi[dev]" -e "$ROOT/api[dev]" -e "$ROOT/blocks[dev]" -e "$ROOT/seed[dev]" \
  -e "$ROOT/runner[dev]" -e "$ROOT/editor[dev]"

PARTS=(kpi api blocks seed runner editor orchestration portal terraform_stacks local_files)
declare -A RUNNING
for part in "${PARTS[@]}"; do
  # A new shell, because `set -e` is ignored inside a function whose result is tested.
  (set -e; "$part") >"$LOGS/$part" 2>&1 &
  RUNNING[$part]=$!
done

FAILED=()
for part in "${PARTS[@]}"; do
  if wait "${RUNNING[$part]}"; then result=passed; else result=FAILED; FAILED+=("$part"); fi
  printf '\n== %s: %s\n' "$part" "$result"
  cat "$LOGS/$part"
done

if [ ${#FAILED[@]} -gt 0 ]; then
  printf '\nFailed: %s\n' "${FAILED[*]}"
  exit 1
fi
printf '\nAll checks passed.\n'
