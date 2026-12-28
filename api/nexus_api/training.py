"""Training runs, whatever keeps them.

``RunSource`` is what Nexus asks of a tracking tool, and ``Run`` the one shape it answers in, so
no other code knows where a run was recorded. MLflow is the first source. For another one, write
its class here and choose it in ``get_source``.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import UTC, datetime
from functools import lru_cache
from typing import Annotated, Any, Protocol

import httpx
from fastapi import Depends

from nexus_api.config import get_settings

BEST = "best_"


class SourceUnavailable(Exception):
    """The tracking tool did not answer, or not in a way that can be used."""


@dataclass(frozen=True)
class Run:
    id: str
    name: str
    started_at: datetime | None
    settings: dict[str, float | str]
    # The records it was measured on (a file name) -> KPI -> value.
    results: dict[str, dict[str, float]] = field(default_factory=dict)
    # What it measured while it learned: "val_auc", "train_logloss". The best one, if it says so.
    measures: dict[str, float] = field(default_factory=dict)
    seconds: float | None = None


@dataclass(frozen=True)
class Curve:
    name: str  # for example "val_auc"
    steps: list[int]
    values: list[float]


class RunSource(Protocol):
    def runs(self, project: str, model: str) -> list[Run]:
        """The finished runs of a model, newest first."""

    def curves(self, project: str, model: str, run_id: str) -> list[Curve] | None:
        """How each measure moved during a run; None when the model has no such run."""


class MlflowRuns:
    """Reads MLflow. A model's runs are in the experiment called ``project/model``.

    A run says how good it was with metrics called ``test/<KPI name>`` and names the file it was
    measured on in the tag ``nexus.measured_on``. Nothing outside the experiment is ever read,
    so a member of one project cannot reach the runs of another.
    """

    MOST_RUNS = 500
    PAGE = 200
    MOST_POINTS = 5000
    KPI = "test/"
    MEASURED_ON = "nexus.measured_on"

    def __init__(self, client: httpx.Client) -> None:
        self.client = client

    def runs(self, project: str, model: str) -> list[Run]:
        experiment = self._experiment(project, model)
        if experiment is None:
            return []
        found: list[Run] = []
        body: dict[str, Any] = {
            "experiment_ids": [experiment],
            "filter": "attributes.status = 'FINISHED'",
            "order_by": ["attributes.start_time DESC"],
            "max_results": self.PAGE,
        }
        while len(found) < self.MOST_RUNS:
            page = self._ask("POST", "runs/search", json=body) or {}
            found += [self._run(item) for item in page.get("runs", [])]
            if not page.get("next_page_token"):
                break
            body["page_token"] = page["next_page_token"]
        return found[: self.MOST_RUNS]

    def curves(self, project: str, model: str, run_id: str) -> list[Curve] | None:
        experiment = self._experiment(project, model)
        found = self._ask("GET", "runs/get", params={"run_id": run_id})
        if experiment is None or not found:
            return None
        run = found["run"]
        if run["info"]["experiment_id"] != experiment:
            return None
        # A measure taken once is a result; a curve has a last step after the first.
        names = [m["key"] for m in run["data"].get("metrics", []) if int(m.get("step", 0)) > 0]
        return [self._curve(run_id, name) for name in sorted(names)]

    def _curve(self, run_id: str, name: str) -> Curve:
        params = {"run_id": run_id, "metric_key": name, "max_results": self.MOST_POINTS}
        points = (self._ask("GET", "metrics/get-history", params=params) or {}).get("metrics", [])
        kept = sorted(
            (int(p.get("step", 0)), value)
            for p in points
            if (value := _finite(p["value"])) is not None
        )
        return Curve(name, [step for step, _ in kept], [value for _, value in kept])

    def _run(self, item: dict[str, Any]) -> Run:
        info, data = item["info"], item["data"]
        tags = {t["key"]: t["value"] for t in data.get("tags", [])}
        kpis = {
            m["key"].removeprefix(self.KPI): value
            for m in data.get("metrics", [])
            if m["key"].startswith(self.KPI) and (value := _finite(m["value"])) is not None
        }
        others = {
            m["key"]: value
            for m in data.get("metrics", [])
            if not m["key"].startswith(self.KPI) and (value := _finite(m["value"])) is not None
        }
        best = {k.removeprefix(BEST): v for k, v in others.items() if k.startswith(BEST)}
        start, end = info.get("start_time"), info.get("end_time")
        measured_on = tags.get(self.MEASURED_ON)
        return Run(
            id=info["run_id"],
            name=info.get("run_name") or info["run_id"][:8],
            started_at=_moment(info.get("start_time")),
            settings={p["key"]: _number_or_text(p["value"]) for p in data.get("params", [])},
            results={measured_on: kpis} if measured_on and kpis else {},
            measures={k: v for k, v in others.items() if not k.startswith(BEST)} | best,
            seconds=round((int(end) - int(start)) / 1000, 1) if start and end else None,
        )

    def _experiment(self, project: str, model: str) -> str | None:
        name = f"{project}/{model}"
        found = self._ask("GET", "experiments/get-by-name", params={"experiment_name": name})
        if not found or found["experiment"].get("lifecycle_stage") == "deleted":
            return None
        return found["experiment"]["experiment_id"]

    def _ask(self, method: str, path: str, **content: Any) -> dict[str, Any] | None:
        """The answer of MLflow, or None when what was asked for does not exist."""
        try:
            answer = self.client.request(method, f"/api/2.0/mlflow/{path}", **content)
            if answer.status_code == httpx.codes.NOT_FOUND:
                return None
            answer.raise_for_status()
            return answer.json()
        except (httpx.HTTPError, ValueError) as problem:
            raise SourceUnavailable(str(problem)) from problem


def _finite(value: Any) -> float | None:
    """MLflow also keeps "NaN" and "Infinity", as text."""
    number = float(value)
    return number if math.isfinite(number) else None


def _number_or_text(value: str) -> float | str:
    """MLflow keeps every setting as text."""
    try:
        number = float(value)
    except ValueError:
        return value
    return number if math.isfinite(number) else value


def _moment(milliseconds: Any) -> datetime | None:
    return datetime.fromtimestamp(int(milliseconds) / 1000, UTC) if milliseconds else None


@lru_cache
def get_source() -> RunSource | None:
    """The tracking tool of this installation; None when it has none."""
    settings = get_settings()
    if not settings.mlflow_url:
        return None
    return MlflowRuns(
        httpx.Client(
            base_url=settings.mlflow_url,
            auth=(settings.mlflow_user, settings.mlflow_password.get_secret_value()),
            timeout=10,
        )
    )


Source = Annotated[RunSource | None, Depends(get_source)]
