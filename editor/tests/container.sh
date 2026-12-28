#!/usr/bin/env bash
# VS Code as the container has it: that it opens only with its password, that it completes with the
# libraries of a training, and that it reaches nothing of Nexus but the API.
# Needs the image that scripts/dev.sh builds. NEXUS_EDITOR_IMAGE is another one to check.
set -euo pipefail
cd "$(dirname "$0")/../.."
IMAGE=${NEXUS_EDITOR_IMAGE:-nexus-editor}
NAME=nexus-editor-test-$$
FOLDER=$(mktemp -d)
trap 'docker rm --force --volumes "$NAME" >/dev/null 2>&1; rm -rf "$FOLDER"' EXIT
fail() { echo "FAILED: $1"; docker logs "$NAME" 2>&1 | tail -20; exit 1; }

# The options come from the file, so a limit taken away there fails here.
export NEXUS_MLFLOW_DB_PASSWORD=x NEXUS_MLFLOW_ADMIN_PASSWORD=x NEXUS_MLFLOW_SECRET_KEY=x \
  NEXUS_AIRFLOW_DB_PASSWORD=x NEXUS_AIRFLOW_PASSWORD=x NEXUS_AIRFLOW_JWT_SECRET=x NEXUS_ID_KEY=x \
  NEXUS_EDITOR_PASSWORD=only-for-this-test-0123456789
docker compose --profile '*' config --format json >"$FOLDER/compose.json"
mapfile -t OPTIONS < <(python3 - "$FOLDER/compose.json" <<'PY'
import json, sys
services = json.load(open(sys.argv[1]))["services"]
editor = services["editor"]
near = [name for name, one in services.items() if "editor" in (one.get("networks") or {})]
assert sorted(near) == ["api", "editor"], f"the editor can reach {near}"
assert list(editor["networks"]) == ["editor"], "the editor is in other networks"
assert set(editor["environment"]) == {"NEXUS_API", "NEXUS_EDITOR_PASSWORD"}, "it is told too much"
assert [one["target"] for one in editor["volumes"]] == ["/home/nexus"], "it sees other files"
assert all(one["host_ip"] == "127.0.0.1" for one in editor["ports"]), "others can open it"
assert not services["db"].get("ports"), "Docker Desktop would let it reach the database"
assert editor["read_only"] and editor["cap_drop"] == ["ALL"]
print("--init\n--read-only\n--cap-drop=ALL")
for option in editor["security_opt"]:
    print(f"--security-opt={option}")
for place in editor["tmpfs"]:
    print(f"--tmpfs={place}")
print(f"--pids-limit={editor['pids_limit']}")
print(f"--memory={editor['mem_limit']}")
PY
)
# The image says that it belongs to the project "nexus". Without another label, Docker Compose takes
# this container for one of the Nexus that is running, and can fail when it ends.
docker run --detach --name "$NAME" --label com.docker.compose.project=nexus-tests "${OPTIONS[@]}" \
  --network none --volume /home/nexus \
  --env NEXUS_API=http://api:8000 --env NEXUS_EDITOR_PASSWORD "$IMAGE" >/dev/null
inside() { docker exec "$NAME" "$@"; }
starts() {
  for _ in $(seq 60); do
    if inside curl -fs http://localhost:8080/healthz >/dev/null 2>&1; then return 0; fi
    sleep 0.5
  done
  return 1
}
starts || fail "VS Code did not start"

login() { inside curl -s -o /dev/null -w '%{http_code}' --data-urlencode "password=$1" \
  'http://localhost:8080/login?to=/?folder=/home/nexus/work'; }
[ "$(inside curl -s -o /dev/null -w '%{http_code}' http://localhost:8080/)" = 302 ] || fail "it opens without a password"
[ "$(login "$NEXUS_EDITOR_PASSWORD")" = 302 ] || fail "its password does not open it"
[ "$(login wrong)" = 200 ] || fail "another password opens it"
[ "$(inside curl -s -o /dev/null -w '%{http_code}' http://localhost:8090/state)" = 401 ] || fail "the door is open"

[ "$(inside id -u)" = 1000 ] || fail "it runs as another user"
if inside touch /opt/nexus/x 2>/dev/null; then fail "the image can be changed"; fi
if inside sh -c 'tr "\0" "\n" </proc/$(pgrep -of code-server)/environ' | grep -q '^PYTHONPATH='; then
  fail "the terminal would import what is only for the program beside VS Code"
fi

# VS Code has our corrections (editor/fix_vscode.py), and an address that no browser has kept.
docker exec --interactive "$NAME" python - <<PY || fail "New File does nothing, or browsers would keep the VS Code of before"
import json, sys
from pathlib import Path
$(cat editor/fix_vscode.py | sed '/^if __name__/,$d; /^from __future__/d')
vscode = Path("/usr/lib/code-server/lib/vscode")
text = (vscode / WORKBENCH).read_text(encoding="utf-8")
for _, texts in FIXES:
    for before, after in texts:
        assert after in text and text.count(before) == after.count(before), before
mark = json.loads((vscode / "product.json").read_text())["commit"]
assert mark in text and mark in (vscode / "out/server-main.js").read_text(encoding="utf-8")
assert mark != json.loads(Path("/usr/lib/code-server/package.json").read_text())["commit"]
PY

# Every extension of the list is there, and the libraries are those of a training.
while IFS=@ read -r id _; do
  inside sh -c "ls -d /usr/lib/code-server/lib/vscode/extensions/$(tr '[:upper:]' '[:lower:]' <<<"$id")-*" \
    >/dev/null || fail "$id is not there"
done < <(grep -v '^#' editor/extensions.txt)
# Those with a version in the name of their folder are the ones that VS Code did not bring.
docker exec --interactive "$NAME" python - <<PY || fail "the extensions are not those of extensions.txt"
import json
from pathlib import Path
wanted = {line.lower() for line in """$(grep -v '^#' editor/extensions.txt)""".split()}
found, copilot = set(), []
for file in Path("/usr/lib/code-server/lib/vscode/extensions").glob("*/package.json"):
    about = json.loads(file.read_text())
    name = f"{about['publisher']}.{about['name']}".lower()
    if file.parent.name.lower().startswith(f"{name}-"):
        found.add(f"{name}@{about['version']}")
    if "copilot" in name or "copilot" in file.parent.name.lower():
        copilot.append(name)
ours = [one.name for one in Path("/usr/lib/code-server/lib/vscode/extensions").glob("nexus*")]
assert len(ours) == 1 and len(ours[0]) == len("nexus-") + 12, f"browsers would keep the old: {ours}"
modules = Path("/usr/lib/code-server/lib/vscode/node_modules")
copilot += [str(one) for one in modules.glob("*/copilot*") if one.name != "copilot-sdk"]
assert found == wanted, f"different: {sorted(found ^ wanted)}"
assert not copilot, f"it must not be here: {copilot}"
PY
docker exec --interactive "$NAME" python - <<PY || fail "the libraries are not those of a training"
import re
from importlib.metadata import version
wanted = re.findall(r'"([\w-]+)==([\d.]+)"', """$(cat runner/pyproject.toml)""")
assert len(wanted) >= 5
for name, number in wanted:
    assert version(name).split("+")[0] == number, name  # 2.16.0+cpu is 2.16.0
import pandas, sklearn, torch, xgboost
PY
if inside sh -c 'command -v kiro-cli' >/dev/null; then
  inside kiro-cli --version || fail "Kiro does not start"
  inside grep -q 'nexus.yaml' /home/nexus/.kiro/steering/nexus.md || fail "Kiro knows nothing of Nexus"
fi

# The same home with another version: what the last one left does not stop it, and what the person
# chose stays.
docker exec --interactive "$NAME" python - <<'PY'
from pathlib import Path
home = Path.home()
(home / ".nexus/given.json").unlink()
user = home / ".local/share/code-server/User/settings.json"
user.write_text('{\n  // mine\n  "workbench.iconTheme": "vs-seti",\n  "editor.fontSize": 18\n}')
machine = home / ".local/share/code-server/Machine/settings.json"
machine.write_text('{"extensions.autoUpdate": false, "update.mode": "none"}')
bench = home / ".nexus/work/p1/sample/model"
bench.mkdir(parents=True)
(bench / "key").write_text("of a session that ended")
(bench / "agreed.json").write_text('{"a.py": [1, "mark"]}')
folder = home / "work/p1/sample/model"
folder.mkdir(parents=True)
(folder / "a.py").write_text("not saved yet")
PY
docker restart --time 5 "$NAME" >/dev/null
starts || fail "VS Code did not start with the home of another version"
[ "$(login "$NEXUS_EDITOR_PASSWORD")" = 302 ] || fail "its password does not open it with an older home"
docker exec --interactive "$NAME" python - <<'PY' || fail "the home of the person was changed"
from pathlib import Path
home = Path.home()
said = (home / ".local/share/code-server/User/settings.json").read_text()
for mine in ("// mine", '"workbench.iconTheme": "vs-seti"', '"editor.fontSize": 18'):
    assert mine in said, mine
for ours in ('"extensions.autoUpdate": false', '"update.mode": "none"'):
    assert ours in said, ours
assert "material-icon-theme" not in said
assert "autoUpdate" not in (home / ".local/share/code-server/Machine/settings.json").read_text()
assert (home / "work/p1/sample/model/a.py").read_text() == "not saved yet"
PY
echo "VS Code opens, only with its password, with what a training has."
