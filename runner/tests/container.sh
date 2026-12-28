#!/usr/bin/env bash
# Code that tries to leave, and a network of PyTorch that has to fit, inside the container and with
# the limits of docker-compose.yml. Then the same code where there is a network, and one job alone
# that is cut and goes on, as in Kubernetes.
# Needs the image that scripts/dev.sh builds, or another one: NEXUS_RUNNER_IMAGE=<name>.
set -euo pipefail
cd "$(dirname "$0")/../.."
FOLDER=$(mktemp -d)
NAME=nexus-runner-test-$$
IMAGE=${NEXUS_RUNNER_IMAGE:-nexus-runner}
clean() {
  docker rm --force --volumes "$NAME" "$NAME-open" "$NAME-beside" "$NAME-one" >/dev/null 2>&1
  docker volume rm "$NAME" >/dev/null 2>&1
  docker network rm "$NAME" >/dev/null 2>&1
  rm -rf "$FOLDER"
}
trap clean EXIT

# The same options, read from the file, so a limit taken away there fails here.
NEXUS_MLFLOW_DB_PASSWORD=x NEXUS_MLFLOW_ADMIN_PASSWORD=x NEXUS_MLFLOW_SECRET_KEY=x \
  NEXUS_AIRFLOW_DB_PASSWORD=x NEXUS_AIRFLOW_PASSWORD=x NEXUS_AIRFLOW_JWT_SECRET=x NEXUS_ID_KEY=x \
  NEXUS_EDITOR_PASSWORD=x docker compose config --format json >"$FOLDER/compose.json"
mapfile -t OPTIONS < <(python3 - "$FOLDER/compose.json" <<'PY'
import json, sys
runner = json.load(open(sys.argv[1]))["services"]["runner"]
assert "environment" not in runner, "the runner must not be told anything"
assert runner["network_mode"] == "none", "the runner must not have a network"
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
leave() { # <name of the job> <file with its code, in this folder> [<number of the one beside>]
  docker run --rm "${APART[@]}" --network none --user 1000 --volume "$NAME:/jobs" \
    --volume "$PWD/runner/tests/$2:/code.py:ro" "$IMAGE" python -c '
import json, pathlib, sys, pandas as pd
job = pathlib.Path("/jobs") / sys.argv[1]
for name in ("in/code/training", "in/data", "out"):
    (job / name).mkdir(parents=True)
(job / "in/code/training/code.py").write_text(pathlib.Path("/code.py").read_text())
frame = pd.DataFrame({"a": range(20_000), "outcome": [0] * 10_000 + [1] * 10_000})
for name in ("train", "validation"):
    frame.to_parquet(job / f"in/data/{name}.parquet")
script = "training/code.py"
about = {"kind": "train", "train": script, "predict": script}
about["settings"] = {"beside": sys.argv[2]}
(job / "job.json").write_text(json.dumps(about))' "$1" "${3:-192.0.2.1}"
}
leave hostile hostile.py
docker run --detach --name "$NAME" "${APART[@]}" --network none "${OPTIONS[@]}" \
  --volume "$NAME:/jobs" --volume /work "$IMAGE" >/dev/null

inside() { docker exec "$NAME" "$@"; }
fail() { echo "FAILED: $1"; exit 1; }
could_not_leave() { # <container> <job>
  local out=/jobs/$2/out log
  for _ in $(seq 100); do
    if docker exec "$1" test -e "$out/end.json"; then break; fi
    sleep 0.2
  done
  log=$(docker exec "$1" cat "$out/log.txt")
  printf '%s\n' "$log"
  [ "$(grep -c ': no, ' <<<"$log")" = 20 ] || fail "something was possible"
  [ "$(grep ': YES' <<<"$log" | cut -d: -f1)" = "write in its own folder" ] || fail "it could leave"
  grep -q 'left one behind' <<<"$log" || fail "it did not reach the end"
}
could_not_leave "$NAME" hostile
OUT=/jobs/hostile/out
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

# With a network, as a Pod before its rules arrive. Another computer answers there, and the runner
# itself can reach it: only the code of the person cannot.
docker network create --label com.docker.compose.project=nexus-tests "$NAME" >/dev/null
docker run --detach --name "$NAME-beside" "${APART[@]}" --network "$NAME" --network-alias beside \
  "$IMAGE" python -m http.server 8000 --directory /app >/dev/null
BESIDE=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$NAME-beside")
docker stop "$NAME" >/dev/null # or it would take the next job
leave hostile-open hostile.py "$BESIDE"
docker run --detach --name "$NAME-open" "${APART[@]}" --network "$NAME" "${OPTIONS[@]}" \
  --volume "$NAME:/jobs" --volume /work "$IMAGE" >/dev/null
for name in beside "$BESIDE"; do
  for try in $(seq 20 -1 0); do
    if docker exec "$NAME-open" python -c \
      "import socket; socket.create_connection(('$name', 8000), timeout=2)" 2>/dev/null; then break; fi
    [ "$try" != 0 ] || fail "there is no network here, so this shows nothing"
    sleep 0.2
  done
done
could_not_leave "$NAME-open" hostile-open
docker exec "$NAME-open" grep -q 'reach it by its number: no, PermissionError' /jobs/hostile-open/out/log.txt ||
  fail "it was not the kernel who said no"
docker stop "$NAME-open" >/dev/null
echo "With a network, the code could not leave its place either."

# One job alone, as a Pod: told to stop in the middle, and then again in another container. /tmp and
# /dev/shm are open to everybody, as Kubernetes gives them.
leave one saves.py
one() { # <seconds between saves>
  docker run --detach --name "$NAME-one" "${APART[@]}" --network none "${OPTIONS[@]/--init/--init=false}" \
    --tmpfs /tmp:mode=1777 --tmpfs /dev/shm:mode=1777 --volume "$NAME:/jobs" --volume /work \
    "$IMAGE" python -m nexus_runner.supervisor --one one --save-seconds "$1" >/dev/null
}
in_jobs() { docker run --rm "${APART[@]}" --network none --user 1000 --volume "$NAME:/jobs" "$IMAGE" "$@"; }
one 0
for _ in $(seq 300); do
  if docker exec "$NAME-one" grep -qs '"step": 4}' /jobs/one/out/progress/progress.json; then break; fi
  sleep 0.2
done
docker stop "$NAME-one" >/dev/null
CODE=$(docker inspect --format '{{.State.ExitCode}}' "$NAME-one")
[ "$CODE" = 143 ] || fail "told to stop, it ended with $CODE: $(docker logs "$NAME-one" 2>&1)"
docker rm --volumes "$NAME-one" >/dev/null
if in_jobs test -e /jobs/one/out/end.json; then fail "a job that was cut says that it ended"; fi
in_jobs rm /jobs/one/out/started
one 600
CODE=$(docker wait "$NAME-one")
[ "$CODE" = 0 ] || fail "one job alone ended with $CODE: $(docker logs "$NAME-one" 2>&1)"
in_jobs grep -q '"finished"' /jobs/one/out/end.json || fail "$(in_jobs cat /jobs/one/out/log.txt)"
in_jobs grep -q 'It goes on after step 4,' /jobs/one/out/log.txt || fail "it began again"
in_jobs rm -r /jobs/one || fail "Nexus cannot delete what was saved"
echo "One job alone was cut, went on from where it was, and Nexus could delete it."
