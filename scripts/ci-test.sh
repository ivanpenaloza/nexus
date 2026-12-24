#!/usr/bin/env bash
# Every check that must pass before a pull request can merge or a pipeline can deploy.
# Runs the same way on a laptop and in CodeBuild.
# Needs: python 3.11 or newer with uv, node 22 or newer with npm, and terraform.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
VENV=${NEXUS_VENV:-$ROOT/.venv}

step() { printf '\n== %s\n' "$*"; }

step "Python environment"
[ -x "$VENV/bin/python" ] || uv venv --quiet --python 3.12 "$VENV"
uv pip install --quiet --python "$VENV/bin/python" -e "$ROOT/kpi[dev]" -e "$ROOT/api[dev]"

for package in kpi api; do
  step "$package: lint, format and tests"
  cd "$ROOT/$package"
  "$VENV/bin/ruff" check .
  "$VENV/bin/ruff" format --check .
  "$VENV/bin/python" -m pytest -q -p no:cacheprovider
done

step "Portal: lint, types, format, tests and build"
cd "$ROOT/portal"
npm ci --no-audit --no-fund --silent
npm run --silent lint
npm run --silent typecheck
npm run --silent format
npm run --silent test
npm run --silent build

step "Terraform: format and validate"
cd "$ROOT/infra/terraform"
terraform fmt -check -recursive .
for stack in bootstrap stacks/shared envs/dev envs/prod; do
  (cd "$stack" && terraform init -backend=false -input=false >/dev/null && terraform validate)
done

step "Local environment files"
if command -v docker >/dev/null; then
  docker compose -f "$ROOT/docker-compose.yml" config --quiet
fi
bash -n "$ROOT/scripts/dev.sh"

printf '\nAll checks passed.\n'
