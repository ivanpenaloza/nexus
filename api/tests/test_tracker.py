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

    def set_stage(self, project: str, model: str, training_run: str, stage: str) -> None:
        self.check()
        if any(version.training_run == training_run for version in self.there):
            self.stages[training_run] = stage

    def versions(self, project: str, model: str) -> list[TrackedVersion]:
        self.check()
        return self.there

    def register(self, run: str, notes: str = "", pipeline: bool = False) -> None:
        self.there.append(TrackedVersion(len(self.there) + 1, run, notes, pipeline))


class FakeMlflow:
    """Answers as MLflow 3.19 did when it was measured."""

    def __init__(self) -> None:
        self.is_down = False
        self.experiments: dict[str, dict] = {}
        self.runs: dict[str, dict] = {}
        self.versions: list[dict] = []
        self.aliases: dict[str, str] = {}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if self.is_down:
            raise httpx.ConnectError("refused")
        body = json.loads(request.content) if request.content else dict(request.url.params)
        path = request.url.path.removeprefix("/api/2.0/mlflow/")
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
        wanted = body["filter"].split("'")[1]
        return 200, {
            "runs": [
                {"info": {"run_id": name}}
                for name, run in self.runs.items()
                if run["tags"]["nexus.evaluation_id"] == wanted
                and run["experiment"] in body["experiment_ids"]
            ]
        }

    def POST_runs_create(self, body):  # noqa: N802
        name = uuid4().hex
        tags = {tag["key"]: tag["value"] for tag in body["tags"]}
        self.runs[name] = {"tags": tags, "experiment": body["experiment_id"], "metrics": {}}
        return 200, {"run": {"info": {"run_id": name}}}

    def POST_runs_log_batch(self, body):  # noqa: N802
        self.runs[body["run_id"]]["metrics"] |= {m["key"]: m["value"] for m in body["metrics"]}
        return 200, {}

    def POST_runs_update(self, body):  # noqa: N802
        self.runs[body["run_id"]]["status"] = body["status"]
        return 200, {}

    def GET_model_versions_search(self, body):  # noqa: N802
        wanted = body["filter"].split("'")[1]
        return 200, {"model_versions": [v for v in self.versions if v["name"] == wanted]}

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
        self.tracker.register(run, "From a notebook")
        return run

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

    def production(self) -> str | None:
        params = {"name": self.model, "alias": "production"}
        found = self.ask("GET", "registered-models/alias", params=params)
        return found["model_version"]["run_id"] if found else None

    def silence(self):
        return MlflowTracker(httpx.Client(base_url="http://localhost:9", timeout=1))

    def close(self) -> None:
        self.ask("DELETE", "registered-models/delete", json={"name": self.model})
        found = self.tracker._experiment(f"{self.project}/churn/evaluations")
        for experiment in (self.experiment, found):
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


def test_silence_is_always_the_same_error(place):
    evaluation, tracker = measured(place), place.silence()
    for ask in (
        tracker.check,
        lambda: tracker.send_evaluation(evaluation),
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
    tracker.register("run-1", "From a notebook")  # fills version 1, which nobody has used
    tracker.register("run-2")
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
    tracker.register("run-1")
    turn(TrackerLink(tracker))
    with db.new_session() as session:
        found = {v.version: v.training_run for v in session.scalars(select(ModelVersion))}
    assert found == {1: None, 2: "run-1"}
