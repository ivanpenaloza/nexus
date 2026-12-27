# Keys of AWS for the API's container: one hour long, and only of two roles. One can ask Claude and
# write down speech; the other can send mail. The profiles of this computer are never inside the
# container. Used by dev.sh, from the root of the repository. Without a role in .env, that part of
# Nexus is not connected.
KEYS=.assistant-keys
mkdir -p "$KEYS" && chmod 700 "$KEYS"

from_env() { sed -n "s/^$1=//p" .env | tail -1; }

# new_keys ASSISTANT keys.json: of the role NEXUS_ASSISTANT_ROLE, to that file
new_keys() {
  aws sts assume-role --profile "$(from_env "NEXUS_$1_PROFILE")" \
    --role-arn "$(from_env "NEXUS_$1_ROLE")" --role-session-name nexus-local \
    --query 'Credentials.{Version:`1`,AccessKeyId:AccessKeyId,SecretAccessKey:SecretAccessKey,SessionToken:SessionToken,Expiration:Expiration}' \
    --output json >"$KEYS/new" && chmod 600 "$KEYS/new" && mv "$KEYS/new" "$KEYS/$2"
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
  while sleep 2400; do
    # shellcheck disable=SC2086
    for part in "${parts[@]}"; do new_keys $part || true; done
  done &
  KEEPER=$!
  trap 'kill "$KEEPER" 2>/dev/null; rm -f "$KEYS/keys.json" "$KEYS/mail.json"' EXIT
}
