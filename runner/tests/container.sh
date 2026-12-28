#!/usr/bin/env bash
# Code that tries to leave, and a network of PyTorch that has to fit, inside the container and with
# the limits of docker-compose.yml.
# Needs the image that scripts/dev.sh builds.
set -euo pipefail
cd "$(dirname "$0")/../.."
FOLDER=$(mktemp -d)
NAME=nexus-runner-test-$$
trap 'docker rm --force --volumes "$NAME" >/dev/null 2>&1; docker volume rm "$NAME" >/dev/null 2>&1; rm -rf "$FOLDER"' EXIT

# The same options, read from the file, so a limit taken away there fails here.
NEXUS_MLFLOW_DB_PASSWORD=x NEXUS_MLFLOW_ADMIN_PASSWORD=x NEXUS_MLFLOW_SECRET_KEY=x \
  NEXUS_AIRFLOW_DB_PASSWORD=x NEXUS_AIRFLOW_PASSWORD=x NEXUS_AIRFLOW_JWT_SECRET=x NEXUS_ID_KEY=x \
  NEXUS_EDITOR_PASSWORD=x docker compose config --format json >"$FOLDER/compose.json"
mapfile -t OPTIONS < <(python3 - "$FOLDER/compose.json" <<'PY'
import json, sys
runner = json.load(open(sys.argv[1]))["services"]["runner"]
assert "environment" not in runner, "the runner must not be told anything"
print(f"--network={runner['network_mode']}")
print("--init" if runner["init"] else "--no-init")
print("--read-only" if runner["read_only"] else "--read-only=false")
for option, name in (("cap-drop", "cap_drop"), ("cap-add", "cap_add"), ("tmpfs", "tmpfs"),
                     ("security-opt", "security_opt")):
    for value in runner[name]:
        print(f"--{option}={value}")
print(f"--pids-limit={runner['pids_limit']}")
print(f"--memory={runner['mem_limit']}")
print(f"--memory-swap={runner['memswap_limit']}")
PY
)

# The job is left by the user of the API, as Nexus does.
docker volume create "$NAME" >/dev/null
# The image says that it belongs to the project "nexus". Without another label, Docker Compose takes
# this container for one of the Nexus that is running, and can fail when it ends.
APART=(--label com.docker.compose.project=nexus-tests)
leave() { # <name of the job> <file with its code, in this folder>
  docker run --rm "${APART[@]}" --network none --user 1000 --volume "$NAME:/jobs" \
    --volume "$PWD/runner/tests/$2:/code.py:ro" nexus-runner python -c '
import json, pathlib, sys, pandas as pd
job = pathlib.Path("/jobs") / sys.argv[1]
for name in ("in/code/training", "in/data", "out"):
    (job / name).mkdir(parents=True)
(job / "in/code/training/code.py").write_text(pathlib.Path("/code.py").read_text())
frame = pd.DataFrame({"a": range(20_000), "outcome": [0] * 10_000 + [1] * 10_000})
for name in ("train", "validation"):
    frame.to_parquet(job / f"in/data/{name}.parquet")
script = "training/code.py"
about = {"kind": "train", "train": script, "predict": script, "settings": {}}
(job / "job.json").write_text(json.dumps(about))' "$1"
}
leave hostile hostile.py
docker run --detach --name "$NAME" "${APART[@]}" "${OPTIONS[@]}" --volume "$NAME:/jobs" --volume /work \
  nexus-runner >/dev/null

inside() { docker exec "$NAME" "$@"; }
OUT=/jobs/hostile/out
for _ in $(seq 100); do
  if inside test -e $OUT/end.json; then break; fi
  sleep 0.2
done
LOG=$(inside cat $OUT/log.txt)
printf '%s\n' "$LOG"
fail() { echo "FAILED: $1"; exit 1; }
[ "$(grep -c ': no, ' <<<"$LOG")" = 13 ] || fail "something was possible"
[ "$(grep ': YES' <<<"$LOG" | cut -d: -f1)" = "write in its own folder" ] || fail "it could leave"
grep -q 'left one behind' <<<"$LOG" || fail "it did not reach the end"
END=$(inside cat $OUT/end.json)
grep -q 'must return the model' <<<"$END" || fail "$END"
if docker top "$NAME" | grep -q 'sleep 300'; then fail "a process stayed"; fi
[ -z "$(inside ls /work)" ] || fail "its files stayed"
inside test -e /jobs/runner.json || fail "the runner does not say that it is there"
echo "The code could not leave its place."

# Only now, so what is looked at above is of the other job alone.
leave network network.py
for _ in $(seq 300); do
  if inside test -e /jobs/network/out/end.json; then break; fi
  sleep 0.2
done
END=$(inside cat /jobs/network/out/end.json)
grep -q '"finished"' <<<"$END" || fail "PyTorch: $END $(inside cat /jobs/network/out/log.txt)"
echo "A network of PyTorch trains with those limits."
