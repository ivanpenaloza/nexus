"""What every place that runs the code of people must do: the container beside Nexus, and
Kubernetes."""

import json
import threading
import time

import numpy as np
import pandas as pd
import pytest
from nexus_runner.supervisor import Supervisor

from nexus_api.making.folder_jobs import FolderJobs
from nexus_api.making.jobs import ENDED, Job
from nexus_api.making.kubernetes_jobs import Cluster, KubernetesJobs, Times
from tests.fake_kubernetes import FakeKubernetes, Turning

TRAIN = """
import json, pathlib
def train(data, settings, track):
    print("learning", settings["turns"])
    return Model()
class Model:
    def give(self, records):
        return records.a * 0 + 0.25
"""
PREDICT = "def predict(model, records):\n    return model.give(records)\n"
SLOW = "import time\ndef train(*_):\n    time.sleep(60)\n"
# It ends only when it goes on from something that it had saved.
ENDS_THE_SECOND_TIME = TRAIN.replace(
    "    return Model()",
    """
    import time
    calls.append(1)
    if len(calls) == 1:  # the runner tries it first with a few records
        return Model()
    net, first = Net(), None
    for step in track.epochs(10**6, net):
        first = step if first is None else first
        if first > 0 and step > first + 2:
            assert net.steps == step, "it did not go on with what it had"
            print("went on from", first)
            return Model()
        net.steps = step + 1
        time.sleep(0.02)
calls = []
class Net:
    steps = 0""",
)
CODE = {"training/own.py": TRAIN, "inference/predict.py": PREDICT, "notes.md": "ñandú"}


class Beside:
    """The real supervisor, without the container."""

    lost = "started again"

    def __init__(self, folder) -> None:
        self.folders = folder / "jobs", folder / "work"
        for one in self.folders:
            one.mkdir()
        self.supervisor = self._another()
        self.runner = FolderJobs(folder / "jobs")
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self._turn, daemon=True)

    def _another(self) -> Supervisor:
        return Supervisor(*self.folders, alone=False, save_seconds=0.05)

    def _turn(self) -> None:
        while not self.stop.is_set():
            self.supervisor.turn()
            time.sleep(0.02)

    def on(self) -> None:
        self.thread.start()

    def hurry(self) -> None:
        """What is usual is already late."""
        self.supervisor.minutes = {"train": 0.0, "score": 0.0}

    def cut(self) -> None:
        """The container goes away with what it was running, and comes back."""
        self.close()
        for one in self.supervisor.running.values():
            one.process.kill()
            one.process.wait()
        self.supervisor = self._another()
        self.supervisor.begin()
        self.stop.clear()
        self.thread = threading.Thread(target=self._turn, daemon=True)
        self.on()

    def close(self) -> None:
        self.stop.set()
        if self.thread.is_alive():
            self.thread.join()


class InKubernetes:
    """The real supervisor, one for each Pod of a Kubernetes that is not real."""

    lost = "The machine where the code ran stopped."
    times = Times(look=0, quiet=0.05, long_folder=0.05, short_end=0.2, long_end=0.2, away=0.4)

    def __init__(self, folder) -> None:
        claims = {"jobs": folder / "jobs", "long-jobs": folder / "long-jobs"}
        for one in (*claims.values(), folder / "work"):
            one.mkdir()
        self.fake = FakeKubernetes(claims, folder / "work")
        self.runner = self.another_api()
        self.machines = Turning(self.fake)

    def another_api(self) -> KubernetesJobs:
        """It knows nothing but what the folders and Kubernetes say."""
        return KubernetesJobs(
            FolderJobs(self.fake.folders["jobs"]),
            FolderJobs(self.fake.folders["long-jobs"]),
            Cluster(lambda: (self.fake, self.fake), "nexus-jobs"),
            "nexus-runner:1",
            times=self.times,
        )

    def on(self) -> None:
        self.fake.is_on = {"trainings": True, "long": True}

    def hurry(self) -> None:
        self.fake.minutes = 0.0

    def cut(self) -> None:
        self.fake.cut()

    def close(self) -> None:
        self.machines.close()


@pytest.fixture(params=[Beside, InKubernetes])
def place(request, tmp_path):
    made = request.param(tmp_path)
    yield made
    made.close()


def table(target) -> None:
    pd.DataFrame({"a": range(100), "outcome": [0, 1] * 50}).to_parquet(target)


def job(id: str = "one", files=CODE, **changes) -> Job:
    about = {"kind": "train", "train": "training/own.py", "predict": "inference/predict.py"}
    about |= {"settings": {"turns": 3}, "tables": {"train": table, "validation": table}}
    return Job(id=id, files=files, **(about | changes))


def wait(place, id: str, states=ENDED):
    for _ in range(1500):
        progress = place.runner.progress(id)
        if progress and progress.state in states:
            return progress
        time.sleep(0.02)
    raise AssertionError(progress)


def until(asked, of=lambda found: found):
    for _ in range(1500):
        if of(found := asked()):
            return found
        time.sleep(0.02)
    raise AssertionError(found)


def test_a_job_trains_and_another_scores_with_what_it_left(place, tmp_path):
    runner = place.runner
    assert runner.libraries() is None and runner.progress("one") is None
    runner.start(job())
    assert runner.progress("one").state == "waiting"
    place.on()
    runner.start(job())  # asked twice, done once
    ended = wait(place, "one")
    assert (ended.state, ended.problem) == ("finished", None)
    assert "learning 3" in ended.log and ended.events[-1]["result"]
    libraries = until(runner.libraries)
    assert any(one.startswith("xgboost-cpu ") for one in libraries)
    model = tmp_path / runner.left("one").name
    model.write_bytes(runner.left("one").read_bytes())
    assert runner.ended() == ["one"]
    runner.forget("one")
    assert runner.progress("one") is None and runner.left("one") is None

    def records(target):
        pd.DataFrame({"a": range(7)}).to_parquet(target)

    runner.start(job("two", kind="score", tables={"records": records}, model=model))
    assert wait(place, "two").state == "finished"
    assert np.frombuffer(runner.left("two").read_bytes(), "<f8").tolist() == [0.25] * 7


def test_the_mistakes_of_the_code_are_told(place):
    place.on()
    place.runner.start(job(files=CODE | {"training/own.py": "def train(*_):\n    1 / 0\n"}))
    ended = wait(place, "one")
    assert ended.state == "failed"
    assert ended.problem == "training/own.py, line 2: ZeroDivisionError: division by zero"
    assert place.runner.left("one") is None


def test_a_job_that_is_stopped_ends(place):
    place.runner.start(job(files=CODE | {"training/own.py": SLOW}))
    place.runner.start(job("never"))
    place.runner.stop("never")
    place.runner.stop("nobody")
    place.on()
    wait(place, "one", ["running"])
    place.runner.stop("one")
    assert wait(place, "one").state == wait(place, "never").state == "stopped"


def test_a_job_that_was_cut_says_that_it_was_not_the_code(place):
    place.runner.start(job(files=CODE | {"training/own.py": SLOW}))
    place.on()
    assert not wait(place, "one", ["running"]).was_lost
    place.cut()
    ended = wait(place, "one")
    assert (ended.state, ended.was_lost) == ("failed", True) and place.lost in ended.problem
    assert place.runner.ended() == ["one"]


def test_a_job_that_was_lost_goes_on_from_what_it_saved(place):
    runner = place.runner
    runner.start(job(files=CODE | {"training/own.py": ENDS_THE_SECOND_TIME}))
    runner.again("one")  # it was not lost, so nothing happens
    runner.again("nobody")
    place.on()
    saved = until(lambda: runner.progress("one"), lambda now: now.saved_at)
    assert saved.state == "running" and saved.saved_at.tzinfo
    place.cut()
    assert wait(place, "one").was_lost
    runner.again("one")
    runner.again("one")
    assert not runner.progress("one").was_lost
    ended = wait(place, "one")
    assert ended.state == "finished", ended.log
    assert "It goes on from what was saved." in ended.log and "went on from" in ended.log
    assert runner.left("one") and ended.saved_at >= saved.saved_at
    runner.forget("one")
    assert runner.progress("one") is None and runner.ended() == []


def test_a_job_that_was_lost_before_it_saved_begins_again(place):
    late = "import time\ntime.sleep(0.5)\n" + TRAIN
    place.runner.start(job(files=CODE | {"training/own.py": late}))
    place.on()
    wait(place, "one", ["running"])
    place.cut()
    assert wait(place, "one").was_lost
    place.runner.again("one")
    ended = wait(place, "one")
    assert ended.state == "finished" and ended.saved_at is None
    assert "It begins again: nothing was saved yet." in ended.log


def test_a_training_waits_for_its_turn_and_a_score_does_not(place, tmp_path):
    slow = CODE | {"training/own.py": SLOW}
    place.on()
    place.runner.start(job(files=slow))
    wait(place, "one", ["running"])
    place.runner.start(job("two", files=slow))
    waiting = until(lambda: place.runner.progress("two"), lambda now: now.waits_for)
    assert (waiting.state, waiting.waits_for) == ("waiting", "turn")
    model = tmp_path / "model.pkl"
    model.write_bytes(b"not a model")
    place.runner.start(job("three", kind="score", tables={"records": table}, model=model))
    assert wait(place, "three").state == "failed"  # it ran
    assert place.runner.progress("two").state == "waiting"
    for one in ("one", "two"):
        place.runner.stop(one)
        assert wait(place, one).state == "stopped"


def test_a_name_never_leaves_the_folder(place):
    for wrong in ("../one", ".one", "a/b", ""):
        with pytest.raises(ValueError):
            place.runner.start(job(wrong))


def test_what_is_half_written_is_not_there(place, tmp_path):
    out = tmp_path / "jobs" / "one" / "out"
    out.mkdir(parents=True)
    (out.parent / "job.json").write_text("{}")
    (out / "events.jsonl").write_text(json.dumps({"check": "It runs"}) + '\n{"check": "One r')
    assert place.runner.progress("one").events == [{"check": "It runs"}]


def test_long_work_is_let_finish_when_it_is_asked(place):
    place.hurry()
    slow = CODE | {"training/own.py": "import time\ntime.sleep(1)\n" + TRAIN}
    place.runner.start(job(files=slow))
    place.runner.start(job("days", files=slow, most_hours=168))
    place.on()
    assert "more than" in wait(place, "one").problem
    assert wait(place, "days").state == "finished"
