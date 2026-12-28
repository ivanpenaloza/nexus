"""What Nexus and the extension ask of the door. The times are limits, never something to wait for:
a test only waits for what another thread does, and gives it a minute."""

import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import pytest
from fake_nexus import FakeNexus

from nexus_editor import door
from nexus_editor.door import Benches, Limits, server
from nexus_editor.nexus import Closed, Unreachable

WHO = ("p1", "sample", "card-default")
PASSWORD = "only-for-this-test-0123456789"
MINUTE = 60.0


@pytest.fixture
def nexus(monkeypatch):
    fake = FakeNexus(a_py="one", b_py="two")
    monkeypatch.setattr(door, "Nexus", lambda address, key: fake)
    return fake


@pytest.fixture
def make(tmp_path, nexus):
    """One model that is open, with the limits that each test needs."""

    def with_limits(**limits: float):
        usual = dict.fromkeys(("answers", "saves", "settles", "listens"), MINUTE)
        usual["between_looks"] = 0.0
        benches = Benches(tmp_path, "http://nexus", Limits(**(usual | limits)))
        folder = benches.open(*WHO, "key")
        return benches, benches.of(folder)

    return with_limits


class Extension(threading.Thread):
    """As extension.js: it is always asking, and when it is told, it saves and says so."""

    def __init__(self, bench, name="one", on_save=lambda: "", answers=True):
        super().__init__(daemon=True)
        self.bench, self.name_, self.on_save, self.answers = bench, name, on_save, answers
        self.is_over, self.told = False, 0
        self.bench.windows.listen(name, 0, "", 0)  # it is already open when the test goes on
        self.start()

    def run(self):
        saved, unsaved = 0, ""
        while not self.is_over:
            number = self.bench.windows.listen(self.name_, saved, unsaved, 0.02)
            if number > self.told:
                self.told = number
                if self.answers:
                    saved, unsaved = number, self.on_save()


def not_called(*_):
    raise AssertionError("Nobody had to ask this.")


def test_without_a_window_there_is_nothing_to_wait_for(make, nexus):
    benches, bench = make()
    (bench.mirror.folder / "a.py").write_text("written")
    nexus.files = not_called
    assert benches.settle("p1", "sample", "another") is None
    assert benches.settle(*WHO) is None  # it is open, but no window ever asked
    bench.windows.listen("one", 0, "", 0)
    bench.windows.ones["one"].seen -= 61
    benches.of(str(bench.mirror.folder))  # what others ask is not a window
    assert benches.settle(*WHO) is None and bench.windows.save == 0


def test_what_is_not_saved_in_vs_code_goes_to_nexus(make, nexus):
    benches, bench = make()

    def save_all():
        (bench.mirror.folder / "a.py").write_text("typed and not saved")
        return ""

    window = Extension(bench, on_save=save_all)
    assert benches.settle(*WHO) is None
    window.is_over = True
    assert nexus.texts()["a.py"] == "typed and not saved" and window.told == 1


def test_every_window_of_the_model_saves(make, nexus):
    benches, bench = make()

    def writes(name):
        return lambda: (bench.mirror.folder / name).write_text(f"of {name}") and ""

    windows = [Extension(bench, name, writes(name)) for name in ("a.py", "b.py")]
    assert benches.settle(*WHO) is None
    for window in windows:
        window.is_over = True
    assert nexus.texts() == {"a.py": "of a.py", "b.py": "of b.py"}


def test_a_file_that_vs_code_could_not_save(make, nexus):
    benches, bench = make()
    answers = ["a.py", ""]
    window = Extension(bench, on_save=lambda: answers.pop(0))
    assert "could not save a.py" in benches.settle(*WHO)
    assert benches.settle(*WHO) is None  # and once it could, it is forgotten
    window.is_over = True


def test_a_window_that_was_just_closed_is_waited_for_only_once(make, nexus):
    benches, bench = make(saves=0.01)
    window = Extension(bench, answers=False)
    (bench.mirror.folder / "a.py").write_text("saved before it was closed")
    assert benches.settle(*WHO) is None
    assert nexus.texts()["a.py"] == "saved before it was closed"
    bench.windows.limits = Limits(saves=MINUTE)
    window.is_over = True
    before = time.monotonic()
    assert benches.settle(*WHO) is None
    assert time.monotonic() - before < MINUTE / 2
    # It was only slow: from its first answer, it counts again.
    bench.windows.listen("one", 2, "", 0)
    assert not bench.windows.ones["one"].is_silent


def test_a_training_never_uses_old_text_without_saying_it(make, nexus):
    benches, bench = make(saves=0.01)
    silent = Extension(bench, answers=False)
    assert "press Train again" in benches.settle(*WHO, to_train=True)
    assert benches.settle(*WHO, to_train=True) is None  # they looked, and pressed again
    silent.is_over = True


def test_another_change_does_not_use_up_the_warning(make, nexus):
    benches, bench = make(saves=0.01)
    silent = Extension(bench, answers=False)
    assert benches.settle(*WHO) is None  # as when the kind of model changes
    assert "press Train again" in benches.settle(*WHO, to_train=True)
    assert benches.settle(*WHO, to_train=True) is None
    silent.is_over = True


def test_the_window_before_a_reload_is_not_missed(make, nexus):
    benches, bench = make(saves=0.5)
    before, now = Extension(bench, "before", answers=False), Extension(bench, "now")
    assert benches.settle(*WHO, to_train=True) is None
    assert bench.windows.ones["before"].is_silent and not bench.windows.ones["now"].is_silent
    before.is_over = now.is_over = True


def test_a_window_that_asked_some_seconds_ago_is_not_asked(make, nexus):
    benches, bench = make(answers=0.0)
    bench.windows.listen("one", 0, "", 0)
    bench.windows.ones["one"].seen -= 1
    (bench.mirror.folder / "a.py").write_text("in the folder")
    assert benches.settle(*WHO) is None
    assert nexus.texts()["a.py"] == "in the folder"


def test_the_answer_to_a_window_waits_until_it_has_to_save(make):
    _, bench = make()
    said = []
    listening = threading.Thread(
        target=lambda: said.append(bench.windows.listen("one", 0, "", MINUTE)), daemon=True
    )
    listening.start()
    while not bench.windows.is_any_open():
        time.sleep(0.001)
    asking = threading.Thread(target=bench.windows.ask_to_save, daemon=True)
    asking.start()
    listening.join(MINUTE / 2)
    assert said == [1]
    # While somebody waits for its answer, the rest goes on.
    bench.mirror.turn()
    assert bench.mirror.state()["problem"] is None and asking.is_alive()
    # It is told only once, so a save that never ends does not make it ask without a pause.
    assert bench.windows.listen("one", 0, "", 0) == 1 and asking.is_alive()
    bench.windows.listen("one", 1, "", 0)
    asking.join(MINUTE / 2)
    assert not asking.is_alive()


def test_why_nexus_does_not_have_it(make, nexus):
    benches, bench = make()
    window = Extension(bench)
    (bench.mirror.folder / "bad name.py").write_text("x")
    assert "bad name.py is not saved in Nexus" in benches.settle(*WHO, to_train=True)
    assert benches.settle(*WHO) is None  # only a training needs every file
    (bench.mirror.folder / "bad name.py").unlink()
    (bench.mirror.folder / "a.py").write_text("mine")
    nexus.write("a.py", "theirs")
    assert "a.py was changed in two places" in benches.settle(*WHO)
    bench.mirror.resolve("a.py", "mine")
    assert benches.settle(*WHO) is None and nexus.texts()["a.py"] == "mine"
    nexus.down = Unreachable("Nexus does not answer.")
    assert "does not answer" in benches.settle(*WHO)
    nexus.down = Closed(401, "no-session", "Your session in Nexus ended.")
    assert "Open this model again" in benches.settle(*WHO)
    window.is_over = True


def test_a_slow_nexus_does_not_make_it_longer(make, nexus):
    benches, bench = make(settles=0.05)
    window = Extension(bench)
    goes_on, real = threading.Event(), nexus.files

    def slow():
        goes_on.wait(MINUTE)
        return real()

    nexus.files = slow
    try:
        before = time.monotonic()
        assert "takes too long" in benches.settle(*WHO)
        assert time.monotonic() - before < MINUTE / 2
        assert bench.mirror.state()["problem"] is None  # and the windows are still answered
    finally:
        goes_on.set()
        window.is_over = True


def test_the_limits_stay_under_what_nexus_waits():
    limits = Limits()
    assert limits.saves < limits.settles < 15 and limits.answers < limits.is_open


@pytest.fixture
def ask(make):
    benches, bench = make()
    listening = server(benches, PASSWORD, 0)
    threading.Thread(target=listening.serve_forever, daemon=True).start()

    def asked(method, path, about, password=PASSWORD):
        address = f"http://127.0.0.1:{listening.server_port}{path}"
        body = None
        if method == "GET":
            address += f"?{urllib.parse.urlencode(about)}"
        else:
            body = json.dumps(about).encode()
        one = urllib.request.Request(
            address, method=method, data=body, headers={"X-Nexus-Door": password}
        )
        try:
            with urllib.request.urlopen(one, timeout=MINUTE) as answer:
                return answer.status, json.load(answer)
        except urllib.error.HTTPError as no:
            return no.code, json.load(no)

    asked.folder = str(bench.mirror.folder)
    yield asked
    listening.shutdown()
    listening.server_close()


def test_as_nexus_and_the_extension_ask(ask):
    who = dict(zip(("person", "project", "model"), WHO, strict=True))
    assert ask("POST", "/settle", who) == (200, {"why": None})
    window = {"folder": ask.folder, "window": "one"}
    status, state = ask("GET", "/state", window)
    assert (status, state["save"], state["waiting"], state["files"]) == (200, 0, [], 2)

    settled = []
    settling = threading.Thread(target=lambda: settled.append(ask("POST", "/settle", who)))
    settling.start()
    assert ask("GET", "/state", window | {"wait": MINUTE})[1]["save"] == 1
    ask("GET", "/state", window | {"saved": 1, "unsaved": "a.py"})
    settling.join(MINUTE)
    assert settled == [(200, {"why": "VS Code could not save a.py. Save it there first."})]

    assert ask("POST", "/settle", {"person": "p1"})[0] == 400
    assert ask("POST", "/settle", who, password="another")[0] == 401
    assert ask("GET", "/state", {"folder": ask.folder})[0] == 400
    assert ask("GET", "/state", window | {"wait": "x"})[0] == 409
    assert ask("GET", "/state", window | {"folder": "/etc"})[0] == 409


def test_nothing_trains_from_here(ask):
    window = {"folder": ask.folder, "key": "1"}
    for method, path in (("POST", "/train"), ("GET", "/training"), ("POST", "/stop")):
        assert ask(method, path, window)[0] == 404


def test_opening_again_looks_at_once(make, nexus):
    """It looks slowly at a model that nobody has open, but not at one that is open again."""
    benches, bench = make()
    benches.turn()
    bench.looked = time.monotonic() - 2  # a look of a moment ago, as slow as they were
    bench.seen = time.monotonic() - 100
    looks = []
    bench.mirror.turn = lambda: looks.append(1)
    benches.turn()
    assert looks == []
    benches.of(str(bench.mirror.folder))
    benches.turn()
    assert looks == [1]


def test_the_terminals_end_when_nobody_has_the_model_open(make, monkeypatch):
    benches, bench = make()
    ended = []
    monkeypatch.setattr(door.programs, "end", lambda folder, how: ended.append((folder, how.name)))

    def later():
        bench.looked = float("-inf")
        benches.turn()

    later()
    assert ended == []
    bench.seen -= 61
    later()
    later()
    assert ended == [(bench.mirror.folder, "SIGHUP"), (bench.mirror.folder, "SIGKILL")]
    benches.of(str(bench.mirror.folder))
    later()
    bench.seen -= 61
    later()
    assert ended[-1][1] == "SIGHUP"  # the new ones are told first too


def test_a_container_that_starts_again_with_a_window_open(make, tmp_path):
    """What was written there is not known, so who trains hears it once."""
    make()
    again = Benches(tmp_path, "http://nexus")
    assert again.settle(*WHO) is None
    assert "did not say that it saved" in again.settle(*WHO, to_train=True)
    assert again.settle(*WHO, to_train=True) is None
    again = Benches(tmp_path, "http://nexus")
    again.open(*WHO, "key")  # the window came back, with what it had
    assert again.settle(*WHO, to_train=True) is None
    key = tmp_path / ".nexus/work" / "/".join(WHO) / "key"
    os.utime(key, (time.time() - 100,) * 2)
    assert Benches(tmp_path, "http://nexus").settle(*WHO, to_train=True) is None


def test_what_a_window_left_arrives_by_the_door(make, nexus, tmp_path):
    benches, bench = make()
    served = server(benches, PASSWORD, 0)
    threading.Thread(target=served.serve_forever, daemon=True).start()
    about = dict(zip(("person", "project", "model"), WHO, strict=True)) | {"key": "key"}

    def ask(left):
        request = urllib.request.Request(
            f"http://127.0.0.1:{served.server_address[1]}/open",
            json.dumps(about | {"left": left}).encode(),
            {"X-Nexus-Door": PASSWORD},
        )
        return urllib.request.urlopen(request, timeout=MINUTE).status

    try:
        seen = (bench.mirror.folder / "a.py").stat().st_mtime_ns / 1e6
        assert ask(json.dumps([{"path": "a.py", "text": "x" * 150_000, "seen": seen}])) == 200
        assert (bench.mirror.folder / "a.py").read_text() == "x" * 150_000
        for wrong in ("{", "[1]", '[{"path": "a.py"}]'):
            with pytest.raises(urllib.error.HTTPError, match="409"):
                ask(wrong)
    finally:
        served.shutdown()
        served.server_close()


def test_it_knows_since_when_nobody_has_it_open(tmp_path, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(door.time, "monotonic", lambda: now[0])
    monkeypatch.setattr(door.Mirror, "open", lambda self: None)
    monkeypatch.setattr(door.Mirror, "turn", lambda self: None)
    benches = door.Benches(tmp_path, "http://nexus")
    now[0] += 5
    assert benches.quiet_for() == 5
    folder = benches.open("p1", "project", "model", "key")
    now[0] += 7
    assert benches.quiet_for() == 7
    benches.of(folder)  # a window asks how it is going
    assert benches.quiet_for() == 0
