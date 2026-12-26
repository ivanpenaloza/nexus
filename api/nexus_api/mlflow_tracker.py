"""The adapter of ``Tracker`` for MLflow: an evaluation is a run, a stage a tag and an alias."""

from __future__ import annotations

from datetime import datetime
from typing import Any

import httpx

from nexus_api.config import Settings
from nexus_api.tracker import MeasuredVersion, TrackedVersion, TrackerDown, TrackerRefused

ALIAS = "production"


class MlflowTracker:
    name = "MLflow"

    def __init__(self, client: httpx.Client) -> None:
        self.client = client

    @classmethod
    def connect(cls, settings: Settings) -> MlflowTracker:
        auth = (settings.mlflow_user, settings.mlflow_password.get_secret_value())
        return cls(httpx.Client(base_url=settings.mlflow_url, auth=auth, timeout=10))

    def check(self) -> None:
        self._ask("GET", "experiments/search", params={"max_results": 1})

    def send_evaluation(self, evaluation: MeasuredVersion) -> str:
        # An experiment of its own: beside the training runs they would look like more of them.
        experiment = self._experiment(f"{evaluation.project}/{evaluation.model}/evaluations")
        mark = f"tags.`nexus.evaluation_id` = '{evaluation.id}'"
        body = {"experiment_ids": [experiment], "filter": mark, "max_results": 1}
        known = self._ask("POST", "runs/search", json=body).get("runs")
        if known:  # it arrived last time, and only the answer was lost; or it was measured again
            run_id = known[0]["info"]["run_id"]
        else:
            run_id = self._create_run(experiment, evaluation)
        at = _ms(evaluation.finished_at)
        metrics = [
            {"key": f"test/{name}", "value": value, "timestamp": at, "step": 0}
            for name, value in evaluation.kpis.items()
        ]
        self._ask("POST", "runs/log-batch", json={"run_id": run_id, "metrics": metrics})
        end = {"run_id": run_id, "status": "FINISHED", "end_time": at}
        self._ask("POST", "runs/update", json=end)
        return run_id

    def _create_run(self, experiment: str, evaluation: MeasuredVersion) -> str:
        tags = {
            "mlflow.runName": evaluation.name,
            "nexus.kind": "evaluation",
            "nexus.evaluation_id": str(evaluation.id),
            "nexus.project": evaluation.project,
            "nexus.model": evaluation.model,
            "nexus.model_version": str(evaluation.version or ""),
            "nexus.measured_on": evaluation.file,
            "nexus.created_by": evaluation.created_by,
        }
        body = {
            "experiment_id": experiment,
            "start_time": _ms(evaluation.created_at),
            "tags": [{"key": key, "value": value} for key, value in tags.items()],
        }
        return self._ask("POST", "runs/create", json=body)["run"]["info"]["run_id"]

    def _experiment(self, name: str) -> str:
        found = self._ask("GET", "experiments/get-by-name", params={"experiment_name": name})
        if found is None:
            return self._ask("POST", "experiments/create", json={"name": name})["experiment_id"]
        experiment = found["experiment"]
        if experiment.get("lifecycle_stage") == "deleted":  # MLflow keeps the name of these
            body = {"experiment_id": experiment["experiment_id"]}
            self._ask("POST", "experiments/restore", json=body)
        return experiment["experiment_id"]

    def set_stage(self, project: str, model: str, training_run: str, stage: str) -> None:
        name = f"{project}.{model}"
        there = next((v for v in self._versions(name) if v["run_id"] == training_run), None)
        if there is None:
            return
        number = there["version"]
        tag = {"name": name, "version": number, "key": "nexus.stage", "value": stage}
        self._ask("POST", "model-versions/set-tag", json=tag)
        alias = {"name": name, "alias": ALIAS}
        if stage == "production":
            self._ask("POST", "registered-models/alias", json=alias | {"version": number})
            return
        holder = self._ask("GET", "registered-models/alias", params=alias)
        if holder and holder["model_version"]["version"] == number:
            self._ask("DELETE", "registered-models/alias", json=alias)

    def versions(self, project: str, model: str) -> list[TrackedVersion]:
        return [
            TrackedVersion(
                number=int(there["version"]),
                training_run=there["run_id"],
                notes=there.get("description") or "",
                made_by_pipeline=any(t["key"] == "nexus.pipeline" for t in there.get("tags", [])),
            )
            for there in self._versions(f"{project}.{model}")
            if there["run_id"] and there.get("status", "READY") == "READY"
        ]

    def _versions(self, name: str) -> list[dict[str, Any]]:
        params = {"filter": f"name='{name}'", "max_results": 1000}
        answer = self._ask("GET", "model-versions/search", params=params) or {}
        found = ({"run_id": "", **version} for version in answer.get("model_versions", []))
        return sorted(found, key=lambda version: int(version["version"]))

    def _ask(self, method: str, path: str, **content: Any) -> dict[str, Any] | None:
        """The answer of MLflow, or None when what was asked for does not exist."""
        try:
            answer = self.client.request(method, f"/api/2.0/mlflow/{path}", **content)
            if answer.status_code == httpx.codes.NOT_FOUND:
                return None
            if answer.status_code == httpx.codes.BAD_REQUEST:
                message = answer.json().get("message", "")
                if message.endswith("not found."):  # an alias that nobody has
                    return None
                raise TrackerRefused(message)
            answer.raise_for_status()
            return answer.json()
        except (httpx.HTTPError, ValueError) as problem:
            raise TrackerDown(str(problem)) from problem


def _ms(moment: datetime) -> int:
    return int(moment.timestamp() * 1000)
