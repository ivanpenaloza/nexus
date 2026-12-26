"""The calls to Airflow 3.4, in its own words. Only the adapter uses them."""

from __future__ import annotations

import threading
from datetime import datetime
from typing import Any

import httpx

PREFIX = "nexus-d"  # other pipelines in the same Airflow are never read
PAGE = 100  # the most that Airflow gives at a time


class AirflowDown(Exception):
    """Airflow did not answer. What was asked can be asked again later."""


class AirflowRefused(Exception):
    """Airflow answered no. ``status`` is its code, such as 404 or 409."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


class AirflowClient:
    def __init__(self, client: httpx.Client, user: str, password: str) -> None:
        self.client, self.user, self.password = client, user, password
        self._token: str | None = None
        self._lock = threading.Lock()

    # What there is --------------------------------------------------------------------

    def health(self) -> dict[str, Any]:
        return self._ask("GET", "monitor/health", signed=False)

    def version(self) -> str:
        return self._ask("GET", "version", signed=False)["version"]

    def pool(self, name: str = "blocks") -> dict[str, Any]:
        return self._ask("GET", f"pools/{name}")

    def dags(self) -> list[dict[str, Any]]:
        return self._pages("dags", "dags", dag_id_prefix_pattern=PREFIX, exclude_stale=False)

    def import_errors(self) -> list[dict[str, Any]]:
        return self._pages("importErrors", "import_errors")

    def runs(self, since: datetime | None) -> list[dict[str, Any]]:
        """The runs that changed since a moment; all of them without one."""
        limits = {"updated_at_gte": since.isoformat()} if since else {}
        return self._pages(
            "dags/~/dagRuns", "dag_runs", dag_id_prefix_pattern=PREFIX, order_by="id", **limits
        )

    def run(self, dag_id: str, run_id: str) -> dict[str, Any]:
        return self._ask("GET", f"dags/{dag_id}/dagRuns/{run_id}")

    def tasks(self, dag_id: str, run_id: str) -> list[dict[str, Any]]:
        return self._pages(f"dags/{dag_id}/dagRuns/{run_id}/taskInstances", "task_instances")

    def tries(self, dag_id: str, run_id: str, task_id: str) -> list[dict[str, Any]]:
        path = f"dags/{dag_id}/dagRuns/{run_id}/taskInstances/{task_id}/tries"
        return self._ask("GET", path)["task_instances"]

    def log(self, dag_id: str, run_id: str, task_id: str, attempt: int) -> list[dict[str, Any]]:
        """Airflow's own lines about a task, together with what the block printed."""
        path = f"dags/{dag_id}/dagRuns/{run_id}/taskInstances/{task_id}/logs/{attempt}"
        content = self._ask("GET", path, params={"full_content": True})["content"]
        return [line if isinstance(line, dict) else {"event": str(line)} for line in content]

    # What people do -------------------------------------------------------------------

    def set_state(self, dag_id: str, state: str) -> None:
        """active, draining (pause when its runs end) or paused."""
        self._ask("PATCH", f"dags/{dag_id}", json={"scheduling_state": state})

    def start(self, dag_id: str, run_id: str, conf: dict[str, Any], note: str) -> None:
        body = {"dag_run_id": run_id, "logical_date": None, "conf": conf, "note": note or None}
        self._ask("POST", f"dags/{dag_id}/dagRuns", json=body)

    def mark_run(self, dag_id: str, run_id: str, state: str, note: str) -> None:
        """Airflow has no button to stop a run: people mark it as failed, which ends it."""
        body = {"state": state, "note": note}
        self._ask("PATCH", f"dags/{dag_id}/dagRuns/{run_id}", json=body)

    def mark_task(self, dag_id: str, run_id: str, task_id: str, state: str, note: str) -> None:
        body = {"new_state": state, "note": note}
        self._ask("PATCH", f"dags/{dag_id}/dagRuns/{run_id}/taskInstances/{task_id}", json=body)

    def run_again(self, dag_id: str, run_id: str, tasks: list[str]) -> None:
        """Airflow calls it clearing: each task gets a new try and the old ones stay."""
        body = {
            "dag_run_id": run_id,
            "task_ids": tasks,
            "include_downstream": True,
            "only_failed": False,  # Airflow takes these two as true when they are left out
            "dry_run": False,
            "reset_dag_runs": True,
        }
        self._ask("POST", f"dags/{dag_id}/clearTaskInstances", json=body)

    # How ------------------------------------------------------------------------------

    def _pages(self, path: str, name: str, **params: Any) -> list[dict[str, Any]]:
        found: list[dict[str, Any]] = []
        while True:
            asked = {**params, "limit": PAGE, "offset": len(found)}
            page = self._ask("GET", path, params=asked)[name]
            found += page
            if len(page) < PAGE:
                return found

    def _ask(self, method: str, path: str, *, signed: bool = True, **content: Any) -> Any:
        try:
            answer = self._send(method, path, signed, **content)
            if answer.status_code == httpx.codes.UNAUTHORIZED and signed:
                self._token = None  # it lasts a day; ask for another one, once
                answer = self._send(method, path, signed, **content)
        except httpx.HTTPError as silence:
            raise AirflowDown(str(silence)) from silence
        if answer.status_code >= httpx.codes.INTERNAL_SERVER_ERROR:
            raise AirflowDown(f"Airflow answered {answer.status_code}")
        if answer.is_error:
            raise AirflowRefused(answer.status_code, _reason(answer))
        return answer.json() if answer.content else None

    def _send(self, method: str, path: str, signed: bool, **content: Any) -> httpx.Response:
        headers = {"Accept": "application/json"}
        if signed:
            headers["Authorization"] = f"Bearer {self._sign_in()}"
        return self.client.request(method, f"/api/v2/{path}", headers=headers, **content)

    def _sign_in(self) -> str:
        with self._lock:
            if self._token is None:
                who = {"username": self.user, "password": self.password}
                answer = self.client.post("/auth/token", json=who)
                if answer.is_error:
                    raise AirflowDown(f"Airflow refused to sign Nexus in ({answer.status_code})")
                self._token = answer.json()["access_token"]
            return self._token


def _reason(answer: httpx.Response) -> str:
    try:
        detail = answer.json().get("detail")
    except (ValueError, AttributeError):
        detail = None
    return detail if isinstance(detail, str) else f"Airflow answered {answer.status_code}"
