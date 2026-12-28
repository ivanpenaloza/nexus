#!/usr/bin/env bash
# What the machine of the long trainings does by itself. Its programs call it when it turns on.
#   start   joins the Kubernetes of the server, which then gives it the trainings that wait
#   sleep   every two minutes: turn off when no training is running
# The server can be off meanwhile: a training that began here ends here, and writes what it made in
# the folder that both share.
set -euo pipefail

CONF=${NEXUS_CONF:-/etc/nexus.conf}
APP=$(cd "$(dirname "$0")/../.." && pwd)
RUN=${NEXUS_RUN:-/run/nexus}
DATA=${NEXUS_DATA:-/srv/nexus}
# shellcheck source=/dev/null
. "$CONF"
# shellcheck source=deploy/server/cluster.sh
. "$APP/deploy/server/cluster.sh"

start() {
  # Only for a machine made before December 28, 2026, which kept files of the same size.
  sed -i 's/s3 sync --delete/s3 sync --exact-timestamps --delete/' /usr/local/bin/nexus-start || true
  install -d -m 700 "$RUN"
  (umask 077 && parameters_of "/$NAME-cluster" >"$RUN/settings")
  setting() { sed -n "s/^$1=//p" "$RUN/settings" | tail -1; }
  open_bucket "$(setting NEXUS_FOLDER_TRAININGS)" "$DATA/long-jobs"
  install_cluster
  mkdir -p /etc/rancher/k3s
  (umask 077 && setting NEXUS_JOIN_TOKEN >/etc/rancher/k3s/token)
  cat >/etc/rancher/k3s/config.yaml <<YAML
server: https://$(setting NEXUS_SERVER_ADDRESS):6443
token-file: /etc/rancher/k3s/token
node-name: long
node-label: ["nexus/long=yes"]
node-taint: ["nexus/group=long:NoSchedule"]
kubelet-arg: ["system-reserved=memory=500Mi", "pod-max-pids=512"]
YAML
  use_units k3s-agent.service nexus-long-sleep.service nexus-long-sleep.timer
  systemctl enable --quiet --now nexus-long-sleep.timer
  systemctl start --no-block k3s-agent.service
}

minutes_on() { cut -d. -f1 "${NEXUS_UPTIME:-/proc/uptime}" | awk '{ print int($1 / 60) }'; }
running() { k3s crictl ps --state Running --quiet; }

# After nothing was running three times in a row. It has ten minutes to begin, because the image of
# the trainings is large. If Kubernetes does not answer for an hour here, no training is alive either.
sleep_if_free() {
  local free=$RUN/free silent=$RUN/silent what
  [ "$(minutes_on)" -ge 10 ] || return 0
  if what=$(running); then
    rm -f "$silent"
    if [ -n "$what" ]; then rm -f "$free"; return 0; fi
    echo free >>"$free"
    [ "$(wc -l <"$free")" -ge 3 ] || return 0
    echo "No training is running, so this machine turns off."
  else
    echo silent >>"$silent"
    [ "$(wc -l <"$silent")" -ge 30 ] || return 0
    echo "Kubernetes has not answered here for an hour, so this machine turns off."
  fi
  sync
  shutdown -h now
}

case "${1:-}" in
  start) start ;;
  sleep) sleep_if_free ;;
  *) sed -n '2,6p' "$0" && exit 1 ;;
esac
