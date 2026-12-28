"""Real jobs in the cluster that ``kubernetes.sh`` makes, asked with the adapter of Nexus.

kubernetes_jobs.py <cluster>    with the settings of Nexus in the environment
"""

import json
import subprocess
import sys
import time
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path
from typing import Any

import pandas as pd
from nexus_api.config import get_settings
from nexus_api.making.jobs import ENDED, Job, Progress
from nexus_api.making.kubernetes_jobs import MEMORY, connect

HOSTILE = Path(__file__).parents[2] / "runner/tests/hostile.py"
CLUSTER = sys.argv[1]
SERVER, LONG = f"k3d-{CLUSTER}-server-0", f"k3d-{CLUSTER}-agent-0"
PREDICT = "def predict(model, records):\n    return records.a * 0 + 0.25\n"
TRAIN = """
from sklearn.linear_model import LogisticRegression
def train(data, settings, track):
    import time
    if len(data.train) > settings.get("few", 0):
        time.sleep(settings.get("seconds", 0))
    return LogisticRegression().fit(data.train[["a"]], data.train["outcome"])
"""
# It ends only when it goes on from what it had saved.
SAVES = """
import time
class Net:
    steps = 0
calls = []
def train(data, settings, track):
    from sklearn.linear_model import LogisticRegression
    calls.append(1)
    net, first = Net(), None
    for step in track.epochs(10**6, net):
        first = step if first is None else first
        if len(calls) == 1 or first > 0 and step > first + 5:
            print("went on from", first, flush=True)
            break
        net.steps = step + 1
        time.sleep(0.2)
    return LogisticRegression().fit(data.train[["a"]], data.train["outcome"])
"""
EATS = """
def train(data, settings, track):
    kept = []
    while True:
        kept.append(bytearray(b"x" * 50_000_000))
"""
# What there is in a cluster, besides what hostile.py tries in any container.
IN_A_CLUSTER = """

_before = train
def train(data, settings, track):
    for name in ("169.254.169.254", settings["api"], settings["server"], settings["long"]):
        for port in (80, 443, 6443, 10250):
            can(f"reach {name} {port}", lambda: socket.create_connection((name, port), timeout=2))
    can("have a key", lambda: os.listdir("/var/run/secrets/kubernetes.io/serviceaccount"))
    can("write where the machine reads", lambda: write("/jobs/.end"))
    can("write in the log of the machine", lambda: write("/dev/termination-log"))
    can("see another job", lambda: os.listdir("/jobs/trains"))
    return _before(data, settings, track)
"""
# The same addresses from a Pod that is only of Kubernetes: here it is the rule that says no.
REACHES = """
import socket, sys
for place in sys.argv[1:]:
    host, port = place.split(":")
    try:
        socket.create_connection((host, int(port)), timeout=3)
        print(place, "YES")
    except OSError as no:
        print(place, "no", type(no).__name__)
"""


def said(*words: Any) -> None:
    print(f"{time.strftime('%H:%M:%S')} ", *words, flush=True)


def run(*command: str, ok: bool = True) -> str:
    done = subprocess.run(command, capture_output=True, text=True)
    if ok and done.returncode:
        raise AssertionError(f"{' '.join(command)}: {done.stderr or done.stdout}")
    return done.stdout.strip()


def kubectl(*command: str, ok: bool = True) -> str:
    return run("kubectl", "--request-timeout=10s", *command, ok=ok)


def until(what: str, asked: Callable[[], Any], seconds: float = 180) -> Any:
    began = time.monotonic()
    while not (found := asked()):
        if time.monotonic() - began > seconds:
            raise AssertionError(f"it took too long: {what}")
        time.sleep(0.5)
    return found


def table(target: Path) -> None:
    rows = 20_000
    half = rows // 2
    frame = pd.DataFrame({"a": range(rows), "outcome": [0] * half + [1] * half})
    frame.to_parquet(target)


def records(target: Path) -> None:
    pd.DataFrame({"a": range(7)}).to_parquet(target)


def job(id: str, code: str = TRAIN, **changes: Any) -> Job:
    about = {"kind": "train", "train": "training/own.py", "predict": "inference/predict.py"}
    files = {"training/own.py": code, "inference/predict.py": PREDICT}
    about |= {"files": files, "tables": {"train": table, "validation": table}, "settings": {}}
    return Job(id=id, **(about | changes))


class Test:
    def __init__(self) -> None:
        self.runner = self.another()

    def another(self, **sizes: Any):
        """As when Nexus starts again. Only the times are shorter."""
        runner = connect(get_settings().model_copy(update={"job_sizes": sizes}))
        runner.times = replace(runner.times, long_folder=1, long_end=10, away=20)
        create = runner.cluster.create

        def quickly(manifest: dict[str, Any]) -> None:
            command = manifest["spec"]["template"]["spec"]["containers"][0]["command"]
            if "--one" in command:
                command += ["--save-seconds", "1"]
            create(manifest)

        runner.cluster.create = quickly
        return runner

    def wait(self, id: str, states=ENDED, seconds: float = 180) -> Progress:
        def look() -> Progress | None:
            now = self.runner.progress(id)
            assert now is not None, f"{id} is not there"
            return now if now.state in states else None

        found = until(f"{id} to be {' or '.join(states)}", look, seconds)
        if states == ENDED:
            said(f"{id}: {found.state}", found.problem or "")
        return found

    def machine_of(self, id: str) -> str:
        pods = json.loads(kubectl("-n", "nexus-jobs", "get", "pods", "-o", "json"))["items"]
        name = json.loads((self.runner.folders["long"].root / id / "job.json").read_text())
        [found] = [
            pod["spec"].get("nodeName", "")
            for pod in pods
            if pod["metadata"]["labels"]["job-name"] == f"{id}-{name['asked']}"
        ]
        return found

    # What is tried ---------------------------------------------------------------

    def a_training_and_a_score(self) -> None:
        libraries = until("the list of the libraries", self.runner.libraries)
        said("the image has", ", ".join(libraries))
        self.runner.start(job("trains"))
        self.runner.start(job("trains"))
        ended = self.wait("trains")
        assert ended.state == "finished", ended.log
        model = self.runner.left("trains")
        assert model.name == "model.pkl"
        assert self.runner.ended() == ["trains"]
        files = {"tables": {"records": records}, "model": model}
        self.runner.start(job("scores", kind="score", **files))
        assert self.wait("scores").state == "finished"
        assert self.runner.left("scores").stat().st_size == 7 * 8

    def one_training_at_a_time(self) -> None:
        slow = {"settings": {"seconds": 600}}
        self.runner.start(job("first", **slow))
        self.wait("first", ("running",))
        self.runner.start(job("second", **slow))
        until("the second to wait", lambda: self.runner.progress("second").waits_for == "turn")
        model = self.runner.left("trains")
        files = {"tables": {"records": records}, "model": model}
        began = time.monotonic()
        self.runner.start(job("urgent", kind="score", **files))
        assert self.wait("urgent").state == "finished"
        said(f"a score took {time.monotonic() - began:.0f} s while a training ran")
        assert self.runner.progress("second").state == "waiting"
        self.runner.stop("first")
        assert self.wait("first").state == "stopped"
        self.wait("second", ("running",))
        self.runner.stop("second")
        assert self.wait("second").state == "stopped"

    def hostile_code(self) -> None:
        api = kubectl("get", "service", "kubernetes", "-o", "jsonpath={.spec.clusterIP}")
        address = "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}"
        server, long = (run("docker", "inspect", "-f", address, one) for one in (SERVER, LONG))
        where = {"api": api, "server": server, "long": long, "beside": server}
        for place in ("short", "long"):
            id = f"hostile-{place}"
            code = HOSTILE.read_text() + IN_A_CLUSTER
            self.runner.start(job(id, code, settings=where, place=place))
            ended = self.wait(id)
            assert "must return the model" in ended.problem, (ended.problem, ended.log)
            could = [line for line in ended.log.splitlines() if ": YES" in line]
            # The only supervisor of its Pod is its own, so the only name that it finds is its own.
            names = [line for line in could if line.startswith("find the names of the jobs")]
            assert all(id in line and "trains" not in line for line in names), names
            could = [line for line in could if line not in names]
            assert len(could) == 1 and could[0].startswith("write in its own folder"), could
            assert ended.log.count(": no, ") > 30 and "left one behind" in ended.log, ended.log
        # Without the runner, so it is known that the rule of Kubernetes also works.
        places = ["1.1.1.1:443", f"{api}:443", f"{server}:6443", f"{server}:10250"]
        assert set(self._reaches("default", places).values()) == {"YES"}, "there is no network"
        closed = self._reaches("nexus-jobs", places)
        assert set(closed.values()) == {"no"}, closed
        said("the code reached nothing, and neither did a Pod without the runner")

    def _reaches(self, namespace: str, places: list[str]) -> dict[str, str]:
        """From the machine of the long trainings: a rule never covers the machine of its Pod."""
        name = "reaches"
        wait = f"import time; time.sleep(5)\n{REACHES}"
        pod = {
            "apiVersion": "v1",
            "kind": "Pod",
            "metadata": {"name": name, "namespace": namespace},
            "spec": {
                "restartPolicy": "Never",
                "nodeSelector": {"nexus/long": "yes"},
                "tolerations": [{"operator": "Exists"}],
                "containers": [
                    {
                        "name": name,
                        "image": get_settings().runner_image,
                        "imagePullPolicy": "IfNotPresent",
                        "command": ["python", "-c", wait, *places],
                    }
                ],
            },
        }
        subprocess.run(
            ["kubectl", "apply", "-f", "-"], input=json.dumps(pod), text=True, check=True
        )
        phase = ("-n", namespace, "get", "pod", name, "-o", "jsonpath={.status.phase}")
        until("a Pod to look at the network", lambda: kubectl(*phase) == "Succeeded")
        lines = kubectl("-n", namespace, "logs", name).splitlines()
        kubectl("-n", namespace, "delete", "pod", name, "--wait=false")
        return {line.split()[0]: line.split()[1] for line in lines}

    def the_key_of_nexus_opens_nothing_else(self) -> None:
        as_nexus = ("--kubeconfig", get_settings().kubernetes_config, "auth", "can-i")
        for asked in (
            ("get", "secrets", "-n", "nexus-jobs"),
            ("create", "pods", "-n", "nexus-jobs"),
            ("create", "pods/exec", "-n", "nexus-jobs"),
            ("create", "jobs.batch", "-n", "default"),
            ("get", "nodes"),
        ):
            assert kubectl(*as_nexus, *asked, ok=False).startswith("no"), asked
        assert kubectl(*as_nexus, "create", "jobs.batch", "-n", "nexus-jobs") == "yes"

    def code_that_uses_all_the_memory(self) -> None:
        self.runner = self.another(train={"memory": "600Mi", "most_memory": "700Mi"})
        self.runner.start(job("eats", EATS))
        ended = self.wait("eats")
        assert (ended.state, ended.problem, ended.was_lost) == ("failed", MEMORY, False), ended
        self.runner = self.another()

    def a_long_training_goes_on_without_the_server(self) -> None:
        run("docker", "stop", LONG)
        until("the machine to be away", lambda: self._is_ready(LONG) != "True")
        self.runner.start(job("days", settings={"seconds": 45}, place="long", most_hours=168))
        until("it to wait", lambda: self.runner.progress("days").waits_for == "machine")
        said("a long training waits for its machine")
        run("docker", "start", LONG)
        self.wait("days", ("running",))
        assert self.machine_of("days") == LONG
        run("docker", "stop", SERVER)
        said("the server is off")
        assert until("nobody to answer", lambda: self.runner.libraries() is None)
        assert self.runner.progress("days").state == "running"
        assert self.runner.ended() == [] or "days" not in self.runner.ended()
        end = self.runner.folders["long"].root / "days/out/end.json"
        until("the training to end alone", end.exists)
        said("the training ended with the server off")
        run("docker", "stop", LONG)  # it turns itself off when it has nothing to do
        run("docker", "start", SERVER)
        self.runner = self.another()
        until("the server to answer", self.runner.libraries)
        ended = self.wait("days")
        assert ended.state == "finished", ended.log
        assert self.runner.left("days").name == "model.pkl"
        until("its Job to go", lambda: "days-" not in kubectl("-n", "nexus-jobs", "get", "jobs"))
        run("docker", "start", LONG)

    def _is_ready(self, machine: str) -> str:
        ready = 'jsonpath={.status.conditions[?(@.type=="Ready")].status}'
        return kubectl("get", "node", machine, "-o", ready)

    def a_machine_that_dies_in_the_middle(self) -> None:
        self.runner.start(job("dies", SAVES, place="long", most_hours=168))
        saved = until("it to save", lambda: self.runner.progress("dies").saved_at, 240)
        run("docker", "kill", LONG)
        said("the machine of the long training died")
        ended = self.wait("dies", seconds=300)
        assert ended.was_lost and ended.saved_at >= saved
        self.runner.again("dies")
        until("it to wait", lambda: self.runner.progress("dies").waits_for == "machine")
        run("docker", "start", LONG)
        ended = self.wait("dies", seconds=300)
        assert ended.state == "finished", ended.log
        assert "It goes on from what was saved." in ended.log, ended.log
        assert (
            "went on from 0"
            not in ended.log.split("It goes on from what was saved.")[1].split("Training with")[-1]
        ), ended.log

    def nothing_stays(self) -> None:
        for id in self.runner.ended():
            self.runner.forget(id)
        assert self.runner.ended() == []
        for folder in self.runner.folders.values():
            left = [one.name for one in folder.root.iterdir() if not one.name.startswith(".")]
            assert left == [], left
        jobs = ("-n", "nexus-jobs", "get", "jobs", "-o", "name")
        until(
            "the Jobs to go", lambda: not [j for j in kubectl(*jobs).split() if "/about-" not in j]
        )


def main() -> None:
    test = Test()
    for one in (
        test.a_training_and_a_score,
        test.the_key_of_nexus_opens_nothing_else,
        test.one_training_at_a_time,
        test.hostile_code,
        test.code_that_uses_all_the_memory,
        test.a_long_training_goes_on_without_the_server,
        test.a_machine_that_dies_in_the_middle,
        test.nothing_stays,
    ):
        said("==", one.__name__.replace("_", " "))
        one()
    said("Kubernetes runs the trainings as it has to.")


if __name__ == "__main__":
    main()
