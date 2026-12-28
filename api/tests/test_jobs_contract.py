"""What every place that runs the code of people must do. The container beside Nexus is one."""

import json
import threading
import time

import numpy as np
import pandas as pd
import pytest
from nexus_runner.supervisor import Supervisor

from nexus_api.making.folder_jobs import FolderJobs
from nexus_api.making.jobs import ENDED, Job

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
CODE = {"training/own.py": TRAIN, "inference/predict.py": PREDICT, "notes.md": "ñandú"}


class Beside:
    """The real supervisor, without the container."""

    def __init__(self, folder) -> None:
        jobs, work = folder / "jobs", folder / "work"
        jobs.mkdir()
        work.mkdir()
        self.supervisor = Supervisor(jobs, work, alone=False)
        self.runner = FolderJobs(jobs)
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self._turn, daemon=True)

    def _turn(self) -> None:
        while not self.stop.is_set():
            self.supervisor.turn()
            time.sleep(0.02)

    def on(self) -> None:
        self.thread.start()

    def close(self) -> None:
        self.stop.set()
        if self.thread.is_alive():
            self.thread.join()


@pytest.fixture(params=[Beside])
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
    assert any(one.startswith("xgboost-cpu ") for one in runner.libraries())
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
    slow = "import time\ndef train(*_):\n    time.sleep(60)\n"
    place.runner.start(job(files=CODE | {"training/own.py": slow}))
    place.runner.start(job("never"))
    place.runner.stop("never")
    place.runner.stop("nobody")
    place.on()
    wait(place, "one", ["running"])
    place.runner.stop("one")
    assert wait(place, "one").state == wait(place, "never").state == "stopped"


def test_a_job_that_was_cut_says_that_it_was_not_the_code(place, tmp_path):
    slow = "import time\ndef train(*_):\n    time.sleep(60)\n"
    place.runner.start(job(files=CODE | {"training/own.py": slow}))
    place.on()
    assert not wait(place, "one", ["running"]).was_lost
    place.close()
    for one in place.supervisor.running.values():
        one.process.kill()
        one.process.wait()
    Supervisor(tmp_path / "jobs", tmp_path / "work", alone=False).begin()
    ended = wait(place, "one")
    assert (ended.state, ended.was_lost) == ("failed", True) and "started again" in ended.problem


def test_a_name_never_leaves_the_folder(place):
    for wrong in ("../one", ".one", "a/b", ""):
        with pytest.raises(ValueError):
            place.runner.start(job(wrong))


def test_what_is_half_written_is_not_there(place, tmp_path):
    out = tmp_path / "jobs" / "one" / "out"
    out.mkdir(parents=True)
    (out / "events.jsonl").write_text(json.dumps({"check": "It runs"}) + '\n{"check": "One r')
    assert place.runner.progress("one").events == [{"check": "It runs"}]


def test_long_work_is_let_finish_when_it_is_asked(place):
    place.supervisor.minutes = {"train": 0.0, "score": 0.0}  # what is usual is already late
    slow = CODE | {"training/own.py": "import time\ntime.sleep(1)\n" + TRAIN}
    place.runner.start(job(files=slow))
    place.runner.start(job("days", files=slow, most_hours=168))
    place.on()
    assert "more than" in wait(place, "one").problem
    assert wait(place, "days").state == "finished"
