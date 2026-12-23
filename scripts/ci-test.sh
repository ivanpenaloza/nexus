#!/usr/bin/env bash
# Every check that must pass before a pull request can merge or a pipeline can deploy.
# Runs the same way on a laptop and in CodeBuild.
# Needs: python 3.11+, node 24.18.0 with yarn, buf 1.54.0, terraform, helm.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
# Michelangelo's code generator looks for the git root, which here is one level up.
export WORKSPACE_ROOT=$ROOT/michelangelo

step() { printf '\n== %s\n' "$*"; }

step "KPI service: lint and tests"
cd "$ROOT/kpi"
python3 -m venv .venv
.venv/bin/pip install --quiet -e '.[dev]'
.venv/bin/ruff check .
.venv/bin/pytest -q

step "Studio UI: lint, types, format and tests"
cd "$ROOT/michelangelo/javascript"
yarn --silent setup
yarn --silent lint --quiet
yarn --silent typecheck
yarn --silent format
yarn --silent test

step "Terraform: format and validate"
cd "$ROOT/infra/terraform"
terraform fmt -check -recursive .
for stack in bootstrap stacks/shared envs/dev envs/prod; do
  (cd "$stack" && terraform init -backend=false -input=false >/dev/null && terraform validate)
done

step "Deployment files"
helm lint "$ROOT/deploy/charts/kpi-api"
bash -n "$ROOT/deploy/install.sh"

printf '\nAll checks passed.\n'
