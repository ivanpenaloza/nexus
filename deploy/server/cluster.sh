# shellcheck shell=bash
# What both machines of Nexus need to be one Kubernetes (K3s): the server, and the one of the long
# trainings. nexus.sh and long.sh read it. In EKS nothing of this file is needed.

K3S=v1.37.4+k3s1
K3S_SHA=ad6b0a993104a25431e33689048daa021c446e0dbe084da22ab3efe4cea65107
SYSTEM_IMAGES_SHA=9bd1081c012605c23abab108706f6b6e6a21901018c7525ae189893dbfe7dc08
# Lets Kubernetes bring the images of our account with the permission of the machine.
ECR=v1.37.0
ECR_SHA=842e0fd8159f5ed8df2f38e6521e1e4f0a1ee80cf1e1ac119bbf20bf9c20681c

download() { # address, sha256, place
  [ -f "$3" ] && echo "$2  $3" | sha256sum -c --status - && return 0
  mkdir -p "$(dirname "$3")"
  curl -fsSL --retry 5 -o "$3.part" "$1"
  echo "$2  $3.part" | sha256sum -c --status - || { echo "What arrived is not what was asked: $1"; return 1; }
  mv "$3.part" "$3"
}

install_cluster() {
  local from=https://github.com/k3s-io/k3s/releases/download/${K3S/+/%2B} provider=/var/lib/rancher/credentialprovider
  download "$from/k3s" "$K3S_SHA" /usr/local/bin/k3s
  download "$from/k3s-airgap-images-amd64.tar.zst" "$SYSTEM_IMAGES_SHA" /var/lib/rancher/k3s/agent/images/k3s.tar.zst
  download "https://artifacts.k8s.io/binaries/cloud-provider-aws/$ECR/linux/amd64/ecr-credential-provider-linux-amd64" \
    "$ECR_SHA" "$provider/bin/ecr-credential-provider"
  chmod 755 /usr/local/bin/k3s "$provider/bin/ecr-credential-provider"
  cat >"$provider/config.yaml" <<'YAML'
apiVersion: kubelet.config.k8s.io/v1
kind: CredentialProviderConfig
providers:
  - name: ecr-credential-provider
    apiVersion: credentialprovider.kubelet.k8s.io/v1
    matchImages: ["*.dkr.ecr.*.amazonaws.com"]
    defaultCacheDuration: 6h
YAML
}

# A bucket of S3 as a folder: file system, folder.
open_bucket() {
  mountpoint -q "$2" && return 0
  [ -n "$1" ] || { echo "Nobody said which bucket is $2."; return 1; }
  command -v mount.s3files >/dev/null || dnf install -y -q amazon-efs-utils
  command -v mount.s3files >/dev/null || { echo "This system cannot open folders of S3."; return 1; }
  mkdir -p "$2"
  mount -t s3files -o _netdev "$1:/" "$2"
}

# What a machine is told: the parameters of one path of AWS, one in each line.
parameters_of() {
  aws ssm get-parameters-by-path --path "$1" --recursive --with-decryption \
    --query 'Parameters[].[Name,Value]' --output text |
    awk -F'\t' '{ n = split($1, parts, "/"); print parts[n] "=" $2 }'
}

use_units() { # from the programs that were published, so a new version can change them
  local unit
  for unit in "$@"; do install -m 644 "$APP/deploy/server/units/$unit" "/etc/systemd/system/$unit"; done
  systemctl daemon-reload
}
