#!/usr/bin/env bash
# What the server of AWS promises, with a pretend Docker, AWS, Kubernetes and Terraform: it never turns
# off in its hours nor while something is running, it does when nothing is, the machine of the long
# trainings is on only while one needs it, a person has to say yes to what costs money, and one
# command installs everything from a fresh clone.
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

# --- The machine of the long trainings ----------------------------------------------
mkdir -p "$FOLDER/long" "$FOLDER/etc"
export RUNNING=$FOLDER/running PODS=$FOLDER/pods MACHINE=$FOLDER/machine
cat >"$FOLDER/bin/k3s" <<'K3S'
#!/usr/bin/env bash
echo "k3s $*" >>"$SAID"
case "$*" in
  "crictl ps"*) [ ! -f "$RUNNING.fails" ] && cat "$RUNNING" ;;
  *"get pods"*) cat "$PODS" ;;
esac
K3S
cat >"$FOLDER/bin/aws" <<'AWS'
#!/usr/bin/env bash
echo "aws $*" >>"$SAID"
case "$*" in *describe-instances*) cat "$MACHINE" ;; esac
AWS
printf '#!/usr/bin/env bash\n' >"$FOLDER/bin/sync"
chmod +x "$FOLDER/bin/"*

long_looks() { # TIMES
  local _
  for _ in $(seq "$1"); do NEXUS_RUN=$FOLDER/long bash deploy/server/long.sh sleep >"$FOLDER/out" 2>&1; done
}
long_again() { : >"$SAID"; rm -f "$FOLDER/long/"* "$RUNNING.fails"; : >"$RUNNING"; }

long_again && echo 599.0 1.0 >"$FOLDER/uptime" && long_looks 5
! is_off || wrong "the long machine turned off before its first ten minutes"
echo 600.0 1.0 >"$FOLDER/uptime" && long_looks 2
! is_off || wrong "the long machine did not look three times"
long_looks 1
is_off || wrong "the long machine stayed on with nothing to do"
long_again && echo 900000.0 1.0 >"$FOLDER/uptime" && echo container >"$RUNNING" && long_looks 50
! is_off || wrong "the long machine cut a training"
long_again && long_looks 2 && echo container >"$RUNNING" && long_looks 1 && : >"$RUNNING" && long_looks 2
! is_off || wrong "the long machine did not begin to count again after a training"
long_looks 1
is_off || wrong "the long machine stayed on when its training ended"
long_again && touch "$RUNNING.fails" && long_looks 29
! is_off || wrong "the long machine turned off without knowing what is running"
long_looks 1
is_off || wrong "the long machine stayed on for ever without Kubernetes"

machines() { : >"$SAID" && bash deploy/server/nexus.sh machines >"$FOLDER/out" 2>&1; }
turned_on() { grep -q 'aws ec2 start-instances --instance-ids i-long' "$SAID"; }
echo NEXUS_LONG_MACHINE=i-long >>"$FOLDER/run/settings"
printf ' short-1\n short-2\n' >"$PODS" && echo stopped >"$MACHINE" && machines
! turned_on || wrong "the long machine turned on for a short training"
: >"$PODS" && machines
! turned_on || wrong "the long machine turned on for nothing"
printf ' short-1\nyes long-1\n' >"$PODS" && machines
turned_on || wrong "the long machine did not turn on for a training that waits"
grep -q 'get pods --field-selector=status.phase=Pending' "$SAID" || wrong "it does not look only at who waits"
for state in running pending stopping; do
  echo $state >"$MACHINE" && machines
  ! turned_on || wrong "it asked for a machine that is $state"
done
echo stopped >"$MACHINE" && machines && machines
turned_on || wrong "the long machine did not turn on again after a failure"
machines
! turned_on || wrong "a training that never begins turns its machine on for ever"
printf 'yes long-1\nyes long-2\n' >"$PODS" && machines
turned_on || wrong "a training that never begins stops the others"
mv "$FOLDER/run/settings" "$FOLDER/run/later" && echo stopped >"$MACHINE" && machines && mv "$FOLDER/run/later" "$FOLDER/run/settings"
! turned_on || wrong "it turned on a machine before Nexus started"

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

# --- Everything, from a fresh clone, with one command ----------------------------------
# A copy of what git has, without the choices of this computer, and a pretend account of AWS that
# remembers what was created. There is no network, and nothing waits.
CLONE=$FOLDER/clone
export ACCOUNT=$FOLDER/account TMPDIR=$FOLDER/saved
mkdir -p "$CLONE" "$ACCOUNT" "$TMPDIR"
tar -c --exclude=.terraform --exclude=terraform.tfvars --exclude='*.auto.tfvars' --exclude='*.tfstate*' \
  --exclude=backend.hcl .gitignore docker-compose.yml deploy scripts infra docs/costs.md | tar -x -C "$CLONE"
mkdir -p "$CLONE/deploy/kubernetes/k3s" && touch "$CLONE/deploy/kubernetes/k3s/kustomization.yaml"
in_clone() { git -C "$CLONE" -c user.name=test -c user.email=test@nexus.example -c commit.gpgsign=false "$@"; }
printf '#!/usr/bin/env bash\necho maps >>"$SAID"\nmkdir -p portal/public/maps && touch portal/public/maps/streets.pmtiles\n' >"$CLONE/scripts/maps.sh"
in_clone init -q && in_clone add -A && in_clone commit -qm "a clone" --no-verify

cat >"$FOLDER/bin/terraform" <<'TERRAFORM'
#!/usr/bin/env bash
echo "terraform $*" >>"$SAID"
stack=$(basename "${1#-chdir=}")
plan=$(tr ' ' '\n' <<<"$*" | grep -m1 'tfplan$' | sed 's/^-out=//')
case "$*" in
  version*) echo '  "terraform_version": "1.11.0",' ;;
  *" init "*) [[ "$*" == *-lockfile=readonly* ]] || exit 1 ;;
  *bootstrap*apply*) touch "$ACCOUNT/bucket" ;;
  *" plan "*)
    [ -f "$ACCOUNT/bucket" ] && echo "$stack" >"$plan" || exit 1
    echo "the whole plan of the $stack"
    [ "$stack" != server ] || cp infra/terraform/stacks/server/*.tfvars "$ACCOUNT/"
    [[ "$*" == *-detailed-exitcode* ]] || exit 0
    [ ! -f "$ACCOUNT/$stack" ] || [ -f "$ACCOUNT/breaks" ] || exit 0
    exit 2 ;;
  *" show -json "*)
    echo '{"planned_values":{"outputs":{"env":{"sensitive":false},"parameters":{"sensitive":false,"type":"string","value":"/path"},"role":{"sensitive":false,"type":"string","value":"role-of-'"$stack"'"},"sender":{"sensitive":false,"type":"string","value":"from@company.test"}},"root_module":{"resources":[{"values":{"role":"another"}}]}}}' ;;
  *" show "*)
    if [ -f "$ACCOUNT/breaks" ]; then
      printf '  # aws_db_instance.this must be replaced\nPlan: 1 to add, 0 to change, 1 to destroy.\n'
    else echo "Plan: 10 to add, 0 to change, 0 to destroy."; fi ;;
  *" apply "*) [ "$(cat "$plan")" = "$stack" ] && [ ! -f "$ACCOUNT/$stack.fails" ] && touch "$ACCOUNT/$stack" ;;
  *" output -raw url") echo https://nexus.test ;;
  *" output -raw editor_url") echo https://code.test ;;
  *" output -raw images") echo registry.test/nexus ;;
  *" output "*) echo "${*: -1}" ;;
esac
TERRAFORM
cat >"$FOLDER/bin/docker" <<'DOCKER'
#!/usr/bin/env bash
echo "docker $*" >>"$SAID"
case "$*" in
  "compose version"*) echo 2.30.0 ;;
  "manifest inspect"*) exit 1 ;;
  login*) cat >/dev/null ;;
  *--output*) mkdir -p "$(sed 's/.*--output \([^ ]*\) .*/\1/' <<<"$*")/assets" ;;
esac
DOCKER
cat >"$FOLDER/bin/aws" <<'AWS'
#!/usr/bin/env bash
echo "aws $*" >>"$SAID"
case "$*" in
  --version) echo aws-cli/2.0.0 ;;
  *get-caller-identity*Account*) echo 000000000000 ;;
  *head-bucket*) [ -f "$ACCOUNT/bucket" ] ;;
  *describe-instances*State*long_machine* | *describe-instances*long_machine*) echo stopped ;;
  *describe-instances*PublicIp*) echo 203.0.113.9 ;;
  *describe-instances*) echo running ;;
  *describe-instance-information*) echo Online ;;
  *send-command*)
    sed 's/.*"echo \([^ ]*\) .*/\1/' <<<"$*" | base64 -d | tee "$ACCOUNT/command" | sed 's/^/there: /' >>"$SAID"
    echo id ;;
  *get-command-invocation*Status*)
    if [ ! -f "$ACCOUNT/person" ] && grep -q 'seed --for' "$ACCOUNT/command"; then echo Failed; else echo Success; fi ;;
  *"s3 sync"*/server\ *) rm -rf "$ACCOUNT/programs" && cp -R "$3" "$ACCOUNT/programs" ;;
esac
AWS
cat >"$FOLDER/bin/curl" <<'CURL'
#!/usr/bin/env bash
case "$*" in
  *checkip*) echo 198.51.100.7 ;;
  *Upgrade*) printf 101 ;;
  *http://203*) printf 000 ;;
  *https://code.test/enter*) printf 405 ;;
  *https://code.test/*) printf 403 ;;
  *http_code*api/projects*) printf 401 ;;
  *http_code*) printf 200 ;;
  *) printf '{"status":"ok","environment":"dev"}' ;;
esac
CURL
printf '#!/usr/bin/env bash\n' >"$FOLDER/bin/sleep"
chmod +x "$FOLDER/bin/"*

# A terminal where a person writes these lines and then leaves, so it can never wait for more.
cat >"$FOLDER/person.py" <<'PERSON'
import os, pty, sys
child, screen = pty.fork()
if child == 0:
    os.execvp(sys.argv[2], sys.argv[2:])
os.write(screen, sys.argv[1].encode().decode("unicode_escape").encode() + b"\x04" * 20)
while True:
    try:
        seen = os.read(screen, 65536)
    except OSError:
        break
    if not seen:
        break
    sys.stdout.buffer.write(seen)
sys.exit(os.waitstatus_to_exitcode(os.waitpid(child, 0)[1]))
PERSON
unset NEXUS_EMAIL_DOMAINS NEXUS_ORGANIZATION NEXUS_ALERT_EMAIL NEXUS_ALLOWED_CIDRS NEXUS_MAIL_SENDER \
  NEXUS_CONNECT_ASSISTANT NEXUS_CONNECT_MAIL AWS_PROFILE
writes() { # what the person writes, command of server.sh...
  local lines=$1
  shift
  : >"$SAID"
  (cd "$CLONE" && python3 "$FOLDER/person.py" "$lines" bash scripts/server.sh "$@") >"$FOLDER/out" 2>&1
}
stacks=$CLONE/infra/terraform/stacks
applied() { grep -q 'terraform .*stacks.* apply' "$SAID"; }
choice() { grep -qxF "$2" "$stacks/$1" || wrong "$1 does not say: $2"; }

# Without a terminal nothing begins.
: >"$SAID"
(cd "$CLONE" && yes yes 2>/dev/null | python3 -c '
import os
os.setsid()
os.execvp("bash", ["bash", "scripts/server.sh", "install"])') >"$FOLDER/out" 2>&1 && wrong "a program installed Nexus"
grep -q "A person has to run this" "$FOLDER/out" || wrong "install does not say that it needs a person"
[ ! -s "$SAID" ] || wrong "install did something without a person"

# A change without a commit, or a version without its Kubernetes, stops it before it costs money.
touch "$CLONE/new-file" && writes 'yes\n' install && wrong "it began with a change that cannot be published"
rm "$CLONE/new-file" && mv "$CLONE/deploy/kubernetes" "$FOLDER/kubernetes" && in_clone commit -qam "without it"
writes '' publish && wrong "it published without Kubernetes"
grep -q "has no deploy/kubernetes" "$FOLDER/out" || wrong "it does not say that Kubernetes is missing"
mv "$FOLDER/kubernetes" "$CLONE/deploy/" && in_clone add -A && in_clone commit -qm "with it"

# The first time: the bucket, seven answers (two wrong ones are asked again), and no to the plan.
writes 'yes\n@company\ncompany.test\nBad Name\ncompany\nYou@company.test\n\n\n\n\nno\n' install && wrong "it went on after a no"
! applied || wrong "it was applied after a no"
grep -qx maps "$SAID" || wrong "it did not bring the street map"
choice server/terraform.tfvars 'email_domains = "company.test"'
choice server/terraform.tfvars 'organization = "company"'
choice server/terraform.tfvars 'alert_email = "you@company.test"'
choice server/terraform.tfvars 'allowed_cidrs = ["198.51.100.7/32"]'
choice mail/terraform.tfvars 'sender = "you@company.test"'
[ -f "$stacks/assistant/terraform.tfvars" ] || wrong "the assistant is not connected"
[ -z "$(in_clone status --porcelain)" ] || wrong "git sees the choices"
for stack in assistant mail server; do
  grep -q "the whole plan of the $stack" "$FOLDER/out" || wrong "it asked for a yes without showing the plan of the $stack"
done
# The price is written in one page. What install says, and the guides, follow it.
month=$(grep '^| \*\*Now' docs/costs.md | grep -oE '\$[0-9]+' | tr -d '$')
[ -n "$month" ] || wrong "docs/costs.md does not say what the plan of now costs"
grep -q "costs about \$$month a month" "$FOLDER/out" || wrong "it does not say what it costs"
for page in docs/deploy.md .github/skills/deploy-nexus/SKILL.md infra/terraform/README.md; do
  grep -qi "about \$$month a month" $page || wrong "$page does not say that it costs \$$month a month"
done

# The roles go to the server before they exist, and nobody copies them.
for line in 'assistant_role = "role-of-assistant"' 'assistant_parameters = "/path"' 'mail_role = "role-of-mail"' 'mail_from = "from@company.test"'; do
  grep -qxF "$line" "$ACCOUNT/roles.auto.tfvars" || wrong "the plan of the server did not get: $line"
done

# Cut in the middle: the next time asks only for the yes, and goes on with what is missing.
cp "$stacks/server/terraform.tfvars" "$FOLDER/before" && touch "$ACCOUNT/server.fails"
writes 'yes\n' install && wrong "it went on after an apply that failed"
[ -f "$ACCOUNT/mail" ] && [ ! -f "$ACCOUNT/server" ] || wrong "the pretend account is not as it should be"
rm "$ACCOUNT/server.fails"
writes 'yes\n' install || wrong "it did not go on where it stopped"
cmp -s "$stacks/server/terraform.tfvars" "$FOLDER/before" || wrong "it changed an answer"
! grep -q 'stacks/mail apply' "$SAID" || wrong "it applied again what was ready"
[ "$(grep -c 'terraform .*stacks/server apply' "$SAID")" = 1 ] || wrong "the server was not created"
[ -z "$(ls "$TMPDIR")" ] || wrong "it left files behind: $(ls "$TMPDIR")"
grep -q "Nexus is ready: https://nexus.test" "$FOLDER/out" || wrong "it does not say the address"
grep -q "scripts/server.sh seed you@company.test" "$FOLDER/out" || wrong "it does not say how to add the person"
grep -q 'there: .*nexus.sh seed $' "$SAID" || wrong "the sample project was not made without the person"
for file in docker-compose.yml version scripts/db-setup.sh deploy/kubernetes/k3s/kustomization.yaml \
  deploy/kubernetes/editors/kustomization.yaml deploy/server/{compose.yml,nexus.sh,cluster.sh,long.sh} deploy/server/units/k3s-agent.service; do
  [ -f "$ACCOUNT/programs/$file" ] || wrong "$file was not published"
done

for part in api runner airflow mlflow seed editor gate; do
  grep -q "docker push --quiet registry.test/nexus:$part-" "$SAID" || wrong "the image $part was not published"
done
grep -q "there: docker inspect .*nexus-api-1 | grep -q ':api-$(cat "$ACCOUNT/programs/version")\$'" "$SAID" ||
  wrong "it says that a version is on without looking"
for file in infra/terraform/stacks/server/first-boot{,-long}.sh.tftpl; do
  ! grep "s3 sync" "$file" | grep -qv -- "--exact-timestamps" || wrong "a new version of the same size would not arrive: $file"
done

writes '' account 'you@company.test; reboot' && wrong "it accepts orders in place of an email"
writes '' account you@company.test || wrong "it does not let the person in"
grep -q 'there: .*nexus_api.let_in you@company.test$' "$SAID" || wrong "the server was not asked to let the person in"

# When all is there it asks nothing at all, and adds the person who has an account by now.
touch "$ACCOUNT/person"
writes '' install || wrong "it asked something again"
! applied || wrong "it applied something when nothing changed"
! grep -qx maps "$SAID" || wrong "it brought the street map again"
! grep -q "scripts/server.sh seed" "$FOLDER/out" || wrong "it asks for a person who is already there"

# What would be destroyed or replaced stops it, also with a yes, and leaves no plan to apply.
touch "$ACCOUNT/breaks"
writes 'yes\nyes\n' install && wrong "it went on when something is replaced"
! applied || wrong "it replaced something"
grep -q "aws_db_instance.this must be replaced" "$FOLDER/out" || wrong "it does not say what is replaced"
! grep -q "Write yes" "$FOLDER/out" || wrong "it offered to replace something"
[ -z "$(ls "$TMPDIR")" ] || wrong "it left a plan that destroys"
rm "$ACCOUNT/breaks"

# A role that a person wrote stays, and that part is not touched. Neither is one that is not wanted.
echo 'assistant_parameters = "/mine"' >>"$stacks/server/terraform.tfvars" && writes '' plan
grep -q assistant_role "$ACCOUNT/roles.auto.tfvars" && ! grep -q '"/path"' "$ACCOUNT/roles.auto.tfvars" ||
  wrong "it wrote over a value of the person"
printf 'mail_role = "mine"' >>"$stacks/server/terraform.tfvars" && rm "$stacks/assistant/terraform.tfvars"
export NEXUS_CONNECT_ASSISTANT=no
writes '' prepare || wrong "an answer of the environment was asked"
choice server/terraform.tfvars 'mail_role = "mine"'
choice server/terraform.tfvars 'assistant_role = ""'
writes '' plan || wrong "plan alone does not work"
! grep -qE 'stacks/(mail|assistant) ' "$SAID" || wrong "it touched a part that is not its own"
! grep -q '=' "$ACCOUNT/roles.auto.tfvars" || wrong "it wrote a role over the one of the person"

# Every answer from the environment, and the wrong ones refused, one by one.
rm "$stacks/server/terraform.tfvars" "$stacks/mail/terraform.tfvars"
export NEXUS_EMAIL_DOMAINS=company.test,other.test NEXUS_ORGANIZATION=company NEXUS_ALERT_EMAIL=you@company.test \
  NEXUS_ALLOWED_CIDRS='192.0.2.0/24, 198.51.100.7' NEXUS_CONNECT_MAIL=yes NEXUS_MAIL_SENDER=nexus@company.test
for bad in NEXUS_EMAIL_DOMAINS=company NEXUS_ORGANIZATION=-company NEXUS_ORGANIZATION=fourteenletter NEXUS_ALERT_EMAIL=you \
  NEXUS_ALLOWED_CIDRS=0.0.0.0/0 NEXUS_ALLOWED_CIDRS=10.0.0.0/7 NEXUS_ALLOWED_CIDRS=192.0.2.256 NEXUS_ALLOWED_CIDRS=::1/128 \
  NEXUS_CONNECT_ASSISTANT=maybe 'NEXUS_MAIL_SENDER=a"b@company.test'; do
  (export "${bad?}" && writes '' prepare) && wrong "it accepted $bad"
  grep -q "${bad%%=*} is not right" "$FOLDER/out" || wrong "it does not say what is wrong with $bad"
  rm -f "$stacks/server/terraform.tfvars" "$stacks/mail/terraform.tfvars"
done
cp "$stacks/server/terraform.tfvars.example" "$stacks/server/terraform.tfvars" # as an older prepare left it
writes '' prepare || wrong "the answers of the environment are not enough"
choice server/terraform.tfvars 'allowed_cidrs = ["192.0.2.0/24", "198.51.100.7/32"]'
choice server/terraform.tfvars 'email_domains = "company.test,other.test"'
choice mail/terraform.tfvars 'sender = "nexus@company.test"'
choice mail/terraform.tfvars 'test_receivers = ["you@company.test"]'
sed -i.old 's/you@company.test/you@example.com/' "$stacks/server/terraform.tfvars" && rm "$stacks/server/terraform.tfvars.old"
writes '' prepare && wrong "it took a value of the example as an answer"
# The rule of the short name is written twice: here and in Terraform.
grep -qF '^[a-z0-9][a-z0-9-]{0,12}$' infra/terraform/stacks/server/variables.tf &&
  grep -qF '^[a-z0-9][a-z0-9-]{0,12}$' scripts/server.sh || wrong "Terraform has another rule for the short name"

# "status" also speaks of the other machine and its trainings.
writes '' status || wrong "status does not work"
grep -q "The machine of the long trainings: stopped" "$FOLDER/out" || wrong "status does not say if the long machine is on"
grep -q 'there: .*-n nexus-jobs get pods' "$SAID" || wrong "status does not show the trainings"
# AWS takes the address of a machine that is off. Terraform must not want to make it again for that.
for file in machine long; do
  grep -q 'ignore_changes = .*associate_public_ip_address' "infra/terraform/stacks/server/$file.tf" ||
    wrong "a machine that is off would be made again: $file.tf"
done

echo "The server turns off only when nothing is running, only a person accepts what costs money, and one command installs it."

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
