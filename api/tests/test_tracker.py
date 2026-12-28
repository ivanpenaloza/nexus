"""What every tracker must do, and what Nexus sends and brings through it.

The real MLflow takes part when Nexus is running on this computer:
    NEXUS_LIVE_MLFLOW=yes pytest -n0 -k real tests/test_tracker.py
"""

import json
import os
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import select

from nexus_api import db
from nexus_api.mlflow_tracker import MlflowTracker
from nexus_api.models import EnginePart, Evaluation, ModelVersion
from nexus_api.tracker import (
    FinishedTraining,
    MeasuredVersion,
    TrackedVersion,
    TrackerDown,
    TrackerLink,
    TrackerRefused,
)
from tests.conftest import scored_csv

LIVE = os.environ.get("NEXUS_LIVE_MLFLOW") == "yes"
NOW = datetime(2026, 12, 24, 15, tzinfo=UTC)


class FakeTracker:
    name = "Test tracker"

    def __init__(self) -> None:
        self.is_down = False
        self.refuses: set[str] = set()
        self.evaluations: dict[str, MeasuredVersion] = {}
        self.trainings: dict[str, FinishedTraining] = {}
        self.models: dict[str, bytes] = {}
        self.stages: dict[str, str] = {}
        self.there: list[TrackedVersion] = []

    def check(self) -> None:
        if self.is_down:
            raise TrackerDown("nobody answers")

    def send_evaluation(self, evaluation: MeasuredVersion) -> str:
        self.check()
        if evaluation.name in self.refuses:
            raise TrackerRefused("not like this")
        self.evaluations[f"run-{evaluation.id}"] = evaluation
        return f"run-{evaluation.id}"

    def send_training(self, training: FinishedTraining) -> str:
        self.check()
        if training.name in self.refuses:
            raise TrackerRefused("not like this")
        run = f"run-{training.code}"
        self.trainings[run] = training
        self.models[run] = training.file.read_bytes() if training.file else None
        return run

    def register(self, project: str, model: str, training_run: str, notes: str) -> None:
        self.check()
        if training_run not in {version.training_run for version in self.there}:
            self.add(training_run, notes)

    def set_stage(self, project: str, model: str, training_run: str, stage: str) -> None:
        self.check()
        if any(version.training_run == training_run for version in self.there):
            self.stages[training_run] = stage

    def versions(self, project: str, model: str) -> list[TrackedVersion]:
        self.check()
        return self.there

    def add(self, run: str, notes: str = "", pipeline: bool = False) -> None:
        self.there.append(TrackedVersion(len(self.there) + 1, run, notes, pipeline))


class FakeMlflow:
    """Answers as MLflow 3.19 did when it was measured."""

    def __init__(self) -> None:
        self.is_down = False
        self.experiments: dict[str, dict] = {}
        self.runs: dict[str, dict] = {}
        self.versions: list[dict] = []
        self.aliases: dict[str, str] = {}
        self.models: set[str] = set()
        self.files: dict[str, bytes] = {}
        self.stops_at: str | None = None  # it goes away once, when this is asked

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if self.is_down:
            raise httpx.ConnectError("refused")
        artifacts = "/api/2.0/mlflow-artifacts/artifacts/"
        if request.method == "PUT" and request.url.path.startswith(artifacts):
            self.files[request.url.path.removeprefix(artifacts)] = request.read()
            return httpx.Response(200, json={})
        body = json.loads(request.content) if request.content else dict(request.url.params)
        path = request.url.path.removeprefix("/api/2.0/mlflow/")
        if path == self.stops_at:
            self.stops_at = None
            raise httpx.ConnectError("refused")
        do = getattr(self, f"{request.method}_{path}".replace("/", "_").replace("-", "_"))
        status, answer = do(body)
        return httpx.Response(status, json=answer)

    def GET_experiments_search(self, _):  # noqa: N802
        return 200, {"experiments": list(self.experiments.values())}

    def GET_experiments_get_by_name(self, body):  # noqa: N802
        found = self.experiments.get(body["experiment_name"])
        return (200, {"experiment": found}) if found else (404, {"message": "no"})

    def POST_experiments_create(self, body):  # noqa: N802
        made = {"experiment_id": str(len(self.experiments) + 1), "lifecycle_stage": "active"}
        self.experiments[body["name"]] = made
        return 200, made

    def POST_experiments_restore(self, body):  # noqa: N802
        for one in self.experiments.values():
            if one["experiment_id"] == body["experiment_id"]:
                one["lifecycle_stage"] = "active"
        return 200, {}

    def POST_runs_search(self, body):  # noqa: N802
        tag, wanted = body["filter"].split("`")[1], body["filter"].split("'")[1]
        return 200, {
            "runs": [
                {"info": self._info(name)}
                for name, run in self.runs.items()
                if run["tags"].get(tag) == wanted and run["experiment"] in body["experiment_ids"]
            ]
        }

    def POST_runs_create(self, body):  # noqa: N802
        name = uuid4().hex
        tags = {tag["key"]: tag["value"] for tag in body["tags"]}
        self.runs[name] = {"tags": tags, "experiment": body["experiment_id"], "metrics": {}}
        self.runs[name]["params"] = {}
        return 200, {"run": {"info": self._info(name)}}

    def _info(self, name):
        place = f"mlflow-artifacts:/{self.runs[name]['experiment']}/{name}/artifacts"
        return {"run_id": name, "artifact_uri": place}

    def POST_runs_log_batch(self, body):  # noqa: N802
        run = self.runs[body["run_id"]]
        run["metrics"] |= {m["key"]: m["value"] for m in body.get("metrics", [])}
        run["params"] |= {p["key"]: p["value"] for p in body.get("params", [])}
        return 200, {}

    def POST_runs_update(self, body):  # noqa: N802
        self.runs[body["run_id"]]["status"] = body["status"]
        return 200, {}

    def GET_model_versions_search(self, body):  # noqa: N802
        wanted = body["filter"].split("'")[1]
        return 200, {"model_versions": [v for v in self.versions if v["name"] == wanted]}

    def POST_model_versions_create(self, body):  # noqa: N802
        about = {k: body[k] for k in ("name", "run_id", "description", "tags")}
        self.versions.append(about | {"version": str(len(self.versions) + 1), "status": "READY"})
        return 200, {}

    def GET_registered_models_get(self, body):  # noqa: N802
        return (200, {}) if body["name"] in self.models else (404, {"message": "no"})

    def POST_registered_models_create(self, body):  # noqa: N802
        self.models.add(body["name"])
        return 200, {}

    def POST_model_versions_set_tag(self, body):  # noqa: N802
        [found] = [v for v in self.versions if v["version"] == body["version"]]
        found["tags"].append({"key": body["key"], "value": body["value"]})
        return 200, {}

    def GET_registered_models_alias(self, body):  # noqa: N802
        holder = self.aliases.get(body["name"])
        if holder is None:  # a 400 and not a 404: that is what it does
            return 400, {"message": f"Registered model alias {body['alias']} not found."}
        return 200, {"model_version": {"version": holder}}

    def POST_registered_models_alias(self, body):  # noqa: N802
        self.aliases[body["name"]] = body["version"]
        return 200, {}

    def DELETE_registered_models_alias(self, body):  # noqa: N802
        del self.aliases[body["name"]]
        return 200, {}


class InMemory:
    project = "contract"

    def __init__(self) -> None:
        self.tracker = FakeTracker()

    def register(self) -> str:
        run = uuid4().hex
        self.tracker.add(run, "From a notebook")
        return run

    def learned(self, sent: str) -> tuple[dict, dict, bytes | None]:
        """The settings, the last value of each measure and the model."""
        there = self.tracker.trainings[sent]
        last = {name: points[-1][1] for name, points in there.curves.items()}
        best = {f"best_{name}": value for name, value in there.best.items()}
        return there.settings, last | best, self.tracker.models[sent]

    def kept(self, sent: str) -> dict[str, float]:
        return self.tracker.evaluations[sent].kpis

    def production(self) -> str | None:
        found = [run for run, stage in self.tracker.stages.items() if stage == "production"]
        return found[-1] if found else None

    def silence(self):
        self.tracker.is_down = True
        return self.tracker


class Simulated(InMemory):
    def __init__(self) -> None:
        self.mlflow = FakeMlflow()
        web = httpx.Client(base_url="http://mlflow", transport=httpx.MockTransport(self.mlflow))
        self.tracker = MlflowTracker(web)

    def register(self) -> str:
        run = uuid4().hex
        number = str(len(self.mlflow.versions) + 1)
        about = {"name": f"{self.project}.churn", "version": number, "run_id": run}
        about |= {"status": "READY", "description": "From a notebook", "tags": []}
        self.mlflow.versions.append(about)
        return run

    def learned(self, sent: str) -> tuple[dict, dict, bytes | None]:
        run = self.mlflow.runs[sent]
        assert run["status"] == "FINISHED"
        model = self.mlflow.files.get(f"{run['experiment']}/{sent}/artifacts/model/model.ubj")
        return run["params"], run["metrics"], model

    def kept(self, sent: str) -> dict[str, float]:
        metrics = self.mlflow.runs[sent]["metrics"]
        return {name.removeprefix("test/"): value for name, value in metrics.items()}

    def production(self) -> str | None:
        number = self.mlflow.aliases.get(f"{self.project}.churn")
        return next((v["run_id"] for v in self.mlflow.versions if v["version"] == number), None)

    def silence(self):
        self.mlflow.is_down = True
        return self.tracker


class Live(InMemory):
    """The MLflow of this computer, in an experiment and a model of its own."""

    def __init__(self) -> None:
        lines = (Path(__file__).parents[2] / ".env").read_text().splitlines()
        secrets = dict(line.split("=", 1) for line in lines if "=" in line)
        auth = ("nexus-service", secrets["NEXUS_MLFLOW_ADMIN_PASSWORD"])
        self.project = f"contract-{uuid4().hex[:8]}"
        self.model = f"{self.project}.churn"
        web = httpx.Client(base_url="http://localhost:8281", auth=auth, timeout=20)
        self.tracker = MlflowTracker(web)
        self.ask = self.tracker._ask
        self.ask("POST", "registered-models/create", json={"name": self.model})
        made = self.ask("POST", "experiments/create", json={"name": self.project})
        self.experiment = made["experiment_id"]

    def register(self) -> str:
        body = {"experiment_id": self.experiment, "start_time": 1}
        run = self.ask("POST", "runs/create", json=body)["run"]["info"]["run_id"]
        body = {"name": self.model, "run_id": run, "description": "From a notebook"}
        body["source"] = f"runs:/{run}/model"
        self.ask("POST", "model-versions/create", json=body)
        return run

    def kept(self, sent: str) -> dict[str, float]:
        run = self.ask("GET", "runs/get", params={"run_id": sent})["run"]
        assert run["info"]["status"] == "FINISHED"
        return {m["key"].removeprefix("test/"): m["value"] for m in run["data"]["metrics"]}

    def learned(self, sent: str) -> tuple[dict, dict, bytes | None]:
        run = self.ask("GET", "runs/get", params={"run_id": sent})["run"]
        assert run["info"]["status"] == "FINISHED"
        folder = run["info"]["artifact_uri"].partition(":/")[2].strip("/")
        address = f"/api/2.0/mlflow-artifacts/artifacts/{folder}/model/model.ubj"
        found = self.tracker.client.get(address)
        model = None if found.status_code == 404 else found.raise_for_status().content
        params, metrics = (run["data"].get(name, []) for name in ("params", "metrics"))
        return *({one["key"]: one["value"] for one in part} for part in (params, metrics)), model

    def production(self) -> str | None:
        params = {"name": self.model, "alias": "production"}
        found = self.ask("GET", "registered-models/alias", params=params)
        return found["model_version"]["run_id"] if found else None

    def silence(self):
        return MlflowTracker(httpx.Client(base_url="http://localhost:9", timeout=1))

    def close(self) -> None:
        self.ask("DELETE", "registered-models/delete", json={"name": self.model})
        names = (f"{self.project}/churn/evaluations", f"{self.project}/churn")
        found = [self.tracker._experiment(name) for name in names]
        for experiment in (self.experiment, *found):
            self.ask("POST", "experiments/delete", json={"experiment_id": experiment})


@pytest.fixture(params=["in memory", "simulated MLflow", "real MLflow"])
def place(request):
    if request.param == "real MLflow":
        if not LIVE:
            pytest.skip("only with NEXUS_LIVE_MLFLOW=yes and Nexus running")
        live = Live()
        yield live
        live.close()
    else:
        yield InMemory() if request.param == "in memory" else Simulated()


def measured(place, **changes) -> MeasuredVersion:
    about = {"id": 7, "project": place.project, "model": "churn", "name": "May", "version": 1}
    about |= {"file": "may.csv", "created_by": "ada", "created_at": NOW, "finished_at": NOW}
    return MeasuredVersion(**(about | {"kpis": {"auc": 0.8, "ks": 0.4}} | changes))


def test_an_evaluation_sent_twice_is_there_once(place):
    first = place.tracker.send_evaluation(measured(place))
    again = place.tracker.send_evaluation(measured(place))
    other = place.tracker.send_evaluation(measured(place, id=8))
    assert first == again != other
    assert place.kept(first) == {"auc": 0.8, "ks": 0.4}


def finished(place, tmp_path, **changes) -> FinishedTraining:
    file = tmp_path / "model.ubj"
    file.write_bytes(b"a model")
    about = {"code": uuid4().hex, "project": place.project, "model": "churn", "name": "Run 46"}
    about |= {"created_by": "ada", "started_at": NOW, "finished_at": NOW, "file": file}
    about |= {"settings": {"max_depth": "3", "script": "training/trees.py"}}
    about |= {"curves": {"val_auc": [(0, 0.7), (1, 0.8)]}, "best": {"val_auc": 0.8}}
    return FinishedTraining(**(about | changes))


def test_a_training_sent_twice_is_there_once_with_its_model(place, tmp_path):
    training = finished(place, tmp_path)
    first = place.tracker.send_training(training)
    assert place.tracker.send_training(training) == first
    assert place.tracker.send_training(finished(place, tmp_path)) != first
    settings, measures, model = place.learned(first)
    assert settings == {"max_depth": "3", "script": "training/trees.py"}
    assert measures == {"val_auc": 0.8, "best_val_auc": 0.8}
    assert model == b"a model"


def test_a_training_that_was_cut_is_completed_the_next_time(tmp_path):
    place = Simulated()
    training = finished(place, tmp_path)
    for path in ("runs/log-batch", "runs/update"):
        place.mlflow.stops_at = path
        with pytest.raises(TrackerDown):
            place.tracker.send_training(training)
    settings, measures, model = place.learned(place.tracker.send_training(training))
    assert len(place.mlflow.runs) == 1 and settings["max_depth"] == "3"
    assert measures["val_auc"] == 0.8 and model == b"a model"


@pytest.mark.parametrize("has_file", [True, False])
def test_a_version_is_registered_once_from_a_training(place, tmp_path, has_file):
    changes = {} if has_file else {"file": None}
    run = place.tracker.send_training(finished(place, tmp_path, **changes))
    if not has_file:  # it stays in Nexus: only its numbers are there
        settings, measures, model = place.learned(run)
        assert settings["max_depth"] == "3" and measures["val_auc"] == 0.8 and model is None
    for _ in range(2):
        place.tracker.register(place.project, "churn", run, "Fewer trees")
    [there] = place.tracker.versions(place.project, "churn")
    assert there == TrackedVersion(1, run, "Fewer trees", False)


def test_it_tells_the_versions_that_people_registered(place):
    run = place.register()
    [there] = place.tracker.versions(place.project, "churn")
    assert there == TrackedVersion(1, run, "From a notebook", False)
    assert place.tracker.versions(place.project, "churn") == [there]


def test_production_follows_the_version_that_has_it(place):
    one, two = place.register(), place.register()
    place.tracker.set_stage(place.project, "churn", one, "production")
    assert place.production() == one
    place.tracker.set_stage(place.project, "churn", one, "retired")
    assert place.production() is None
    place.tracker.set_stage(place.project, "churn", two, "production")
    place.tracker.set_stage(place.project, "churn", one, "candidate")
    place.tracker.set_stage(place.project, "churn", "unknown", "production")
    assert place.production() == two


def test_silence_is_always_the_same_error(place, tmp_path):
    training = finished(place, tmp_path)
    evaluation, tracker = measured(place), place.silence()
    for ask in (
        tracker.check,
        lambda: tracker.send_evaluation(evaluation),
        lambda: tracker.send_training(training),
        lambda: tracker.register(place.project, "churn", "x", ""),
        lambda: tracker.set_stage(place.project, "churn", "x", "production"),
        lambda: tracker.versions(place.project, "churn"),
    ):
        with pytest.raises(TrackerDown):
            ask()


# What Nexus does with it ------------------------------------------------------------------


@pytest.fixture
def churn(ada, project) -> str:
    models = f"/projects/{project}/models"
    ada.post(models, json={"key": "churn", "name": "Churn", "model_type": "binary"})
    return f"{models}/churn"


def turn(link: TrackerLink) -> None:
    link.next_turn = link.next_adoption = 0
    with db.new_session() as session:
        link.turn(session)


def evaluate(ada, project: str, name: str) -> None:
    file = {"file": ("scored.csv", scored_csv(), "text/csv")}
    upload = ada.post(f"/projects/{project}/uploads", files=file).json()
    columns = {"prediction": "score", "target": "defaulted", "id": "customer_id"}
    body = {"name": name, "model": "churn", "version": 1, "upload_id": upload["id"]}
    answer = ada.post(f"/projects/{project}/evaluations", json=body | {"columns": columns})
    assert answer.status_code == 201, answer.text


def test_evaluations_wait_while_it_is_away_and_arrive_once(ada, project, churn):
    tracker = FakeTracker()
    link = TrackerLink(tracker)
    tracker.is_down = True
    evaluate(ada, project, "May")
    turn(link)
    with db.new_session() as session:
        assert session.get(EnginePart, "mlflow").state == "down"
        assert session.scalar(select(Evaluation)).mlflow_run_id is None
    tracker.is_down = False
    turn(link)
    turn(link)
    [sent] = tracker.evaluations.values()
    assert (sent.name, sent.version, sent.project) == ("May", 1, project)
    assert 0 < sent.kpis["auc"] <= 1
    assert "C0001" not in repr(sent)  # KPIs leave Nexus; customers never do
    with db.new_session() as session:
        assert session.get(EnginePart, "mlflow").state == "ok"


def test_one_that_is_refused_does_not_stop_the_others(ada, project, churn):
    tracker = FakeTracker()
    tracker.refuses = {"Bad"}
    evaluate(ada, project, "Bad")
    evaluate(ada, project, "Good")
    turn(TrackerLink(tracker))
    assert [sent.name for sent in tracker.evaluations.values()] == ["Good"]


def test_versions_registered_there_appear_here_and_their_stage_goes_back(ada, project, churn):
    tracker = FakeTracker()
    link = TrackerLink(tracker)
    tracker.add("run-1", "From a notebook")  # fills version 1, which nobody has used
    tracker.add("run-2")
    turn(link)
    turn(link)
    versions = ada.get(churn).json()["versions"]
    assert [(v["version"], v["training_run"]) for v in versions] == [(1, "run-1"), (2, "run-2")]
    assert versions[0]["notes"] == "From a notebook"
    ada.put(f"{churn}/versions/2/stage", json={"stage": "production"})
    turn(link)
    assert tracker.stages == {"run-1": "development", "run-2": "production"}


def test_a_version_with_work_of_a_person_is_never_replaced(ada, project, churn):
    evaluate(ada, project, "May")  # of version 1
    tracker = FakeTracker()
    tracker.add("run-1")
    turn(TrackerLink(tracker))
    with db.new_session() as session:
        found = {v.version: v.training_run for v in session.scalars(select(ModelVersion))}
    assert found == {1: None, 2: "run-1"}
