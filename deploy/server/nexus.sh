#!/usr/bin/env bash
# What the server of AWS does by itself. The programs of the machine call it; people use
# scripts/server.sh on their computer.
#   start        the disk, the passwords, the database and the containers
#   machines     every half minute: turn on the machine of the long trainings when one waits
#   sleep        every five minutes: turn off when the hours ended and nothing is running
#   stay HOURS   do not turn off in the next hours
#   busy         what is running now, one thing in each line
#   off          turn off now
#   seed ...     create the sample project
#   keys         keep the keys of the assistant and of the mail, which last one hour
set -euo pipefail

CONF=${NEXUS_CONF:-/etc/nexus.conf}
APP=$(cd "$(dirname "$0")/../.." && pwd)
RUN=${NEXUS_RUN:-/run/nexus}   # in memory: the passwords are never written on a disk
DATA=${NEXUS_DATA:-/srv/nexus}
SETTINGS=$RUN/settings
# shellcheck source=/dev/null
. "$CONF"
# shellcheck source=deploy/server/cluster.sh
. "$APP/deploy/server/cluster.sh"

compose() {
  docker compose --project-directory "$APP" --env-file "$SETTINGS" \
    -f "$APP/docker-compose.yml" -f "$APP/deploy/server/compose.yml" "$@"
}
setting() { sed -n "s/^$1=//p" "$SETTINGS" | tail -1; }
wait_for() { # SECONDS, what, command...
  local until=$(($(date +%s) + $1)) what=$2
  shift 2
  until "$@"; do
    [ "$(date +%s)" -lt "$until" ] || { echo "It took too long: $what"; return 1; }
    sleep "${NEXUS_PAUSE:-10}"
  done
}

# --- start ---------------------------------------------------------------------

read_settings() {
  install -d -m 755 "$RUN"
  (umask 077 && { parameters_of "/$NAME" && parameters_of "/$NAME-cluster"; } >"$SETTINGS.new")
  grep -q '^NEXUS_DB_PASSWORD=' "$SETTINGS.new" || { echo "The passwords are not in AWS."; return 1; }
  {
    echo "NEXUS_VERSION=$(cat "$APP/version")"
    echo "NEXUS_DATA=$DATA"
    echo "NEXUS_KEYS=$RUN/keys/.assistant-keys"
    echo "NEXUS_CLUSTER=$RUN/cluster"
    echo "NEXUS_EDITOR_HOST=$(sed -n 's|^NEXUS_EDITOR_SCREEN=https://||p' "$SETTINGS.new")"
  } >>"$SETTINGS.new"
  mv "$SETTINGS.new" "$SETTINGS"
}

# The disk of data is formatted only if it has nothing at all.
open_disk() {
  mountpoint -q "$DATA" && return 0
  local disk
  disk=/dev/disk/by-id/nvme-Amazon_Elastic_Block_Store_$(setting NEXUS_DATA_DISK | tr -d -)
  wait_for 600 "the disk of data" test -e "$disk"
  if [ -z "$(blkid -o value -s TYPE "$disk" || true)" ]; then mkfs.xfs "$disk"; fi
  mkdir -p "$DATA"
  mount -o noatime,prjquota "$disk" "$DATA"
}

open_folders() {
  local folder
  for folder in files dags mlflow_files airflow_logs; do
    install -d -o 1000 -g 0 -m 775 "$DATA/$folder"
  done
  # Each bucket of the medallion where the code looks for it, and the trainings of the other machine.
  local level
  for level in bronze silver gold ml; do
    folder=$DATA/files/$(setting NEXUS_ORGANIZATION)-nexus-dev-$level
    open_bucket "$(setting "NEXUS_FOLDER_${level^^}")" "$folder"
    install -d -o 1000 -g 0 -m 775 "$folder"
  done
  open_bucket "$(setting NEXUS_FOLDER_TRAININGS)" "$DATA/long-jobs"
  install -d -o 1000 -g 1000 -m 750 "$DATA/jobs" "$DATA/long-jobs" "$DATA/editors"
  limit_homes
}

# What people leave in the terminal of VS Code never fills the disk of Nexus.
limit_homes() {
  xfs_quota -x -c "project -s -p $DATA/editors 7" -c 'limit -p bhard=8g 7' "$DATA" >/dev/null ||
    echo "The homes of VS Code have no limit until this machine starts again."
}

# All the folders of S3 are there. Without them everything would be written on the disk, in silence.
connected() {
  local level
  for level in bronze silver gold ml; do
    mountpoint -q "$DATA/files/$(setting NEXUS_ORGANIZATION)-nexus-dev-$level" || return 1
  done
  mountpoint -q "$DATA/long-jobs"
}

# --- Kubernetes, where the trainings run ------------------------------------------

cluster() { k3s kubectl --kubeconfig /etc/rancher/k3s/k3s.yaml "$@"; }

# Nothing of value is only inside it: if this machine is made again, a new one is the same.
start_cluster() {
  install_cluster
  mkdir -p /etc/rancher/k3s
  (umask 077 && setting NEXUS_JOIN_TOKEN >/etc/rancher/k3s/agent-token)
  # Half of the memory is for Nexus, in Docker. What is left takes one training, a score and the VS
  # Code of three people. By the processors, a second training waits for its turn.
  cat >/etc/rancher/k3s/config.yaml.new <<YAML
node-name: server
node-ip: $(setting NEXUS_SERVER_ADDRESS)
node-label: ["nexus/trainings=yes"]
agent-token-file: /etc/rancher/k3s/agent-token
write-kubeconfig-mode: "0600"
disable: [traefik, servicelb, metrics-server, local-storage, coredns]
kubelet-arg: ["system-reserved=cpu=200m,memory=8Gi", "pod-max-pids=512"]
YAML
  use_units k3s.service nexus-machines.service nexus-machines.timer
  # Only when something of it changed: a new start leaves the trainings running.
  if ! cmp -s /etc/rancher/k3s/config.yaml.new /etc/rancher/k3s/config.yaml; then
    mv /etc/rancher/k3s/config.yaml.new /etc/rancher/k3s/config.yaml
    systemctl stop k3s.service
  fi
  systemctl start k3s.service
  wait_for 300 "Kubernetes" cluster get node server >/dev/null
  # K3s reads the labels of its settings only the first time.
  cluster label node server nexus/editors=yes --overwrite >/dev/null
  close_machine
  cluster apply -k "$APP/deploy/kubernetes/k3s"
  give_cluster_to_nexus
  systemctl enable --quiet --now nexus-machines.timer
}

# The rules of Kubernetes never cover its own machine. No Pod has anything to ask it, and VS Code has
# a terminal: it does not even reach the doors that ask for a key.
close_machine() {
  local rule=(INPUT -i cni0 -m conntrack --ctstate NEW -j DROP)
  iptables -C "${rule[@]}" 2>/dev/null || iptables -I "${rule[@]}"
}

has_key() { [ -n "$(cluster -n nexus-jobs get secret nexus -o 'jsonpath={.data.token}' 2>/dev/null)" ]; }

# The API enters with an account that can only ask for trainings and look at them.
give_cluster_to_nexus() {
  local token
  wait_for 120 "the key of Nexus" has_key
  token=$(cluster -n nexus-jobs get secret nexus -o 'jsonpath={.data.token}' | base64 -d)
  install -d -o 1000 -g 1000 -m 700 "$RUN/cluster"
  (umask 077 && cat >"$RUN/cluster/config" <<YAML
apiVersion: v1
kind: Config
clusters:
  - name: nexus
    cluster:
      server: https://$(setting NEXUS_SERVER_ADDRESS):6443
      certificate-authority-data: $(cluster -n nexus-jobs get secret nexus -o 'jsonpath={.data.ca\.crt}')
users:
  - name: nexus
    user: { token: $token }
contexts:
  - name: nexus
    context: { cluster: nexus, user: nexus, namespace: nexus-jobs }
current-context: nexus
YAML
  )
  chown 1000:1000 "$RUN/cluster/config"
}

# What the autoscaler does in EKS: a training that waits for a machine of its group turns it on.
machines() {
  local waiting machine tried=$RUN/turned-on
  [ -f "$SETTINGS" ] || return 0
  touch "$tried"
  # A training that the machine could not begin three times is not asked again today: each time is
  # paid. Its image or its size is wrong, and whoever started it can stop it.
  waiting=$(cluster -n nexus-jobs get pods --field-selector=status.phase=Pending \
    -o 'jsonpath={range .items[*]}{.spec.nodeSelector.nexus/long}{" "}{.metadata.name}{"\n"}{end}' |
    awk 'FILENAME != "-" { times[$1]++; next } $1 == "yes" && times[$2] < 3 { print $2 }' "$tried" -)
  [ -n "$waiting" ] || return 0
  machine=$(setting NEXUS_LONG_MACHINE)
  [ "$(aws ec2 describe-instances --instance-ids "$machine" \
    --query 'Reservations[0].Instances[0].State.Name' --output text)" = stopped ] || return 0
  aws ec2 start-instances --instance-ids "$machine" >/dev/null
  echo "$waiting" >>"$tried"
  echo "A long training waits, so its machine turns on: $waiting"
}

database_state() {
  aws rds describe-db-instances --db-instance-identifier "$(setting NEXUS_DB_NAME)" \
    --query 'DBInstances[0].DBInstanceStatus' --output text
}
database_is_on() {
  local state
  state=$(database_state) || return 1
  echo "The database: $state"
  if [ "$state" = stopped ]; then
    aws rds start-db-instance --db-instance-identifier "$(setting NEXUS_DB_NAME)" >/dev/null || true
  fi
  [ "$state" = available ]
}

open_keys() {
  install -d -o ec2-user -g ec2-user -m 700 "$RUN/keys" "$RUN/keys/.assistant-keys"
  {
    grep -E '^NEXUS_(ASSISTANT|MAIL)_ROLE=' "$SETTINGS" || true
    echo NEXUS_ASSISTANT_PROFILE=server
    echo NEXUS_MAIL_PROFILE=server
  } >"$RUN/keys/.env"
  # Without keys written in it, AWS uses the permission of this machine.
  printf '[profile server]\nregion = %s\n' "$AWS_REGION" >"$RUN/keys/server"
  chown ec2-user "$RUN/keys/.env" "$RUN/keys/server"
  if grep -q '_ROLE=' "$RUN/keys/.env"; then systemctl restart nexus-keys; fi
}

start() {
  read_settings
  open_disk
  # After a cut, Docker starts the containers by itself, before their folders are there.
  connected || compose stop --timeout 60
  open_folders
  start_cluster
  wait_for 4500 "the database" database_is_on
  open_keys
  local images
  images=$(setting NEXUS_IMAGES)
  aws ecr get-login-password | docker login --username AWS --password-stdin "${images%%/*}"
  compose pull --quiet
  compose up --detach --no-build --remove-orphans --wait --wait-timeout 600 api
  compose up --detach --no-build --remove-orphans
  connected || { compose stop --timeout 60; echo "A folder of S3 went away, so Nexus does not start."; return 1; }
  docker image prune --all --force >/dev/null # of the versions before
  # Now, and not when the first person opens VS Code: it is the largest image.
  k3s crictl pull --creds "AWS:$(aws ecr get-login-password)" "$images:editor-$(setting NEXUS_VERSION)" >/dev/null ||
    echo "The image of VS Code did not arrive. The first person who opens it waits for it."
  echo "Nexus is on: $(setting NEXUS_PORTAL_URL)"
}

# --- sleep -----------------------------------------------------------------------

is_open() {
  local zone now day
  zone=$(setting NEXUS_TIMEZONE)
  read -r day now < <(TZ=$zone date ${NEXUS_NOW:+-d "$NEXUS_NOW"} '+%u %H%M')
  [ "$day" -le 5 ] && [ "$now" -ge "$(setting NEXUS_OPEN_FROM)" ] &&
    [ "$now" -lt "$(setting NEXUS_OPEN_UNTIL)" ]
}
minutes_on() { cut -d. -f1 "${NEXUS_UPTIME:-/proc/uptime}" | awk '{ print int($1 / 60) }'; }

busy() { compose exec -T api python -m nexus_api.busy; }

turn_off() {
  echo "Nothing is running, so Nexus turns off."
  compose stop --timeout 60
  aws rds stop-db-instance --db-instance-identifier "$(setting NEXUS_DB_NAME)" >/dev/null ||
    echo "The database could not be turned off."
  shutdown -h now
}

# It turns off after nothing was running three times in a row. If Nexus does not answer, it stays on:
# work could be running, and an hour costs less than losing it.
sleep_if_free() {
  local free=$RUN/free what
  [ -f "$SETTINGS" ] || { echo "Nexus did not start yet."; return 0; }
  if is_open || [ "$(minutes_on)" -lt 60 ]; then rm -f "$free"; return 0; fi
  if [ -f "$RUN/stay-until" ] && [ "$(date +%s)" -lt "$(cat "$RUN/stay-until")" ]; then
    rm -f "$free"
    echo "Someone asked it to stay on."
    return 0
  fi
  what=$(busy) || { rm -f "$free"; echo "Nexus does not answer, so it stays on."; return 0; }
  if [ -n "$what" ]; then
    rm -f "$free"
    printf 'It stays on until this ends:\n%s\n' "$what"
    return 0
  fi
  echo free >>"$free"
  [ "$(wc -l <"$free")" -lt 3 ] || turn_off
}

stay() {
  [[ "${1:-}" =~ ^[0-9]+$ ]] && [ "$1" -ge 1 ] && [ "$1" -le 96 ] ||
    { echo "Say how many hours, from 1 to 96."; return 1; }
  echo $(($(date +%s) + $1 * 3600)) >"$RUN/stay-until"
  echo "It stays on for $1 hours more, and until nothing is running."
}

# --- The rest ----------------------------------------------------------------------

keys() {
  cd "$RUN/keys"
  export AWS_CONFIG_FILE=$RUN/keys/server
  . "$APP/scripts/assistant-keys.sh"
  keep_assistant_keys
  wait
}

case "${1:-}" in
  start) start ;;
  machines) machines ;;
  sleep) sleep_if_free ;;
  stay) stay "${2:-}" ;;
  off) turn_off ;;
  busy) busy ;;
  seed) stay 1 && shift && compose --profile seed run --rm --no-deps -T seed --profile dev "$@" ;;
  keys) keys ;;
  *) sed -n '2,11p' "$0" && exit 1 ;;
esac
