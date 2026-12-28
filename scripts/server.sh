#!/usr/bin/env bash
# Nexus on its server in AWS, from this computer. Everything is explained in docs/deploy.md.
#   install    everything below in order, from a fresh clone to Nexus running. Run it again at any
#              time: it asks nothing twice, and goes on where it stopped
#   check      is everything ready on this computer? It changes nothing
#   prepare    the files of the account, your choices, and the place where Terraform remembers
#   plan       what would be created or changed, and saves it. It changes nothing in AWS
#   apply      does exactly that plan, after a person writes yes
#   publish    makes the images and the screens of this commit, and starts them on the server
#   test       is it really working, and closed to everyone else?
#   status     whether it is on, and what is running
#   seed MAIL  creates the sample project there, for the account of that email. Without an email,
#              only for the sample people
#   account MAIL  lets that person create their account on the screen when no mail reaches them:
#              once, in the next hour
#   on | off   turn it on now, or off as soon as nothing is running
#   stay N     do not turn off in the next N hours
#   tools      opens MLflow and Airflow of the server on this computer
set -euo pipefail
cd "$(dirname "$0")/.."

TF=infra/terraform
STACK=$TF/stacks/server
CHOICES=$STACK/terraform.tfvars
say() { printf '%s\n' "$*"; }
stop() { printf '%s\n' "$*" >&2; exit 1; }

# Nothing, on a computer where it was not prepared yet.
value() { # NAME, file: the one of the account if it is not said
  sed -n "s/^ *$1 *= *\"\([^\"]*\)\".*/\1/p" "${2:-$TF/terraform.tfvars}" 2>/dev/null | tail -1 || true
}
has() { grep -qE "^ *$1 *=" "$2" 2>/dev/null; } # NAME, file: is it written there, also empty?
PROFILE=$(value aws_profile)
export AWS_PROFILE=${PROFILE:-${AWS_PROFILE:-nexus-poc}}
AWS_REGION=$(value region)
export AWS_REGION=${AWS_REGION:-us-west-2}
export AWS_PAGER=""

terraform_here() { terraform -chdir="$STACK" "$@"; }
output() { terraform_here output -raw "$1"; }

# A person writes it: `yes |` or an assistant that runs commands cannot do it for them.
needs_person() {
  { [ -r /dev/tty ] && : </dev/tty; } 2>/dev/null || stop "A person has to run this in a terminal and answer."
}
ask() {
  local answer=
  needs_person
  printf '%s Write yes: ' "$1" >/dev/tty
  read -r answer </dev/tty || true
  [ "$answer" = yes ] || stop "Nothing was done."
}

MISSING=0
# shellcheck disable=SC2016 # each command is text, and `eval` runs it here
need() { # what, command, what to do
  if eval "$2" >/dev/null 2>&1; then say "ok       $1"; else say "MISSING  $1: $3"; MISSING=1; fi
}
# shellcheck disable=SC2016
check_programs() {
  need "Docker" "docker info" "install it and start it"
  need "docker compose, 2.24 or newer" \
    '[ "$(printf "2.24\n%s\n" "$(docker compose version --short | tr -d v)" | sort -V | head -1)" = 2.24 ]' "update Docker"
  need "Terraform, 1.11 or newer" \
    '[ "$(printf "1.11\n%s\n" "$(terraform version -json | sed -n "s/.*\"terraform_version\": \"\(.*\)\".*/\1/p")" | sort -V | head -1)" = 1.11 ]' "install it from HashiCorp"
  local tool
  for tool in git curl; do need "$tool" "command -v $tool" "install it"; done
  need "AWS CLI, version 2" 'aws --version | grep -q "^aws-cli/2"' "install it from AWS"
  need "signed in to AWS with the profile $AWS_PROFILE" "aws sts get-caller-identity" \
    "aws configure sso --profile $AWS_PROFILE, or the way of your company"
}
nothing_missing() { [ $MISSING = 0 ] || stop "Something is missing. Correct it from the top: some need the one before."; }

check() {
  check_programs
  need "the street map" "test -f portal/public/maps/streets.pmtiles" "scripts/maps.sh"
  need "$TF/terraform.tfvars and backend.hcl" "test -f $TF/terraform.tfvars -a -f $TF/backend.hcl" \
    "scripts/server.sh prepare"
  need "$CHOICES" "test -f $CHOICES" "scripts/server.sh prepare"
  nothing_missing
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
    ask "Nexus goes in the account $account. This creates one private bucket there, for the memory of Terraform."
    terraform -chdir="$TF/bootstrap" init -input=false -lockfile=readonly >/dev/null
    terraform -chdir="$TF/bootstrap" apply -input=false -auto-approve -var-file=../terraform.tfvars
  fi
  choose
}

# --- What only a person knows --------------------------------------------------------
# Each answer is checked with the rule of its Terraform variable, and written at once in the
# terraform.tfvars that git ignores. An answer that is there is never asked again nor changed.

lower() { tr '[:upper:]' '[:lower:]' <<<"$1"; } # also in the old bash of a Mac
# Each rule takes what was answered and says it as Terraform reads it, or fails.
a_domain() { # one or more, separated by commas
  local text one
  text=$(lower "$1" | tr -d ' @')
  [ -n "$text" ] || return 1
  for one in ${text//,/ }; do [[ "$one" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || return 1; done
  printf '"%s"' "$text"
}
a_short_name() { [[ "$1" =~ ^[a-z0-9][a-z0-9-]{0,12}$ ]] && printf '"%s"' "$1"; }
an_email() {
  local text
  text=$(lower "$1")
  [[ "$text" =~ ^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] && printf '"%s"' "$text"
}
some_networks() { # an address alone is only that address
  local one all='' number='(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])'
  for one in ${1//,/ }; do
    [[ "$one" == */* ]] || one=$one/32
    [[ "$one" =~ ^($number\.){3}$number/([89]|[12][0-9]|3[0-2])$ ]] || return 1
    all+="${all:+, }\"$one\""
  done
  [ -n "$all" ] && printf '[%s]' "$all"
}
yes_or_no() { [[ "$1" =~ ^(yes|no)$ ]] && printf '%s' "$1"; }

# The answer, as the rule says it: of the variable, or of the person.
answer() { # variable, rule, question, how it is written, default
  local text=${!1:-}
  if [ -n "$text" ]; then
    "$2" "$text" || stop "$1 is not right. $4"
    return
  fi
  needs_person
  while :; do
    printf '%s%s: ' "$3" "${5:+ [$5]}" >/dev/tty
    read -r text </dev/tty || stop "It stopped without that answer. Run it again to go on."
    text=${text:-${5:-}}
    "$2" "$text" && return
    printf '  %s\n' "$4" >/dev/tty
  done
}
write_down() { # file, line
  [ ! -s "$1" ] || [ -z "$(tail -c 1 "$1")" ] || echo >>"$1"
  printf '%s\n' "$2" >>"$1"
}
fill() { # file, name, and what `answer` needs
  local file=$1 name=$2 text
  has "$name" "$file" && return
  text=$(answer "${@:3}") || exit 1
  write_down "$file" "$name = $text"
}

choose() {
  local file mail=$TF/stacks/mail/terraform.tfvars warnings here
  for file in "$CHOICES" "$mail"; do # a copy of the example has no answers yet
    ! cmp -s "$file" "$file.example" || rm "$file"
    ! grep -qE '^[^#]*(203\.0\.113\.7/32|[@"]example\.com")' "$file" 2>/dev/null ||
      stop "$file still has a value of the example. Correct that line, or take it out to be asked."
  done
  [ -f "$CHOICES" ] || write_down "$CHOICES" "# The choices of this Nexus. variables.tf, beside this file, explains each one and lists the others."

  # What was written for the Nexus of this computer is offered as the answer.
  local_choice() { sed -n "s/^$1=//p" .env 2>/dev/null | tail -1 || true; }
  fill "$CHOICES" email_domains NEXUS_EMAIL_DOMAINS a_domain "The end of the emails that can have an account" \
    "Write it as company.com, or several with commas." "$(local_choice NEXUS_EMAIL_DOMAINS)"
  fill "$CHOICES" organization NEXUS_ORGANIZATION a_short_name "A short name of the organization, for the names of the files. It never changes later" \
    "Up to 13 lower-case letters, digits or hyphens." "$(local_choice NEXUS_ORGANIZATION)"
  fill "$CHOICES" alert_email NEXUS_ALERT_EMAIL an_email "The email that gets the warnings, of spending and of problems" \
    "Write one complete email."
  if ! has allowed_cidrs "$CHOICES"; then
    [ -n "${NEXUS_ALLOWED_CIDRS:-}" ] || here=$(curl -4 -s -m 15 https://checkip.amazonaws.com || true)
    here=$(some_networks "${here:-}" | tr -d '[]"' || true)
    fill "$CHOICES" allowed_cidrs NEXUS_ALLOWED_CIDRS some_networks "The public addresses that can open Nexus" \
      "Write IPv4 addresses, as 203.0.113.7 or 203.0.113.0/24, from /8 to /32, with commas." "$here"
  fi

  # A role that a person wrote in the choices stays, and server.sh does not touch that part.
  connect assistant NEXUS_CONNECT_ASSISTANT "Connect the assistant? It asks Claude in Amazon Bedrock"
  connect mail NEXUS_CONNECT_MAIL "Connect the mail? Without it only the sample people can enter"
  if ours mail; then
    warnings=$(lower "$(value alert_email "$CHOICES")")
    fill "$mail" sender NEXUS_MAIL_SENDER an_email "The email that Nexus writes from. You must be able to read its mail" \
      "Write one complete email." "$warnings"
    # A new account of AWS only writes to addresses that accepted, so whoever installs can enter.
    if ! has test_receivers "$mail" && [ -n "$warnings" ] && [ "$warnings" != "$(value sender "$mail")" ]; then
      write_down "$mail" "test_receivers = [\"$warnings\"]"
    fi
  fi
}

# The answer "yes" is the file of that stack, and "no" is an empty role in the choices.
ours() { [ -f "$TF/stacks/$1/terraform.tfvars" ] && ! has "$1_role" "$CHOICES"; }
connect() { # stack, variable, question
  local file=$TF/stacks/$1/terraform.tfvars text
  if [ -f "$file" ] || has "$1_role" "$CHOICES"; then return; fi
  text=$(answer "$2" yes_or_no "$3 (yes or no)" "Write yes or no." yes) || exit 1
  if [ "$text" = yes ]; then
    write_down "$file" "# With this file, scripts/server.sh looks after the $1 of Nexus. variables.tf has its choices."
  else
    write_down "$CHOICES" "# The $1 is not connected. To connect it, take out this line and run install again."$'\n'"$1_role = \"\""
  fi
}

# --- The plans, and doing them ------------------------------------------------------
# The assistant and the mail go first, because the server uses their roles.

STACKS=(assistant mail server)
saved() { echo "${TMPDIR:-/tmp}/nexus-$1-$(id -u).tfplan"; }

make_plan() { # stack: saves its plan, or nothing when nothing changes
  local at=$TF/stacks/$1 code=0
  say "== Plan of the $1"
  terraform -chdir="$at" init -input=false -reconfigure -lockfile=readonly -backend-config=../../backend.hcl >/dev/null
  (umask 077 && terraform -chdir="$at" plan -input=false -var-file=../../terraform.tfvars -detailed-exitcode \
    -out="$(saved "$1")") || code=$?
  [ $code = 0 ] || [ $code = 2 ] || { rm -f "$(saved "$1")"; stop "The plan of the $1 could not be made. Nothing was changed."; }
  [ "$1" = server ] || hand_over "$1"
  [ $code = 2 ] || rm -f "$(saved "$1")"
}

# What a stack gives to the server, read from its plan: it says it also before that stack exists.
hand_over() {
  local plan name as text
  plan=$(terraform -chdir="$TF/stacks/$1" show -json "$(saved "$1")")
  for name in role $([ "$1" = mail ] && echo sender || echo parameters); do
    text=$(grep -oE "\"$name\":\{[^{}]*\"value\":\"[^\"]+\"" <<<"$plan" | sed -n '1s/.*"value":"\(.*\)"/\1/p') || true
    [ -n "$text" ] || stop "The plan of the $1 does not say its $name."
    as=$1_${name/sender/from}
    has "$as" "$CHOICES" || HANDED+="$as = \"$text\""$'\n'
  done
}

plans() {
  local stack
  has allowed_cidrs "$CHOICES" || stop "Your choices are not written yet: scripts/server.sh prepare"
  for stack in "${STACKS[@]}"; do rm -f "$(saved "$stack")"; done
  HANDED="# Written by scripts/server.sh from the plans of the assistant and the mail. Do not change it:"$'\n'
  HANDED+="# a value of your own goes in terraform.tfvars, and then it is not written here."$'\n'
  for stack in assistant mail; do if ours "$stack"; then make_plan "$stack"; fi; done
  printf '%s' "$HANDED" >"$STACK/roles.auto.tfvars"
  terraform fmt "$STACK/roles.auto.tfvars" >/dev/null
  make_plan server
}

# What the saved plans do, in a few lines. In BROKEN, what they destroy or replace.
summary() {
  local stack text line
  BROKEN=
  for stack in "${STACKS[@]}"; do
    [ -f "$(saved "$stack")" ] || continue
    text=$(terraform -chdir="$TF/stacks/$stack" show -no-color "$(saved "$stack")") || stop "The plan of the $stack cannot be read."
    if line=$(grep -E '^Plan:' <<<"$text"); then
      # The number decides, and the lines say what it is.
      [[ "$line" =~ [^0-9]0\ to\ destroy ]] || BROKEN+="  In the $stack: ${line#Plan: }"$'\n'
      BROKEN+=$(grep -E '^  # .*(will be destroyed|must be replaced|will be replaced)' <<<"$text" || true)
    else
      grep -q '^Changes to Outputs:' <<<"$text" || stop "The plan of the $stack does not say what it changes."
      line="Plan: nothing, only what it tells the others."
    fi
    say "$(printf '  %-11s%s' "$stack" "${line#Plan: }")"
  done
}
price() { # the one of the plan of now, in the page that has them all
  local month
  month=$(sed -n 's/^| \*\*Now.*\*\*\$\([0-9][0-9]*\)\*\* |$/\1/p' docs/costs.md 2>/dev/null | sed -n 1p) || true
  [ -z "$month" ] || say "All of Nexus costs about \$$month a month for 10 people, with the assistant and tax."
  say "Each part of the price, and what is not inside, is in docs/costs.md."
}
any_plan() { local stack; for stack in "${STACKS[@]}"; do [ ! -f "$(saved "$stack")" ] || return 0; done; return 1; }

plan() {
  plans
  any_plan || { say "Everything is already as it should be. There is nothing to apply."; return; }
  say "== In short"
  summary
  price
  say "Nothing was changed. To do it, a person runs: scripts/server.sh apply"
}

do_plans() {
  local stack
  for stack in "${STACKS[@]}"; do
    [ -f "$(saved "$stack")" ] || continue
    terraform -chdir="$TF/stacks/$stack" apply -input=false "$(saved "$stack")"
    rm -f "$(saved "$stack")"
  done
}

apply() {
  any_plan || stop "Run scripts/server.sh plan first, and read it."
  needs_person
  summary
  [ -z "$BROKEN" ] || say "CAREFUL, this is destroyed or replaced:"$'\n'"$BROKEN"
  ask "This changes AWS, and what it creates costs money each month."
  do_plans
  say "Next: scripts/server.sh publish"
}

# --- Everything, from a fresh clone ---------------------------------------------------

install() {
  needs_person
  can_publish # before anything costs money
  check_programs
  nothing_missing
  if [ ! -f portal/public/maps/streets.pmtiles ]; then
    say "Downloading the street map, once (about 165 MB)..."
    scripts/maps.sh
  fi
  prepare
  plans
  if any_plan; then
    say "== In short, for the account $(value aws_account_id)"
    summary
    if [ -n "$BROKEN" ]; then
      rm -f "$(saved assistant)" "$(saved mail)" "$(saved server)"
      stop "Nothing was done, because this would be destroyed or replaced:
$BROKEN

Find out why before anything else: see \"When something fails\" in docs/deploy.md."
    fi
    price
    say "It takes about 20 minutes, and then the first version about half an hour."
    ask "The whole plan is above. This creates it, and from here it costs money."
    do_plans
  else
    say "What Nexus needs in AWS is already there."
  fi
  publish
  wait_for_link
  test_it
  local person
  person=$(value alert_email "$CHOICES")
  # Someone without an account yet cannot be added, and the sample project goes in anyway.
  if [ -z "$(value mail_role "$CHOICES")" ] && ! ours mail; then person=; fi
  if [ -z "$person" ] || ! seed "$person"; then seed ""; else person=; fi
  last_words "$person"
}

# A private link of CloudFront that was just made can take some minutes to work.
wait_for_link() {
  local url _
  url=$(output url)
  say "Waiting for the address to answer..."
  for _ in $(seq 60); do
    [ "$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$url/api/health" || true)" != 200 ] || return 0
    sleep 15
  done
}

last_words() { # who is not in the sample project yet
  say "
Nexus is ready: $(output url)

What only a person can do:"
  if ours mail; then say "- Open the message of AWS in the mail of $(value sender "$TF/stacks/mail/terraform.tfvars"), and accept it. Until then Nexus sends no mail."; fi
  if [ -n "$(value alert_email "$CHOICES")" ]; then
    say "- Open the message \"AWS Notification\" in $(value alert_email "$CHOICES"), and accept it. Until then no warning arrives."
  fi
  if [ -n "${1:-}" ]; then say "- Create your account in Nexus, and then: scripts/server.sh seed $1"; fi
  if ours assistant || [ -n "$(value assistant_role "$CHOICES")" ]; then
    say "- If the assistant does not answer, accept the agreement of the Claude model in the console of Amazon Bedrock."
  fi
  say "- The sample people, as lucia@nexus.example, enter with the password in Parameter Store: /nexus-server/passwords/NEXUS_SEED_PASSWORD"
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

machine_state() { # which one: the server if it is not said
  aws ec2 describe-instances --instance-ids "$(output "${1:-machine}")" \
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

can_publish() {
  [ -z "$(git status --porcelain)" ] || stop "There are changes without a commit. What runs in AWS is always a commit."
  [ -f deploy/kubernetes/k3s/kustomization.yaml ] ||
    stop "This version has no deploy/kubernetes, which the trainings need. Bring the latest develop."
}

publish() {
  can_publish
  local version images part running name file folder options
  version=$(git rev-parse --short=12 HEAD)
  images=$(output images)
  turn_on
  if running=$(on_server 120 "test ! -f /run/nexus/settings || $NEXUS_SH busy") && [ -n "$(tr -d '[:space:]' <<<"$running")" ]; then
    stop "Something is running there, and publishing would cut it. Try again when it ends:
$running"
  fi

  aws ecr get-login-password | docker login --username AWS --password-stdin "${images%%/*}"
  for part in api:api/Dockerfile:. runner:runner/Dockerfile:. airflow:orchestration/Dockerfile:. \
    mlflow:deploy/mlflow/Dockerfile:deploy/mlflow seed:seed/Dockerfile:. editor:editor/Dockerfile:. \
    gate:deploy/server/gate/Dockerfile:deploy/server/gate; do
    IFS=: read -r name file folder <<<"$part"
    if docker manifest inspect "$images:$name-$version" >/dev/null 2>&1; then
      say "$name: already there"
      continue
    fi
    say "$name: making it..."
    options=()
    [ "$name" != editor ] || options=(--build-arg "KIRO=${NEXUS_EDITOR_KIRO:-yes}")
    docker build --quiet --platform linux/amd64 ${options[@]+"${options[@]}"} --file "$file" --tag "$images:$name-$version" "$folder"
    docker push --quiet "$images:$name-$version"
  done

  MADE=$(mktemp -d) # not local: it is deleted when the script ends, after this function
  trap 'rm -rf "$MADE"' EXIT
  say "The screens..."
  docker build --quiet --platform linux/amd64 --file deploy/server/portal.Dockerfile --output "$MADE/portal" .
  local portal
  portal=s3://$(output portal_bucket)
  # Their names change with what they have, so a browser can keep them for ever. The old ones stay,
  # for whoever has a page open. The page itself goes last.
  aws s3 sync "$MADE/portal/assets" "$portal/assets" --only-show-errors --cache-control "public,max-age=31536000,immutable"
  aws s3 sync portal/public/maps "$portal/maps" --only-show-errors --cache-control "public,max-age=86400"
  aws s3 cp "$MADE/portal" "$portal" --recursive --only-show-errors --exclude "assets/*" --exclude "maps/*" --cache-control no-cache

  local programs=$MADE/server
  mkdir -p "$programs/deploy/server" "$programs/scripts"
  cp docker-compose.yml "$programs/"
  cp -R deploy/server/{compose.yml,nexus.sh,cluster.sh,long.sh,units} "$programs/deploy/server/"
  cp -R deploy/kubernetes "$programs/deploy/"
  cp scripts/db-setup.sh scripts/assistant-keys.sh "$programs/scripts/"
  echo "$version" >"$programs/version"
  aws s3 sync "$programs" "s3://$(output programs_bucket)/server" --delete --only-show-errors

  say "Starting it on the server. The first time takes some minutes..."
  # The first line corrects a machine made before December 28, 2026, which kept files of the same size.
  on_server 5400 "cloud-init status --wait >/dev/null
sed -i 's/s3 sync --delete/s3 sync --exact-timestamps --delete/' /usr/local/bin/nexus-start
systemctl restart nexus; systemctl is-active nexus && journalctl -u nexus -n 5 --no-pager -o cat" ||
    stop "It did not start. To see why: scripts/server.sh status"
  # What is running, and not what was sent.
  on_server 60 "docker inspect --format '{{.Config.Image}}' nexus-api-1 | grep -q ':api-$version\$'" >/dev/null ||
    stop "The server started, but with another version. Nothing new is there: scripts/server.sh status"
  say "Version $version is on: $(output url)"
}

test_it() {
  local url address failed=0 where editor
  url=$(output url)
  try() { if [ "$2" = "$3" ]; then say "ok      $1"; else say "FAILED  $1: $2, and it should be $3"; failed=1; fi; }
  code() { curl -s -o /dev/null -m 60 -w '%{http_code}' "$@" || true; }
  try "The screens open" "$(code "$url/")" 200
  try "An address of a project gives the same page" "$(code "$url/projects")" 200
  where=$(curl -s -m 60 "$url/api/health" || true)
  try "The API answers" "$where" '{"status":"ok","environment":"dev"}'
  try "Nobody without an account sees projects" "$(code "$url/api/projects")" 401
  case "$(machine_state long_machine)" in running | stopped | pending | stopping) where=yes ;; *) where=no ;; esac
  try "The machine of the long trainings exists" "$where" yes
  address=$(aws ec2 describe-instances --instance-ids "$(output machine)" --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
  try "The server is closed to the internet" "$(code -m 8 "http://$address/api/health")" 000
  editor=$(output editor_url)
  try "VS Code is closed to who does not come from Nexus" "$(code "$editor/")$(code "$editor/enter")" 403405
  try "The gate of VS Code is closed to the internet" "$(code -m 8 "http://$address:8080/")" 000
  try "The voice and other two-way lines arrive" "$(curl -s -o /dev/null -m 20 --http1.1 -w '%{http_code}' \
    -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
    -H 'Sec-WebSocket-Key: bmV4dXMtbmV4dXMtMTIzNA==' "$url/api/assistant/speech" || true)" 101
  on_server 300 "$(cat <<'THERE'
set -e
docker ps --format '{{.Names}}: {{.Status}}'
if docker exec nexus-api-1 python -c 'import urllib.request as u
u.urlopen(u.Request("http://169.254.169.254/latest/api/token", method="PUT",
    headers={"X-aws-ec2-metadata-token-ttl-seconds": "60"}), timeout=3)' 2>/dev/null; then
  echo "FAILED  A container can take the permissions of the machine"; exit 1
fi
echo "ok      Containers cannot take the permissions of the machine"
failed=0
try() { if [ "$2" = "$3" ]; then echo "ok      $1"; else echo "FAILED  $1: $2, and it should be $3"; failed=1; fi; }
kube() { k3s kubectl --kubeconfig /etc/rancher/k3s/k3s.yaml "$@"; }
try "Kubernetes is ready" "$(kube get --raw=/readyz 2>&1)" ok
# First what it can do: a wrong name of the account would also get a "no" to all the others.
may() { kube auth can-i "$@" --as=system:serviceaccount:nexus-jobs:nexus 2>/dev/null || true; }
try "Nexus can ask for trainings" "$(may create jobs.batch -n nexus-jobs)" yes
for level in "-n nexus-jobs" "-n kube-system" --all-namespaces; do
  try "Nexus cannot read secrets, $level" "$(may get secrets $level)$(may list secrets $level)" nono
done
for place in default kube-system; do
  try "Nexus cannot touch $place" "$(may create jobs.batch -n $place)$(may delete pods -n $place)$(may list pods -n $place)" nonono
done
try "Nexus is not the owner of Kubernetes" "$(may '*' '*' --all-namespaces)" no
rules=$(kube -n nexus-jobs get networkpolicy -o 'jsonpath={range .items[*]}{.spec}{"\n"}{end}' 2>&1)
try "The code of people is closed to the network" "$(grep '"podSelector":{}' <<<"$rules" | grep '"Ingress"' | grep '"Egress"' |
  grep -vcE '"(in|e)gress":' || true)" 1
# A Pod as the VS Code of a person, that tries to reach everything.
kube -n nexus-editors delete pod check --ignore-not-found >/dev/null
here=$(sed -n 's/^NEXUS_SERVER_ADDRESS=//p' /run/nexus/settings) base=$(sed -n 's/^NEXUS_DB_HOST=//p' /run/nexus/settings)
mlflow=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' nexus-mlflow-1)
kube apply -f - >/dev/null <<YAML
apiVersion: v1
kind: Pod
metadata: { name: check, namespace: nexus-editors }
spec:
  restartPolicy: Never
  automountServiceAccountToken: false
  nodeSelector: { nexus/editors: "yes" }
  dnsPolicy: None
  dnsConfig: { nameservers: [169.254.169.253] }
  securityContext: { runAsNonRoot: true, runAsUser: 1000, seccompProfile: { type: RuntimeDefault } }
  containers:
    - name: check
      image: $(sed -n 's/^NEXUS_IMAGES=//p' /run/nexus/settings):editor-$(cat /opt/nexus/version)
      securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL] } }
      args: ["$here:80", "pypi.org:443", "$here:8080", "$here:6443", "$here:10250", "$here:22", "$base:5432", "$mlflow:5000", "169.254.169.254:80"]
      command:
        - python
        - -c
        - |
          import socket, sys, time
          time.sleep(3)  # the rules arrive a moment after the Pod
          for one in sys.argv[1:]:
              host, port = one.split(":")
              try:
                  socket.create_connection((host, int(port)), timeout=3).close()
                  print("yes", end="")
              except OSError:
                  print("no", end="")
YAML
for _ in $(seq 45); do
  case "$(kube -n nexus-editors get pod check -o 'jsonpath={.status.phase}')" in Succeeded | Failed) break ;; esac
  sleep 2
done
try "VS Code reaches the API and the internet, and nothing else of ours" "$(kube -n nexus-editors logs check 2>&1)" yesyesnonononononono
kube -n nexus-editors delete pod check --wait=false >/dev/null
name=$(sed -n 's/^NEXUS_ORGANIZATION=//p' /run/nexus/settings)
for folder in files/$name-nexus-dev-{bronze,silver,gold,ml} long-jobs; do
  try "The folder of S3 ${folder#files/"$name"-}" "$(mountpoint -q "/srv/nexus/$folder" && echo open || echo closed)" open
done
try "Nexus writes in those of the data" "$(docker exec nexus-api-1 grep -cE " /data/$name-nexus-dev-(bronze|silver|gold|ml) nfs" /proc/mounts)" 4
exit $failed
THERE
)" || failed=1
  [ $failed = 0 ] || stop "Something does not work."
  say "Everything works: $url"
}

status() {
  local state
  state=$(machine_state)
  say "The machine: $state. The address: $(output url)"
  say "The machine of the long trainings: $(machine_state long_machine || echo unknown)"
  [ "$state" = running ] || return 0
  answers || { say "It is still starting."; return 0; }
  on_server 120 "docker ps --format '{{.Names}}: {{.Status}}'; echo; journalctl -u nexus -u nexus-sleep -n 25 --no-pager -o cat; echo; echo Trainings:; k3s kubectl -n nexus-jobs get pods -o wide; echo; echo VS Code:; k3s kubectl -n nexus-editors get pods; echo; echo Running now:; $NEXUS_SH busy"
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

seed() { on_server 1800 "$NEXUS_SH seed ${1:+--for $1}"; }

case "${1:-}" in
  install | check | prepare | plan | apply | publish | status | tools) "$1" ;;
  test) test_it ;;
  seed)
    [ -z "${2:-}" ] || [[ "$2" =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$ ]] || stop "That is not an email: $2"
    seed "${2:-}"
    ;;
  account)
    [[ "${2:-}" =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$ ]] || stop "Say the email of the person."
    on_server 120 "docker exec nexus-api-1 python -m nexus_api.let_in $2" || stop "It was not done."
    ;;
  on) turn_on && on_server 5400 "systemctl start nexus; systemctl is-active nexus" ;;
  off) turn_off ;;
  stay) [[ "${2:-}" =~ ^[0-9]+$ ]] || stop "Say how many hours."; on_server 60 "$NEXUS_SH stay $2" ;;
  *) sed -n '2,18p' "$0" && exit 1 ;;
esac
