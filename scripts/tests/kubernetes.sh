#!/usr/bin/env bash
# The trainings in a real K3s of two machines, as in AWS: the server, and the machine of the long
# trainings. It makes the cluster from nothing, applies deploy/kubernetes/k3s, runs real jobs with
# the adapter of Nexus, turns the machines off in the middle, and deletes everything.
# Needs docker, k3d, kubectl, the .venv of scripts/ci-test.sh, and the image of the runner that
# scripts/dev.sh builds, or another one: NEXUS_RUNNER_IMAGE=<name>.
set -euo pipefail
cd "$(dirname "$0")/../.."
CLUSTER=${NEXUS_TEST_CLUSTER:-nexus-tests}
PORT=${NEXUS_TEST_PORT:-16550}
IMAGE=${NEXUS_RUNNER_IMAGE:-nexus-runner}
K3S=rancher/k3s:v1.35.5-k3s1
mkdir -p "$HOME/.cache"
FOLDER=$(mktemp -d "$HOME/.cache/nexus-tests.XXXXXX") # Docker Desktop sees only the folder of the person
export KUBECONFIG=$FOLDER/owner

clean() {
  local code=$?
  if [ "$code" != 0 ] && [ -s "$KUBECONFIG" ]; then
    echo "What the cluster says:"
    kubectl get nodes,jobs,pods -A -o wide --request-timeout=5s 2>&1 | tail -40 || true
    kubectl -n nexus-jobs get events --request-timeout=5s 2>&1 | tail -20 || true
  fi
  k3d cluster delete "$CLUSTER" >/dev/null 2>&1 || true
  # What the runner left is of root.
  docker run --rm --volume "$FOLDER:/left" --entrypoint sh "$K3S" -c 'rm -rf /left/*' >/dev/null 2>&1 || true
  rm -rf "$FOLDER"
}
trap clean EXIT

docker image inspect "$IMAGE" >/dev/null 2>&1 || { echo "There is no image $IMAGE."; exit 1; }
if k3d cluster list "$CLUSTER" >/dev/null 2>&1; then
  trap - EXIT
  rm -rf "$FOLDER"
  echo "There is already a cluster called $CLUSTER. Delete it, or choose NEXUS_TEST_CLUSTER."
  exit 1
fi

mkdir -m 750 "$FOLDER/jobs" "$FOLDER/long-jobs"
echo "Making a cluster of two machines"
# With "--subnet" the server has the same address when it comes back, as in AWS.
# What the server keeps for itself leaves room for one training and some scores, as in AWS.
k3d cluster create "$CLUSTER" --image "$K3S" --servers 1 --agents 1 --no-lb \
  --api-port "127.0.0.1:$PORT" --timeout 180s --subnet auto \
  --kubeconfig-update-default=false --kubeconfig-switch-context=false \
  --servers-memory 6g --agents-memory 3500m \
  --runtime-label "com.docker.compose.project=nexus-tests@server:*;agent:*" \
  --volume "$FOLDER/jobs:/srv/nexus/jobs@server:0" \
  --volume "$FOLDER/long-jobs:/srv/nexus/long-jobs@server:0;agent:0" \
  --k3s-arg "--disable=traefik,servicelb,metrics-server,local-storage,coredns@server:0" \
  --k3s-arg "--kubelet-arg=system-reserved=memory=500Mi@server:0;agent:0" \
  --k3s-arg "--kubelet-arg=pod-max-pids=512@server:0;agent:0" \
  --k3s-node-label "nexus/trainings=yes@server:0" \
  --k3s-node-label "nexus/long=yes@agent:0" \
  --k3s-arg "--node-taint=nexus/group=long:NoSchedule@agent:0" >"$FOLDER/k3d.log" 2>&1 ||
  { cat "$FOLDER/k3d.log"; exit 1; }
(umask 077 && k3d kubeconfig get "$CLUSTER" >"$KUBECONFIG")

echo "Bringing the image to both"
k3d image import "$IMAGE" --cluster "$CLUSTER" >"$FOLDER/import.log" 2>&1 ||
  { cat "$FOLDER/import.log"; exit 1; }

# One command, twice: it can always be repeated.
ONCE=$(kubectl apply -k deploy/kubernetes/k3s 2>&1) || { echo "It could not be applied: $ONCE"; exit 1; }
AGAIN=$(kubectl apply -k deploy/kubernetes/k3s 2>&1) || { echo "The second time: $AGAIN"; exit 1; }
if grep -v ' unchanged$' <<<"$AGAIN"; then echo "It is not the same twice."; exit 1; fi
# Kubernetes accepts the objects of EKS too. Their placeholders are replaced by any name.
kubectl kustomize deploy/kubernetes/eks | sed 's/<file-system>/fs-1/; s/<runner-image>/image/' >"$FOLDER/eks.yaml"
kubectl create --dry-run=client --validate=strict -f "$FOLDER/eks.yaml" >/dev/null

# The key of Nexus, made as deploy/server/nexus.sh does.
secret() { kubectl -n nexus-jobs get secret nexus -o "jsonpath={.data.$1}"; }
for _ in $(seq 60); do
  if [ -n "$(secret token)" ]; then break; fi
  sleep 1
done
(umask 077 && cat >"$FOLDER/nexus" <<YAML
apiVersion: v1
kind: Config
clusters: [{name: nexus, cluster: {server: "https://127.0.0.1:$PORT", certificate-authority-data: "$(secret 'ca\.crt')"}}]
users: [{name: nexus, user: {token: "$(secret token | base64 -d)"}}]
contexts: [{name: nexus, context: {cluster: nexus, user: nexus}}]
current-context: nexus
YAML
)

NEXUS_JOBS_PLACE=kubernetes NEXUS_JOBS_FOLDER=$FOLDER/jobs NEXUS_LONG_JOBS_FOLDER=$FOLDER/long-jobs \
  NEXUS_KUBERNETES_CONFIG=$FOLDER/nexus NEXUS_RUNNER_IMAGE=$IMAGE \
  .venv/bin/python scripts/tests/kubernetes_jobs.py "$CLUSTER"
