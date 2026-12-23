#!/usr/bin/env bash
# Installs or upgrades everything that runs inside one cluster, against the current
# kubectl context. Follows the order of Michelangelo's own sandbox installer
# (michelangelo/python/michelangelo/cli/sandbox/sandbox.py) and reuses its manifests,
# replacing only the database and object store with persistent versions.
#
# Usage: deploy/install.sh <image-registry> <image-tag>
#   e.g. deploy/install.sh 123456789012.dkr.ecr.us-west-2.amazonaws.com/nexus 4f2c1ab
# Environment:
#   STORAGE_CLASS   storage class for the database and object store (default: gp3)
#   MA_IMAGE_TAG    tag of Michelangelo's own service images on ghcr.io (default: main)
set -euo pipefail

REGISTRY=${1:?image registry, e.g. <account>.dkr.ecr.<region>.amazonaws.com/nexus}
IMAGE_TAG=${2:?image tag}
export STORAGE_CLASS=${STORAGE_CLASS:-gp3}
MA_IMAGE_TAG=${MA_IMAGE_TAG:-main}

ROOT=$(cd "$(dirname "$0")/.." && pwd)
DEPLOY=$ROOT/deploy
CHART=$ROOT/michelangelo/helm/michelangelo
SANDBOX=$ROOT/michelangelo/python/michelangelo/cli/sandbox/resources
BUCKETS="logs,default,deploy-models,michelangelo,ray-history"
COMPUTE_CLUSTER=compute
CADENCE_DOMAIN=default

step() { printf '\n== %s\n' "$*"; }
apply_templated() { envsubst '${STORAGE_CLASS}' <"$1" | kubectl apply -f -; }
create_if_absent() { kubectl get "$1" "$2" >/dev/null 2>&1 || kubectl apply -f "$3"; }

step "Base permissions, credentials and configuration"
if [ "$STORAGE_CLASS" = gp3 ]; then kubectl apply -f "$DEPLOY/platform/storageclass-gp3.yaml"; fi
kubectl apply -f "$SANDBOX/boot.yaml"
for name in object-storage-credentials aws-credentials minio-credentials; do
  create_if_absent secret "$name" "$SANDBOX/$name.yaml"
done
kubectl apply -f "$SANDBOX/michelangelo-config.yaml"

step "Database and object store"
apply_templated "$DEPLOY/platform/mysql.yaml"
apply_templated "$DEPLOY/platform/objectstore.yaml"
kubectl rollout status statefulset/mysql --timeout=600s
kubectl rollout status statefulset/seaweedfs --timeout=600s

step "Metadata schema and buckets"
# Jobs are immutable, so finished ones are replaced.
kubectl delete job ingester-schema-init sandbox-bucket-setup --ignore-not-found
kubectl apply -f "$SANDBOX/mysql-ingester.yaml"
sed "s/value: \"logs,default,deploy-models,michelangelo\"/value: \"$BUCKETS\"/" \
  "$SANDBOX/sandbox-bucket-setup.yaml" | kubectl apply -f -
kubectl wait --for=condition=complete job/ingester-schema-init job/sandbox-bucket-setup --timeout=300s

step "Ray operator"
helm repo add kuberay https://ray-project.github.io/kuberay-helm --force-update >/dev/null
helm repo add cadence https://cadence-workflow.github.io/cadence-charts --force-update >/dev/null
helm repo add temporal https://go.temporal.io/helm-charts --force-update >/dev/null
helm upgrade --install kuberay-operator kuberay/kuberay-operator --version 1.7.1 \
  --namespace ray-system --create-namespace --wait --timeout 20m

step "Michelangelo control plane"
# Helm 4 applies server-side and stops if a field was last changed by another tool
# (for example a manual `kubectl set image`). The release is the source of truth, so it wins.
force_conflicts=()
case "$(helm version --template '{{.Version}}')" in v4.*) force_conflicts=(--force-conflicts) ;; esac
helm upgrade --install michelangelo "$CHART" --dependency-update "${force_conflicts[@]}" \
  -f "$CHART/values-k3d.yaml" -f "$DEPLOY/values/michelangelo.yaml" \
  --set workflow.engine=cadence \
  --set workflow.endpoint=michelangelo-cadence-frontend:7833 \
  --set cadence.enabled=true --set temporal.enabled=false \
  --set images.apiserver.repository="$REGISTRY/apiserver" \
  --set images.apiserver.tag="$IMAGE_TAG" \
  --set images.worker.tag="$MA_IMAGE_TAG" \
  --set images.controllermgr.tag="$MA_IMAGE_TAG" \
  --set images.ui.repository="$REGISTRY/ui" \
  --set images.ui.tag="$IMAGE_TAG" \
  --wait --timeout 20m

step "Cadence domain"
kubectl wait --for=condition=available deployment \
  -l app.kubernetes.io/name=cadence,app.kubernetes.io/component=frontend --timeout=300s
registered=false
for attempt in $(seq 1 20); do
  out=$(kubectl run "cadence-domain-$RANDOM" --restart=Never --rm --stdin --quiet \
    --image ubercadence/cli:v1.2.6 \
    --env=CADENCE_CLI_ADDRESS=michelangelo-cadence-frontend:7933 --command -- \
    cadence --domain "$CADENCE_DOMAIN" domain register --rd 1 2>&1) && registered=true
  case "$out" in *"already exists"* | *"already registered"*) registered=true ;; esac
  if $registered; then break; fi
  echo "  not ready yet (attempt $attempt/20)"
  sleep 5
done
$registered || { echo "$out" >&2; exit 1; }

step "Register this cluster as the compute cluster for Ray jobs"
kubectl apply -f "$SANDBOX/rbac-ray.yaml"
kubectl create namespace ma-system --dry-run=client -o yaml | kubectl apply -f -
# A token that does not expire: the node is replaced daily, and managed clusters cap
# the lifetime of tokens issued through `kubectl create token`.
kubectl apply -f - <<YAML
apiVersion: v1
kind: Secret
metadata:
  name: ray-manager-token
  namespace: default
  annotations:
    kubernetes.io/service-account.name: ray-manager
type: kubernetes.io/service-account-token
YAML
token=""
for _ in $(seq 1 30); do
  token=$(kubectl get secret ray-manager-token -o jsonpath='{.data.token}' | base64 -d)
  [ -n "$token" ] && break
  sleep 1
done
[ -n "$token" ] || { echo "no token was issued for ray-manager" >&2; exit 1; }
kubectl create secret generic "cluster-$COMPUTE_CLUSTER-client-token" \
  --from-literal=token="$token" --dry-run=client -o yaml | kubectl apply -f -
kubectl create secret generic "cluster-$COMPUTE_CLUSTER-ca-data" \
  --from-literal=cadata="$(kubectl get configmap kube-root-ca.crt -o jsonpath='{.data.ca\.crt}')" \
  --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f - <<YAML
apiVersion: michelangelo.api/v2
kind: Cluster
metadata:
  name: $COMPUTE_CLUSTER
  namespace: ma-system
spec:
  kubernetes:
    rest:
      host: https://kubernetes.default.svc
      port: "443"
      tokenTag: cluster-$COMPUTE_CLUSTER-client-token
      caDataTag: cluster-$COMPUTE_CLUSTER-ca-data
    skus: []
YAML

step "Done"
kubectl get pods
