#!/usr/bin/env bash
# What scripts/dev.sh promises, with a pretend Docker and AWS: nothing that fails while the messages
# are shown turns off Nexus or the assistant, and Ctrl+C turns off both and leaves no keys.
set -euo pipefail
cd "$(dirname "$0")/../.."
FOLDER=$(mktemp -d)
trap 'kill "${NEXUS:-}" 2>/dev/null || true; rm -rf "$FOLDER"' EXIT
mkdir -p "$FOLDER/bin" "$FOLDER/portal/public/maps"
cp -r scripts "$FOLDER/scripts"
touch "$FOLDER/portal/public/maps/streets.pmtiles"
export SAID="$FOLDER/said"
touch "$SAID"
printf 'NEXUS_ASSISTANT_ROLE=role\nNEXUS_ASSISTANT_PROFILE=profile\n' >"$FOLDER/.env"

cat >"$FOLDER/bin/docker" <<'DOCKER'
#!/usr/bin/env bash
echo "$*" >>"$SAID"
case "$*" in
  *" ps "*) echo one ;;
  *" logs "*) [ "$(grep -c " logs " "$SAID")" -gt 1 ] || exit 2 # it fails once
    trap '' INT TERM # and then it does not end when it is asked to, as the real one
    for _ in $(seq 60); do sleep 1; done ;;
esac
DOCKER
printf '#!/usr/bin/env bash\necho "{\\"AccessKeyId\\": \\"$RANDOM$RANDOM\\"}"\n' >"$FOLDER/bin/aws"
chmod +x "$FOLDER/bin/"*

wrong() { echo "dev.sh: $1" && cat "$SAID" "$FOLDER/out" && exit 1; }
wait_for() { for _ in $(seq 100); do eval "$1" && return 0; sleep 0.1; done; wrong "$2"; }

# Its own group, as a terminal gives it, so that Ctrl+C reaches all of it.
PATH="$FOLDER/bin:$PATH" python3 -c '
import os, signal, sys
os.setsid()
signal.signal(signal.SIGINT, signal.default_int_handler)
os.execvp("bash", ["bash", sys.argv[1]])' "$FOLDER/scripts/dev.sh" >"$FOLDER/out" 2>&1 &
NEXUS=$!
wait_for '[ "$(grep -c " logs " "$SAID")" -ge 2 ]' "it ended when the messages failed"
kill -0 "$NEXUS" || wrong "it ended when the messages failed"
KEYS_FILE="$FOLDER/.assistant-keys/keys.json"
grep -q AccessKeyId "$KEYS_FILE" || wrong "the assistant lost its keys"
! grep -q " stop" "$SAID" || wrong "it stopped Nexus"

PATH="$FOLDER/bin:$PATH" bash "$FOLDER/scripts/dev.sh" >"$FOLDER/second" 2>&1 &&
  wrong "it started twice"
grep -q "already running" "$FOLDER/second" || wrong "it does not say that it is already running"
grep -q AccessKeyId "$KEYS_FILE" || wrong "a second one took the keys away"

# A container only sees the new keys if they are written inside the same file.
before=$(stat -c %i "$KEYS_FILE" && cat "$KEYS_FILE")
(cd "$FOLDER" && PATH="$FOLDER/bin:$PATH" && . scripts/assistant-keys.sh && new_keys ASSISTANT keys.json)
after=$(stat -c %i "$KEYS_FILE" && cat "$KEYS_FILE")
[ "${before%%$'\n'*}" = "${after%%$'\n'*}" ] || wrong "the keys were renewed in another file"
[ "$before" != "$after" ] || wrong "the keys were not renewed"
[ "$(stat -c %a "$KEYS_FILE")" = 600 ] || wrong "others can read the keys"

kill -INT -- "-$NEXUS"
wait_for '! kill -0 "$NEXUS" 2>/dev/null' "Ctrl+C does not end it"
grep -q "compose stop" "$SAID" || wrong "Ctrl+C left Nexus running"
! grep -q AccessKeyId "$KEYS_FILE" || wrong "Ctrl+C left the keys"
NEXUS=
echo "dev.sh keeps Nexus and the assistant on, and turns both off with Ctrl+C."
