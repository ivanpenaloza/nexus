#!/usr/bin/env bash
# Every check that must pass before a pull request can merge or a pipeline can deploy.
# Runs the same way on a laptop and in CodeBuild.
# Needs: python 3.11 or 3.12 with poetry, node 24.18.0 with yarn, buf 1.54.0, terraform, helm,
# and Go 1.21 or newer (or Docker, to run Go in a container).
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
# Michelangelo's code generator looks for the git root, which here is one level up.
export WORKSPACE_ROOT=$ROOT/michelangelo

step() { printf '\n== %s\n' "$*"; }

step "Michelangelo evaluator and KPI plug-ins: lint and tests"
# nexus_kpi runs inside Michelangelo's Python environment, so both are tested in it.
cd "$ROOT/michelangelo/python"
poetry install --no-interaction --no-ansi --extras evaluator | tail -n 3
PY="$ROOT/michelangelo/python/.venv/bin/python"
"$PY" -m pip install --quiet "ruff>=0.9.1,<0.10" "pytest>=8.3.4,<9" -e "$ROOT/kpi"
"$PY" -m ruff check michelangelo/lib/evaluator michelangelo/workflow/tasks/evaluator \
  michelangelo/workflow/schema/evaluator.py
"$PY" -W ignore -m pytest -q -p no:cacheprovider \
  michelangelo/lib/evaluator/tests michelangelo/workflow/tasks/evaluator/tests
cd "$ROOT/kpi"
"$PY" -m ruff check .
"$PY" -m ruff format --check .
"$PY" -W ignore -m pytest -q -p no:cacheprovider

step "Studio UI: lint, types, format and tests"
cd "$ROOT/michelangelo/javascript"
yarn --silent setup
# Lint and typecheck read the core package's built type declarations.
yarn --silent workspace @michelangelo-ai/core build
yarn --silent lint --quiet
yarn --silent typecheck
yarn --silent format
# One upstream test (deployment page) times out now and then on a busy machine, so a failing
# test gets one more attempt before it fails the build.
yarn --silent vitest --run --retry=1

step "API server accounts: vet and tests"
# Uses Go if it is installed (it fetches the version go.mod asks for); otherwise a Go container.
if command -v go >/dev/null; then
  (cd "$ROOT/michelangelo/go" && GOTOOLCHAIN=auto go vet ./accounts/ && GOTOOLCHAIN=auto go test ./accounts/)
else
  docker run --rm -v "$ROOT/michelangelo":/src -v nexus-gomod:/go/pkg/mod \
    -v nexus-gocache:/root/.cache/go-build -w /src/go golang:1.26 \
    sh -c "go vet ./accounts/ && go test ./accounts/"
fi

step "Terraform: format and validate"
cd "$ROOT/infra/terraform"
terraform fmt -check -recursive .
for stack in bootstrap stacks/shared envs/dev envs/prod; do
  (cd "$stack" && terraform init -backend=false -input=false >/dev/null && terraform validate)
done

step "Deployment files"
helm lint --quiet "$ROOT/michelangelo/helm/michelangelo" -f "$ROOT/michelangelo/helm/michelangelo/values-k3d.yaml" \
  -f "$ROOT/deploy/values/michelangelo.yaml"
bash -n "$ROOT/deploy/install.sh"

printf '\nAll checks passed.\n'
