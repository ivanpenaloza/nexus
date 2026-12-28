#!/usr/bin/env bash
# What the server of AWS does by itself. The programs of the machine call it; people use
# scripts/server.sh on their computer.
#   start        the disk, the passwords, the database and the containers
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
  (umask 077 && aws ssm get-parameters-by-path --path "/$NAME" --recursive --with-decryption \
    --query 'Parameters[].[Name,Value]' --output text |
    awk -F'\t' '{ n = split($1, parts, "/"); print parts[n] "=" $2 }' >"$SETTINGS.new")
  grep -q '^NEXUS_DB_PASSWORD=' "$SETTINGS.new" || { echo "The passwords are not in AWS."; return 1; }
  {
    echo "NEXUS_VERSION=$(cat "$APP/version")"
    echo "NEXUS_DATA=$DATA"
    echo "NEXUS_KEYS=$RUN/keys/.assistant-keys"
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
  mount -o noatime "$disk" "$DATA"
}

open_folders() {
  local folder
  for folder in files dags mlflow_files airflow_logs; do
    install -d -o 1000 -g 0 -m 775 "$DATA/$folder"
  done
  install -d -o 1000 -g 1000 -m 750 "$DATA/jobs"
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
  open_folders
  wait_for 4500 "the database" database_is_on
  open_keys
  local images
  images=$(setting NEXUS_IMAGES)
  aws ecr get-login-password | docker login --username AWS --password-stdin "${images%%/*}"
  compose pull --quiet
  compose up --detach --no-build --remove-orphans --wait --wait-timeout 600 api
  compose up --detach --no-build --remove-orphans
  docker image prune --all --force >/dev/null # of the versions before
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
  sleep) sleep_if_free ;;
  stay) stay "${2:-}" ;;
  off) turn_off ;;
  busy) busy ;;
  seed) stay 1 && shift && compose --profile seed run --rm --no-deps -T seed --profile dev "$@" ;;
  keys) keys ;;
  *) sed -n '2,10p' "$0" && exit 1 ;;
esac
