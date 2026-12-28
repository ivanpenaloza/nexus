#!/usr/bin/env bash
# The VS Code of a person in a real K3s, as on the server: it opens with their files under the
# hardest rules, it reaches the API and the internet and nothing else of ours, its home stays when
# it is made again, and it ends when nobody has it open.
# Needs docker, k3d, kubectl, the .venv of scripts/ci-test.sh, and the image of the editor that
# scripts/dev.sh builds, or another one: NEXUS_EDITOR_IMAGE=<name>. It takes about 3 minutes.
set -euo pipefail
cd "$(dirname "$0")/../.."
CLUSTER=nexus-editor-tests
IMAGE=${NEXUS_EDITOR_IMAGE:-nexus-editor}
K3S=rancher/k3s:v1.35.5-k3s1
TESTS=com.docker.compose.project=nexus-tests
mkdir -p "$HOME/.cache"
FOLDER=$(mktemp -d "$HOME/.cache/nexus-tests.XXXXXX")
export KUBECONFIG=$FOLDER/owner

clean() {
  local code=$?
  if [ "$code" != 0 ] && [ -s "$KUBECONFIG" ]; then
    kubectl -n nexus-editors describe pods --request-timeout=5s 2>&1 | tail -30 || true
    kubectl -n nexus-editors logs --all-containers --tail=20 -l nexus/kind=editor --request-timeout=5s 2>&1 || true
  fi
  docker rm --force "$CLUSTER-api" >/dev/null 2>&1 || true
  k3d cluster delete "$CLUSTER" >/dev/null 2>&1 || true
  docker run --rm --volume "$FOLDER:/left" --entrypoint sh "$K3S" -c 'rm -rf /left/*' >/dev/null 2>&1 || true
  rm -rf "$FOLDER"
}
if k3d cluster list "$CLUSTER" >/dev/null 2>&1; then
  rm -rf "$FOLDER"
  echo "There is already a cluster called $CLUSTER. Delete it first."
  exit 1
fi
trap clean EXIT

mkdir -m 750 "$FOLDER/jobs" "$FOLDER/long-jobs" "$FOLDER/editors"
k3d cluster create "$CLUSTER" --image "$K3S" --servers 1 --no-lb --timeout 180s \
  --kubeconfig-update-default=false --kubeconfig-switch-context=false --servers-memory 4g \
  --runtime-label "$TESTS@server:*" \
  --volume "$FOLDER/jobs:/srv/nexus/jobs@server:0" --volume "$FOLDER/long-jobs:/srv/nexus/long-jobs@server:0" \
  --volume "$FOLDER/editors:/srv/nexus/editors@server:0" \
  --k3s-arg "--disable=traefik,servicelb,metrics-server,local-storage,coredns@server:0" \
  --k3s-node-label "nexus/editors=yes@server:0" >"$FOLDER/k3d.log" 2>&1 || { cat "$FOLDER/k3d.log"; exit 1; }
(umask 077 && k3d kubeconfig get "$CLUSTER" >"$KUBECONFIG")
kubectl apply -k deploy/kubernetes/k3s >/dev/null
k3d image import "$IMAGE" --cluster "$CLUSTER" >"$FOLDER/import.log" 2>&1 || { cat "$FOLDER/import.log"; exit 1; }

# A pretend API with one file, in a container beside the cluster, as Docker on the server. In
# another port it is a service of ours that VS Code must not reach.
docker run --detach --name "$CLUSTER-api" --label "$TESTS" --network "k3d-$CLUSTER" python:3.12-slim python -c '
import http.server, json, threading
class Api(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        said = {"workspace": 1, "folders": [], "files": [{"path": "a.py", "version": 1}]}
        if "/file?" in self.path: said = {"path": "a.py", "version": 1, "text": "x = 1\n"}
        said = json.dumps(said).encode()
        self.send_response(200); self.send_header("Content-Length", str(len(said))); self.end_headers()
        self.wfile.write(said)
threading.Thread(target=http.server.ThreadingHTTPServer(("", 5000), Api).serve_forever).start()
http.server.ThreadingHTTPServer(("", 8000), Api).serve_forever()' >/dev/null
API=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$CLUSTER-api")
NODE=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "k3d-$CLUSTER-server-0")
.venv/bin/python scripts/tests/editors.py "$IMAGE" "$FOLDER/editors" "$API" "$NODE" "$CLUSTER"
