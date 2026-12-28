"""A Kubernetes that is only this process: the four calls that Nexus makes, and one machine for each
group. Each Pod really runs the supervisor, as ``--one``, with only the folder of its job."""

import subprocess
import sys
import threading
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from kubernetes.client import (
    ApiException,
    V1ContainerState,
    V1ContainerStateRunning,
    V1ContainerStateTerminated,
    V1ContainerStatus,
    V1Job,
    V1JobCondition,
    V1JobStatus,
    V1ObjectMeta,
    V1Pod,
    V1PodCondition,
    V1PodSpec,
    V1PodStatus,
)

ONE = """
import sys
from nexus_runner import supervisor
if len(sys.argv) > 2:
    supervisor.MINUTES |= dict.fromkeys(supervisor.MINUTES, float(sys.argv[2]))
order = ["--one", sys.argv[1], "--save-seconds", "0.05"]
sys.exit(supervisor.main(order, alone=False))
"""
ROOM = {"trainings": 4, "long": 1}  # what each machine has, as the sizes below count it
NEEDS = {"train": 3, "score": 1, "about": 0}


class Pod:
    def __init__(self, manifest: dict, folder: Path) -> None:
        self.manifest, self.folder = manifest, folder
        self.name = manifest["metadata"]["name"]
        self.job = manifest["metadata"]["annotations"]["nexus/job"]
        self.kind = manifest["metadata"]["labels"]["nexus/kind"]
        spec = manifest["spec"]["template"]["spec"]
        [selector] = spec["nodeSelector"]
        self.group = selector.removeprefix("nexus/")
        self.order = spec["containers"][0]["command"][3:]
        self.process: subprocess.Popen | None = None
        self.phase, self.reason = "Pending", None


class FakeKubernetes:
    def __init__(self, folders: dict[str, Path], work: Path) -> None:
        """``folders``: the volume behind each claim."""
        self.folders, self.work = folders, work
        self.pods: dict[str, Pod] = {}
        self.created: list[dict] = []
        self.is_on = {"trainings": False, "long": False}
        self.is_away: set[str] = set()  # machines that nobody hears
        self.is_down = False  # the control of the cluster does not answer
        self.minutes: float | None = None
        self.calls = 0
        self.lock = threading.RLock()

    # What Nexus calls ---------------------------------------------------------------

    def create_namespaced_job(self, namespace: str, body: dict, **_) -> None:
        with self._answering():
            name = body["metadata"]["name"]
            if name in self.pods:
                raise ApiException(status=409)
            self.created.append(body)
            spec = body["spec"]["template"]["spec"]
            claim = spec["volumes"][0]["persistentVolumeClaim"]["claimName"]
            self.pods[name] = Pod(body, self.folders[claim])

    def delete_namespaced_job(self, name: str, namespace: str, **how) -> None:
        with self._answering():
            assert how["propagation_policy"] == "Background" and how["grace_period_seconds"] == 0
            if name not in self.pods:
                raise ApiException(status=404)
            pod = self.pods.pop(name)
            if pod.group not in self.is_away:
                self._cut(pod)

    def list_namespaced_job(self, namespace: str, **_) -> SimpleNamespace:
        with self._answering():
            return SimpleNamespace(items=[self._job(pod) for pod in self.pods.values()])

    def list_namespaced_pod(self, namespace: str, **_) -> SimpleNamespace:
        with self._answering():
            return SimpleNamespace(items=[self._pod(pod) for pod in self.pods.values()])

    def _answering(self) -> threading.RLock:
        if self.is_down:
            raise ConnectionError("nobody answers")
        self.calls += 1
        return self.lock

    # What the machines do ---------------------------------------------------------------

    def turn(self) -> None:
        with self.lock:
            for pod in self.pods.values():
                code = pod.process.poll() if pod.process else None
                if pod.group in self.is_away or pod.phase not in ("Pending", "Running"):
                    continue
                if code is not None:
                    pod.phase = "Failed" if code else "Succeeded"
                    pod.reason = pod.reason or ("Error" if code else "Completed")
                elif pod.phase == "Pending" and self.is_on[pod.group] and self._fits(pod):
                    pod.phase = "Running"
                    self._run(pod)

    def _fits(self, pod: Pod) -> bool:
        return self._used(pod.group) + self._need(pod) <= ROOM[pod.group]

    def _need(self, pod: Pod) -> int:
        return 1 if pod.group == "long" else NEEDS[pod.kind]

    def _used(self, group: str) -> int:
        running = (one for one in self.pods.values() if one.phase == "Running")
        return sum(self._need(one) for one in running if one.group == group)

    def _run(self, pod: Pod) -> None:
        [volume] = [
            one
            for one in pod.manifest["spec"]["template"]["spec"]["containers"][0]["volumeMounts"]
            if one["name"] == "jobs"
        ]
        seen = pod.folder / volume["subPath"]
        if pod.kind == "about":
            order = [sys.executable, "-m", "nexus_runner.supervisor", "--about"]
            order.append(str(seen / Path(pod.order[1]).name))
            pod.process = subprocess.Popen(order)
            return
        # Only its folder is there, as with subPath.
        place = self.work / f"{pod.name}-{uuid4().hex}"
        jobs, work = place / "jobs", place / "work"
        jobs.mkdir(parents=True)
        work.mkdir()
        (jobs / pod.job).symlink_to(seen)
        order = [sys.executable, "-c", ONE, pod.order[1]]
        order += [str(self.minutes)] if self.minutes is not None else []
        pod.process = subprocess.Popen(
            order, env={"NEXUS_JOBS": str(jobs), "NEXUS_WORK": str(work)}
        )

    def cut(self, reason: str = "Error", which: Callable[[Pod], bool] = lambda _: True) -> None:
        """What runs ends at once, as when a machine turns off or has no more memory."""
        with self.lock:
            for pod in self.pods.values():
                if pod.phase == "Running" and which(pod):
                    pod.reason = reason
                    self._cut(pod)

    def _cut(self, pod: Pod) -> None:
        if pod.process and pod.process.poll() is None:
            children = subprocess.run(
                ["pgrep", "-P", str(pod.process.pid)], capture_output=True, text=True
            )
            pod.process.kill()
            pod.process.wait()
            for child in children.stdout.split():
                subprocess.run(["kill", "-9", child], capture_output=True)

    def close(self) -> None:
        for pod in self.pods.values():
            self._cut(pod)

    # What it says ---------------------------------------------------------------

    def _about(self, pod: Pod) -> V1ObjectMeta:
        about = pod.manifest["metadata"]
        labels = about["labels"] | {"job-name": pod.name}
        return V1ObjectMeta(name=pod.name, labels=labels, annotations=about["annotations"])

    def _job(self, pod: Pod) -> V1Job:
        ended = {"Succeeded": "Complete", "Failed": "Failed"}.get(pod.phase)
        conditions = [V1JobCondition(type=ended, status="True")] if ended else None
        return V1Job(metadata=self._about(pod), status=V1JobStatus(conditions=conditions))

    def _pod(self, pod: Pod) -> V1Pod:
        waits = pod.phase == "Pending"
        state = V1ContainerState(running=V1ContainerStateRunning(started_at=datetime.now(UTC)))
        if pod.phase in ("Succeeded", "Failed"):
            state = V1ContainerState(
                terminated=V1ContainerStateTerminated(exit_code=0, reason=pod.reason)
            )
        ready = pod.phase == "Running" and pod.group not in self.is_away
        box = V1ContainerStatus(
            name="runner", image="", image_id="", ready=ready, restart_count=0, state=state
        )
        said = {"PodScheduled": not waits, "Ready": ready}
        return V1Pod(
            metadata=self._about(pod),
            spec=V1PodSpec(containers=[], node_name=None if waits else pod.group),
            status=V1PodStatus(
                phase=pod.phase,
                conditions=[V1PodCondition(type=k, status=str(v)) for k, v in said.items()],
                container_statuses=None if waits else [box],
            ),
        )


class Turning:
    """The machines, turning by themselves."""

    def __init__(self, fake: FakeKubernetes) -> None:
        self.fake, self.stop = fake, threading.Event()
        self.thread = threading.Thread(target=self._turn, daemon=True)
        self.thread.start()

    def _turn(self) -> None:
        while not self.stop.is_set():
            self.fake.turn()
            time.sleep(0.02)

    def close(self) -> None:
        self.stop.set()
        self.thread.join()
        self.fake.close()
