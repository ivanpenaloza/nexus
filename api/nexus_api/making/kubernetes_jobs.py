"""The adapter of ``JobRunner`` for Kubernetes: K3s in a server, and EKS later.

Each job is one Kubernetes Job with one Pod, which sees only the folder of that job. The folders
are those of ``folder_jobs``, and they always say the truth: when a folder says that a job ended, it
ended, also if its machine is already off. Kubernetes is only asked for what no folder can say: that
nothing is left to run a job. While it does not answer, every job stays as it was.

What Kubernetes needs before is in ``deploy/kubernetes``. Between K3s and EKS only that and the
settings change, never this file.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, fields, replace
from hashlib import sha256
from pathlib import Path
from typing import Any, Literal

from nexus_api.config import Settings
from nexus_api.making.folder_jobs import FolderJobs
from nexus_api.making.jobs import ENDED, Job, Progress

log = logging.getLogger(__name__)

Place = Literal["short", "long"]
# The machines of each place have the label nexus/<group>=yes.
GROUPS: dict[Place, str] = {"short": "trainings", "long": "long"}
# The volume of each place; see deploy/kubernetes/base.
CLAIMS: dict[Place, str] = {"short": "jobs", "long": "long-jobs"}
MINE = {"app.kubernetes.io/managed-by": "nexus"}
ANSWER_SECONDS = (2, 5)  # to connect, and to answer

LOST = "The machine where the code ran stopped. Try it again."
MEMORY = "It used more memory than it can, so it was stopped."


@dataclass(frozen=True)
class Size:
    """What a Pod asks for, which decides how many fit in a machine, and the most that it uses."""

    cpu: str
    memory: str
    most_cpu: str
    most_memory: str


SIZES = {
    # Two do not fit at once in what the server leaves for jobs, so the others wait their turn.
    "train": Size("1", "3Gi", "2", "4Gi"),
    # A person who asks for the score of one customer never waits for a training.
    "score": Size("250m", "1Gi", "1", "2Gi"),
    # A machine of 1 processor and 4 GB.
    "long": Size("700m", "2500Mi", "1", "3Gi"),
    "about": Size("100m", "128Mi", "1", "512Mi"),
}


@dataclass(frozen=True)
class Times:
    """In seconds."""

    look: float = 1  # how old what Kubernetes said can be
    quiet: float = 5  # before asking again, when it did not answer
    long_folder: float = 5  # between two looks at a job in the shared folder
    # From when a Pod is over until its folder has to say how. The other machine writes the shared
    # folder, and this one can take a minute to see it.
    short_end: float = 5
    long_end: float = 90
    # How long a machine can be away before its jobs are lost. The one of the long jobs goes on when
    # the server turns off, and comes back a moment after the server does.
    away: float = 300
    about_again: float = 30


@dataclass(frozen=True)
class Seen:
    """What Kubernetes knows of a job."""

    id: str
    place: str
    state: Literal["waiting", "on", "over"]
    has_machine: bool = False
    has_no_room: bool = False
    is_away: bool = False  # its machine does not answer
    used_all_memory: bool = False
    is_leaving: bool = False  # it is being deleted


@dataclass(frozen=True)
class Read:
    """What the folder of a job says."""

    progress: Progress
    name: str
    is_stopping: bool


class Cluster:
    """The few things that are asked of Kubernetes. Everything can fail, as any network."""

    def __init__(self, connect: Callable[[], tuple[Any, Any]], namespace: str) -> None:
        self.connect, self.namespace = connect, namespace
        self._apis: tuple[Any, Any] | None = None

    @property
    def _jobs(self) -> Any:
        self._apis = self._apis or self.connect()
        return self._apis[0]

    @property
    def _pods(self) -> Any:
        self._apis = self._apis or self.connect()
        return self._apis[1]

    def look(self) -> dict[str, Seen]:
        which = ",".join(f"{name}={value}" for name, value in MINE.items())
        about = {"label_selector": which, "_request_timeout": ANSWER_SECONDS}
        pods = {}
        for pod in self._pods.list_namespaced_pod(self.namespace, **about).items:
            pods[(pod.metadata.labels or {}).get("job-name")] = pod
        jobs = self._jobs.list_namespaced_job(self.namespace, **about).items
        return {job.metadata.name: _seen(job, pods.get(job.metadata.name)) for job in jobs}

    def create(self, manifest: dict[str, Any]) -> None:
        """Nothing happens when it is already there."""
        from kubernetes.client import ApiException

        try:
            self._jobs.create_namespaced_job(
                self.namespace, manifest, _request_timeout=ANSWER_SECONDS
            )
        except ApiException as no:
            if no.status != 409:
                raise

    def delete(self, name: str) -> None:
        """With its Pod, and without waiting for it. Nothing happens when it is not there."""
        from kubernetes.client import ApiException

        try:
            self._jobs.delete_namespaced_job(
                name,
                self.namespace,
                propagation_policy="Background",
                grace_period_seconds=0,
                _request_timeout=ANSWER_SECONDS,
            )
        except ApiException as no:
            if no.status != 404:
                raise


def _seen(job: Any, pod: Any | None) -> Seen:
    about = {
        "id": (job.metadata.annotations or {}).get("nexus/job", ""),
        "place": (job.metadata.labels or {}).get("nexus/place", ""),
        "is_leaving": job.metadata.deletion_timestamp is not None,
    }
    ended = any(
        one.type in ("Complete", "Failed") and one.status == "True"
        for one in job.status.conditions or []
    )
    if pod is None:  # not made yet, or its machine was taken away with it
        return Seen(**about, state="over" if ended or job.status.failed else "waiting")
    said = {one.type: one for one in pod.status.conditions or []}
    boxes = pod.status.container_statuses or []
    runs = any(box.state and box.state.running for box in boxes)
    end = next((box.state.terminated for box in boxes if box.state and box.state.terminated), None)
    over = ended or pod.status.phase in ("Succeeded", "Failed")
    scheduled, ready = said.get("PodScheduled"), said.get("Ready")
    return Seen(
        **about,
        state="over" if over else "on" if runs else "waiting",
        has_machine=bool(pod.spec.node_name),
        has_no_room=bool(scheduled and scheduled.status == "False"),
        # Nothing of ours says whether it is ready, so only a machine that is away says no.
        is_away=bool(not over and runs and ready and ready.status == "False"),
        used_all_memory=bool(end and end.reason == "OOMKilled"),
    )


class KubernetesJobs:
    def __init__(
        self,
        short: FolderJobs,
        long: FolderJobs | None,
        cluster: Cluster,
        image: str,
        *,
        sizes: Mapping[str, Size] = SIZES,
        times: Times | None = None,
    ) -> None:
        self.folders: dict[Place, FolderJobs] = {"short": short}
        if long is not None:
            self.folders["long"] = long
        self.cluster, self.image, self.sizes = cluster, image, sizes
        self.times = times or Times()
        # Held while Kubernetes is asked, which is never for long.
        self._lock = threading.RLock()
        self._now_there: dict[str, Seen] | None = None
        self._next_look = 0.0
        self._answers = True
        self._unwanted: set[str] = set()  # what Kubernetes has to delete, when it answers
        self._reads: dict[str, tuple[float, Read]] = {}  # of the shared folder
        self._ended_long: tuple[float, list[str]] = (0.0, [])
        self._doubts: dict[str, tuple[Any, float]] = {}
        self._libraries: list[str] | None = None
        self._next_about = 0.0

    # What is asked of it ---------------------------------------------------------------

    def has_long(self) -> bool:
        return "long" in self.folders

    def libraries(self) -> list[str] | None:
        if self._look() is None:
            return None
        if self._libraries is None:
            self._libraries = self._about()
        return self._libraries

    def start(self, job: Job) -> None:
        if job.place not in self.folders:
            raise ValueError("there is no place for long jobs")
        self.folders[job.place].start(job)
        self._reads.pop(job.id, None)
        if (read := self._read(job.place, job.id)) and read.progress.state == "waiting":
            self._ask(job.place, job.id, read.name)

    def progress(self, job: str) -> Progress | None:
        try:
            return self._progress(job)
        except OSError as no:  # the shared folder went away for a while
            log.warning("the folder of %s does not answer: %s", job, no)
            return self._last(job) or Progress("waiting")

    def _progress(self, job: str) -> Progress | None:
        place = self._place_of(job)
        read = self._read(place, job) if place else None
        if place is None or read is None:
            return self._without_folder(job)
        there = self._look()
        if read.progress.state in ENDED:
            self._doubts.pop(job, None)
            if there and read.name in there and not there[read.name].is_leaving:
                self._delete(read.name)
            return read.progress
        if there is None:
            return read.progress
        mine = there.get(read.name)
        if read.progress.state == "waiting":
            if read.is_stopping:
                self._delete(read.name)  # nobody runs it, so nobody else would say it
                self.folders[place].end(job, "stopped")
                return self._read(place, job, fresh=True).progress
            if mine is None or mine.is_leaving:
                self._ask(place, job, read.name)
                return replace(read.progress, waits_for=None)
        if why := self._why_lost(read, mine):
            return self._doubt(place, job, read, why, mine)
        self._doubts.pop(job, None)
        waits_for = _waits_for(mine, there) if read.progress.state == "waiting" else None
        return replace(read.progress, waits_for=waits_for)

    def again(self, job: str) -> None:
        if (place := self._place_of(job)) is None:
            return
        read = self._read(place, job, fresh=True)
        if read is None or not read.progress.was_lost:
            return
        self._delete(read.name)
        self.folders[place].again(job)
        self._doubts.pop(job, None)
        # With another name, so nothing of the last time can be taken for this one.
        self._ask(place, job, self._read(place, job, fresh=True).name)

    def left(self, job: str) -> Path | None:
        place = self._place_of(job)
        return self.folders[place].left(job) if place else None

    def stop(self, job: str) -> None:
        if place := self._place_of(job):
            self.folders[place].stop(job)
            self._reads.pop(job, None)
            self.progress(job)  # one that still waits ends now

    def forget(self, job: str) -> None:
        names = {name for name, seen in (self._look() or {}).items() if seen.id == job}
        if place := self._place_of(job):
            if about := self.folders[place].about(job):
                names.add(_name(job, about))
        for name in names:
            self._delete(name)
        for folder in self.folders.values():
            folder.forget(job)
        self._ended_long = self._ended_long[0], [one for one in self._ended_long[1] if one != job]
        self._reads.pop(job, None)
        self._doubts.pop(job, None)

    def ended(self) -> list[str]:
        for one in (self._look() or {}).values():
            if one.state == "over" and one.id:  # perhaps nobody asks for it any more
                self.progress(one.id)
        for job in self.folders["short"].stopping():
            self.progress(job)
        return self.folders["short"].ended() + self._long_ended()

    def _long_ended(self) -> list[str]:
        if "long" not in self.folders:
            return []
        when, found = self._ended_long
        if time.monotonic() < when:
            return list(found)
        try:
            for job in self.folders["long"].stopping():
                self.progress(job)
            found = self.folders["long"].ended()
        except OSError:
            found = []
        self._ended_long = time.monotonic() + self.times.long_folder, found
        return list(found)

    # The folders ---------------------------------------------------------------

    def _place_of(self, job: str) -> Place | None:
        if job in self._reads:
            return "long"
        return next((place for place, folder in self.folders.items() if folder.has(job)), None)

    def _read(self, place: Place, job: str, *, fresh: bool = False) -> Read | None:
        """The shared folder is on the network, so it is not read each time that somebody looks."""
        until, kept = self._reads.get(job, (0.0, None))
        if kept and not fresh and time.monotonic() < until:
            return kept
        folder = self.folders[place]
        progress, about = folder.progress(job), folder.about(job)
        if progress is None or about is None:
            self._reads.pop(job, None)
            return None
        read = Read(replace(progress, waits_for=None), _name(job, about), folder.is_stopping(job))
        if place == "long":
            self._reads[job] = time.monotonic() + self.times.long_folder, read
        return read

    def _last(self, job: str) -> Progress | None:
        kept = self._reads.get(job)
        return kept[1].progress if kept else None

    def _without_folder(self, job: str) -> Progress | None:
        """No folder, but Kubernetes still runs it: the shared folder is not there for a while."""
        for name, one in (self._look() or {}).items():
            if one.id == job and one.state != "over" and name not in self._unwanted:
                if not one.is_leaving:
                    return Progress("running" if one.state == "on" else "waiting")
        return None

    # What Kubernetes says ---------------------------------------------------------------

    def _look(self) -> dict[str, Seen] | None:
        """Every job of Nexus that it has. None while it does not answer."""
        with self._lock:
            if time.monotonic() < self._next_look:
                return self._now_there
            self._now_there = self._try(self._look_now)
            wait = self.times.quiet if self._now_there is None else self.times.look
            self._next_look = time.monotonic() + wait
            return self._now_there

    def _look_now(self) -> dict[str, Seen]:
        for name in list(self._unwanted):
            self.cluster.delete(name)
            self._unwanted.discard(name)
        return self.cluster.look()

    def _try(self, action: Callable[[], Any]) -> Any:
        """None when Kubernetes does not answer or says no: it is asked again later."""
        try:
            found = action()
        except Exception as no:  # noqa: BLE001 - a network, a file of keys, an answer: all can fail
            if self._answers:
                log.warning("Kubernetes does not answer: %s", _short(no))
            self._answers = False
            return None
        if not self._answers:
            log.warning("Kubernetes answers again")
        self._answers = True
        return found

    def _change(self, action: Callable[[], None]) -> None:
        """What is kept of the last look is no longer true, and a refusal is not asked each time."""
        with self._lock:
            if self._try(lambda: action() or True):
                self._next_look = 0.0
            else:
                self._now_there = None
                self._next_look = time.monotonic() + self.times.quiet

    def _ask(self, place: Place, job: str, name: str) -> None:
        kind = (self.folders[place].about(job) or {}).get("kind", "train")
        size = self.sizes["long" if place == "long" else kind]
        order = ["--one", job]
        manifest = _manifest(name, job, kind, place, size, self.image, order, job, f"/jobs/{job}")
        self._change(lambda: self.cluster.create(manifest))

    def _delete(self, name: str) -> None:
        self._unwanted.add(name)
        self._change(lambda: (self.cluster.delete(name), self._unwanted.discard(name))[1])

    # When nothing is left to run it --------------------------------------------------------

    def _why_lost(self, read: Read, mine: Seen | None) -> str | None:
        if mine is None or mine.is_leaving:
            return "gone"
        if mine.state == "over":
            return "over"
        return "away" if mine.is_away else None

    def _doubt(self, place: Place, job: str, read: Read, why: str, mine: Seen | None) -> Progress:
        """It is lost only if it goes on like that: the folder can still say how it ended."""
        # Anything new that its code says or saves shows that it is running.
        sign = why, read.name, len(read.progress.events), len(read.progress.log)
        sign += (read.progress.saved_at,)
        before, since = self._doubts.get(job, (None, 0.0))
        if before != sign:
            since = time.monotonic()
            self._doubts[job] = sign, since
        times = self.times
        end = times.long_end if place == "long" else times.short_end
        if time.monotonic() - since < (times.away if why == "away" else end):
            return read.progress
        last = self._read(place, job, fresh=True)
        if last is None or last.progress.state in ENDED or last.name != read.name:
            return last.progress if last else read.progress
        folder = self.folders[place]
        if last.is_stopping:
            folder.end(job, "stopped")
        elif mine and mine.used_all_memory:
            # Kubernetes ends the supervisor with the code that used the memory. The code is to
            # blame, and the next time it would end in the same way.
            folder.end(job, "failed", MEMORY)
        else:
            folder.end(job, "failed", LOST, lost=True)
        self._doubts.pop(job, None)
        self._delete(read.name)
        return self._read(place, job, fresh=True).progress

    # What the image has ---------------------------------------------------------------

    def _about(self) -> list[str] | None:
        """A small job writes it once for each image, and it stays in the folder."""
        key = sha256(self.image.encode()).hexdigest()[:16]
        folder, name = self.folders["short"].root / f".about-{key}", f"about-{key}"
        try:
            return json.loads((folder / "runner.json").read_text())["libraries"]
        except (OSError, ValueError, KeyError, TypeError):
            pass
        if time.monotonic() < self._next_about:
            return None
        there = self._look()
        if there is None:
            return None
        if name in there:
            if there[name].state == "over":  # it could not: once more, from the beginning
                self._next_about = time.monotonic() + self.times.about_again
                self._delete(name)
            return None
        folder.mkdir(parents=True, exist_ok=True)
        size, order = self.sizes["about"], ["--about", "/jobs/runner.json"]
        manifest = _manifest(
            name, "", "about", "short", size, self.image, order, folder.name, "/jobs"
        )
        self._change(lambda: self.cluster.create(manifest))
        return None


def _waits_for(mine: Seen, there: Mapping[str, Seen]) -> Literal["machine", "turn"] | None:
    if mine.state != "waiting":
        return None
    if mine.has_machine:  # it is there, and the image is still arriving
        return "machine" if mine.place == "long" else None
    if not mine.has_no_room:
        return None
    others = (one for one in there.values() if one.place == mine.place and one is not mine)
    return "turn" if any(one.has_machine and one.state != "over" for one in others) else "machine"


def _name(job: str, about: Mapping[str, Any]) -> str:
    """The name in Kubernetes: another one each time that the job is asked. It is also a label, so
    it has few letters and ends well."""
    return f"{job[:40].rstrip('-')}-{about.get('asked', '0')}"


def _short(no: Exception) -> str:
    return " ".join(str(no).split())[:300]


def _manifest(
    name: str,
    job: str,
    kind: str,
    place: Place,
    size: Size,
    image: str,
    order: list[str],
    folder: str,
    seen_as: str,
) -> dict[str, Any]:
    """The same limits as the container ``runner`` of docker-compose.yml, and only one folder."""
    group = GROUPS[place]
    labels = MINE | {"nexus/kind": kind, "nexus/place": place}
    box = {
        "name": "runner",
        "image": image,
        "imagePullPolicy": "IfNotPresent",
        "command": ["python", "-m", "nexus_runner.supervisor", *order],
        "resources": {
            "requests": {
                "cpu": size.cpu,
                "memory": size.memory,
                "ephemeral-storage": "500Mi",
            },
            "limits": {
                "cpu": size.most_cpu,
                "memory": size.most_memory,
                # The supervisor stops a job long before, and says why.
                "ephemeral-storage": "10Gi",
            },
        },
        "securityContext": {
            "runAsUser": 0,
            "readOnlyRootFilesystem": True,
            "allowPrivilegeEscalation": False,
            "privileged": False,
            "capabilities": {
                "drop": ["ALL"],
                "add": ["CHOWN", "DAC_OVERRIDE", "FOWNER", "KILL", "SETGID", "SETUID"],
            },
            "seccompProfile": {"type": "RuntimeDefault"},
        },
        "volumeMounts": [
            {"name": "jobs", "mountPath": seen_as, "subPath": folder},
            {"name": "work", "mountPath": "/work"},
            {"name": "memory", "mountPath": "/dev/shm"},
        ],
    }
    if job:
        # The users of the jobs cannot enter /jobs, so they cannot write this file of the machine.
        box["terminationMessagePath"] = "/jobs/.end"
    # A machine that does not answer keeps its Pods: the one of the long jobs goes on alone while
    # the server, which has the control of the cluster, is off.
    away = [
        {"key": f"node.kubernetes.io/{what}", "operator": "Exists", "effect": "NoExecute"}
        for what in ("not-ready", "unreachable")
    ]
    pod = {
        "restartPolicy": "Never",
        "terminationGracePeriodSeconds": 30,  # to save the progress when the machine turns off
        "serviceAccountName": "runner",
        "automountServiceAccountToken": False,
        "enableServiceLinks": False,
        # No names of the network, not even who would know them.
        "dnsPolicy": "None",
        "dnsConfig": {"nameservers": ["127.0.0.1"]},
        "nodeSelector": {f"nexus/{group}": "yes"},
        "tolerations": [
            {"key": "nexus/group", "operator": "Equal", "value": group, "effect": "NoSchedule"},
            *away,
        ],
        "containers": [box],
        "volumes": [
            {"name": "jobs", "persistentVolumeClaim": {"claimName": CLAIMS[place]}},
            {"name": "work", "emptyDir": {}},
            {"name": "memory", "emptyDir": {"medium": "Memory", "sizeLimit": "64Mi"}},
        ],
    }
    if kind == "score":
        pod["priorityClassName"] = "nexus-score"
    return {
        "apiVersion": "batch/v1",
        "kind": "Job",
        "metadata": {"name": name, "labels": labels, "annotations": {"nexus/job": job}},
        "spec": {
            "backoffLimit": 0,  # Nexus asks again, and says so
            "ttlSecondsAfterFinished": 86_400,  # if Nexus never comes to delete it
            "template": {"metadata": {"labels": labels}, "spec": pod},
        },
    }


# From the settings ---------------------------------------------------------------


def _sizes(changes: Mapping[str, Mapping[str, str]]) -> dict[str, Size]:
    known = {one.name for one in fields(Size)}
    for kind, values in changes.items():
        if kind not in SIZES or set(values) - known:
            raise ValueError(f"NEXUS_JOB_SIZES: '{kind}' has something that is not known")
    return SIZES | {kind: replace(SIZES[kind], **values) for kind, values in changes.items()}


def client_of(settings: Settings) -> tuple[Any, Any]:
    """The two parts of Kubernetes that Nexus talks to: the jobs, and the Pods."""
    from kubernetes import client, config

    about = client.Configuration()
    if settings.kubernetes_config:
        config.load_kube_config(settings.kubernetes_config, client_configuration=about)
    else:
        config.load_incluster_config(client_configuration=about)
    about.retries = False  # it is asked again a moment later anyway
    api = client.ApiClient(about)
    return client.BatchV1Api(api), client.CoreV1Api(api)


def connect(settings: Settings) -> KubernetesJobs:
    if not settings.runner_image:
        raise ValueError("NEXUS_RUNNER_IMAGE has to say which image runs the code")

    short = Path(settings.jobs_folder)
    long = Path(settings.long_jobs_folder) if settings.long_jobs_folder else None
    return KubernetesJobs(
        FolderJobs(short),
        # The same folder has no place for what must go on while Nexus is off.
        FolderJobs(long) if long and long != short else None,
        # Later, when it is needed: Nexus can start before the cluster does.
        Cluster(lambda: client_of(settings), settings.kubernetes_namespace),
        settings.runner_image,
        sizes=_sizes(settings.job_sizes),
    )
