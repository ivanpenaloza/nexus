"""The code of people really runs here, in processes of their own, as in the container.

The users and the network of the container are tried in ``test_container.py``.
"""

import json
import time
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import xgboost as xgb

from nexus_runner.supervisor import Supervisor

TREES = """
import xgboost as xgb
COLUMNS = ["a", "b"]

def train(data, settings, track):
    learn = xgb.DMatrix(data.train[COLUMNS], data.train.outcome)
    check = xgb.DMatrix(data.validation[COLUMNS], data.validation.outcome)
    rounds = settings.pop("rounds")
    return xgb.train(
        {"objective": "binary:logistic", "eval_metric": ["auc", "logloss"], **settings},
        learn, num_boost_round=rounds, evals=[(learn, "train"), (check, "validation")],
        callbacks=[track], verbose_eval=False,
    )
"""
PREDICT = """
import xgboost as xgb
from training.trees import COLUMNS

def predict(model, records):
    if isinstance(model, xgb.Booster):
        return model.predict(xgb.DMatrix(records[COLUMNS]))
    return model.predict_proba(records[COLUMNS])[:, 1]
"""
NETWORK = """
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler
from training.trees import COLUMNS

def train(data, settings, track):
    scale = StandardScaler().fit(data.train[COLUMNS])
    network = MLPClassifier(hidden_layer_sizes=settings["layers"])
    learn = scale.transform(data.train[COLUMNS])
    for epoch in range(settings["epochs"]):
        network.partial_fit(learn, data.train.outcome, classes=[0, 1])
        if track(epoch, scale, network):
            break
    return track.best
"""
PYTORCH = """
import torch
from sklearn.preprocessing import StandardScaler
from training.trees import COLUMNS

def train(data, settings, track):
    scale = StandardScaler().fit(data.train[COLUMNS])
    learn = torch.tensor(scale.transform(data.train[COLUMNS]), dtype=torch.float32)
    answer = torch.tensor(data.train.outcome.to_numpy(), dtype=torch.float32)
    network = torch.nn.Sequential(
        torch.nn.Linear(2, 8), torch.nn.ReLU(), torch.nn.Dropout(0.1), torch.nn.Linear(8, 1)
    )
    learning = torch.optim.Adam(network.parameters(), lr=0.02)
    for epoch in range(settings["epochs"]):
        for some in torch.randperm(len(learn)).split(64):
            learning.zero_grad()
            made = network(learn[some]).squeeze(1)
            torch.nn.functional.binary_cross_entropy_with_logits(made, answer[some]).backward()
            learning.step()
        if track(epoch, scale, network):
            break
        assert network.training, "track must leave the network as it was"
    return track.best
"""
CODE = {
    "training/trees.py": TREES,
    "training/network.py": NETWORK,
    "training/pytorch.py": PYTORCH,
    "inference/predict.py": PREDICT,
}
RIGHT = {"max_depth": 2, "eta": 0.3, "rounds": 12}


def records(rows: int = 900, seed: int = 1) -> pd.DataFrame:
    r = np.random.default_rng(seed)
    found = pd.DataFrame({"a": r.normal(size=rows), "b": r.normal(size=rows)})
    found["outcome"] = (found["a"] + r.normal(size=rows) > 0.8).astype(int)
    return found


class Place:
    def __init__(self, folder: Path, **minutes: float) -> None:
        self.jobs, work = folder / "jobs", folder / "work"
        self.jobs.mkdir()
        work.mkdir()
        self.supervisor = Supervisor(
            self.jobs, work, alone=False, minutes={"train": 2, "score": 2} | minutes
        )
        self.supervisor.begin()

    def leave(self, name: str, code: dict[str, str] | None = None, **job) -> Path:
        folder = self.jobs / name
        for path, text in (CODE | (code or {})).items():
            file = folder / "in" / "code" / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text)
        (folder / "in" / "data").mkdir()
        (folder / "out").mkdir()
        records().to_parquet(folder / "in" / "data" / "train.parquet")
        records(400, 2).to_parquet(folder / "in" / "data" / "validation.parquet")
        about = {"kind": "train", "train": "training/trees.py", "settings": RIGHT}
        about |= {"predict": "inference/predict.py"} | job
        (folder / "job.json").write_text(json.dumps(about))
        return folder

    def wait(self, folder: Path, until: str = "end.json", seconds: float = 150) -> dict:
        """Longer than the two minutes of a job: the runner says that one is late, not the test."""
        for _ in range(int(seconds * 50)):
            self.supervisor.turn()
            if (path := folder / "out" / until).exists() and path.stat().st_size:
                return json.loads(path.read_text()) if until == "end.json" else {}
            time.sleep(0.02)
        raise AssertionError((folder / "out" / "log.txt").read_text())


def events(folder: Path) -> list[dict]:
    return [json.loads(line) for line in (folder / "out" / "events.jsonl").read_text().splitlines()]


def problem_of(place: Place, code: dict[str, str], **job) -> str:
    end = place.wait(place.leave("bad", code, **job))
    assert end["state"] == "failed", end
    return end["problem"]


@pytest.fixture
def place(tmp_path):
    return Place(tmp_path)


def test_trees_are_trained_and_every_round_is_told(place):
    folder = place.leave("one")
    assert place.wait(folder) == {"state": "finished", "problem": None}
    told = events(folder)
    assert [e["check"] for e in told if e.get("state") == "passed"] == [
        *("It runs", "Its tests pass", "One result for each record")
    ]
    points = [e["point"] for e in told if "point" in e]
    assert [p["step"] for p in points] == list(range(12))
    result = told[-1]["result"]
    assert 0.6 < result["validation"]["auc"] < 1
    assert result["validation"]["auc"] == pytest.approx(points[-1]["val_auc"], abs=1e-3)
    assert "AUC" in (folder / "out" / "log.txt").read_text()
    booster = xgb.Booster(model_file=folder / "out" / "model.ubj")
    assert booster.num_boosted_rounds() == 12
    assert not list(place.supervisor.work.iterdir())  # nothing of the job stays


@pytest.mark.parametrize("script", ["network", "pytorch"])
def test_a_network_is_trained_again_equal_and_scores_new_records(place, script):
    settings = {"layers": [8, 4], "epochs": 15}
    left = []
    for name in ("one", "two"):
        folder = place.leave(name, train=f"training/{script}.py", settings=settings)
        assert place.wait(folder)["state"] == "finished"
        left.append(events(folder)[-1]["result"]["validation"])
    assert left[0] == left[1]

    score = place.leave("three", kind="score")
    (score / "in" / "model").mkdir()
    model = (folder / "out" / "model.pkl").read_bytes()
    (score / "in" / "model" / "model.pkl").write_bytes(model)
    new = records(50, 3).drop(columns="outcome")
    new.to_parquet(score / "in" / "data" / "records.parquet")
    assert place.wait(score)["state"] == "finished"
    made = np.fromfile(score / "out" / "scores.f64")
    assert len(made) == 50 and ((made >= 0) & (made <= 1)).all()


def test_the_line_with_the_mistake_is_told(place):
    broken = TREES.replace('settings.pop("rounds")', 'settings.pop("turns")')
    said = problem_of(place, {"training/trees.py": broken})
    assert said == "training/trees.py, line 8: KeyError: 'turns'"


@pytest.mark.parametrize(
    ("code", "said"),
    [
        ({"training/trees.py": "def train(:\n"}, "training/trees.py, line 1: invalid syntax."),
        ({"training/trees.py": "x = 1\n"}, "training/trees.py has no function called train."),
        (
            {"inference/predict.py": "def predict(model, records):\n    return [0.5]\n"},
            "inference/predict.py gave 1 results for ",
        ),
        (
            {
                "inference/predict.py": "def predict(model, records):\n    return records.a * 0 + 7\n"
            },
            "inference/predict.py must give probabilities, from 0 to 1.",
        ),
        (
            {"tests/test_one.py": "def test_sum():\n    assert 1 + 1 == 3, 'no'\n"},
            "test_sum in tests/test_one.py does not pass: no",
        ),
        ({"training/trees.py": "import os\ndef train(*_):\n    os._exit(0)\n"}, "The code stopped"),
    ],
)
def test_what_is_wrong_is_said_in_words(place, code, said):
    assert problem_of(place, code).startswith(said)


def test_a_model_that_keeps_customers_is_refused(place):
    neighbours = """
from sklearn.neighbors import KNeighborsClassifier
COLUMNS = ["a", "b"]
def train(data, settings, track):
    return KNeighborsClassifier().fit(data.train[["a", "b"]], data.train.outcome)
"""
    assert "keeps records of customers" in problem_of(place, {"training/trees.py": neighbours})


def test_a_network_that_keeps_customers_is_refused(place):
    remembers = PYTORCH.replace(
        "    return track.best",
        "    track.best.network.register_buffer('seen', learn)\n    return track.best",
    )
    said = problem_of(
        place,
        {"training/pytorch.py": remembers},
        train="training/pytorch.py",
        settings={"epochs": 1},
    )
    assert "keeps records of customers" in said


def test_a_job_can_be_stopped_and_can_take_too_long(tmp_path):
    slow = "import time\ndef train(*_):\n    print('begun', flush=True)\n    time.sleep(60)\n"
    place = Place(tmp_path)  # with time: a slow computer needs it only to begin
    folder = place.leave("one", {"training/trees.py": slow})
    place.wait(folder, until="log.txt")
    (folder / "stop").touch()
    assert place.wait(folder)["state"] == "stopped"
    place.supervisor.minutes = place.supervisor.minutes | {"train": 0.1}
    late = place.leave("two", {"training/trees.py": slow})
    assert "more than 0.1 minutes" in place.wait(late)["problem"]


def test_nexus_can_ask_for_a_training_of_days(tmp_path):
    from nexus_runner.supervisor import _as_time

    slow = "import time\ndef train(*_):\n    print('begun', flush=True)\n    time.sleep(3)\n"
    place = Place(tmp_path, train=0.0)  # with the usual limit, any training would be late at once
    late = place.leave("usual", {"training/trees.py": slow})
    assert "more than 0 minutes" in place.wait(late)["problem"]
    long = place.leave("long", {"training/trees.py": slow}, most_hours=168)
    assert "must return the model" in place.wait(long)["problem"]  # it reached its end
    assert [_as_time(one) for one in (0.1, 20, 360, 10080)] == [
        "0.1 minutes",
        "20 minutes",
        "6 hours",
        "7 days",
    ]


def test_what_the_code_says_of_itself_is_not_believed(place):
    """It ends well and says so, but there is no model; or it is a link to another file."""
    lies = """
import os, sys
def train(*_):
    out = os.path.join(os.path.dirname(os.getcwd()), "out")
    {0}
    os.write(int(sys.argv[2]), b'{{"result": {{}}}}\\n')
    os._exit(0)
"""
    nothing = lies.format("pass")
    assert "without leaving" in problem_of(place, {"training/trees.py": nothing})
    link = lies.format("os.symlink('/etc/passwd', os.path.join(out, 'model.pkl'))")
    folder = place.leave("link", {"training/trees.py": link})
    assert place.wait(folder)["state"] == "failed"
    assert not (folder / "out" / "model.pkl").exists()


def ending(line: str) -> dict[str, str]:
    """Code that says that all went well, after doing something with its folder."""
    code = f"""
import os, sys
def train(*_):
    mine = os.path.dirname(os.getcwd())
    out = os.path.join(mine, "out")
    {line}
    os.write(int(sys.argv[2]), b'{{"result": {{}}}}\\n')
    os._exit(0)
"""
    return {"training/trees.py": code}


def test_the_model_of_another_job_cannot_be_taken(place):
    """Its folder is a link to where another job left its model."""
    other = place.supervisor.work.parent / "other"
    other.mkdir()
    (other / "model.ubj").write_bytes(b"of another project")
    folder = place.leave("thief", ending(f"os.rmdir(out); os.symlink({str(other)!r}, out)"))
    assert "without leaving" in place.wait(folder)["problem"]
    assert not (folder / "out" / "model.ubj").exists()


def test_nobody_can_see_the_names_of_the_jobs(place):
    slow = "import time\ndef train(*_):\n    print('begun', flush=True)\n    time.sleep(60)\n"
    folder = place.leave("secret-name", {"training/trees.py": slow})
    place.wait(folder, until="log.txt")
    [one] = place.supervisor.running.values()
    asked = Path(f"/proc/{one.process.pid}/cmdline").read_text()
    assert "nexus_runner.work" in asked
    assert "secret-name" not in asked and one.folder.name not in asked
    assert one.folder.name != "secret-name"
    (folder / "stop").touch()
    place.wait(folder)


def test_a_file_that_never_ends_does_not_stop_the_runner(place):
    """A pipe that nobody writes: opening it would wait for ever."""
    folder = place.leave("pipe", ending("os.mkfifo(os.path.join(out, 'model.ubj'))"))
    assert "without leaving" in place.wait(folder, seconds=20)["problem"]
    assert place.wait(place.leave("next"))["state"] == "finished"


def test_a_job_cannot_fill_the_disk(tmp_path):
    place = Place(tmp_path)
    place.supervisor.room = 20 * 1024 * 1024
    fills = """
import time
def train(*_):
    for n in range(60):
        with open(f"piece-{n}", "wb") as piece:
            piece.write(b"1" * 1024 * 1024)
    time.sleep(60)
"""
    end = place.wait(place.leave("full", {"training/trees.py": fills}), seconds=20)
    assert end["state"] == "failed" and "more files than it can" in end["problem"]
    assert list(place.supervisor.work.iterdir()) == []


def test_so_many_files_are_too_many(place, tmp_path, monkeypatch):
    monkeypatch.setattr("nexus_runner.supervisor.MOST_FILES", 100)
    many = """
import time
def train(*_):
    for n in range(200):
        open(f"piece-{n}", "w").close()
    time.sleep(60)
"""
    end = place.wait(place.leave("many", {"training/trees.py": many}), seconds=20)
    assert "more files than it can" in end["problem"]


def test_a_file_that_is_too_large_is_not_taken(place):
    large = "f = open(os.path.join(out, 'model.ubj'), 'wb'); f.truncate(101 * 1024 * 1024)"
    folder = place.leave("large", ending(large))
    assert "larger than 100 MB" in place.wait(folder)["problem"]
    assert not (folder / "out" / "model.ubj").exists()


def test_a_job_that_cannot_begin_does_not_stop_the_others(place):
    broken = place.leave("a-broken")
    (broken / "job.json").write_text("{")
    lost = place.leave("b-lost", kind="dance")
    good = place.leave("c-good")
    assert place.wait(good)["state"] == "finished"
    for folder in (broken, lost):
        assert "could not begin" in json.loads((folder / "out" / "end.json").read_text())["problem"]


def test_what_goes_wrong_when_a_job_ends_does_not_stop_the_others(place, monkeypatch):
    ends = place.supervisor._end

    def end(folder, *about, **more):
        if folder.name == "one":
            raise OSError("no room")
        ends(folder, *about, **more)

    monkeypatch.setattr(place.supervisor, "_end", end)
    place.leave("one")
    assert place.wait(place.leave("two", kind="score", predict="none.py"))["state"] == "failed"


def test_strange_events_do_not_stop_what_is_told(place):
    strange = """
import os, sys
def train(*_):
    tell = int(sys.argv[2])
    os.write(tell, b"[" * 60_000 + b"\\n")
    os.write(tell, b'{"problem": {"a": 1}}\\n')
    os.write(tell, b'{"problem": "the end"}\\n')
    os._exit(1)
"""
    assert problem_of(place, {"training/trees.py": strange}) == "the end"


def test_the_code_gets_nothing_of_its_surroundings(place, monkeypatch):
    monkeypatch.setenv("NEXUS_SECRET", "do not tell")
    tells = "import os\ndef train(*_):\n    print(sorted(os.environ))\n"
    folder = place.leave("one", {"training/trees.py": tells})
    place.wait(folder)
    log = (folder / "out" / "log.txt").read_text()
    assert "HOME" in log and "NEXUS_SECRET" not in log


def test_jobs_cut_by_a_restart_say_so_and_the_runner_says_that_it_is_there(place):
    folder = place.leave("one")
    (folder / "out" / "started").touch()
    place.supervisor.begin()
    end = json.loads((folder / "out" / "end.json").read_text())
    assert "started again" in end["problem"] and end["lost"] is True
    place.supervisor.turn()
    there = json.loads((place.jobs / "runner.json").read_text())
    assert "xgboost-cpu 3.5.0" in there["libraries"] and time.time() - there["at"] < 5
