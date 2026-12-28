#!/usr/bin/env bash
# Can Nexus run on this computer? It looks, and changes nothing. See docs/deploy.md.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

MISSING=0
ok() { printf 'ok        %s\n' "$1"; }
missing() { printf 'MISSING   %s: %s\n' "$1" "$2"; MISSING=1; }
warn() { printf 'careful   %s: %s\n' "$1" "$2"; }

if command -v git >/dev/null; then ok "Git"; else missing "Git" "install it"; fi

if ! command -v docker >/dev/null; then
  missing "Docker" "install it"
elif ! memory=$(docker info --format '{{.MemTotal}}' 2>/dev/null) || [ "${memory:-0}" = 0 ]; then
  missing "Docker" "it is installed, but it does not answer. Start it"
else
  ok "Docker"
  gigas=$((memory / 1000000000))
  if [ $gigas -ge 10 ]; then ok "Memory for Docker: $gigas GB"
  elif [ $gigas -ge 6 ]; then warn "Memory for Docker" "$gigas GB. It works for one person without VS Code; 10 GB are better"
  else missing "Memory for Docker" "$gigas GB, and it needs 6 at the very least"; fi
  if version=$(docker compose version --short 2>/dev/null | tr -d v) &&
    [ "$(printf '2.24\n%s\n' "$version" | sort -V | head -1)" = 2.24 ]; then
    ok "docker compose $version"
  else missing "docker compose" "it needs 2.24 or newer. Update Docker"; fi
fi

free=$(($(df -Pk . | awk 'END { print $4 }') / 1000000))
if [ $free -ge 30 ]; then ok "Free on the disk: $free GB"
elif [ $free -ge 15 ]; then warn "Free on the disk" "$free GB. 30 are better"
else missing "Free on the disk" "$free GB, and it needs 15 at the very least"; fi

case "$(uname -s)-$(pwd -P)" in
  Linux-/mnt/[a-z]/*) missing "The folder" "it is on the disk of Windows, where Nexus is very slow. Clone it inside Ubuntu, as in ~/nexus" ;;
  Linux-* | Darwin-*) ok "The folder" ;;
  *) missing "The system" "on Windows, do everything inside WSL2 with Ubuntu" ;;
esac

# Only a port that something else uses: Nexus itself may be running.
ours=$(docker ps --filter label=com.docker.compose.project=nexus --format '{{.Ports}}' 2>/dev/null)
for port in 5180 8180 8280 8281 5280; do
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null && [[ "$ours" != *":$port->"* ]]; then
    missing "Port $port" "another program uses it. Close it"
  fi
done

# Each answer of any kind means that the network lets it through.
reach() { # necessary or optional, address, what it is for
  local why
  if why=$(curl -sS -o /dev/null -m 15 "https://$2" 2>&1); then printf 'ok        %s\n' "$2"
  elif [ "$1" = necessary ]; then printf 'MISSING   %s: closed, and it is needed for %s. %s\n' "$2" "$3" "$why"
  else printf 'careful   %s: closed. Without it there is no %s\n' "$2" "$3"; fi
}
export -f reach
places=$(
  while IFS='|' read -r kind place use; do reach "$kind" "$place" "$use" & done <<'PLACES'
necessary|registry-1.docker.io/v2/|the images
necessary|pypi.org|the Python packages
necessary|files.pythonhosted.org|the Python packages
necessary|download.pytorch.org|PyTorch
necessary|deb.debian.org|the packages of the system
necessary|registry.npmjs.org|the screens
optional|build.protomaps.com|street map
optional|github.com|VS Code in the browser
optional|open-vsx.org|VS Code in the browser
optional|prod.download.cli.kiro.dev|Kiro in the terminal of VS Code
PLACES
  wait
)
sort <<<"$places"
grep -q '^MISSING' <<<"$places" && MISSING=1

if [ $MISSING = 0 ]; then echo "This computer is ready: scripts/dev.sh"; exit 0; fi
echo "Something is missing. The places that are closed have to be opened by whoever looks after the network."
exit 1
