"""The adapter of ``Editors`` for Kubernetes: one Pod with VS Code for each person.

It is made when the person opens a model, and it ends by itself some minutes after their last window
was closed (``editor/nexus_editor/__main__.py``). Their folder stays: what is not saved in Nexus
yet, their preferences and the login of Kiro.

The browser reaches it only through the gate (``deploy/server/gate``), which asks Nexus on each
request who comes: ``routers/gate.py``. Nobody can say which Pod they want: it is the one of the
person of the session. What Kubernetes needs before is in ``deploy/kubernetes/editors``.
"""

from __future__ import annotations

import hmac
import logging
import threading
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

import httpx

from nexus_api.config import Settings
from nexus_api.making.editors import Bench, EditorsDown, Entrance, Unsaved, Way
from nexus_api.making.one_editor import OneEditor

log = logging.getLogger(__name__)

ANSWER_SECONDS = (2, 5)  # to connect, and to answer
CODE, DOOR = 8080, 8090  # editor/nexus_editor/__main__.py
TICKET_SECONDS = 60
OFF = "VS Code is not on. Try again in a moment, or use the simple editor."
FULL = "Everybody's VS Code is in use now. Use the simple editor, or try again in some minutes."
SLOW = "VS Code is still getting ready. Try again in a minute."


@dataclass(frozen=True)
class Times:
    """In seconds."""

    ready: float = 45  # the answer to the browser cannot take a minute
    room: float = 6  # before saying that there is no place for one more
    between: float = 0.5
    known: float = 3  # how old what is known of a Pod can be, for the gate


@dataclass(frozen=True)
class Seen:
    """What Kubernetes knows of the VS Code of a person."""

    mark: str
    address: str = ""  # only when it answers
    is_over: bool = False
    is_leaving: bool = False
    has_no_room: bool = False


class Pods:
    """The few things that are asked of Kubernetes. Everything can fail, as any network."""

    def __init__(self, connect: Callable[[], Any], namespace: str) -> None:
        self.connect, self.namespace = connect, namespace
        self._api: Any = None

    @property
    def api(self) -> Any:
        self._api = self._api or self.connect()
        return self._api

    def look(self, name: str) -> Seen | None:
        from kubernetes.client import ApiException

        try:
            pod = self.api.read_namespaced_pod(
                name, self.namespace, _request_timeout=ANSWER_SECONDS
            )
        except ApiException as no:
            if no.status == 404:
                return None
            raise
        said = {one.type: one.status == "True" for one in pod.status.conditions or []}
        return Seen(
            mark=(pod.metadata.annotations or {}).get("nexus/mark", ""),
            address=(pod.status.pod_ip or "") if said.get("Ready") else "",
            is_over=pod.status.phase in ("Succeeded", "Failed"),
            is_leaving=pod.metadata.deletion_timestamp is not None,
            has_no_room=said.get("PodScheduled") is False,
        )

    def create(self, manifest: dict[str, Any]) -> None:
        self.api.create_namespaced_pod(self.namespace, manifest, _request_timeout=ANSWER_SECONDS)

    def delete(self, name: str) -> None:
        from kubernetes.client import ApiException

        try:
            self.api.delete_namespaced_pod(
                name, self.namespace, grace_period_seconds=5, _request_timeout=ANSWER_SECONDS
            )
        except ApiException as no:
            if no.status != 404:
                raise


class PersonEditors:
    def __init__(
        self,
        pods: Pods,
        *,
        image: str,
        api: str,
        screen: str,
        homes: Path,
        secret: str,
        times: Times | None = None,
        reach: Callable[[str, int], str] = lambda address, port: f"http://{address}:{port}",
    ) -> None:
        self.pods, self.image, self.api, self.homes = pods, image, api, homes
        self.screen, self.secret, self.reach = screen.rstrip("/"), secret.encode(), reach
        self.times = times or Times()
        self._lock = threading.Lock()
        self._known: dict[int, tuple[float, str]] = {}  # until when, and where
        self._cookies: dict[tuple[int, str], str] = {}

    # What is asked of every place ------------------------------------------------------

    def open(self, bench: Bench, key: str, left: Sequence[Unsaved] = ()) -> Entrance:
        address = self._ready(bench.person)
        with self._door(bench.person, address) as door:
            beside = OneEditor(door, self.screen, "")
            folder = beside.leave(bench, key, left)
        to = urlencode({"to": f"/?{urlencode({'folder': folder})}"})
        return Entrance(f"{self.screen}/enter?{to}", {"ticket": self._ticket(bench.session)})

    def settle(self, bench: Bench, *, to_train: bool = False) -> str | None:
        address = self._where(bench.person)
        if not address:
            return None
        with self._door(bench.person, address) as door:
            return OneEditor(door, self.screen, "").settle(bench, to_train=to_train)

    def _door(self, person: int, address: str) -> httpx.Client:
        return httpx.Client(
            base_url=self.reach(address, DOOR),
            headers={"X-Nexus-Door": self._password(person)},
            timeout=30,
        )

    def _password(self, person: int) -> str:
        """Each one has another: the terminal of a person can read the one of their own."""
        return self._sign("editor", str(person))

    # Its Pod ---------------------------------------------------------------------------

    def _ready(self, person: int) -> str:
        """Where it answers. It is made when it is not there."""
        name, manifest = f"vscode-p{person}", self._manifest(person)
        mark = manifest["metadata"]["annotations"]["nexus/mark"]
        start = time.monotonic()
        why = SLOW
        try:
            while True:
                seen = self.pods.look(name)
                if seen is None:
                    # Before the Pod, or Kubernetes would make it for another user.
                    (self.homes / f"p{person}").mkdir(mode=0o750, exist_ok=True)
                    self._make(manifest)
                elif seen.is_leaving:
                    pass
                elif seen.is_over or seen.mark != mark:  # it ended, or it is of another version
                    self.pods.delete(name)
                elif seen.address:
                    self._remember(person, seen.address)
                    return seen.address
                waited = time.monotonic() - start
                if seen and seen.has_no_room and not seen.is_leaving:
                    why = FULL
                    if waited > self.times.room:
                        self.pods.delete(name)  # it would take the place of a training later
                        break
                if waited > self.times.ready:
                    break
                time.sleep(self.times.between)
        except Exception as no:
            log.warning("the VS Code of person %s could not start: %r", person, no)
            raise EditorsDown(OFF) from no
        raise EditorsDown(why)

    def _make(self, manifest: dict[str, Any]) -> None:
        from kubernetes.client import ApiException

        try:
            self.pods.create(manifest)
        except ApiException as no:
            if no.status != 409:  # another window of the same person was first
                raise

    def _where(self, person: int) -> str:
        """Without waiting for it: empty when it is not there."""
        until, address = self._known.get(person, (0.0, ""))
        if time.monotonic() < until:
            return address
        try:
            seen = self.pods.look(f"vscode-p{person}")
        except Exception as no:  # noqa: BLE001 - a network, a file of keys: all can fail
            log.warning("Kubernetes does not say where VS Code is: %r", no)
            seen = Seen("", address)  # the last that was known
        there = seen.address if seen and not seen.is_over and not seen.is_leaving else ""
        self._remember(person, there)
        return there

    def _remember(self, person: int, address: str) -> None:
        self._known[person] = time.monotonic() + self.times.known, address

    def _manifest(self, person: int) -> dict[str, Any]:
        name, password = f"vscode-p{person}", self._password(person)
        pod = _pod(self.image, self.api, password, f"p{person}")
        mark = sha256(repr(pod).encode()).hexdigest()[:16]
        return {
            "apiVersion": "v1",
            "kind": "Pod",
            "metadata": {
                "name": name,
                "labels": {"app.kubernetes.io/managed-by": "nexus", "nexus/kind": "editor"},
                "annotations": {"nexus/mark": mark},
            },
            "spec": pod,
        }

    # Who goes in -----------------------------------------------------------------------

    def _sign(self, *parts: str) -> str:
        return hmac.new(self.secret, "\n".join(parts).encode(), sha256).hexdigest()

    def _ticket(self, session: str) -> str:
        until = str(int(time.time()) + TICKET_SECONDS)
        return f"{until}.{session}.{self._sign('ticket', until, session)}"

    def enter(self, ticket: str) -> str | None:
        until, _, rest = ticket.partition(".")
        session, _, sign = rest.partition(".")
        is_ours = _same(sign, self._sign("ticket", until, session))
        if not is_ours or not session or int(until) < time.time():
            return None
        return f"{session}.{self._sign('pass', session)}"

    def session_of(self, given: str) -> str | None:
        session, _, sign = given.partition(".")
        return session if session and _same(sign, self._sign("pass", session)) else None

    def way(self, person: int) -> Way | None:
        address = self._where(person)
        if not address:
            return None
        try:
            return Way(f"{address}:{CODE}", self._cookie(person, address))
        except (httpx.HTTPError, LookupError) as no:
            log.warning("the VS Code of person %s did not open: %r", person, no)
            return None

    def _cookie(self, person: int, address: str) -> str:
        """VS Code opens with its own password too, which only Nexus and that Pod know."""
        with self._lock:  # one entrance is enough for all that a page asks at once
            kept = self._cookies.get((person, address))
            if kept is None:
                answer = httpx.post(
                    f"{self.reach(address, CODE)}/login",
                    data={"password": self._password(person)},
                    timeout=10,
                )
                kept = "; ".join(f"{name}={value}" for name, value in answer.cookies.items())
                if not kept:
                    raise LookupError("it gave no cookie")
                self._cookies = {k: v for k, v in self._cookies.items() if k[0] != person}
                self._cookies[(person, address)] = kept
            return kept


def _same(one: str, other: str) -> bool:
    return hmac.compare_digest(one.encode(), other.encode())


def _pod(image: str, api: str, password: str, home: str) -> dict[str, Any]:
    """The same limits as the container ``editor`` of docker-compose.yml."""
    box = {
        "name": "editor",
        "image": image,
        "imagePullPolicy": "IfNotPresent",
        "env": [
            {"name": "NEXUS_API", "value": api},
            {"name": "NEXUS_EDITOR_PASSWORD", "value": password},
            {"name": "NEXUS_EDITOR_ENDS_ALONE", "value": "yes"},
        ],
        "ports": [{"containerPort": CODE}, {"containerPort": DOOR}],
        "readinessProbe": {
            "httpGet": {"path": "/healthz", "port": CODE},
            "periodSeconds": 1,
            "timeoutSeconds": 3,
            "failureThreshold": 10,  # a busy terminal is not a VS Code that ended
        },
        "resources": {
            "requests": {"cpu": "100m", "memory": "1Gi"},
            "limits": {"cpu": "2", "memory": "2500Mi", "ephemeral-storage": "2Gi"},
        },
        "securityContext": {
            "readOnlyRootFilesystem": True,
            "allowPrivilegeEscalation": False,
            "capabilities": {"drop": ["ALL"]},
        },
        "volumeMounts": [
            {"name": "homes", "mountPath": "/home/nexus", "subPath": home},
            {"name": "work", "mountPath": "/tmp"},
        ],
    }
    return {
        "restartPolicy": "OnFailure",  # without memory it comes back; when nobody uses it, it ends
        "terminationGracePeriodSeconds": 5,
        "shareProcessNamespace": True,  # so something collects the programs that a terminal left
        "serviceAccountName": "editor",
        "automountServiceAccountToken": False,
        "enableServiceLinks": False,
        "securityContext": {
            "runAsNonRoot": True,
            "runAsUser": 1000,
            "runAsGroup": 1000,
            "seccompProfile": {"type": "RuntimeDefault"},
        },
        # The one that AWS gives in any of its networks. It is outside of the rules of the network,
        # and the cluster has no other.
        "dnsPolicy": "None",
        "dnsConfig": {"nameservers": ["169.254.169.253"]},
        "nodeSelector": {"nexus/editors": "yes"},
        "tolerations": [
            {"key": "nexus/group", "operator": "Equal", "value": "editors", "effect": "NoSchedule"}
        ],
        "containers": [box],
        "volumes": [
            {"name": "homes", "persistentVolumeClaim": {"claimName": "homes"}},
            {"name": "work", "emptyDir": {"sizeLimit": "2Gi"}},
        ],
    }


def connect(settings: Settings) -> PersonEditors:
    secret = settings.editor_password.get_secret_value()
    if not (settings.editor_image and settings.editor_api and len(secret) >= 20):
        raise ValueError("VS Code needs its image, the address of the API and a long password")

    def api() -> Any:
        from nexus_api.making.kubernetes_jobs import client_of

        return client_of(settings)[1]

    return PersonEditors(
        Pods(api, settings.editor_namespace),
        image=settings.editor_image,
        api=settings.editor_api,
        screen=settings.editor_screen,
        homes=Path(settings.editor_homes),
        secret=secret,
    )
