"""What every place with VS Code must do: the container beside Nexus, and a Pod for each person."""

import threading
from contextlib import contextmanager
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from nexus_editor import door
from nexus_editor.nexus import Closed, Nexus

from nexus_api.config import Settings
from nexus_api.making import editors
from nexus_api.making.editors import Bench, EditorsDown, Unsaved
from nexus_api.making.one_editor import OneEditor
from nexus_api.making.person_editors import PersonEditors, Pods, Times
from tests.fake_pods import FakePods

PASSWORD = "p" * 32
BENCH = Bench(7, "retail-risk", "card-default")


class Beside:
    """The real door, without VS Code nor the container. Nexus is ``ask``."""

    enters_by, field = "http://localhost:5280/login?", "password"

    def __init__(self, home, ask, monkeypatch) -> None:
        monkeypatch.setattr(Nexus, "ask", ask)
        self.home, self.benches = home, door.Benches(home, "http://nexus")
        self.server = door.server(self.benches, PASSWORD, 0)
        address = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.client = httpx.Client(base_url=address, headers={"X-Nexus-Door": PASSWORD}, timeout=30)
        self.editors = OneEditor(httpx.Client(base_url=address), "http://localhost:5280", PASSWORD)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def folder(self, entrance):
        to = parse_qs(urlparse(entrance.address).query)["to"][0]
        return self.home / parse_qs(urlparse(to).query)["folder"][0]

    @contextmanager
    def window(self, folder, save_all):
        """What the extension does while a window of VS Code is open."""
        over, seen, problems = threading.Event(), threading.Event(), []

        def look() -> None:
            saved = 0
            while not over.is_set():
                about = {"folder": str(folder), "window": "one", "wait": "1", "saved": str(saved)}
                try:
                    asked = self.client.get("/state", params=about).json()["save"]
                    if asked > saved:
                        save_all()
                        saved = asked
                except (httpx.HTTPError, OSError, LookupError, ValueError) as no:
                    problems.append(no)
                    return
                finally:
                    seen.set()

        looking = threading.Thread(target=look, daemon=True)
        looking.start()
        assert seen.wait(60)
        try:
            yield
        finally:
            over.set()
            looking.join(60)
        assert problems == []

    def turn_off(self) -> None:
        self.close()
        self.editors.door.close()  # with the line that was still open
        self.editors.door = httpx.Client(base_url=self.editors.door.base_url)

    def close(self) -> None:
        if not self.thread.is_alive():
            return
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()


class ForEach(Beside):
    """The same door, once for each person, in a Kubernetes that is only this process."""

    enters_by, field = "https://code.test/enter?", "ticket"

    def __init__(self, home, ask, monkeypatch) -> None:
        monkeypatch.setattr(Nexus, "ask", ask)
        self.fake = FakePods(home)
        self.editors = PersonEditors(
            Pods(lambda: self.fake, "nexus-editors"),
            image="editor:1",
            api="http://nexus",
            screen="https://code.test/",
            homes=home,
            secret=PASSWORD,
            times=Times(ready=2, room=0.05, between=0.01, known=0),
            reach=self.fake.reach,
        )
        self.home = home

    @property
    def client(self):
        """A window is in the same Pod as its folder."""
        pod = self.fake.pods["vscode-p7"]
        headers = {"X-Nexus-Door": pod.password}
        return httpx.Client(base_url=f"http://127.0.0.1:{pod.port}", headers=headers, timeout=30)

    def turn_off(self) -> None:
        self.fake.is_down = True

    def close(self) -> None:
        self.fake.close()


def answers(self, method, path, body=None):
    if self.key == "over":
        raise Closed(401, "no-session", "Your session in Nexus ended.")
    if path == "/files":
        return {"workspace": 1, "files": [{"path": "a.py", "version": 1}]}
    return {"path": "a.py", "version": 1, "text": f"for {self.key}"}


@pytest.fixture(params=[Beside, ForEach])
def place(request, tmp_path, monkeypatch):
    made = request.param(tmp_path, answers, monkeypatch)
    yield made
    made.close()


def test_it_opens_with_the_files_inside(place):
    entrance = place.editors.open(BENCH, "one")
    assert entrance.address.startswith(place.enters_by)
    assert list(entrance.fields) == [place.field]
    folder = place.folder(entrance)
    assert folder.name == "card-default" and (folder / "a.py").read_text() == "for one"


def test_each_person_has_a_folder_and_opening_again_is_the_same_one(place):
    first = place.editors.open(BENCH, "one")
    assert place.editors.open(BENCH, "two").address == first.address
    other = place.editors.open(Bench(8, BENCH.project, BENCH.model), "three")
    assert place.folder(other) != place.folder(first)


def test_a_key_that_opens_nothing_and_a_place_that_is_off(place):
    with pytest.raises(EditorsDown):
        place.editors.open(BENCH, "over")
    place.turn_off()
    with pytest.raises(EditorsDown, match="VS Code is not on"):
        place.editors.open(BENCH, "one")


def test_what_the_person_wrote_is_left_in_nexus(place):
    entrance = place.editors.open(BENCH, "one")
    assert place.editors.settle(BENCH) is None  # no window is open
    folder = place.folder(entrance)
    with place.window(folder, lambda: (folder / "photo.png").write_bytes(b"\xff")):
        assert place.editors.settle(BENCH, to_train=True) is None  # it is not code
    with place.window(folder, lambda: (folder / "b.py").write_bytes(b"\xff")):
        assert "b.py is not saved" in place.editors.settle(BENCH, to_train=True)
        assert place.editors.settle(BENCH) is None  # nothing would be written over it
        assert place.editors.settle(Bench(8, BENCH.project, BENCH.model)) is None  # another person


def test_what_a_window_left_goes_in_its_file(place):
    folder = place.folder(place.editors.open(BENCH, "one"))
    seen = (folder / "a.py").stat().st_mtime_ns / 1e6
    place.editors.open(BENCH, "two", [Unsaved("a.py", "typed", seen), Unsaved("../b", "x", 0)])
    assert (folder / "a.py").read_text() == "typed" and not (folder.parent / "b").exists()


def test_nobody_waits_for_a_place_that_is_off(place):
    place.editors.open(BENCH, "one")
    place.turn_off()
    assert place.editors.settle(BENCH) is None


# Only where each person has their own ------------------------------------------------------------


@pytest.fixture
def each(tmp_path, monkeypatch):
    made = ForEach(tmp_path, answers, monkeypatch)
    yield made
    made.close()


def test_each_person_has_a_pod_that_sees_only_their_home(each):
    each.editors.open(BENCH, "one")
    each.editors.open(BENCH, "two")
    each.editors.open(Bench(8, BENCH.project, BENCH.model), "three")
    assert sorted(each.fake.pods) == ["vscode-p7", "vscode-p8"] and not each.fake.deleted
    one, other = (each.fake.pods[f"vscode-p{n}"] for n in (7, 8))
    assert one.password != other.password and PASSWORD not in (one.password, other.password)
    pod = one.manifest["spec"]
    [box] = pod["containers"]
    [home] = [one for one in box["volumeMounts"] if one["name"] == "homes"]
    assert home["subPath"] == "p7"
    assert pod["automountServiceAccountToken"] is False
    assert pod["securityContext"]["runAsNonRoot"] is True
    assert box["securityContext"] == {
        "readOnlyRootFilesystem": True,
        "allowPrivilegeEscalation": False,
        "capabilities": {"drop": ["ALL"]},
    }


def test_one_that_ended_or_is_of_another_version_is_made_again(each):
    each.editors.open(BENCH, "one")
    each.fake.pods["vscode-p7"].phase = "Succeeded"  # nobody had it open
    assert each.editors.settle(BENCH) is None
    each.editors.open(BENCH, "two")
    assert each.fake.deleted == ["vscode-p7"]
    each.editors.image = "editor:2"
    each.editors.open(BENCH, "three")
    assert each.fake.deleted == ["vscode-p7"] * 2


def test_when_there_is_no_room_or_it_is_slow_the_person_knows_why(each):
    each.fake.has_room = False
    with pytest.raises(EditorsDown, match="in use now"):
        each.editors.open(BENCH, "one")
    assert each.fake.pods == {}  # nothing waits there without a person
    each.fake.has_room, each.fake.starts_after = True, 10**6
    each.editors.times = Times(ready=0.05, room=0.01, between=0.01)
    with pytest.raises(EditorsDown, match="getting ready"):
        each.editors.open(BENCH, "one")
    assert list(each.fake.pods) == ["vscode-p7"]  # the next time it is there


# Only of the container beside Nexus ----------------------------------------------------------


def test_the_door_opens_only_with_its_password_and_to_its_own_folders(tmp_path, monkeypatch):
    beside = Beside(tmp_path, answers, monkeypatch)
    try:
        about = {"person": "p7", "project": "a", "model": "b", "key": "k"}
        assert beside.client.post("/open", json=about | {"model": "../.."}).status_code == 409
        assert beside.client.post("/open", json=[]).status_code == 400
        assert beside.client.post("/open", json={"person": "p7"}).status_code == 400
        folder = beside.client.post("/open", json=about).json()["folder"]
        assert (
            beside.client.get("/state", params={"folder": folder, "window": "one"}).json()["files"]
            == 1
        )
        for other in ("/etc", str(tmp_path / "work"), f"{folder}/.."):
            assert (
                beside.client.get("/state", params={"folder": other, "window": "one"}).status_code
                == 409
            )
        for wrong in ({}, {"X-Nexus-Door": "no"}):
            beside.client.headers.pop("X-Nexus-Door", None)
            got = beside.client.get(
                "/state", params={"folder": folder, "window": "one"}, headers=wrong
            )
            assert got.status_code == 401
    finally:
        beside.close()


def test_one_vscode_for_everybody_is_never_for_a_server(monkeypatch):
    with pytest.raises(RuntimeError):
        OneEditor.of(Settings(environment="production", editor_door="http://editor"))
    # And Nexus goes on there, without VS Code.
    monkeypatch.setattr(
        editors, "get_settings", lambda: Settings(environment="production", editor_door="http://x")
    )
    assert editors._connect.__wrapped__() is None
