# Keys of AWS for the API's container: one hour long, and only of two roles. One can ask Claude and
# write down speech; the other can send mail. The profiles of this computer are never inside the
# container. Used by dev.sh, from the root of the repository. Without a role in .env, that part of
# Nexus is not connected.
KEYS=.assistant-keys
mkdir -p "$KEYS" && chmod 700 "$KEYS"

from_env() { sed -n "s/^$1=//p" .env | tail -1; }

# into FILE: writes inside the same file. Never replace it (mv) nor delete it: with Docker Desktop, a
# container that already read it goes on seeing the old one, and the assistant stops after an hour.
into() { (umask 077 && cat >"$KEYS/$1"); }

# new_keys ASSISTANT keys.json: of the role NEXUS_ASSISTANT_ROLE, to that file
new_keys() {
  local keys
  keys=$(aws sts assume-role --profile "$(from_env "NEXUS_$1_PROFILE")" \
    --role-arn "$(from_env "NEXUS_$1_ROLE")" --role-session-name nexus-local \
    --query 'Credentials.{Version:`1`,AccessKeyId:AccessKeyId,SecretAccessKey:SecretAccessKey,SessionToken:SessionToken,Expiration:Expiration}' \
    --output json) && [ -n "$keys" ] && into "$2" <<<"$keys"
}

keep_assistant_keys() {
  cat >"$KEYS/config" <<'CONFIG'
[default]
region = us-west-2
credential_process = cat /aws/keys.json
[profile mail]
region = us-west-2
credential_process = cat /aws/mail.json
CONFIG
  local parts=()
  [ -z "$(from_env NEXUS_ASSISTANT_ROLE)" ] || parts+=("ASSISTANT keys.json")
  [ -z "$(from_env NEXUS_MAIL_ROLE)" ] || parts+=("MAIL mail.json")
  [ ${#parts[@]} -gt 0 ] || return 0
  local part
  for part in "${parts[@]}"; do
    # shellcheck disable=SC2086 # two words: the role and its file
    if new_keys $part; then
      echo "Connected to AWS for ${part%% *}, with keys of one hour, renewed while this runs."
    else
      echo "No keys of AWS for ${part%% *}: sign in to AWS and start again. The rest works."
    fi
  done
  # It looks every minute at how old they are, and not only every 40: the computer can sleep, or
  # AWS not answer once, and the assistant would stay without keys until the next time.
  while sleep 60; do
    for part in "${parts[@]}"; do
      [ -n "$(find "$KEYS/${part##* }" -mmin -40 2>/dev/null)" ] && continue
      # shellcheck disable=SC2086
      new_keys $part 2>/dev/null || echo "No new keys of AWS for ${part%% *}: sign in to AWS."
    done
  done &
  KEEPER=$!
}

forget_assistant_keys() {
  [ -z "${KEEPER:-}" ] || kill "$KEEPER" 2>/dev/null || true
  local file
  for file in keys.json mail.json; do
    [ ! -e "$KEYS/$file" ] || { into "$file" <<<"{}" && touch -t 197001010000 "$KEYS/$file"; }
  done
}
