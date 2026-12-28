"""Making a model as a person does: files, trainings that really run, a version and its scores."""

import json
import shutil
from copy import deepcopy
from datetime import timedelta
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from nexus_blocks import files, lake
from nexus_runner.supervisor import Supervisor
from sqlalchemy import select

from nexus_api import db
from nexus_api.config import get_settings
from nexus_api.making import jobs, loop, production, told, trainings, versions
from nexus_api.making.folder_jobs import FolderJobs
from nexus_api.models import AuditRecord, EditorKey, Evaluation, Model, Project, Training
from nexus_api.security import token_digest
from nexus_api.tracker import TrackerLink
from tests.conftest import Person, turn
from tests.test_assistant_tools import use
from tests.test_datasets import DATA, MONTHS, P, everything, make, sent, working  # noqa: F401
from tests.test_pipelines import fields_of
from tests.test_tracker import FakeTracker
from tests.test_tracker import turn as tell_mlflow

M = f"{P}/models/card-default"
W = f"{M}/workspace"
CUSTOMERS = 400
FAST = {"rounds: 400": "rounds: 25", "eta: 0.06": "eta: 0.3"}


class Runner:
    """The real place where the code runs, moved by hand."""

    def __init__(self, folder) -> None:
        for name in ("jobs", "work"):
            (folder / name).mkdir(parents=True)
        self.supervisor = Supervisor(folder / "jobs", folder / "work", alone=False)
        self.port = FolderJobs(folder / "jobs")
        self.supervisor.turn()

    def turn(self) -> bool:
        self.supervisor.next_beat = 0
        self.supervisor.turn()
        with db.new_session() as session:
            return loop.turn(session, self.port)

    def restart(self) -> None:
        """The container goes away with what it was running, and comes back."""
        for one in self.supervisor.running.values():
            one.process.kill()
            one.process.wait()
        folder = self.supervisor.jobs, self.supervisor.work
        self.supervisor = Supervisor(*folder, alone=False)
        self.supervisor.begin()

    def finish(self) -> None:
        for _ in range(3000):
            is_moving = self.turn()
            if not is_moving and not self.supervisor.running:
                return
            for one in self.supervisor.running.values():
                try:
                    one.process.wait(0.05)
                except Exception:  # noqa: BLE001, S110 - it goes on
                    pass
        raise AssertionError("it never ended")


@pytest.fixture
def runner(tmp_path, monkeypatch):
    made = Runner(tmp_path / "runner")
    monkeypatch.setattr(jobs, "_connect", lambda: made.port)
    return made


def panel(months=MONTHS) -> pd.DataFrame:
    r = np.random.default_rng(4)
    rows = CUSTOMERS * len(months)
    frame = pd.DataFrame(
        {
            "customer": np.tile([f"{n:06d}" for n in range(CUSTOMERS)], len(months)),
            "day": np.repeat(months, CUSTOMERS),
            "use": r.normal(5, 2, rows).round(3),
            "late": r.poisson(1, rows),
        }
    )
    risk = 0.9 * (frame["use"] - 5) + 0.7 * frame["late"] - 1.5
    frame["defaulted"] = (r.random(rows) < 1 / (1 + np.exp(-risk))).astype(int)
    frame["card"] = r.choice(["gold", "basic"], rows)
    return frame


def prepare(ada, engine) -> None:
    make(ada, "Card accounts", ["use:number", "late:whole", "card:text"])
    make(ada, "Outcomes", ["defaulted:yes_no"], outcome="defaulted", known_after=30)
    about = {"key": "card-default", "name": "Card default", "model_type": "binary"}
    assert ada.post(f"{P}/models", json=about).status_code == 201
    shared = {"name": "Card features", "base": "card-accounts", "tables": []}
    assert ada.post(f"{P}/shared-tables", json=shared).status_code == 201
    rows = panel()
    sent(ada, "card-accounts", rows.drop(columns="defaulted"))
    known = rows[rows["day"] <= MONTHS[-2]]
    sent(ada, "outcomes", known[["customer", "day", "defaulted"]])
    everything(engine)
    assert ada.post(f"{P}/training-sets", json=TRAINING_SET).status_code == 201
    everything(engine)


@pytest.fixture(scope="module")
def ready(tmp_path_factory) -> dict:
    """What the first test of this file leaves for the others: preparing it takes seconds."""
    return {"folder": tmp_path_factory.mktemp("ready")}


@pytest.fixture
def bank(client, working, ada, project, tmp_path, ready):  # noqa: F811
    """A project with its training set ready. Each test has a copy of its own."""
    parts = {tmp_path / "nexus.db": "nexus.db", tmp_path / "data": "data"}
    if "token" not in ready:
        prepare(ada, working)
        db.get_engine().dispose()  # so everything is in the file
        for here, kept in parts.items():
            copy(here, ready["folder"] / kept)
        ready |= {"token": ada.token, "engine": deepcopy(vars(working))}
        return ada
    db.get_engine().dispose()
    for here, kept in parts.items():
        copy(ready["folder"] / kept, here)
    vars(working).update(deepcopy(ready["engine"]))
    ada.token = ready["token"]
    return ada


def copy(source: Path, target: Path) -> None:
    if source.is_dir():
        shutil.copytree(source, target, dirs_exist_ok=True)
    else:
        shutil.copyfile(source, target)


TRAINING_SET = {"model": "card-default", "features": "card-features", "outcomes": "outcomes"}


def ok(answer, status=200):
    assert answer.status_code == status, answer.text
    return answer.json()


class VsCode:
    """Writes the files of the model as the VS Code of a person does: with a key of its own."""

    def __init__(self, person: Person) -> None:
        self.client, key = person.client, f"vscode of {person.email}"
        with db.new_session() as session:
            digest = token_digest(key)
            if session.get(EditorKey, digest) is None:
                model = select(Model.id).join(Project).where(Model.key == "card-default")
                here = model.where(Project.key == P.removeprefix("/projects/"))
                its = token_digest(person.token)
                session.add(
                    EditorKey(digest=digest, session_digest=its, model_id=session.scalar(here))
                )
                session.commit()
        self.headers = {"Authorization": f"Bearer {key}"}

    def put(self, file: dict):
        return self.client.put("/api/editor/file", json=file, headers=self.headers)

    def remove(self, path: str, version: int):
        asked = {"path": path, "version": version}
        return self.client.post("/api/editor/remove", json=asked, headers=self.headers)


def file_of(person, path: str) -> dict:
    return next(file for file in ok(person.get(W))["files"] if file["path"] == path)


def save(person, path: str, change) -> dict:
    there = file_of(person, path)
    return ok(VsCode(person).put(there | {"text": change(there["text"])}))


def remove(person, path: str) -> dict:
    return ok(VsCode(person).remove(path, file_of(person, path)["version"]))


def quick(text: str) -> str:
    for old, new in FAST.items():
        assert old in text
        text = text.replace(old, new)
    return text


@pytest.fixture
def studio(bank, runner):
    """The files of the model, that train in a moment."""
    ok(bank.post(W), 201)
    save(bank, "nexus.yaml", quick)
    return bank


def trained(person, runner, kind: str | None = None) -> dict:
    if kind:
        ok(person.post(f"{W}/kind", json={"kind": kind}))
    key = ok(person.post(f"{M}/trainings"), 201)["key"]
    runner.finish()
    return ok(person.get(f"{M}/trainings/{key}"))


def version_of(person, runner, training: dict, notes="") -> dict:
    ok(person.post(f"{M}/trainings/{training['key']}/version", json={"notes": notes}), 202)
    runner.finish()
    return ok(person.get(f"{M}/trainings/{training['key']}"))


# From the files to production ---------------------------------------------------------------


def test_the_whole_way_from_the_files_to_the_score_of_a_customer(bank, runner, working, grace):  # noqa: F811
    before = ok(bank.get(W))
    assert before["exists"] is False and before["why_not"] is None
    assert before["training_set"]["features"]["key"] == "card-features"
    files_ = ok(bank.post(W), 201)
    columns = next(f["text"] for f in files_["files"] if f["path"] == "training/columns.py")
    assert '"use"' in columns and '"late"' in columns
    assert '"card"' not in columns and "defaulted" not in columns  # words, and the answer
    save(bank, "nexus.yaml", quick)

    asked = ok(bank.post(f"{M}/trainings"), 201)
    assert (asked["name"], asked["state"], asked["what"]) == ("Run 1", "waiting", "Trees, depth 3")
    assert bank.post(f"{M}/trainings").json()["detail"]["error"] == "already-training"
    runner.finish()
    done = ok(bank.get(f"{M}/trainings/1"))
    assert done["state"] == "finished", done["log"]
    assert {c["name"]: c["state"] for c in done["checks"]} == dict.fromkeys(
        [
            *("No passwords inside", "Libraries are fixed", "It runs", "Its tests pass"),
            "One result for each record",
        ],
        "passed",
    )
    assert 0.7 < done["validation"]["auc"] < 1 and done["points"][0]["step"] == 0
    assert done["most_steps"] == 25 and done["unit"] == "Round" and done["no_version"] is None

    done = version_of(bank, runner, done)
    making = done["making"]
    assert making["state"] == "done", making
    assert [s["state"] for s in making["steps"]] == ["done"] * 5
    assert making["version"] == 1  # the one that the model was born with
    limits = {k["name"]: (k["limit"], k["passed"]) for k in making["results"]}
    assert limits["auc"] == ("at least 70.0%", True) and limits["gini"] == (None, None)
    report = ok(bank.get(f"{P}/evaluations/{making['evaluation']}"))
    assert report["version"] == 1 and report["filename"].endswith("-v0001-test.parquet")
    again = bank.post(f"{M}/trainings/1/version", json={"notes": ""})
    assert again.status_code == 409

    ok(bank.put(f"{M}/versions/1/stage", json={"stage": "production"}))
    runner.finish()  # Nexus scores by itself
    live = ok(bank.get(f"{M}/production"))
    assert live["live"] == live["can_score"] == 1 and live["scores_by_itself"]
    assert live["auc_limit"] == 0.7 and live["months"][0]["points"][0]["auc"] > 0.6
    [scoring] = live["scorings"]
    assert (scoring["state"], scoring["by"]) == ("finished", "Nexus")
    assert (scoring["day"], scoring["rows"]) == (MONTHS[-1], CUSTOMERS)
    made = lake.open_folder(scoring["address"])
    assert f"card-default-predictions/model_version=1/date={MONTHS[-1]}/" in made.folder
    scores = pd.read_parquet(made.file())
    assert list(scores.columns) == ["customer", "day", "score"] and len(scores) == CUSTOMERS
    shift = {f["name"]: f["shift"] for f in live["shift"]["features"]}
    assert set(shift) == {"use", "late"} and max(shift.values()) < 0.1

    # A new day arrives: it is scored, once.
    sent(bank, "card-accounts", panel([*MONTHS, "2026-09-28"]).drop(columns="defaulted"))
    everything(working)
    runner.finish()
    runner.finish()
    days = [one["day"] for one in ok(bank.get(f"{M}/production"))["scorings"]]
    assert days == ["2026-09-28", MONTHS[-1]]


def test_one_customer_gets_the_same_score_as_with_everybody(studio, runner, monkeypatch):
    training = version_of(studio, runner, trained(studio, runner))
    assert training["version"] == 1
    ok(studio.post(f"{M}/scorings", json={"version": 1}), 202)
    assert studio.post(f"{M}/scorings", json={"version": 1}).status_code == 409
    runner.finish()
    [scoring] = ok(studio.get(f"{M}/production"))["scorings"]
    scores = pd.read_parquet(lake.open_folder(scoring["address"]).file())
    customer = ok(studio.post(f"{M}/score/some-customer", json={"version": 1}))["customer"]

    began = runner.port.start
    monkeypatch.setattr(runner.port, "start", lambda job: (began(job), runner.finish()))
    monkeypatch.setattr(loop, "turn", lambda *_: False)
    body = {"version": 1, "customer": f" {customer} "}
    said = ok(studio.post(f"{M}/score", json=body))
    assert said["customer"] == customer and said["day"] == MONTHS[-1]
    assert said["probability"] == pytest.approx(
        scores.set_index("customer")["score"][customer], abs=1e-5
    )
    assert runner.port.ended() == []  # nothing of the customer stays
    nobody = studio.post(f"{M}/score", json={"version": 1, "customer": "000001"})
    assert nobody.json()["detail"]["error"] == "no-customer"


def test_a_network_trains_and_makes_a_version(studio, runner):
    ok(studio.post(f"{W}/kind", json={"kind": "network"}))
    save(studio, "nexus.yaml", lambda t: t.replace("epochs: 120", "epochs: 12"))
    done = trained(studio, runner)
    assert done["state"] == "finished", done["log"]
    assert (done["kind"], done["unit"]) == ("Neural network", "Epoch")
    assert done["what"] == "Neural network, 32 and 16" and len(done["points"]) <= 12
    version_of(studio, runner, done, notes="A first network")
    [version] = ok(studio.get(M))["versions"]
    assert version["notes"] == "A first network"
    # What is not from XGBoost can have records inside, so its file never leaves Nexus.
    tracker = FakeTracker()
    tell_mlflow(TrackerLink(tracker))
    [there] = tracker.trainings.values()
    assert there.file is None and there.settings["model_file"] == "Only in Nexus"
    assert there.best["val_auc"] == done["validation"]["auc"]


def test_a_network_of_pytorch_trains_makes_a_version_and_scores(studio, runner):
    ok(studio.post(f"{W}/kind", json={"kind": "pytorch"}))
    save(studio, "nexus.yaml", lambda t: t.replace("epochs: 120", "epochs: 25"))
    done = trained(studio, runner)
    assert done["state"] == "finished", done["log"]
    assert (done["kind"], done["unit"]) == ("PyTorch network", "Epoch")
    assert done["what"] == "PyTorch network, 32 and 16" and done["validation"]["auc"] > 0.7
    version_of(studio, runner, done)
    ok(studio.post(f"{M}/scorings", json={"version": 1}), 202)
    runner.finish()
    [scoring] = ok(studio.get(f"{M}/production"))["scorings"]
    assert scoring["state"] == "finished" and scoring["rows"] > 0
    # What is not from XGBoost never leaves Nexus.
    tracker = FakeTracker()
    tell_mlflow(TrackerLink(tracker))
    assert [one.file for one in tracker.trainings.values()] == [None]


def test_the_models_from_before_pytorch_go_on_as_they_were(studio, runner):
    def without_it(text):
        before, after = text.split('\n[[package]]\nname = "torch"\n')
        return before + after.split("\n", 1)[1]

    save(studio, "uv.lock", without_it)
    remove(studio, "training/pytorch.py")
    assert trained(studio, runner)["state"] == "finished"

    save(studio, "features/more.py", lambda text: "import torch\n" + text)
    done = ok(studio.post(f"{M}/trainings"), 201)
    assert done["problem"].startswith("uv.lock does not say the version of torch")

    # Whoever chooses it gets its code and its version.
    space = ok(studio.post(f"{W}/kind", json={"kind": "pytorch"}))
    texts = {file["path"]: file["text"] for file in space["files"]}
    assert "import torch" in texts["training/pytorch.py"]
    assert texts["uv.lock"].count('name = "torch"') == 1
    save(studio, "nexus.yaml", lambda t: t.replace("epochs: 120", "epochs: 3"))
    assert trained(studio, runner)["checks"][1]["state"] == "passed"


# What the code can and cannot have ---------------------------------------------------------


def test_the_code_never_sees_who_the_customers_are_nor_the_test(studio, runner):
    spy = """
import os, json, pandas as pd
def train(data, settings, track):
    print("SEEN", json.dumps({
        "train": list(data.train.columns), "last": str(data.validation["day"].max()),
        "files": sorted(os.listdir("../data")),
    }))
    raise SystemExit(3)
"""
    save(studio, "training/trees.py", lambda _: spy)
    done = trained(studio, runner)
    assert done["state"] == "failed"
    seen = json.loads(next(line for line in done["log"] if "SEEN" in line)[5:])
    assert seen["files"] == ["train.parquet", "validation.parquet"]
    assert set(seen["train"]) == {"day", "use", "late", "card", "outcome"}
    assert seen["last"] < done["training_set"]["days"]["test"][0]


def test_the_code_that_scores_gets_no_answers(studio, runner):
    done = trained(studio, runner)
    with db.new_session() as session:  # as if its predict tried to find the answers
        training = session.scalar(select(Training))
        spy = "def predict(model, records):\n    print('COLUMNS', *records.columns)\n    return [0.5]\n"
        training.files = training.files | {"inference/predict.py": spy}
        session.commit()
    done = version_of(studio, runner, done)
    assert done["making"]["state"] == "failed" and done["version"] is None
    assert "gave 1 results for" in done["making"]["problem"]
    assert done["no_version"] is None  # it can be tried again


def test_limits_that_are_not_met_make_no_version(studio, runner):
    save(studio, "nexus.yaml", lambda t: t.replace("auc: 0.7", "auc: 0.99"))
    done = version_of(studio, runner, trained(studio, runner))
    making = done["making"]
    assert making["state"] == "failed" and making["version"] is None
    assert "nexus.yaml asks for at least 99.0%" in making["problem"]
    assert [s["state"] for s in making["steps"]] == ["done", "done", "done", "failed", "waiting"]
    assert making["results"][0]["passed"] is False
    assert ok(studio.get(f"{P}/evaluations")) == []
    assert [v["training_run"] for v in ok(studio.get(M))["versions"]] == [None]


@pytest.mark.parametrize(
    ("path", "text", "check", "why"),
    [
        (
            "features/more.py",
            'x = 1\nDB_PASSWORD = "hunter2hunter2"\n',
            "No passwords inside",
            "features/more.py, line 2 seems to have a password",
        ),
        ("uv.lock", "version = 1\n", "Libraries are fixed", "uv.lock does not say the version of"),
        (
            "uv.lock",
            '[[package]]\nname = "tensorflow"\nversion = "2"\n',
            "Libraries are fixed",
            "uv.lock asks for tensorflow, and Nexus does not have it.",
        ),
    ],
)
def test_what_is_wrong_in_the_files_is_said_before_running(studio, runner, path, text, check, why):
    save(studio, path, lambda _: text)
    done = ok(studio.post(f"{M}/trainings"), 201)
    assert done["state"] == "failed" and done["problem"].startswith(why)
    assert {c["name"]: c["state"] for c in done["checks"]}[check] == "failed"
    assert runner.port.progress("nothing") is None and not list(runner.supervisor.running)


def test_the_starter_files_have_nothing_that_looks_like_a_password(studio, runner):
    done = ok(studio.post(f"{M}/trainings"), 201)
    assert [c["state"] for c in done["checks"][:2]] == ["passed", "passed"]
    runner.finish()


def test_a_training_can_be_stopped(studio, runner):
    slow = "import time\ndef train(*_):\n    print('begun', flush=True)\n    time.sleep(60)\n"
    save(studio, "training/trees.py", lambda _: slow)
    ok(studio.post(f"{M}/trainings"), 201)
    runner.turn()
    runner.turn()
    runner.turn()
    assert ok(studio.get(f"{M}/trainings/1"))["state"] == "checking"
    stopped = ok(studio.post(f"{M}/trainings/1/stop"))
    assert stopped["state"] == "stopped" and stopped["problem"] == "Someone stopped it."
    runner.finish()
    assert ok(studio.get(f"{M}/trainings/1"))["state"] == "stopped"
    assert runner.port.ended() == []
    assert studio.post(f"{M}/trainings/1/stop").status_code == 409


def in_the_middle(studio, runner) -> dict:
    """The training is running, and its place goes away and comes back."""
    while not runner.supervisor.running:
        runner.turn()
    runner.turn()
    runner.restart()
    runner.turn()
    return ok(studio.get(f"{M}/trainings/1"))


def saved(runner, at: int) -> None:
    """As if the training had saved its progress."""
    [folder] = runner.supervisor.jobs.glob("train-*")
    (folder / "out/progress/progress.json").write_text(json.dumps({"at": at, "step": 3}))


def test_a_training_that_was_lost_goes_on_by_itself(studio, runner):
    save(studio, "training/trees.py", lambda text: "import time\ntime.sleep(1)\n" + text)
    asked = ok(studio.post(f"{M}/trainings"), 201)
    about = {name: asked[name] for name in ("long", "saved_at", "resumed", "waits_for")}
    assert about == {"long": False, "saved_at": None, "resumed": 0, "waits_for": None}
    while not runner.supervisor.running:
        runner.turn()
    saved(runner, 1_767_225_600)
    lost = in_the_middle(studio, runner)
    assert (lost["state"], lost["resumed"], lost["problem"]) == ("waiting", 1, None)
    assert lost["saved_at"] == "2026-01-01T00:00:00Z"  # also while it waits again
    runner.finish()
    done = ok(studio.get(f"{M}/trainings/1"))
    assert done["state"] == "finished", done["log"]
    # And after it ended, so the screen can say that it went on and did not begin again.
    assert (done["resumed"], done["saved_at"]) == (1, "2026-01-01T00:00:00Z")
    assert "It goes on from what was saved." in "\n".join(done["log"])
    [row] = ok(studio.get(f"{M}/trainings"))["trainings"]
    assert {k: row[k] for k in about} == {k: done[k] for k in about}
    with db.new_session() as session:
        [line] = session.scalars(
            select(AuditRecord).where(AuditRecord.action == "training.resumed")
        )
    assert (line.user_name, line.target) == ("Nexus", "card-default, run 1")
    assert line.detail == {"times": 1, "saved_at": "2026-01-01T00:00:00Z"}


def test_a_training_is_not_asked_again_for_ever(studio, runner):
    slow = "import time\ndef train(*_):\n    time.sleep(60)\n"
    save(studio, "training/trees.py", lambda _: slow)
    ok(studio.post(f"{M}/trainings"), 201)
    states = [in_the_middle(studio, runner) for _ in range(4)]
    assert [(one["state"], one["resumed"]) for one in states] == [
        ("waiting", 1),
        ("waiting", 2),
        ("waiting", 3),
        ("failed", 3),
    ]
    assert states[-1]["problem"].startswith("The place where the code runs stopped 4 times")
    runner.finish()
    assert runner.port.ended() == []


def test_a_long_training_is_asked_only_where_there_is_a_place_for_it(studio, runner, monkeypatch):
    assert ok(studio.get(f"{M}/trainings"))["long"] == {"offered": False}
    refused = studio.post(f"{M}/trainings", json={"long": True})
    assert (refused.status_code, refused.json()["detail"]["error"]) == (409, "no-long-place")
    assert ok(studio.get(f"{M}/trainings"))["trainings"] == []

    asked, start = [], runner.port.start
    monkeypatch.setattr(runner.port, "has_long", lambda: True)
    monkeypatch.setattr(runner.port, "start", lambda job: (asked.append(job), start(job)))
    assert ok(studio.get(f"{M}/trainings"))["long"] == {"offered": True}
    assert ok(studio.post(f"{M}/trainings", json={"long": True}), 201)["long"] is True
    # One at a time for each model, also when the other one would run in another machine.
    again = studio.post(f"{M}/trainings")
    assert again.json()["detail"]["error"] == "already-training"
    runner.finish()
    done = version_of(studio, runner, ok(studio.get(f"{M}/trainings/1")))
    assert done["long"] and done["version"] == 1
    # It can take days where nobody said less, and its test is scored with the short jobs.
    assert [(job.place, job.most_hours) for job in asked] == [("long", 168), ("short", 0)]
    ok(studio.post(f"{M}/trainings", json={}), 201)
    runner.finish()
    assert asked[-1].place == "short"


def test_a_model_is_on_the_disk_before_it_has_its_name(studio, runner, monkeypatch):
    drafts, real = [], files.on_disk

    def on_disk(path: Path) -> None:
        if path.name.startswith(".model."):
            drafts.append(path)
            assert path.stat().st_size and not list(path.parent.glob("model.*"))
        real(path)

    monkeypatch.setattr(files, "on_disk", on_disk)
    assert trained(studio, runner)["state"] == "finished"
    with db.new_session() as session:  # twice at once, each one with its own draft
        training = session.scalar(select(Training))
        model = files.root() / training.model_file
        kept = model.read_bytes()
        left = model.rename(model.with_name("left")).rename(runner.supervisor.jobs / model.name)
        assert trainings.keep_model(training, left) == training.model_file
    assert model.read_bytes() == kept and len({one.name for one in drafts}) == 2
    assert [one.name for one in model.parent.iterdir()] == [model.name]


def test_a_training_says_what_it_waits_for(studio, runner, monkeypatch):
    ok(studio.post(f"{M}/trainings"), 201)
    progress = jobs.Progress("waiting", waits_for="machine")
    monkeypatch.setattr(runner.port, "progress", lambda _: progress)
    [row] = ok(studio.get(f"{M}/trainings"))["trainings"]
    assert row["waits_for"] == "machine"
    assert ok(studio.get(f"{M}/trainings/1"))["waits_for"] == "machine"
    monkeypatch.undo()


def test_nothing_waits_for_ever_when_the_runner_is_away(studio, runner, monkeypatch):
    monkeypatch.setattr(runner.port, "libraries", lambda: None)
    refused = studio.post(f"{M}/trainings")
    assert refused.status_code == 409 and "is not on" in refused.json()["detail"]["message"]
    assert "is not on" in ok(studio.get(W))["why_not"]
    monkeypatch.setattr(jobs, "_connect", lambda: None)
    assert "is not on" in ok(studio.get(W))["why_not"]


# The files ---------------------------------------------------------------


def paths(space: dict) -> list[str]:
    return [file["path"] for file in space["files"]]


def test_files_are_made_deleted_and_brought_back_with_their_folders(studio):
    vscode = VsCode(studio)
    new = {"path": "features/extra/ratio.py", "text": "x = 1\n", "version": None}
    made = ok(vscode.put(new))
    assert vscode.put(new).status_code == 409
    assert {"features", "features/extra"} <= set(ok(studio.get(W))["folders"])
    undo = remove(studio, "features/extra/ratio.py")["undo"]
    space = ok(studio.get(W))
    assert "features/extra/ratio.py" not in paths(space)
    assert "features/extra" not in space["folders"] and "features" in space["folders"]
    space = ok(studio.post(f"{W}/restore", json={"code": undo}))
    back = next(f for f in space["files"] if f["path"] == "features/extra/ratio.py")
    assert back["text"] == "x = 1\n" and back["version"] > made["version"]
    assert "features/extra" in space["folders"]


@pytest.mark.parametrize(
    ("path", "status"),
    [
        *((wrong, 422) for wrong in ("../x.py", "a//b", "/a", "a/", "a b.py", "...", "a/./b")),
        ("x" * 161, 422),
        ("README.md/a.py", 422),
        ("training", 409),
        ("README.md", 409),
    ],
)
def test_names_that_cannot_be(studio, path, status):
    asked = {"path": path, "text": "", "version": None}
    assert VsCode(studio).put(asked).status_code == status


def test_a_model_keeps_one_file(studio):
    for path in paths(ok(studio.get(W)))[:-1]:
        remove(studio, path)
    [last] = ok(studio.get(W))["files"]
    assert VsCode(studio).remove(last["path"], last["version"]).status_code == 409


def test_nobody_writes_over_what_another_person_saved(studio, client, runner):
    grace = join(studio, client, "editor")
    mine = file_of(studio, "README.md")
    save(grace, "README.md", lambda _: "of grace")
    late = VsCode(studio).put(mine | {"text": "of ada"})
    assert late.status_code == 409 and "grace@bank.com saved" in late.json()["detail"]["message"]
    assert VsCode(studio).remove("README.md", mine["version"]).status_code == 409
    remove(grace, "README.md")
    gone = VsCode(studio).put(mine | {"text": "of ada"})
    assert gone.json()["detail"]["error"] == "file-gone"
    assert VsCode(studio).remove("README.md", mine["version"]).status_code == 404


def test_a_save_whose_answer_was_lost_can_be_sent_again(studio):
    vscode, body = VsCode(studio), file_of(studio, "README.md") | {"text": "of ada"}
    saved = ok(vscode.put(body))
    assert ok(vscode.put(body)) == saved
    assert vscode.put(body | {"text": "other"}).status_code == 409


def test_files_that_are_not_code_are_refused(studio):
    for text in ("x" * 200_001, "a\x00b"):
        asked = {"path": "big.txt", "text": text, "version": None}
        assert VsCode(studio).put(asked).status_code in (413, 422)
    assert "big.txt" not in paths(ok(studio.get(W)))


def test_the_code_of_a_training_opens_as_it_was(studio, runner):
    trained(studio, runner)
    old = {f["path"]: f["text"] for f in ok(studio.get(W))["files"]}
    save(studio, "nexus.yaml", lambda t: t.replace("max_depth: 3", "max_depth: 5"))
    remove(studio, "README.md")
    space = ok(studio.post(f"{M}/trainings/1/open-code"))
    assert {f["path"]: f["text"] for f in space["files"]} == old
    back = ok(studio.post(f"{W}/restore", json={"code": space["undo"]}))
    assert "README.md" not in paths(back)


def test_each_training_keeps_its_settings_and_only_those_that_change_are_columns(studio, runner):
    trained(studio, runner)
    save(studio, "nexus.yaml", lambda t: t.replace("max_depth: 3", "max_depth: 5"))
    trained(studio, runner)
    found = ok(studio.get(f"{M}/trainings"))
    assert [t["name"] for t in found["trainings"]] == ["Run 2", "Run 1"]
    assert found["settings"] == ["max_depth"]
    archives = set()
    with db.new_session() as session:
        for training in session.scalars(select(Training)):
            archives.add(training.archive)
            assert (files.root() / training.archive).is_file()
    assert len(archives) == 2


@pytest.mark.parametrize(
    ("text", "why"),
    [
        ("train: [", "nexus.yaml, line"),
        ("", "nexus.yaml is empty"),
        ("settings: {a: 1}", "nexus.yaml must say train."),
        ("train: training/none.py", "there is no such file"),
        ("train: ../../etc.py", "must be Python files"),
        ("train: training/trees.py\nlimits: {beauty: 1}", "there is no such KPI"),
        ("train: training/trees.py\nmood: good", "does not know what it is"),
        ("a: &a [1]\nb: [*a, *a]", "cannot use * and &"),
        ("train: training/trees.py\ndata: {training_set: v0009}", "does not exist"),
    ],
)
def test_a_recipe_that_is_wrong_says_what_to_correct(studio, text, why):
    save(studio, "nexus.yaml", lambda _: text)
    assert why in ok(studio.get(f"{W}/state"))["why_not"]
    refused = studio.post(f"{M}/trainings")
    assert refused.status_code == 409 and why in refused.json()["detail"]["message"]


# Who can do what ---------------------------------------------------------------


def join(owner, client, role: str) -> Person:
    grace = Person(client, "grace")
    ok(owner.put(f"{P}/members", json={"email": grace.email, "role": role}))
    return grace


def test_people_who_only_look_see_no_log_and_change_nothing(studio, client, runner):
    broken = "def train(*_):\n    raise ValueError('customer c_0042')\n"
    save(studio, "training/trees.py", lambda _: broken)
    assert "c_0042" in trained(studio, runner)["problem"]
    grace = join(studio, client, "viewer")
    seen = ok(grace.get(f"{M}/trainings/1"))
    assert seen["log"] == [] and "c_0042" not in json.dumps(seen)
    assert "c_0042" not in json.dumps(ok(grace.get(f"{M}/trainings")))
    ok(grace.get(W))
    ok(grace.get(f"{M}/production"))
    ok(grace.get(f"{P}/system"))
    vscode = VsCode(grace)
    assert vscode.put({"path": "x.py", "text": "", "version": None}).status_code == 403
    assert vscode.remove("README.md", 1).status_code == 403
    for method, path, body in [
        ("POST", W, None),
        ("POST", f"{W}/restore", {"code": "x"}),
        ("POST", f"{W}/kind", {"kind": "trees"}),
        ("POST", f"{M}/trainings", None),
        *(("POST", f"{M}/trainings/1/{n}", {}) for n in ("stop", "open-code", "version")),
        ("POST", f"{M}/versions/1/ask", {"owner": "ada@bank.com"}),
        ("POST", f"{M}/scorings", {"version": 1}),
        ("POST", f"{M}/score", {"version": 1, "customer": "a"}),
        ("POST", f"{M}/score/some-customer", {"version": 1}),
    ]:
        assert grace.request(method, path, json=body).status_code == 403, path


def test_people_of_other_projects_see_nothing(studio, grace):
    for path in (W, f"{M}/trainings", f"{M}/production", f"{P}/system"):
        assert grace.get(path).status_code == 403


def test_an_editor_asks_an_owner_who_receives_a_letter(studio, client, runner, request):
    version_of(studio, runner, trained(studio, runner))
    grace = join(studio, client, "editor")
    mail = request.getfixturevalue("mail")  # after signing up, which also sends letters
    ask = f"{M}/versions/1/ask"
    assert grace.post(ask, json={"owner": grace.email}).status_code == 422
    seen = ok(grace.post(ask, json={"owner": "ADA@bank.com"}))
    assert seen["versions"][0]["asked"]["by"] == grace.email
    [letter] = [one for one in mail.sent if one.to == "ada@bank.com"]
    assert "version 1" in letter.subject and "/card-default/production" in letter.text
    ok(studio.put(f"{M}/versions/1/stage", json={"stage": "production"}))
    assert ok(studio.get(f"{M}/production"))["versions"][0]["asked"] is None
    assert grace.post(ask, json={"owner": "ada@bank.com"}).status_code == 409


def test_where_the_bank_asks_for_it_nobody_approves_their_own_version(studio, runner, monkeypatch):
    version_of(studio, runner, trained(studio, runner))
    monkeypatch.setenv("NEXUS_OTHER_APPROVER", "true")
    get_settings.cache_clear()
    refused = studio.put(f"{M}/versions/1/stage", json={"stage": "production"})
    assert refused.json()["detail"]["error"] == "own-version"
    ok(studio.put(f"{M}/versions/1/stage", json={"stage": "candidate"}))


def test_every_change_is_in_the_activity(studio, runner):
    version_of(studio, runner, trained(studio, runner))
    remove(studio, "README.md")
    with db.new_session() as session:
        said = list(session.scalars(select(AuditRecord.action)))
    assert {
        *("code.created", "code.changed", "code.removed", "training.started", "version.asked"),
        *("model.version-added", "evaluation.succeeded"),
    } <= set(said)
    save(studio, "uv.lock", lambda text: text + "\n")
    with db.new_session() as session:  # saving is by itself, so it is said once in a while
        assert list(session.scalars(select(AuditRecord.action))).count("code.changed") == 1


# With the rest of Nexus ---------------------------------------------------------------


def test_the_record_receives_each_training_and_its_version_once(studio, runner):
    tracker = FakeTracker()
    link = TrackerLink(tracker)
    tracker.is_down = True
    first = trained(studio, runner)
    tell_mlflow(link)
    version_of(studio, runner, first)  # it does not need the record
    tracker.is_down = False
    for _ in range(3):
        tell_mlflow(link)
    [(run, sent_)] = tracker.trainings.items()
    assert sent_.name == "Run 1" and sent_.settings["max_depth"] == "3"
    assert sent_.file.name == "model.ubj" and "model_file" not in sent_.settings
    assert "c_" not in json.dumps(sent_.settings)
    [version] = ok(studio.get(M))["versions"]
    assert version["training_run"] == run == tracker.there[0].training_run
    ok(studio.put(f"{M}/versions/1/stage", json={"stage": "production"}))
    tell_mlflow(link)
    assert tracker.stages[run] == "production"


def test_a_version_of_the_editor_is_not_for_a_pipeline(studio, runner):
    version_of(studio, runner, trained(studio, runner))
    body = {"name": "Daily", "kind": "score", "model": "card-default", "version": 1}
    refused = studio.post(f"{P}/pipelines", json=body)
    assert refused.status_code in (409, 422), refused.text


def test_the_portal_gets_exactly_the_fields_it_was_promised(studio, runner):
    """types.ts is the contract with the screens."""
    training = version_of(studio, runner, trained(studio, runner))
    ok(studio.put(f"{M}/versions/1/stage", json={"stage": "production"}))
    runner.finish()
    space, live = ok(studio.get(W)), ok(studio.get(f"{M}/production"))
    system, listed = ok(studio.get(f"{P}/system")), ok(studio.get(f"{M}/trainings"))
    types = Path(__file__).parents[2] / "portal/src/making/types.ts"
    for name, found in {
        "Workspace": space,
        "CodeFile": space["files"][0],
        "TrainingSetUsed": space["training_set"],
        "Trainings": listed,
        "Training": listed["trainings"][0],
        "TrainingDetail": training,
        "CodeCheck": training["checks"][0],
        "Point": training["points"][0],
        "Making": training["making"],
        "MakingStep": training["making"]["steps"][0],
        "MeasuredKpi": training["making"]["results"][0],
        "Production": live,
        "ProductionVersion": live["versions"][0],
        "ScoredMonth": live["months"][0]["points"][0],
        "FeatureShift": live["shift"],
        "Scoring": live["scorings"][0],
        "System": system,
    }.items():
        assert set(found) == fields_of(types, name), name


def test_two_versions_of_the_same_test_can_be_compared(studio, runner):
    version_of(studio, runner, trained(studio, runner))
    save(studio, "nexus.yaml", lambda t: t.replace("max_depth: 3", "max_depth: 5"))
    second = version_of(studio, runner, trained(studio, runner))
    assert second["version"] == 2
    with db.new_session() as session:
        names = {e.upload.filename for e in session.scalars(select(Evaluation))}
    assert len(names) == 1


def test_changing_the_features_prepares_the_training_set_by_itself(bank, working):  # noqa: F811
    change = {"base": "card-accounts", "columns": ["use"], "tables": [], "least_found": 50}
    wrong = change | {"then_prepare": TRAINING_SET | {"features": "other"}}
    assert bank.put(f"{P}/shared-tables/card-features", json=wrong).status_code == 422
    assert bank.put(f"{P}/shared-tables/outcomes", json=change).status_code == 409
    said = ok(
        bank.put(f"{P}/shared-tables/card-features", json=change | {"then_prepare": TRAINING_SET})
    )
    assert said["settings"]["columns"] == ["use"] and said["state"] == "moving"
    training = ok(bank.get(f"{DATA}/training-card-default"))
    assert training["state"] == "moving"
    working.story.now -= timedelta(minutes=5)  # the copy can be this old on a slow computer
    turn(working, 12, 2)
    training = ok(bank.get(f"{DATA}/training-card-default"))
    assert training["state"] == "ready" and training["levels"]["training"]["number"] == 2
    names = {c["name"] for c in training["versions"][0]["columns"]}
    assert names == {"customer", "day", "use", "defaulted"}


def gold(person, working, columns: list[str], tables=(), **more) -> dict:  # noqa: F811
    change = {"base": "card-accounts", "columns": columns, "tables": list(tables)}
    change |= {"least_found": 50} | more
    ok(person.put(f"{P}/shared-tables/card-features", json=change))
    everything(working)
    return ok(person.get(f"{DATA}/card-features"))


OTHER_LATE = {"table": "other-accounts", "columns": ["late"]}


@pytest.mark.parametrize(
    ("columns", "tables", "said"),
    [
        (["use", "late"], [], "Card features no longer has card, and this version"),
        (["use", "card"], [OTHER_LATE], "Card features now takes late from another place"),
    ],
)
def test_a_version_stops_when_its_features_are_no_longer_the_same(
    studio,
    runner,
    working,  # noqa: F811
    columns,
    tables,
    said,  # noqa: F811
):
    if tables:
        make(studio, "Other accounts", ["late:whole"])
        sent(studio, "other-accounts", panel()[["customer", "day", "late"]])
        everything(working)
    version_of(studio, runner, trained(studio, runner))
    assert ok(studio.get(f"{DATA}/card-features"))["in_production"] == []
    ok(studio.put(f"{M}/versions/1/stage", json={"stage": "production"}))
    runner.finish()

    changed = gold(studio, working, columns, tables)
    assert changed["in_production"] == [{"model": "Card default", "version": 1}]
    runner.finish()
    live = ok(studio.get(f"{M}/production"))
    assert len(live["scorings"]) == 1 and not live["scores_by_itself"]
    assert live["can_score"] is None and said in live["stopped"]
    refused = studio.post(f"{M}/scorings", json={"version": 1})
    assert refused.status_code == 409 and said in refused.json()["detail"]["message"]
    asked = studio.post(f"{M}/score", json={"version": 1, "customer": "x"})
    assert asked.status_code == 409 and said in asked.json()["detail"]["message"]

    gold(studio, working, [])  # as it was
    runner.finish()
    live = ok(studio.get(f"{M}/production"))
    assert live["stopped"] is None and live["scores_by_itself"]


def test_new_features_are_not_given_to_a_version_that_did_not_learn_from_them(
    bank,
    runner,
    working,  # noqa: F811
):
    gold(bank, working, ["late", "use"])
    ok(bank.post(f"{P}/training-sets", json=TRAINING_SET), 201)
    everything(working)
    ok(bank.post(W), 201)
    save(bank, "nexus.yaml", quick)
    version_of(bank, runner, trained(bank, runner))
    ok(bank.put(f"{M}/versions/1/stage", json={"stage": "production"}))
    runner.finish()
    [before] = ok(bank.get(f"{M}/production"))["scorings"]

    [now_used] = [v for v in gold(bank, working, [])["versions"] if v["is_current"]]
    assert len(now_used["columns"]) == 5
    given = []
    began = runner.port.start
    runner.port.start = lambda job: (began(job), given.append(columns_given(runner, job)))
    runner.finish()
    after = ok(bank.get(f"{M}/production"))["scorings"][0]
    assert given == [["day", "late", "use"]]
    assert after["state"] == "finished" and after["id"] != before["id"]
    assert after["average"] == before["average"]


def columns_given(runner, job) -> list[str]:
    folder = runner.supervisor.jobs / job.id / "in" / "data"
    return list(pd.read_parquet(folder / "records.parquet").columns)


def test_scores_that_were_lost_with_the_runner_are_asked_again(studio, runner):
    version_of(studio, runner, trained(studio, runner))

    def cut() -> dict:
        """Until the job is running; then the place where it runs goes away."""
        while not runner.supervisor.running:
            runner.turn()
        runner.restart()
        runner.turn()
        return ok(studio.get(f"{M}/production"))["scorings"][0]

    ok(studio.post(f"{M}/scorings", json={"version": 1}), 202)
    assert cut()["state"] == "waiting"
    runner.finish()
    assert ok(studio.get(f"{M}/production"))["scorings"][0]["state"] == "finished"

    ok(studio.post(f"{M}/scorings", json={"version": 1}), 202)
    assert [cut()["state"] for _ in range(3)] == ["waiting", "waiting", "failed"]
    last = ok(studio.get(f"{M}/production"))["scorings"][0]
    assert last["problem"].startswith("The place where the code runs stopped 3 times.")
    runner.finish()
    assert ok(studio.get(f"{M}/production"))["scorings"][0]["id"] == last["id"]


def test_what_is_not_one_probability_for_each_record_is_not_a_score(tmp_path):
    left = tmp_path / "scores.f64"

    def scores(values, rows=3):
        left.write_bytes(np.array(values, "<f8").tobytes())
        return list(versions.scores_in(left, rows))

    assert scores([0, 0.25, 1]) == [0, 0.25, 1]
    for wrong in ([0.1, 0.2], [0.1] * 4, []):
        with pytest.raises(ValueError, match="one result for each record"):
            scores(wrong)
    for wrong in (float("nan"), float("inf"), -0.1, 1.1):
        with pytest.raises(ValueError, match="not probabilities"):
            scores([0.1, 0.2, wrong])
    for nothing in (None, tmp_path / "model.pkl"):
        with pytest.raises(ValueError, match="left no scores"):
            versions.scores_in(nothing, 3)


def test_what_the_code_says_can_always_be_kept():
    half, large = json.loads('"\\ud800"'), 10**400
    heard = told.read(
        [
            {"check": "It runs", "state": "failed", "why": f"a{half}\x00b"},
            {"check": "Its tests pass", "state": "passed", "why": {"not": "a text"}},
            {"point": dict.fromkeys(["step", *told.MEASURES], large)},
            {"point": {"step": 1} | dict.fromkeys(told.MEASURES, large)},
            {"point": {"step": 2} | dict.fromkeys(told.MEASURES, 0.5)},
            {"result": {"train": {"auc": large, "logloss": 0.3}, "best_step": large}},
        ]
    )
    assert heard.checks["It runs"]["why"] == "a?b" and heard.checks["Its tests pass"]["why"] is None
    assert [point["step"] for point in heard.points] == [2]
    assert heard.results == {"best_step": None, "train": {"logloss": 0.3}, "validation": {}}


def test_a_model_that_is_not_yes_or_no_says_so(ada, project):
    about = {"key": "spend", "name": "Spend", "model_type": "regression"}
    ok(ada.post(f"{P}/models", json=about), 201)
    space = ok(ada.get(f"{P}/models/spend/workspace"))
    assert "yes or no" in space["why_not"]
    assert ada.post(f"{P}/models/spend/workspace").status_code == 409


def test_the_map_tells_what_there_is(studio, runner):
    version_of(studio, runner, trained(studio, runner))
    system = ok(studio.get(f"{P}/system"))
    assert system["data"]["tables"] == 2 and system["data"]["ready"] == 2
    assert system["features"]["tables"][0]["features"] == 3
    [model] = system["models"]
    assert (model["trainings"], model["running"], model["versions"]) == (1, 0, 1)
    assert model["training_set"]["number"] == 1 and model["live"] is None


def test_versions_that_nobody_made_here_are_in_production_too(evaluated, ada):
    ok(ada.put(f"{M}/versions/3/stage", json={"stage": "production"}))
    seen = ok(ada.get(f"{M}/production"))
    assert seen["live"] == 3 and seen["can_score"] is None
    assert "not made in the editor" in seen["no_score"] and "not made in" in seen["no_shift"]
    months = {m["version"]: [p["month"] for p in m["points"]] for m in seen["months"]}
    assert months == {1: ["2026-07", "2026-08"], 2: ["2026-07", "2026-08"], 3: ["2026-08"]}
    assert seen["versions"][0]["evaluation"]["kpis"][0]["name"] == "auc"


def test_the_assistant_knows_the_trainings_but_never_what_the_code_said(studio, runner, model):
    done = trained(studio, runner)
    broken = "def train(*_):\n    raise ValueError('customer c_0042')\n"
    save(studio, "training/trees.py", lambda _: broken)
    assert "c_0042" in trained(studio, runner)["problem"]
    said, _ = use(studio, model, "model_in_the_making", project="retail-risk")
    assert "c_0042" not in json.dumps(said)
    failed, good = said["newest_trainings"]
    assert (failed["state"], good["state"]) == ("failed", "finished")
    assert good["kpis_on_validation_data"]["auc"] == pytest.approx(
        done["validation"]["auc"], abs=0.001
    )
    assert "training/trees.py" in said["files"] and said["version_in_production"] is None


@pytest.mark.parametrize(
    ("said", "days"),
    [
        ("2026-01-01 to 2026-05-31", ["2026-01-01", "2026-05-31"]),
        ("January 2026 to February 2028", ["2026-01-01", "2028-02-29"]),
        ("last year", None),
        ("", None),
    ],
)
def test_what_a_version_of_mlflow_learned_from_is_read(said, days):
    found = production._learned(None, {"trained_on": said, "records": 12_000.0, "features": "a, b"})
    assert found == (days and {"days": days, "rows": 12_000, "features": 2})
    assert production._learned(None, {"trained_on": "2026-01-01 to 2026-05-31"}) is None
