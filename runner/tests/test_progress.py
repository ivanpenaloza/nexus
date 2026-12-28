"""A training whose machine stops goes on, and gives the same model as one that never stopped.

The processes are really killed, the supervisor too, as when a machine loses its power.
"""

import errno
import json
import os
import pickle
import shutil
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

import numpy as np
import pytest

from tests.test_runner import CODE, NETWORK, PYTORCH, RIGHT, TREES, Place, events, records

MAIN = """
import sys
from nexus_runner.supervisor import main
sys.exit(main(sys.argv[1:], alone=False))
"""
# The code of a person, that stays still in one step until its machine "stops": so it is always cut
# in the middle, on a fast computer and on a slow one.
STILL = """
import importlib, time

def train(data, settings, track):
    after = track._saved["step"] if track._saved else 0
    stops = next((step for step in settings.pop("stops") if step > after + 1), None)
    tell = track._point

    def point(step, *measures):
        if step == stops and track.progress:
            time.sleep(600)
        tell(step, *measures)

    track._point = point
    return importlib.import_module(settings.pop("file")).train(data, settings, track)
"""
STOPS_EARLY = TREES.replace(
    "callbacks=[track], verbose_eval=False", "callbacks=[track], early_stopping_rounds=20"
)
SAVES = {
    "training/trees.py": STOPS_EARLY,
    "training/network.py": NETWORK.replace(
        'range(settings["epochs"])', 'track.epochs(settings["epochs"], network)'
    ),
    "training/pytorch.py": PYTORCH.replace(
        'range(settings["epochs"])', 'track.epochs(settings["epochs"], network, learning)'
    ),
    "training/still.py": STILL,
}
KINDS = {
    "trees": RIGHT
    | {"rounds": 300, "eta": 0.05, "subsample": 0.7, "colsample_bytree": 0.5}
    | {"colsample_bynode": 0.5},
    "network": {"layers": [8, 4], "epochs": 60},
    "pytorch": {"epochs": 60},
}


class Machine:
    """Where one job runs: a supervisor in a process of its own, as in a Pod."""

    def __init__(self, folder: Path, job: str, work: Path, save_seconds: float = 0) -> None:
        self.out, self.work = folder / job / "out", work
        work.mkdir()
        self.process = subprocess.Popen(
            [sys.executable, "-c", MAIN, "--one", job, "--save-seconds", str(save_seconds)],
            env=os.environ | {"NEXUS_JOBS": str(folder), "NEXUS_WORK": str(work)},
        )

    def wait_for_step(self, step: int) -> None:
        for _ in range(120 * 50):
            assert self.process.poll() is None, (self.out / "log.txt").read_text()
            saved = self.out / "progress" / "progress.json"
            if saved.exists() and json.loads(saved.read_text())["step"] == step:
                return
            time.sleep(0.02)
        raise AssertionError((self.out / "log.txt").read_text())

    def loses_its_power(self) -> None:
        """Its processes end at once, and what was only on its disk is gone."""
        [work] = _children(self.process.pid)
        for number in (self.process.pid, work):
            os.kill(number, signal.SIGKILL)
        self.process.wait()
        shutil.rmtree(self.work)

    def ends(self) -> dict:
        assert self.process.wait(timeout=150) == 0
        return json.loads((self.out / "end.json").read_text())


def _children(of: int) -> list[int]:
    found = Path(f"/proc/{of}/task").glob("*/children")
    return [int(number) for one in found for number in one.read_text().split()]


def points(folder: Path) -> list[dict]:
    return [event["point"] for event in events(folder) if "point" in event]


@pytest.mark.parametrize("kind", KINDS)
def test_a_training_that_was_cut_twice_gives_the_same_model(tmp_path, kind):
    place = Place(tmp_path)
    about = {"train": "training/still.py"}
    settings = KINDS[kind] | {"file": f"training.{kind}"}
    whole = place.leave("whole", SAVES, **about, settings=settings | {"stops": []})
    cut = place.leave("cut", SAVES, **about, settings=settings | {"stops": [9, 25]})
    assert Machine(place.jobs, "whole", tmp_path / "a", 600).ends()["state"] == "finished"
    assert not (whole / "out" / "progress").exists()

    for number, step in enumerate((8, 24)):
        machine = Machine(place.jobs, "cut", tmp_path / f"b{number}")
        machine.wait_for_step(step)
        machine.loses_its_power()
        assert not (cut / "out" / "end.json").exists()
        (cut / "out" / "started").unlink()  # as Nexus does when it asks again
    assert Machine(place.jobs, "cut", tmp_path / "c").ends()["state"] == "finished"

    assert points(cut) == points(whole) and len(points(whole)) > 30
    assert events(cut)[-1] == events(whole)[-1]  # the measures and the best step
    log = (cut / "out" / "log.txt").read_text()
    assert "It goes on after step 8," in log and "It goes on after step 24," in log
    if kind == "trees":
        assert len(points(whole)) < 300, "it must stop early, which depends on every round before"
        first = [line for line in log.splitlines() if line.startswith("[0]")]
        assert len(first) == 4  # the first try of each of the 3 machines, and the training once
        names = ["model.ubj"] * 2
    else:
        names = ["model.pkl"] * 2
    left = [
        (one / "out" / name).read_bytes() for one, name in zip((cut, whole), names, strict=True)
    ]
    if kind == "trees":
        assert left[0] == left[1]
        return
    scores = [pickle.loads(one).predict_proba(records(500, 9)[["a", "b"]]) for one in left]
    assert np.array_equal(*scores)


def test_two_trainings_one_after_another_go_on_in_the_second(tmp_path):
    twice = """
from training import trees
def train(data, settings, track):
    trees.train(data, dict(settings), track)
    return trees.train(data, settings | {"max_depth": 3}, track)
"""
    # Its steps are 0 to 11 two times, so the second training is told apart by its number.
    still = STILL.replace("tell(step, *measures)", "tell(step, *measures); told.append(step)")
    still = still.replace("    after =", "    told = []\n    after =")
    still = still.replace("if step == stops", "if len(told) == 17 and not after and stops")
    place, code = Place(tmp_path), SAVES | {"training/twice.py": twice, "training/still.py": still}
    about = {"train": "training/still.py"}
    settings = RIGHT | {"subsample": 0.6, "file": "training.twice"}
    whole = place.leave("whole", code, **about, settings=settings | {"stops": []})
    cut = place.leave("cut", code, **about, settings=settings | {"stops": [99]})
    assert Machine(place.jobs, "whole", tmp_path / "a", 600).ends()["state"] == "finished"
    machine = Machine(place.jobs, "cut", tmp_path / "b")
    for _ in range(3000):
        if (cut / "out" / "events.jsonl").exists() and len(points(cut)) == 17:
            break
        time.sleep(0.02)
    machine.wait_for_step(4)
    machine.loses_its_power()
    assert Machine(place.jobs, "cut", tmp_path / "c").ends()["state"] == "finished"
    assert points(cut) == points(whole) and len(points(whole)) == 24
    assert (cut / "out" / "model.ubj").read_bytes() == (whole / "out" / "model.ubj").read_bytes()


def test_code_from_before_begins_again_and_its_curve_too(tmp_path):
    """It uses ``range`` and not ``track.epochs``: it never saves, and works as always."""
    place = Place(tmp_path)
    code = {"training/still.py": STILL}
    settings = KINDS["network"] | {"file": "training.network", "stops": [9]}
    folder = place.leave("old", code, train="training/still.py", settings=settings)
    machine = Machine(place.jobs, "old", tmp_path / "a")
    for _ in range(6000):
        if (folder / "out" / "events.jsonl").exists() and len(points(folder)) == 9:
            break
        time.sleep(0.02)
    machine.loses_its_power()
    assert not (folder / "out" / "progress").exists()
    about = json.loads((folder / "job.json").read_text())
    about["settings"]["stops"] = []
    (folder / "job.json").write_text(json.dumps(about))
    assert Machine(place.jobs, "old", tmp_path / "b").ends()["state"] == "finished"
    steps = [point["step"] for point in points(folder)]
    assert steps == list(range(len(steps))) and len(steps) > 9


@pytest.mark.parametrize("kind", ["not a pickle", "other libraries", "not of this code"])
def test_what_cannot_be_used_is_said_and_it_begins_again(tmp_path, kind):
    place = Place(tmp_path)
    folder = place.leave("one", SAVES, train="training/network.py", settings=KINDS["network"])
    from nexus_runner import libraries

    good = {"libraries": libraries(), "step": 5, "part": 1, "points": [], "told": 0}
    saved = {
        "not a pickle": b"nothing",
        "other libraries": pickle.dumps(good | {"libraries": ["Python 2"], "training": b""}),
        "not of this code": pickle.dumps(good | {"training": b"nothing"}),
    }
    (folder / "out" / "progress").mkdir()
    (folder / "out" / "progress" / "state.bin").write_bytes(saved[kind])
    assert Machine(place.jobs, "one", tmp_path / "a").ends()["state"] == "finished"
    assert "What was saved cannot be used" in (folder / "out" / "log.txt").read_text()
    assert points(folder)[0]["step"] == 0


def test_told_to_stop_it_leaves_the_last_progress_and_does_not_say_that_it_ended(tmp_path):
    place = Place(tmp_path)
    settings = KINDS["pytorch"] | {"file": "training.pytorch", "stops": [9]}
    folder = place.leave("one", SAVES, train="training/still.py", settings=settings)
    machine = Machine(place.jobs, "one", tmp_path / "a")
    machine.wait_for_step(8)
    [work] = _children(machine.process.pid)
    # As systemd does when a machine turns off: everybody at once.
    os.kill(work, signal.SIGTERM)
    os.kill(machine.process.pid, signal.SIGTERM)
    assert machine.process.wait(timeout=20) == 143
    assert sorted(path.name for path in (folder / "out").iterdir()) == [
        *("events.jsonl", "log.txt", "progress", "started")
    ]
    about = json.loads((folder / "out" / "progress" / "progress.json").read_text())
    assert about["step"] == 8 and time.time() - about["at"] < 100
    assert not Path(f"/proc/{work}").exists() and list((tmp_path / "a").iterdir()) == []


def test_a_save_that_was_ready_is_taken_before_leaving(tmp_path):
    """The supervisor looks at it rarely, so the last one is still inside when it is told to stop."""
    place = Place(tmp_path)
    settings = KINDS["pytorch"] | {"file": "training.pytorch", "stops": [9]}
    folder = place.leave("one", SAVES, train="training/still.py", settings=settings)
    supervisor = place.supervisor
    supervisor.save_seconds = 0
    supervisor.turn()
    [one] = supervisor.running.values()
    one.next_save = time.monotonic() + 9999
    for _ in range(6000):
        if one.saves and one.saves[0] == 8:
            break
        supervisor.turn()
        time.sleep(0.02)
    assert not (folder / "out" / "progress").exists()
    supervisor.leave()
    about = json.loads((folder / "out" / "progress" / "progress.json").read_text())
    assert about["step"] == 8 and not supervisor.running
    supervisor.begin()  # the container beside Nexus says that it was lost, as always
    assert json.loads((folder / "out" / "end.json").read_text())["lost"] is True


def test_what_is_saved_is_not_believed(tmp_path):
    """A link to a file of the machine, a number that is not one, and saving all the time."""
    lies = """
import os, sys, time
def train(data, settings, track):
    if track.progress is None:
        return 1
    mine = os.path.dirname(os.getcwd())
    os.symlink("/etc/passwd", os.path.join(mine, "progress", "state.bin"))
    os.write(int(sys.argv[2]), b'{"saved": 1}\\n')
    time.sleep(1)
    os.remove(os.path.join(mine, "progress", "state.bin"))
    open(os.path.join(mine, "progress", "state.bin"), "w").write("mine")
    os.write(int(sys.argv[2]), b'{"saved": "../../x"}\\n')
    time.sleep(1)
    os.rename(os.path.join(mine, "progress"), os.path.join(mine, "other"))
    os.symlink("/etc", os.path.join(mine, "progress"))
    os.write(int(sys.argv[2]), b'{"saved": 3}\\n')
    time.sleep(1)
"""
    predict = "def predict(model, records):\n    return records.a * 0\n"
    place = Place(tmp_path)
    place.supervisor.save_seconds = 0
    folder = place.leave("one", {"training/trees.py": lies, "inference/predict.py": predict})
    place.wait(folder)
    assert (folder / "out" / "progress" / "state.bin").read_text() == "mine"
    about = json.loads((folder / "out" / "progress" / "progress.json").read_text())
    assert about["step"] is None
    assert not any("saved" in event for event in events(folder))


@pytest.mark.parametrize(
    ("line", "said"),
    [
        ("track.epochs(3)", "track.epochs needs what it has to save"),
        ("track.epochs(3, [1, 2])", "track.epochs saves networks and optimizers, not list."),
    ],
)
def test_a_wrong_use_is_said_in_the_first_check(tmp_path, line, said):
    code = f"def train(data, settings, track):\n    for _ in {line}:\n        pass\n"
    place = Place(tmp_path)
    folder = place.leave("one", {"training/trees.py": code})
    end = place.wait(folder)
    assert "training/trees.py, line 2" in end["problem"] and said in end["problem"]


def test_a_training_that_cannot_be_saved_still_ends(tmp_path):
    hides = SAVES["training/network.py"].replace(
        "    for epoch", "    network.hides = lambda: 1\n    for epoch"
    )
    hides = hides.replace("    return track.best", "    del network.hides\n    return network")
    hides = hides.replace("if track(epoch, scale, network)", "if False")
    predict = CODE["inference/predict.py"]
    place = Place(tmp_path)
    place.supervisor.save_seconds = 0
    code = {"training/network.py": hides, "inference/predict.py": predict}
    folder = place.leave("one", code, train="training/network.py", settings=KINDS["network"])
    assert place.wait(folder)["state"] == "finished"
    log = (folder / "out" / "log.txt").read_text()
    assert log.count("This training cannot save its progress") == 1


@pytest.mark.parametrize("written", ["stop", "out/end.json"])
def test_what_another_machine_has_just_written_is_seen(tmp_path, monkeypatch, written):
    """In a shared folder a file that was missing stays missing until its folder is opened."""
    place = Place(tmp_path)
    folder = place.leave("one")
    file = folder / written
    file.write_text('{"state": "stopped"}')
    hidden = {str(file)}

    def look(path, *args, real=os.stat, **more):
        if isinstance(path, str | Path) and str(path) in hidden:
            raise FileNotFoundError(errno.ENOENT, "it is missing", str(path))
        return real(path, *args, **more)

    def opened(path, real=os.scandir):
        if str(path) == str(file.parent):
            hidden.clear()
        return real(path)

    with monkeypatch.context() as patch:
        patch.setattr(os, "stat", look)
        patch.setattr(os, "scandir", opened)
        assert not file.exists()
        late = threading.Event()
        limit = threading.Timer(20, late.set)  # if it never sees the file, it says so and ends
        limit.start()
        assert place.supervisor.only("one", late)
        limit.cancel()
    assert json.loads((folder / "out/end.json").read_text())["state"] == "stopped"
    assert not (folder / "out/started").exists()  # its code never ran


def test_one_job_ends_with_a_number_that_says_what_happened(tmp_path):
    place = Place(tmp_path)
    bad = place.leave("bad", {"training/trees.py": "def train(*_):\n    return 1 / 0\n"})
    assert Machine(place.jobs, "bad", tmp_path / "a").ends()["state"] == "failed"
    before = (bad / "out" / "end.json").stat().st_mtime_ns
    assert Machine(place.jobs, "bad", tmp_path / "b").ends()["state"] == "failed"  # not done again
    assert (bad / "out" / "end.json").stat().st_mtime_ns == before
    for name in ("nobody", "../jobs/bad"):
        machine = Machine(place.jobs, name, tmp_path / f"c{len(name)}")
        assert machine.process.wait(timeout=60) == 1
    stopped = place.leave("stopped")
    (stopped / "stop").touch()
    assert Machine(place.jobs, "stopped", tmp_path / "d").ends()["state"] == "stopped"
    assert not (place.jobs / "runner.json").exists()  # its Pod sees only the folder of its job


def test_the_libraries_are_written_for_whoever_asks(tmp_path):
    done = subprocess.run([sys.executable, "-c", MAIN, "--about", str(tmp_path / "about.json")])
    assert done.returncode == 0
    about = json.loads((tmp_path / "about.json").read_text())
    assert list(about) == ["libraries"] and "xgboost-cpu 3.5.0" in about["libraries"]
    assert [path.name for path in tmp_path.iterdir()] == ["about.json"]


def test_another_machine_sees_the_log_and_the_curve_within_seconds(tmp_path, monkeypatch):
    """In a shared folder, what is written is seen only after an fsync."""
    shown = []
    real = os.fsync
    monkeypatch.setattr(os, "fsync", lambda file: (shown.append(_path(file)), real(file)))
    monkeypatch.setattr("nexus_runner.supervisor.SHOW_SECONDS", 0.5)
    place = Place(tmp_path)
    slow = "import time\ndef train(*_):\n    print('begun', flush=True)\n    time.sleep(3)\n"
    folder = place.leave("one", {"training/trees.py": slow})
    place.wait(folder, until="log.txt")
    [one] = place.supervisor.running.values()
    for _ in range(100):
        place.supervisor.turn()
        time.sleep(0.02)
    assert one.process.poll() is None
    assert {"log.txt", "events.jsonl"} <= set(shown)
    assert shown.count("log.txt") <= 5, "not at every turn"
    place.wait(folder)
    assert shown[-1] == ".end.json.part"


def _path(file: int) -> str:
    return Path(os.readlink(f"/proc/self/fd/{file}")).name
