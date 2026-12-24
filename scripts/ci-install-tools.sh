#!/usr/bin/env bash
# Installs pinned, checksum-verified command-line tools into /usr/local/bin (CI) or $BIN.
# Usage: scripts/ci-install-tools.sh terraform
set -euo pipefail

TERRAFORM_VERSION=1.17.3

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
    *)
      echo "unknown tool: $tool" >&2
      exit 1
      ;;
  esac
  install -m 0755 "$tool" "$BIN/$tool"
done
