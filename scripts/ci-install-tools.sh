#!/usr/bin/env bash
# Installs pinned, checksum-verified command-line tools into /usr/local/bin (CI) or $BIN.
# Usage: scripts/ci-install-tools.sh terraform helm kubectl buf
set -euo pipefail

TERRAFORM_VERSION=1.17.3
HELM_VERSION=v4.3.3
KUBECTL_VERSION=v1.38.0
BUF_VERSION=1.54.0 # must match michelangelo/tools/gen-grpc-client.sh

BIN=${BIN:-/usr/local/bin}
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
cd "$WORK"

for tool in "$@"; do
  case "$tool" in
    terraform)
      zip=terraform_${TERRAFORM_VERSION}_linux_amd64.zip
      curl -fsSLO "https://releases.hashicorp.com/terraform/${TERRAFORM_VERSION}/$zip"
      curl -fsSL "https://releases.hashicorp.com/terraform/${TERRAFORM_VERSION}/terraform_${TERRAFORM_VERSION}_SHA256SUMS" |
        grep " $zip\$" | sha256sum -c -
      unzip -qo "$zip" terraform
      ;;
    helm)
      tar=helm-${HELM_VERSION}-linux-amd64.tar.gz
      curl -fsSLO "https://get.helm.sh/$tar"
      echo "$(curl -fsSL "https://get.helm.sh/$tar.sha256sum" | cut -d' ' -f1)  $tar" | sha256sum -c -
      tar xzf "$tar" --strip-components=1 linux-amd64/helm
      ;;
    kubectl)
      curl -fsSLO "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/amd64/kubectl"
      echo "$(curl -fsSL "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/amd64/kubectl.sha256")  kubectl" |
        sha256sum -c -
      ;;
    buf)
      curl -fsSL -o buf "https://github.com/bufbuild/buf/releases/download/v${BUF_VERSION}/buf-Linux-x86_64"
      curl -fsSL "https://github.com/bufbuild/buf/releases/download/v${BUF_VERSION}/sha256.txt" |
        grep ' buf-Linux-x86_64$' | sed 's/buf-Linux-x86_64/buf/' | sha256sum -c -
      ;;
    *)
      echo "unknown tool: $tool" >&2
      exit 1
      ;;
  esac
  install -m 0755 "$tool" "$BIN/$tool"
done
