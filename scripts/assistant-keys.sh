# Keys of the assistant for the API's container: one hour long, and only of the role that can ask
# Claude and write down speech. The profiles of this computer are never inside the container.
# Used by dev.sh, from the root of the repository. Without NEXUS_ASSISTANT_ROLE it does nothing.
KEYS=.assistant-keys
mkdir -p "$KEYS" && chmod 700 "$KEYS"

from_env() { sed -n "s/^$1=//p" .env | tail -1; }

new_assistant_keys() {
  aws sts assume-role --profile "$(from_env NEXUS_ASSISTANT_PROFILE)" \
    --role-arn "$(from_env NEXUS_ASSISTANT_ROLE)" --role-session-name nexus-local \
    --query 'Credentials.{Version:`1`,AccessKeyId:AccessKeyId,SecretAccessKey:SecretAccessKey,SessionToken:SessionToken,Expiration:Expiration}' \
    --output json >"$KEYS/new" && chmod 600 "$KEYS/new" && mv "$KEYS/new" "$KEYS/keys.json"
}

keep_assistant_keys() {
  printf '[default]\nregion = us-west-2\ncredential_process = cat /aws/keys.json\n' >"$KEYS/config"
  [ -n "$(from_env NEXUS_ASSISTANT_ROLE)" ] || return 0
  if new_assistant_keys; then
    echo "The assistant is connected with keys of one hour, renewed while this runs."
  else
    echo "The assistant has no keys: sign in to AWS and start again. The rest of Nexus works."
  fi
  while sleep 2400; do new_assistant_keys || true; done &
  KEEPER=$!
  trap 'kill "$KEEPER" 2>/dev/null; rm -f "$KEYS/keys.json"' EXIT
}
