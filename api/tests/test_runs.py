import json

import httpx
import pytest

from nexus_api import training
from nexus_api.main import app
from nexus_api.training import MlflowRuns, get_source

from .conftest import scored_csv


class FakeMlflow:
    """The part of MLflow's web interface that Nexus reads."""

    def __init__(self) -> None:
        self.experiments = {"retail-risk/pd": "7", "other/pd": "8"}
        self.runs = [
            self.run("aaa", "7", "Run 1", {"max_depth": "3", "booster": "gbtree"}, auc=0.8),
            self.run("bbb", "7", "Run 2", {"max_depth": "nan"}),
            self.run("zzz", "8", "Someone else's", {}, auc=0.9),
        ]
        self.is_down = False

    @staticmethod
    def run(run_id, experiment, name, params, **kpis):
        metrics = [{"key": f"test/{k}", "value": v, "step": 0} for k, v in kpis.items()]
        return {
            "info": {
                "run_id": run_id,
                "experiment_id": experiment,
                "run_name": name,
                "start_time": 1_767_225_600_000,
            },
            "data": {
                "metrics": [*metrics, {"key": "val_auc", "value": 0.7, "step": 2}],
                "params": [{"key": k, "value": v} for k, v in params.items()],
                "tags": [{"key": "nexus.measured_on", "value": "march.csv"}],
            },
        }

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if self.is_down:
            raise httpx.ConnectError("refused")
        path, asked = request.url.path.removeprefix("/api/2.0/mlflow/"), request.url.params
        if path == "experiments/get-by-name":
            found = self.experiments.get(asked["experiment_name"])
            if found is None:
                return httpx.Response(404, json={"error_code": "RESOURCE_DOES_NOT_EXIST"})
            return httpx.Response(200, json={"experiment": {"experiment_id": found}})
        if path == "runs/search":  # one run on each page
            body = json.loads(request.content)
            mine = [r for r in self.runs if [r["info"]["experiment_id"]] == body["experiment_ids"]]
            at = int(body.get("page_token", 0))
            more = {"next_page_token": str(at + 1)} if at + 1 < len(mine) else {}
            return httpx.Response(200, json={"runs": mine[at : at + 1], **more})
        if path == "runs/get":
            found = [r for r in self.runs if r["info"]["run_id"] == asked["run_id"]]
            return httpx.Response(200, json={"run": found[0]}) if found else httpx.Response(404)
        assert path == "metrics/get-history"
        points = [(1, 0.6), (0, 0.5), (2, "NaN")]
        metrics = [{"key": "val_auc", "value": v, "step": s} for s, v in points]
        return httpx.Response(200, json={"metrics": metrics})


@pytest.fixture
def mlflow(client):
    fake = FakeMlflow()
    transport = httpx.MockTransport(fake)
    source = MlflowRuns(httpx.Client(transport=transport, base_url="http://mlflow"))
    app.dependency_overrides[get_source] = lambda: source
    yield fake
    app.dependency_overrides.clear()


@pytest.fixture
def model(ada, project) -> str:
    ada.post(
        f"/projects/{project}/models", json={"key": "pd", "name": "PD", "model_type": "binary"}
    )
    return f"/projects/{project}/models/pd"


def test_runs_of_the_model_come_with_settings_and_kpis(ada, model, mlflow):
    answer = ada.get(f"{model}/runs").json()
    assert answer["connected"]
    assert "auc" in [k["name"] for k in answer["kpis"]]
    first, second = answer["runs"]
    assert first["name"] == "Run 1"
    assert first["settings"] == {"max_depth": 3.0, "booster": "gbtree"}
    assert first["results"] == {"march.csv": {"auc": 0.8}}
    assert second["settings"] == {"max_depth": "nan"}  # not a number that JSON can carry
    assert second["results"] == {}


def test_a_version_adds_what_nexus_measured_to_its_run(ada, project, model, mlflow):
    linked = ada.put(f"{model}/versions/1/training-run", json={"run": "bbb"})
    assert linked.status_code == 200, linked.text
    files = {"file": ("march.csv", scored_csv(), "text/csv")}
    upload = ada.post(f"/projects/{project}/uploads", files=files).json()
    body = {
        "name": "March",
        "model": "pd",
        "version": 1,
        "upload_id": upload["id"],
        "columns": {"prediction": "score", "target": "defaulted"},
    }
    ada.post(f"/projects/{project}/evaluations", json=body)

    run = ada.get(f"{model}/runs").json()["runs"][1]
    assert (run["id"], run["version"]) == ("bbb", 1)
    assert run["results"]["march.csv"]["auc"] > 0.5


def test_curves_are_in_order_and_without_what_is_not_a_number(ada, model, mlflow):
    [curve] = ada.get(f"{model}/runs/aaa/curves").json()
    assert curve == {"name": "val_auc", "steps": [0, 1], "values": [0.5, 0.6]}


def test_runs_of_other_projects_cannot_be_reached(ada, model, mlflow):
    assert "zzz" not in [r["id"] for r in ada.get(f"{model}/runs").json()["runs"]]
    assert ada.get(f"{model}/runs/zzz/curves").status_code == 404
    assert ada.put(f"{model}/versions/1/training-run", json={"run": "zzz"}).status_code == 404


def test_a_run_makes_one_version_and_the_link_can_be_removed(ada, project, model, mlflow):
    ada.post(f"{model}/versions", json={})
    ada.put(f"{model}/versions/1/training-run", json={"run": "aaa"})
    assert ada.put(f"{model}/versions/2/training-run", json={"run": "aaa"}).status_code == 409
    assert ada.put(f"{model}/versions/1/training-run", json={"run": None}).status_code == 200
    assert ada.put(f"{model}/versions/2/training-run", json={"run": "aaa"}).status_code == 200
    said = ada.get(f"/projects/{project}/activity").json()[0]
    assert (said["action"], said["detail"]) == ("model.training-run-set", {"run": "Run 1"})


def test_viewers_see_runs_but_do_not_link_them(ada, grace, project, model, mlflow):
    assert grace.get(f"{model}/runs").status_code == 403
    ada.put(f"/projects/{project}/members", json={"email": "grace@bank.com", "role": "viewer"})
    assert grace.get(f"{model}/runs").status_code == 200
    assert grace.put(f"{model}/versions/1/training-run", json={"run": "aaa"}).status_code == 403


def test_when_mlflow_is_down_or_missing_people_are_told(ada, model, mlflow):
    mlflow.is_down = True
    answer = ada.get(f"{model}/runs")
    assert (answer.status_code, answer.json()["detail"]["error"]) == (503, "training-unavailable")
    assert ada.get(model).status_code == 200  # the rest of Nexus goes on

    app.dependency_overrides[training.get_source] = lambda: None
    answer = ada.get(f"{model}/runs").json()
    assert (answer["connected"], answer["runs"]) == (False, [])
    assert ada.get(f"{model}/runs/aaa/curves").status_code == 404


def test_a_model_without_runs_has_an_empty_list(ada, project, model, mlflow):
    mlflow.experiments.clear()
    assert ada.get(f"{model}/runs").json()["runs"] == []
