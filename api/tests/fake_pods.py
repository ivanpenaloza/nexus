"""Kubernetes as ``PersonEditors`` sees it: the Pod of each person, which here is the real door of
VS Code in this process, with a home of its own."""

import threading
from datetime import UTC, datetime
from types import SimpleNamespace

from kubernetes.client import (
    ApiException,
    V1ObjectMeta,
    V1Pod,
    V1PodCondition,
    V1PodSpec,
    V1PodStatus,
)
from nexus_editor import door


class Pod:
    def __init__(self, manifest: dict, homes) -> None:
        self.manifest, self.looks, self.is_leaving = manifest, 0, False
        self.phase = "Running"
        [box] = manifest["spec"]["containers"]
        password = {one["name"]: one["value"] for one in box["env"]}["NEXUS_EDITOR_PASSWORD"]
        [home] = [one["subPath"] for one in box["volumeMounts"] if one["name"] == "homes"]
        assert (homes / home).is_dir(), "Kubernetes would make it for another user"
        self.home = homes / home
        self.benches = door.Benches(self.home, "http://nexus")
        self.server = door.server(self.benches, password, 0)
        self.port = self.server.server_address[1]
        self.password = password
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def end(self) -> None:
        self.server.shutdown()
        self.server.server_close()


class FakePods:
    def __init__(self, homes) -> None:
        self.homes = homes
        self.pods: dict[str, Pod] = {}
        self.is_down = False
        self.has_room = True
        self.starts_after = 1  # how many looks until it answers
        self.deleted: list[str] = []

    def reach(self, address: str, port: int) -> str:
        """Each person has the address 10.42.0.<person>."""
        return f"http://127.0.0.1:{self.pods['vscode-p' + address.rpartition('.')[2]].port}"

    def _answer(self) -> None:
        if self.is_down:
            raise ConnectionError("nobody answers")

    def create_namespaced_pod(self, namespace: str, manifest: dict, **_) -> None:
        self._answer()
        name = manifest["metadata"]["name"]
        if name in self.pods:
            raise ApiException(status=409)
        self.pods[name] = Pod(manifest, self.homes)

    def delete_namespaced_pod(self, name: str, namespace: str, **_) -> None:
        self._answer()
        if name not in self.pods:
            raise ApiException(status=404)
        self.deleted.append(name)
        self.pods.pop(name).end()

    def read_namespaced_pod(self, name: str, namespace: str, **_) -> V1Pod:
        self._answer()
        if name not in self.pods:
            raise ApiException(status=404)
        pod = self.pods[name]
        pod.looks += 1
        ready = self.has_room and pod.looks > self.starts_after and pod.phase == "Running"
        said = {"PodScheduled": self.has_room, "Ready": ready}
        return V1Pod(
            metadata=V1ObjectMeta(
                name=name,
                annotations=pod.manifest["metadata"]["annotations"],
                deletion_timestamp=datetime.now(UTC) if pod.is_leaving else None,
            ),
            spec=V1PodSpec(containers=[]),
            status=V1PodStatus(
                phase=pod.phase,
                pod_ip=f"10.42.0.{name.removeprefix('vscode-p')}",
                conditions=[
                    V1PodCondition(type=kind, status=str(value)) for kind, value in said.items()
                ],
            ),
        )

    def close(self) -> None:
        for pod in self.pods.values():
            pod.end()
        self.pods.clear()


def cookie_of(monkeypatch) -> list[SimpleNamespace]:
    """The VS Code of each Pod gives a cookie to its own password. Says who asked for it."""
    import httpx

    asked = []

    def post(address, data, timeout):
        asked.append(SimpleNamespace(address=address, password=data["password"]))
        answer = httpx.Response(302, request=httpx.Request("POST", address))
        answer.headers["set-cookie"] = "code-server-session-nexus=%24argon; Path=/; HttpOnly"
        return answer

    monkeypatch.setattr("nexus_api.making.person_editors.httpx.post", post)
    return asked
