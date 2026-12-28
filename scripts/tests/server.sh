#!/usr/bin/env bash
# What the server of AWS promises, with a pretend Docker and AWS: it never turns off in its hours nor
# while something is running, it does when nothing is, and a person has to say yes to what costs money.
set -euo pipefail
cd "$(dirname "$0")/../.."
FOLDER=$(mktemp -d)
trap 'rm -rf "$FOLDER"' EXIT
mkdir -p "$FOLDER/bin" "$FOLDER/run"
export SAID=$FOLDER/said WORK=$FOLDER/work
wrong() { echo "server: $1" && cat "$SAID" "$FOLDER/out" && exit 1; }

cat >"$FOLDER/bin/docker" <<'DOCKER'
#!/usr/bin/env bash
echo "docker $*" >>"$SAID"
case "$*" in *nexus_api.busy*) [ ! -f "$WORK.fails" ] && cat "$WORK" ;; esac
DOCKER
for tool in aws shutdown; do printf '#!/usr/bin/env bash\necho "%s $*" >>"$SAID"\n' $tool >"$FOLDER/bin/$tool"; done
chmod +x "$FOLDER/bin/"*
printf 'NAME=nexus-server\nBUCKET=programs\n' >"$FOLDER/conf"
printf 'NEXUS_TIMEZONE=America/Mexico_City\nNEXUS_OPEN_FROM=0730\nNEXUS_OPEN_UNTIL=1800\nNEXUS_DB_NAME=db\n' >"$FOLDER/run/settings"
echo 90000.0 1.0 >"$FOLDER/uptime"
export NEXUS_CONF=$FOLDER/conf NEXUS_RUN=$FOLDER/run NEXUS_UPTIME=$FOLDER/uptime PATH="$FOLDER/bin:$PATH"

quiet() { : >"$WORK"; }
again() { : >"$SAID"; rm -f "$FOLDER/run/free" "$FOLDER/run/stay-until" "$WORK.fails"; }
looks() { # TIMES, when
  local _
  for _ in $(seq "$1"); do NEXUS_NOW=$2 bash deploy/server/nexus.sh sleep >"$FOLDER/out" 2>&1; done
}
is_off() { grep -q '^shutdown' "$SAID"; }

FRIDAY_AFTERNOON='TZ="America/Mexico_City" 2027-01-08 17:59'
FRIDAY_NIGHT='TZ="America/Mexico_City" 2027-01-08 18:01'
SATURDAY='TZ="America/Mexico_City" 2027-01-09 11:00'
MONDAY='TZ="America/Mexico_City" 2027-01-11 07:30'

quiet && again && looks 5 "$FRIDAY_AFTERNOON"
! is_off || wrong "it turned off in its hours"
looks 5 "$MONDAY"
! is_off || wrong "it turned off when the day begins"
looks 2 "$FRIDAY_NIGHT"
! is_off || wrong "it did not wait to be sure"
looks 1 "$FRIDAY_NIGHT"
is_off || wrong "it did not turn off on Friday night"
grep -q 'aws rds stop-db-instance --db-instance-identifier db' "$SAID" || wrong "the database stayed on"
[ "$(grep -n 'compose.* stop' "$SAID" | cut -d: -f1)" -lt "$(grep -n 'rds stop' "$SAID" | cut -d: -f1)" ] ||
  wrong "the database went off before Nexus"

echo "1 x training" >"$WORK" && again && looks 12 "$SATURDAY"
! is_off || wrong "it cut a training"
grep -q "1 x training" "$FOLDER/out" || wrong "it does not say what it waits for"
quiet && looks 2 "$SATURDAY" && echo "1 x pipeline run" >"$WORK" && looks 1 "$SATURDAY"
quiet && looks 2 "$SATURDAY"
! is_off || wrong "it did not begin to count again after a pipeline"
looks 1 "$SATURDAY"
is_off || wrong "it stayed on when the work ended"

again && touch "$WORK.fails" && looks 12 "$SATURDAY"
! is_off || wrong "it turned off without knowing what is running"

again && bash deploy/server/nexus.sh stay 2 >/dev/null && looks 5 "$SATURDAY"
! is_off || wrong "it turned off although someone asked it to stay on"
bash deploy/server/nexus.sh stay 1000 >/dev/null 2>&1 && wrong "someone could leave it on for weeks"
again && echo 1200.0 1.0 >"$FOLDER/uptime" && looks 5 "$SATURDAY"
! is_off || wrong "it turned off just after someone turned it on"

# Only a person can accept what costs money: without a terminal, nothing is applied.
: >"$SAID"
printf '#!/usr/bin/env bash\necho "terraform $*" >>"$SAID"\n' >"$FOLDER/bin/terraform" && chmod +x "$FOLDER/bin/terraform"
export TMPDIR=$FOLDER && touch "$FOLDER/nexus-server-$(id -u).tfplan"
yes yes 2>/dev/null | python3 -c '
import os, sys
os.setsid()  # no terminal, as when a program runs it
os.execvp("bash", ["bash", "scripts/server.sh", "apply"])' >"$FOLDER/out" 2>&1 && wrong "a program accepted the plan"
! grep -q 'terraform .*apply' "$SAID" || wrong "it was applied without a person"
grep -q "A person has to run this" "$FOLDER/out" || wrong "it does not say why it stopped"

node --test scripts/tests/door.test.js >"$FOLDER/out" 2>&1 || wrong "the door of CloudFront"
echo "The server turns off only when nothing is running, and only a person accepts what costs money."

# --- The step by step names only commands that exist, and Copilot finds it -------------
root=$(cd "$(dirname "$0")/../.." && pwd)
for page in docs/deploy.md docs/architecture/infrastructure.md .github/skills/deploy-nexus/SKILL.md; do
  for script in $(grep -oE 'scripts/[a-z-]+\.sh' "$root/$page" | sort -u); do
    [ -x "$root/$script" ] || { echo "$page names $script, which does not exist"; exit 1; }
  done
  for word in $(grep -oE 'scripts/server\.sh [a-z]+' "$root/$page" | cut -d' ' -f2 | sort -u); do
    grep -q "^#   .*\b$word\b" "$root/scripts/server.sh" || { echo "$page: server.sh does not know $word"; exit 1; }
  done
done
# On a new laptop there is no file of the account, and "check" still says what is missing.
clean=$(mktemp -d)
mkdir -p "$clean/scripts" && cp "$root/scripts/server.sh" "$clean/scripts/"
AWS_PROFILE=nobody bash "$clean/scripts/server.sh" check >"$clean/out" 2>&1 && { echo "an empty copy is not ready"; exit 1; }
grep -q "MISSING .*terraform.tfvars and backend.hcl: scripts/server.sh prepare" "$clean/out" ||
  { echo "On a new laptop, server.sh check does not say what is missing:"; cat "$clean/out"; exit 1; }
rm -rf "$clean"
grep -qx 'name: deploy-nexus' "$root/.github/skills/deploy-nexus/SKILL.md"
echo "The step by step names only commands that exist."
