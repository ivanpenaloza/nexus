"""Translates: a pipeline is a Dag in Airflow, a block is a task and a place is a pool slot."""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx

from nexus_api.config import Settings
from nexus_api.pipelines.airflow import dags
from nexus_api.pipelines.airflow.client import AirflowClient, AirflowDown, AirflowRefused
from nexus_api.pipelines.engine import (
    AlreadyThere,
    BlockTry,
    EngineDown,
    EngineLine,
    EngineRefused,
    EngineRun,
    Health,
    NotThere,
    Part,
    Plan,
    Published,
    RunRequest,
    Wanted,
)

WANTED: dict[str, Wanted] = {"active": "on", "draining": "pausing", "paused": "paused"}
SCHEDULING = {wanted: state for state, wanted in WANTED.items()}
RUN = {"queued": "queued", "running": "running", "success": "succeeded", "failed": "failed"}
TASK = {
    None: "waiting",
    "scheduled": "queued",  # it can start, and waits for a free place in the pool
    "queued": "queued",
    "running": "running",
    "restarting": "running",
    "deferred": "running",
    "up_for_retry": "retrying",
    "up_for_reschedule": "retrying",
    "success": "succeeded",
    "failed": "failed",
    "upstream_failed": "not_run",
    "skipped": "skipped",
    "removed": "not_run",
}
MARK = {"succeeded": "success", "failed": "failed", "skipped": "skipped"}
LEVEL = {"w": "WARN", "e": "ERROR", "c": "ERROR"}
# Lines that only group others, and what the block printed: Nexus has that from its own log.
NOT_ITS_OWN = re.compile(r"::(end)?group::|(INFO|WARN|ERROR) ")


@contextmanager
def in_our_words():
    try:
        yield
    except AirflowDown as silence:
        raise EngineDown(str(silence)) from silence
    except AirflowRefused as no:
        kind: Callable = {404: NotThere, 409: AlreadyThere}.get(no.status, EngineRefused)
        raise kind(str(no)) from no


class AirflowEngine:
    name = "Airflow"

    def __init__(self, client: AirflowClient, folder: Path, screen: str | None = None) -> None:
        self.client, self.folder, self.screen = client, folder, screen

    @classmethod
    def connect(cls, settings: Settings) -> AirflowEngine:
        web = httpx.Client(base_url=settings.airflow_url, timeout=10)
        password = settings.airflow_password.get_secret_value()
        client = AirflowClient(web, settings.airflow_user, password)
        return cls(client, Path(settings.dags_folder), settings.airflow_screen or None)

    # What there is ------------------------------------------------------------------------

    @in_our_words()
    def health(self) -> Health:
        said, pool = self.client.health(), self.client.pool()
        return Health(
            version=self.client.version(),
            places_total=pool["slots"],
            places_used=pool["occupied_slots"],
            parts={
                "scheduler": _part(said, "scheduler", "latest_scheduler_heartbeat"),
                "reader": _part(said, "dag_processor", "latest_dag_processor_heartbeat"),
            },
        )

    @in_our_words()
    def published(self) -> list[Published]:
        problems = {
            error["filename"].rsplit("/", 1)[-1].removesuffix(".py"): _last_line(error)
            for error in self.client.import_errors()
        }
        found = {
            dag["dag_id"]: Published(
                id=dag["dag_id"],
                wanted=WANTED[dag["scheduling_state"]],
                read_at=_moment(dag["last_parsed_time"]),
                problem=problems.get(dag["dag_id"]),
            )
            for dag in self.client.dags()
            if not dag["is_stale"]
        }
        never_read = {
            name: Published(name, None, None, problem)
            for name, problem in problems.items()
            if name not in found and dags.OURS.match(f"{name}.py")
        }
        return list((found | never_read).values())

    @in_our_words()
    def runs(self, since: datetime | None) -> list[EngineRun]:
        return [_run(told) for told in self.client.runs(since)]

    @in_our_words()
    def run(self, pipeline: str, run: str) -> EngineRun:
        return _run(self.client.run(pipeline, run))

    @in_our_words()
    def blocks(self, pipeline: str, run: str) -> list[BlockTry]:
        return [_try(task) for task in self.client.tasks(pipeline, run)]

    @in_our_words()
    def tries(self, pipeline: str, run: str, block: str) -> list[BlockTry]:
        found = [_try(task) for task in self.client.tries(pipeline, run, block)]
        return sorted(found, key=lambda one: one.attempt)

    @in_our_words()
    def log(self, pipeline: str, run: str, block: str, attempt: int) -> list[EngineLine]:
        return [
            EngineLine(
                at=_moment(line.get("timestamp")),
                level=LEVEL.get(str(line.get("level", ""))[:1].lower(), "INFO"),
                text=line["event"],
            )
            for line in self.client.log(pipeline, run, block, attempt)
            if not NOT_ITS_OWN.match(line["event"])
        ]

    def files(self, plan: Plan) -> dict[str, str]:
        return dags.files_of(plan)

    # What it is told ------------------------------------------------------------------------

    def publish(self, plans: Iterable[Plan]) -> None:
        wanted: dict[str, str] = {}
        for plan in plans:
            wanted |= dags.files_of(plan)
        dags.keep(self.folder, wanted)

    @in_our_words()
    def set_wanted(self, pipeline: str, wanted: Wanted) -> None:
        self.client.set_state(pipeline, SCHEDULING[wanted])

    @in_our_words()
    def start(self, pipeline: str, request: RunRequest) -> None:
        conf = {
            "as_of": request.as_of.isoformat(),
            "settings": request.settings,
            "requested_by": request.requested_by,
        }
        self.client.start(pipeline, request.id, conf, request.note)

    @in_our_words()
    def stop(self, pipeline: str, run: str, note: str) -> None:
        # Airflow has no button for it: a run marked as failed ends, and its process with it.
        self.client.mark_run(pipeline, run, "failed", note)

    @in_our_words()
    def run_again(self, pipeline: str, run: str, blocks: list[str]) -> None:
        self.client.run_again(pipeline, run, blocks)

    @in_our_words()
    def mark_run(self, pipeline: str, run: str, state: str, note: str) -> None:
        self.client.mark_run(pipeline, run, MARK[state], note)

    @in_our_words()
    def mark_block(self, pipeline: str, run: str, block: str, state: str, note: str) -> None:
        self.client.mark_task(pipeline, run, block, MARK[state], note)


def _moment(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value).astimezone(UTC) if value else None


def _part(said: dict[str, Any], name: str, beat: str) -> Part:
    part = said.get(name) or {}
    return Part(part.get("status") == "healthy", _moment(part.get(beat)))


def _last_line(error: dict[str, Any]) -> str:
    return (error["stack_trace"].strip().splitlines() or ["The file has an error."])[-1][:500]


def _run(told: dict[str, Any]) -> EngineRun:
    return EngineRun(
        pipeline=told["dag_id"],
        id=told["dag_run_id"],
        state=RUN[told["state"]],
        is_scheduled=told["run_type"] == "scheduled",
        expected_at=_moment(told["logical_date"] or told["run_after"]),
        started_at=_moment(told["start_date"]),
        finished_at=_moment(told["end_date"]),
    )


def _try(task: dict[str, Any]) -> BlockTry:
    state = TASK.get(task["state"], "waiting")
    ran = state not in ("not_run", "skipped")  # Airflow gives these the time they were given up
    return BlockTry(
        block=task["task_id"],
        attempt=task["try_number"],
        state=state,
        started_at=_moment(task["start_date"]) if ran else None,
        finished_at=_moment(task["end_date"]) if ran else None,
        retry_at=_moment(task.get("retry_at")) if state == "retrying" else None,
        reason=task.get("state_reason"),
    )
