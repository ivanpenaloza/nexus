#!/usr/bin/env bash
# Nexus on its server in AWS, from this computer. Everything is explained in docs/deploy.md.
#   check      is everything ready on this computer? It changes nothing
#   prepare    the files of the account and the place where Terraform remembers (once)
#   plan       what would be created or changed, and saves it. It changes nothing
#   apply      does exactly that plan, after a person writes yes
#   publish    makes the images and the screens of this commit, and starts them on the server
#   test       is it really working, and closed to everyone else?
#   status     whether it is on, and what is running
#   seed MAIL  creates the sample project there, for the account of that email. Without an email,
#              only for the sample people
#   on | off   turn it on now, or off as soon as nothing is running
#   stay N     do not turn off in the next N hours
#   tools      opens MLflow and Airflow of the server on this computer
set -euo pipefail
cd "$(dirname "$0")/.."

TF=infra/terraform
STACK=$TF/stacks/server
SAVED=${TMPDIR:-/tmp}/nexus-server-$(id -u).tfplan
say() { printf '%s\n' "$*"; }
stop() { printf '%s\n' "$*" >&2; exit 1; }

# Nothing, on a computer where it was not prepared yet.
value() { sed -n "s/^$1 *= *\"\(.*\)\".*/\1/p" "$TF/terraform.tfvars" 2>/dev/null | tail -1 || true; }
PROFILE=$(value aws_profile)
export AWS_PROFILE=${PROFILE:-${AWS_PROFILE:-nexus-poc}}
AWS_REGION=$(value region)
export AWS_REGION=${AWS_REGION:-us-west-2}
export AWS_PAGER=""

terraform_here() { terraform -chdir="$STACK" "$@"; }
output() { terraform_here output -raw "$1"; }

# A person writes it: `yes |` or an assistant that runs commands cannot do it for them.
ask() {
  local answer
  [ -r /dev/tty ] && { : </dev/tty; } 2>/dev/null || stop "A person has to run this in a terminal and answer."
  printf '%s Write yes: ' "$1" >/dev/tty
  read -r answer </dev/tty
  [ "$answer" = yes ] || stop "Nothing was done."
}

check() {
  local missing=0 tool
  need() { if eval "$2" >/dev/null 2>&1; then say "ok       $1"; else say "MISSING  $1: $3"; missing=1; fi; }
  need "Docker" "docker info" "install it and start it"
  need "docker compose, 2.24 or newer" \
    '[ "$(printf "2.24\n%s\n" "$(docker compose version --short | tr -d v)" | sort -V | head -1)" = 2.24 ]' "update Docker"
  need "Terraform, 1.11 or newer" \
    '[ "$(printf "1.11\n%s\n" "$(terraform version -json | sed -n "s/.*\"terraform_version\": \"\(.*\)\".*/\1/p")" | sort -V | head -1)" = 1.11 ]' "install it from HashiCorp"
  for tool in git curl; do need "$tool" "command -v $tool" "install it"; done
  need "AWS CLI, version 2" 'aws --version | grep -q "^aws-cli/2"' "install it from AWS"
  need "signed in to AWS with the profile $AWS_PROFILE" "aws sts get-caller-identity" \
    "aws configure sso --profile $AWS_PROFILE, or the way of your company"
  need "the street map" "test -f portal/public/maps/streets.pmtiles" "scripts/maps.sh"
  need "$TF/terraform.tfvars and backend.hcl" "test -f $TF/terraform.tfvars -a -f $TF/backend.hcl" \
    "scripts/server.sh prepare"
  need "$STACK/terraform.tfvars" "test -f $STACK/terraform.tfvars" \
    "copy terraform.tfvars.example beside it, and write your choices"
  [ $missing = 0 ] || stop "Something is missing. Correct it from the top: some need the one before."
  say "Everything is ready."
}

prepare() {
  local account
  account=$(aws sts get-caller-identity --query Account --output text)
  if [ -f "$TF/terraform.tfvars" ]; then
    [ "$(value aws_account_id)" = "$account" ] ||
      stop "$TF/terraform.tfvars is of another account. Look at it before going on."
  else
    printf 'aws_profile    = "%s"\naws_account_id = "%s"\nregion         = "%s"\n' \
      "$AWS_PROFILE" "$account" "$AWS_REGION" >"$TF/terraform.tfvars"
  fi
  local bucket=nexus-poc-tfstate-$account
  [ -f "$TF/backend.hcl" ] ||
    printf 'bucket  = "%s"\nregion  = "%s"\nprofile = "%s"\n' "$bucket" "$AWS_REGION" "$AWS_PROFILE" >"$TF/backend.hcl"
  if aws s3api head-bucket --bucket "$bucket" 2>/dev/null; then
    say "The place where Terraform remembers already exists."
  else
    ask "This creates one private bucket in the account, for the memory of Terraform."
    terraform -chdir="$TF/bootstrap" init -input=false >/dev/null
    terraform -chdir="$TF/bootstrap" apply -input=false -auto-approve -var-file=../terraform.tfvars
  fi
  [ -f "$STACK/terraform.tfvars" ] || {
    cp "$STACK/terraform.tfvars.example" "$STACK/terraform.tfvars"
    say "Now write your choices in $STACK/terraform.tfvars."
  }
}

plan() {
  terraform_here init -input=false -reconfigure -backend-config=../../backend.hcl >/dev/null
  (umask 077 && terraform_here plan -input=false -var-file=../../terraform.tfvars -out="$SAVED")
  say "Nothing was changed. To do it, a person runs: scripts/server.sh apply"
}

apply() {
  [ -f "$SAVED" ] || stop "Run scripts/server.sh plan first, and read it."
  terraform_here show -no-color "$SAVED" | grep -E '^Plan:|^  # .*(destroyed|replaced)' || true
  ask "This changes AWS, and what it creates costs money each month."
  terraform_here apply -input=false "$SAVED"
  rm -f "$SAVED"
  say "Next: scripts/server.sh publish"
}

# Runs a command on the server, without SSH, and shows what it says.
on_server() { # SECONDS, command
  local machine id state until
  machine=$(output machine)
  # In base64, so that no quote of the command is lost on the way.
  id=$(aws ssm send-command --instance-ids "$machine" --document-name AWS-RunShellScript \
    --parameters "{\"commands\":[\"echo $(base64 <<<"$2" | tr -d '\n') | base64 -d | bash\"],\"executionTimeout\":[\"$1\"]}" \
    --query Command.CommandId --output text)
  until=$(($(date +%s) + $1))
  while :; do
    sleep 3
    state=$(aws ssm get-command-invocation --command-id "$id" --instance-id "$machine" \
      --query Status --output text 2>/dev/null || echo Pending)
    case "$state" in
      Pending | InProgress | Delayed) [ "$(date +%s)" -lt "$until" ] || stop "It took too long." ;;
      *) break ;;
    esac
  done
  aws ssm get-command-invocation --command-id "$id" --instance-id "$machine" \
    --query '[StandardOutputContent,StandardErrorContent]' --output text
  [ "$state" = Success ]
}

machine_state() {
  aws ec2 describe-instances --instance-ids "$(output machine)" \
    --query 'Reservations[0].Instances[0].State.Name' --output text
}
answers() {
  [ "$(aws ssm describe-instance-information \
    --filters "Key=InstanceIds,Values=$(output machine)" \
    --query 'InstanceInformationList[0].PingStatus' --output text)" = Online ]
}

turn_on() {
  [ "$(machine_state)" = running ] ||
    aws ec2 start-instances --instance-ids "$(output machine)" >/dev/null
  say "Waiting for the machine..."
  local _
  for _ in $(seq 60); do answers && return 0; sleep 10; done
  stop "The machine does not answer after ten minutes."
}

NEXUS_SH="bash /opt/nexus/deploy/server/nexus.sh"

publish() {
  [ -z "$(git status --porcelain)" ] || stop "There are changes without a commit. What runs in AWS is always a commit."
  local version images part work running
  version=$(git rev-parse --short=12 HEAD)
  images=$(output images)
  turn_on
  if running=$(on_server 120 "test ! -f /run/nexus/settings || $NEXUS_SH busy") && [ -n "$(tr -d '[:space:]' <<<"$running")" ]; then
    stop "Something is running there, and publishing would cut it. Try again when it ends:
$running"
  fi

  aws ecr get-login-password | docker login --username AWS --password-stdin "${images%%/*}"
  for part in api:api/Dockerfile:. runner:runner/Dockerfile:. airflow:orchestration/Dockerfile:. \
    mlflow:deploy/mlflow/Dockerfile:deploy/mlflow seed:seed/Dockerfile:.; do
    IFS=: read -r name file folder <<<"$part"
    if docker manifest inspect "$images:$name-$version" >/dev/null 2>&1; then
      say "$name: already there"
      continue
    fi
    say "$name: making it..."
    docker build --quiet --platform linux/amd64 --file "$file" --tag "$images:$name-$version" "$folder"
    docker push --quiet "$images:$name-$version"
  done

  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  say "The screens..."
  docker build --quiet --platform linux/amd64 --file deploy/server/portal.Dockerfile --output "$work/portal" .
  local portal
  portal=s3://$(output portal_bucket)
  # Their names change with what they have, so a browser can keep them for ever. The old ones stay,
  # for whoever has a page open. The page itself goes last.
  aws s3 sync "$work/portal/assets" "$portal/assets" --only-show-errors --cache-control "public,max-age=31536000,immutable"
  aws s3 sync portal/public/maps "$portal/maps" --only-show-errors --cache-control "public,max-age=86400"
  aws s3 cp "$work/portal" "$portal" --recursive --only-show-errors --exclude "assets/*" --exclude "maps/*" --cache-control no-cache

  local programs=$work/server
  mkdir -p "$programs/deploy/server" "$programs/scripts"
  cp docker-compose.yml "$programs/"
  cp deploy/server/compose.yml deploy/server/nexus.sh "$programs/deploy/server/"
  cp scripts/db-setup.sh scripts/assistant-keys.sh "$programs/scripts/"
  echo "$version" >"$programs/version"
  aws s3 sync "$programs" "s3://$(output programs_bucket)/server" --delete --only-show-errors

  say "Starting it on the server. The first time takes some minutes..."
  on_server 5400 "cloud-init status --wait >/dev/null; systemctl restart nexus; systemctl is-active nexus && journalctl -u nexus -n 5 --no-pager -o cat" ||
    stop "It did not start. To see why: scripts/server.sh status"
  say "Version $version is on: $(output url)"
}

test_it() {
  local url address failed=0 where
  url=$(output url)
  try() { if [ "$2" = "$3" ]; then say "ok      $1"; else say "FAILED  $1: $2, and it should be $3"; failed=1; fi; }
  code() { curl -s -o /dev/null -m 60 -w '%{http_code}' "$@" || true; }
  try "The screens open" "$(code "$url/")" 200
  try "An address of a project gives the same page" "$(code "$url/projects")" 200
  where=$(curl -s -m 60 "$url/api/health" || true)
  try "The API answers" "$where" '{"status":"ok","environment":"dev"}'
  try "Nobody without an account sees projects" "$(code "$url/api/projects")" 401
  address=$(aws ec2 describe-instances --instance-ids "$(output machine)" --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
  try "The server is closed to the internet" "$(code -m 8 "http://$address/api/health")" 000
  try "The voice and other two-way lines arrive" "$(curl -s -o /dev/null -m 20 --http1.1 -w '%{http_code}' \
    -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
    -H 'Sec-WebSocket-Key: bmV4dXMtbmV4dXMtMTIzNA==' "$url/api/assistant/speech" || true)" 101
  on_server 120 "$(cat <<'THERE'
set -e
docker ps --format '{{.Names}}: {{.Status}}'
if docker exec nexus-api-1 python -c 'import urllib.request as u
u.urlopen(u.Request("http://169.254.169.254/latest/api/token", method="PUT",
    headers={"X-aws-ec2-metadata-token-ttl-seconds": "60"}), timeout=3)' 2>/dev/null; then
  echo "FAILED  A container can take the permissions of the machine"; exit 1
fi
echo "ok      Containers cannot take the permissions of the machine"
[ "$(docker inspect nexus-runner-1 --format '{{.HostConfig.NetworkMode}}')" = none ] ||
  { echo "FAILED  The code of people has a network"; exit 1; }
echo "ok      The code of people has no network"
THERE
)" || failed=1
  [ $failed = 0 ] || stop "Something does not work."
  say "Everything works: $url"
}

status() {
  local state
  state=$(machine_state)
  say "The machine: $state. The address: $(output url)"
  [ "$state" = running ] || return 0
  answers || { say "It is still starting."; return 0; }
  on_server 120 "docker ps --format '{{.Names}}: {{.Status}}'; echo; journalctl -u nexus -u nexus-sleep -n 25 --no-pager -o cat; echo; echo Running now:; $NEXUS_SH busy"
}

turn_off() {
  on_server 300 "what=\$($NEXUS_SH busy) || exit 1
if [ -n \"\$what\" ]; then echo \"It stays on until this ends:\"; echo \"\$what\"; exit 1; fi
systemd-run --quiet --on-active=5 $NEXUS_SH off && echo 'It turns off now.'"
}

tools() {
  say "MLflow on http://localhost:18281 and Airflow on http://localhost:18280. Ctrl+C closes both."
  say "Their users and passwords are in Parameter Store, under /nexus-server/passwords."
  local pair
  for pair in 8281:18281 8280:18280; do
    aws ssm start-session --target "$(output machine)" --document-name AWS-StartPortForwardingSession \
      --parameters "portNumber=${pair%%:*},localPortNumber=${pair##*:}" >/dev/null &
  done
  trap 'kill $(jobs -p) 2>/dev/null || true' EXIT INT TERM
  wait
}

case "${1:-}" in
  check | prepare | plan | apply | publish | status | tools) "$1" ;;
  test) test_it ;;
  seed)
    [ -z "${2:-}" ] || [[ "$2" =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$ ]] || stop "That is not an email: $2"
    on_server 1800 "$NEXUS_SH seed ${2:+--for $2}"
    ;;
  on) turn_on && on_server 5400 "systemctl start nexus; systemctl is-active nexus" ;;
  off) turn_off ;;
  stay) [[ "${2:-}" =~ ^[0-9]+$ ]] || stop "Say how many hours."; on_server 60 "$NEXUS_SH stay $2" ;;
  *) sed -n '2,14p' "$0" && exit 1 ;;
esac
