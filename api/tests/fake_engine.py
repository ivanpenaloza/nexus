"""An engine in memory, and an Airflow in memory for its adapter. Time only passes with ``step``.

``outcomes`` says how blocks end: plan id -> block -> state. Without it, blocks succeed.
"""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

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
)

Outcomes = dict[str, dict[str, str]]


class Story:
    """What happens in an engine, the same for both: pipelines, runs, and tries that end."""

    def __init__(self, outcomes: Outcomes | None = None) -> None:
        self.outcomes = outcomes or {}
        self.now = datetime.now(UTC)
        self.plans: dict[str, Plan] = {}
        self.wanted: dict[str, str] = {}
        self.runs: dict[tuple[str, str], dict[str, Any]] = {}

    def tick(self) -> datetime:
        """One second more, and never behind the real clock: Nexus asks only for what is new."""
        self.now = max(self.now + timedelta(seconds=1), datetime.now(UTC))
        return self.now

    def add_run(self, plan_id: str, run_id: str, *, scheduled: datetime | None = None) -> None:
        plan = self.plans[plan_id]
        run = {"state": "queued", "scheduled": scheduled, "asked": self.tick()}
        run |= {"start": None, "end": None, "changed": self.now}
        blank = {"attempt": 0, "state": "waiting", "start": None, "end": None, "retry": None}
        run["tasks"] = {block.id: dict(blank) for block in plan.blocks}
        run["old"] = {block.id: [] for block in plan.blocks}
        self.runs[plan_id, run_id] = run

    def step(self) -> None:
        """One block more in every run that is going."""
        for (plan_id, _), run in self.runs.items():
            if run["state"] == "queued":
                run["state"], run["start"] = "running", self.tick()
            if run["state"] == "running":
                self._one_block(self.plans[plan_id], run)
                run["changed"] = self.tick()

    def _one_block(self, plan: Plan, run: dict[str, Any]) -> None:
        tasks = run["tasks"]
        before = {b.id: [x for x, y in plan.order if y == b.id] for b in plan.blocks}
        for block in plan.blocks:
            task = tasks[block.id]
            if task["state"] != "waiting":
                continue
            states = [tasks[x]["state"] for x in before[block.id]]
            if any(state in ("failed", "not_run") for state in states):
                task |= {"state": "not_run", "start": self.tick(), "end": self.now}
            elif all(state in ("succeeded", "skipped") for state in states):
                task["attempt"] = max(task["attempt"], 1)
                task["start"] = self.tick()
                end = self.outcomes.get(plan.id, {}).get(block.id, "succeeded")
                task |= {"state": end, "end": self.tick()}
                if end == "retrying":  # this try failed, and the next one already has its number
                    run["old"][block.id].append({**task, "state": "failed"})
                    task |= {"attempt": task["attempt"] + 1, "start": None, "end": None}
                    task["retry"] = self.now + timedelta(minutes=5)
                break
        if all(t["state"] not in ("waiting", "retrying", "running") for t in tasks.values()):
            failed = any(t["state"] in ("failed", "not_run") for t in tasks.values())
            run["state"], run["end"] = "failed" if failed else "succeeded", self.tick()

    def end_run(self, key: tuple[str, str], state: str) -> None:
        run = self.runs[key]
        for task in run["tasks"].values():
            if task["state"] == "running":
                task |= {"state": "failed", "end": self.tick()}
            elif task["state"] in ("waiting", "queued", "retrying"):
                task |= {"state": "skipped", "start": self.tick(), "end": self.now, "retry": None}
        run |= {"state": state, "end": self.tick(), "changed": self.now}

    def clear(self, key: tuple[str, str], blocks: list[str]) -> None:
        run = self.runs[key]
        for name in blocks:
            task = run["tasks"][name]
            if task["attempt"]:
                run["old"][name].append(dict(task))
            run["tasks"][name] = {
                "attempt": task["attempt"] + 1,
                "state": "waiting",
                "start": None,
                "end": None,
                "retry": None,
            }
        run |= {"state": "queued", "end": None, "changed": self.tick()}

    def mark(self, key: tuple[str, str], block: str, state: str) -> None:
        run = self.runs[key]
        run["tasks"][block]["state"] = state
        waits = [t for t in run["tasks"].values() if t["state"] == "not_run"]
        for task in waits:
            task |= {"state": "waiting", "start": None, "end": None, "attempt": task["attempt"] + 1}
        if waits:
            run |= {"state": "queued", "end": None}
        run["changed"] = self.tick()


class FakeEngine:
    """The port, without any engine behind it."""

    name, screen = "Test engine", None

    def __init__(self, outcomes: Outcomes | None = None) -> None:
        self.story = Story(outcomes)
        self.is_down = False
        self.loses_answers = False
        self.refuses = False
        self.reads = True  # whether it reads what is published
        self.problem: str | None = None

    def _ask(self) -> None:
        if self.is_down:
            raise EngineDown("nobody answers")

    def _run(self, pipeline: str, run: str) -> dict[str, Any]:
        self._ask()
        if (pipeline, run) not in self.story.runs:
            raise NotThere(run)
        return self.story.runs[pipeline, run]

    def health(self) -> Health:
        self._ask()
        well = Part(True, datetime.now(UTC))
        return Health("1.0", 3, 0, {"scheduler": well, "reader": well})

    def published(self) -> list[Published]:
        self._ask()
        if not self.reads:
            return []
        return [
            Published(name, self.story.wanted[name], self.story.now, self.problem)
            for name in self.story.plans
        ]

    def runs(self, since: datetime | None) -> list[EngineRun]:
        self._ask()
        return [
            self.run(*key)
            for key, run in self.story.runs.items()
            if since is None or run["changed"] >= since
        ]

    def run(self, pipeline: str, run: str) -> EngineRun:
        told = self._run(pipeline, run)
        return EngineRun(
            pipeline,
            run,
            told["state"],
            told["scheduled"] is not None,
            told["scheduled"] or told["asked"],
            told["start"],
            told["end"],
        )

    def blocks(self, pipeline: str, run: str) -> list[BlockTry]:
        return [_try(name, t) for name, t in self._run(pipeline, run)["tasks"].items()]

    def tries(self, pipeline: str, run: str, block: str) -> list[BlockTry]:
        told = self._run(pipeline, run)
        return [_try(block, t) for t in (*told["old"][block], told["tasks"][block])]

    def log(self, pipeline: str, run: str, block: str, attempt: int) -> list[EngineLine]:
        self._run(pipeline, run)
        return [EngineLine(self.story.now, "INFO", "The process started")]

    def files(self, plan: Plan) -> dict[str, str]:
        return {f"{plan.id}.txt": plan.title}

    def publish(self, plans) -> None:
        wanted = {plan.id: plan for plan in plans}
        self.story.plans = {**wanted, **{k: v for k, v in self.story.plans.items() if k in wanted}}
        self.story.wanted = {k: self.story.wanted.get(k, "on") for k in wanted}

    def set_wanted(self, pipeline: str, wanted: str) -> None:
        self._ask()
        if pipeline not in self.story.plans:
            raise NotThere(pipeline)
        going = any(
            k[0] == pipeline and r["state"] in ("queued", "running")
            for k, r in self.story.runs.items()
        )
        self.story.wanted[pipeline] = "paused" if wanted == "pausing" and not going else wanted

    def start(self, pipeline: str, request: RunRequest) -> None:
        self._ask()
        if pipeline not in self.story.plans or not self.reads:
            raise NotThere(pipeline)
        if (pipeline, request.id) in self.story.runs:
            raise AlreadyThere(request.id)
        if self.refuses:
            raise EngineRefused("not like this")
        self.story.add_run(pipeline, request.id)
        self.story.runs[pipeline, request.id]["request"] = request
        if self.loses_answers:
            raise EngineDown("the answer was lost")

    def stop(self, pipeline: str, run: str, note: str) -> None:
        self._run(pipeline, run)
        self.story.end_run((pipeline, run), "failed")

    def run_again(self, pipeline: str, run: str, blocks: list[str]) -> None:
        self._run(pipeline, run)
        self.story.clear((pipeline, run), blocks)

    def mark_run(self, pipeline: str, run: str, state: str, note: str) -> None:
        self._run(pipeline, run)
        self.story.end_run((pipeline, run), state)

    def mark_block(self, pipeline: str, run: str, block: str, state: str, note: str) -> None:
        self._run(pipeline, run)
        self.story.mark((pipeline, run), block, state)


def _try(name: str, told: dict[str, Any]) -> BlockTry:
    ran = told["state"] not in ("skipped", "not_run")
    return BlockTry(
        name,
        told["attempt"],
        told["state"],
        told["start"] if ran else None,
        told["end"] if ran else None,
        told["retry"] if told["state"] == "retrying" else None,
    )


STATES = {"succeeded": "success", "waiting": None, "retrying": "up_for_retry"}
STATES |= {"not_run": "upstream_failed"}


class FakeAirflow:
    """Answers as Airflow 3.4.1 did when it was measured, in its own words and addresses."""

    PASSWORD = "secret-of-airflow"

    def __init__(self, outcomes: Outcomes | None = None) -> None:
        self.story = Story(outcomes)
        self.is_down = False
        self.token = "first"
        self.errors: list[dict[str, str]] = []
        self.asked: list[tuple[str, str]] = []

    def read(self, plans) -> None:
        """What its file reader does some seconds after Nexus publishes."""
        self.story.plans = {plan.id: plan for plan in plans}
        self.story.wanted = {k: self.story.wanted.get(k, "active") for k in self.story.plans}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.asked.append((request.method, request.url.path))
        if self.is_down:
            raise httpx.ConnectError("refused")
        body = json.loads(request.content) if request.content else {}
        path = request.url.path
        if path == "/auth/token":
            good = body == {"username": "nexus", "password": self.PASSWORD}
            answer = {"access_token": self.token} if good else {"detail": "no"}
            return httpx.Response(201 if good else 401, json=answer)
        path = path.removeprefix("/api/v2/")
        if path == "monitor/health":
            return httpx.Response(200, json=self._health())
        if path == "version":
            return httpx.Response(200, json={"version": "3.4.1"})
        if request.headers.get("Authorization") != f"Bearer {self.token}":
            return httpx.Response(401, json={"detail": "Invalid JWT token"})
        for method, pattern, do in (
            ("GET", r"pools/blocks", self._pool),
            ("GET", r"dags", self._dags),
            ("GET", r"importErrors", self._errors),
            ("PATCH", r"dags/([^/]+)", self._pause),
            ("GET", r"dags/~/dagRuns", self._runs),
            ("POST", r"dags/([^/]+)/dagRuns", self._start),
            ("POST", r"dags/([^/]+)/clearTaskInstances", self._clear),
            ("GET", r"dags/([^/]+)/dagRuns/([^/]+)", self._run),
            ("PATCH", r"dags/([^/]+)/dagRuns/([^/]+)", self._mark_run),
            ("GET", r"dags/([^/]+)/dagRuns/([^/]+)/taskInstances", self._tasks),
            ("GET", r"dags/([^/]+)/dagRuns/([^/]+)/taskInstances/([^/]+)/tries", self._tries),
            ("GET", r"dags/([^/]+)/dagRuns/([^/]+)/taskInstances/([^/]+)/logs/(\d+)", self._log),
            ("PATCH", r"dags/([^/]+)/dagRuns/([^/]+)/taskInstances/([^/]+)", self._mark_task),
        ):
            found = re.fullmatch(pattern, path)
            if found and request.method == method:
                status, answer = do(request.url.params, body, *found.groups())
                return httpx.Response(status, json=answer)
        raise AssertionError(f"Airflow has no {request.method} {path}")

    def _health(self):
        beat = datetime.now(UTC).isoformat()
        return {
            "scheduler": {"status": "healthy", "latest_scheduler_heartbeat": beat},
            "dag_processor": {"status": "healthy", "latest_dag_processor_heartbeat": beat},
            "triggerer": {"status": "unhealthy", "latest_triggerer_heartbeat": None},
        }

    def _pool(self, _params, _body):
        return 200, {"name": "blocks", "slots": 3, "occupied_slots": 1}

    def _dags(self, params, _body):
        assert params["dag_id_prefix_pattern"] == "nexus-d"
        found = [
            {
                "dag_id": name,
                "scheduling_state": self.story.wanted[name],
                "last_parsed_time": self.story.now.isoformat(),
                "is_stale": False,
            }
            for name in self.story.plans
        ]
        return 200, {"dags": _page(found, params)}

    def _errors(self, params, _body):
        return 200, {"import_errors": _page(self.errors, params)}

    def _pause(self, _params, body, dag):
        if dag not in self.story.plans:
            return 404, {"detail": "no such Dag"}
        self.story.wanted[dag] = body["scheduling_state"]
        return 200, {}

    def _start(self, _params, body, dag):
        assert "logical_date" in body  # Airflow 3 refuses the request without it
        if dag not in self.story.plans:
            return 404, {"detail": f"Dag with dag_id: '{dag}' not found"}
        if (dag, body["dag_run_id"]) in self.story.runs:
            return 409, {"detail": {"reason": "Unique constraint violation"}}
        self.story.add_run(dag, body["dag_run_id"])
        self.story.runs[dag, body["dag_run_id"]]["conf"] = body["conf"]
        return 200, {}

    def _told(self, dag, run_id):
        run = self.story.runs[dag, run_id]
        return {
            "dag_id": dag,
            "dag_run_id": run_id,
            "state": STATES.get(run["state"], run["state"]),
            "run_type": "scheduled" if run["scheduled"] else "manual",
            "logical_date": _iso(run["scheduled"]),
            "run_after": _iso(run["scheduled"] or run["asked"]),
            "start_date": _iso(run["start"]),
            "end_date": _iso(run["end"]),
        }

    def _runs(self, params, _body):
        since = params.get("updated_at_gte")
        found = [
            self._told(*key)
            for key, run in self.story.runs.items()
            if since is None or run["changed"] >= datetime.fromisoformat(since)
        ]
        return 200, {"dag_runs": _page(found, params)}

    def _run(self, _params, _body, dag, run):
        if (dag, run) not in self.story.runs:
            return 404, {"detail": "no such run"}
        return 200, self._told(dag, run)

    def _task(self, name, task):
        state = task["state"]
        return {
            "task_id": name,
            "try_number": task["attempt"],
            "state": STATES.get(state, state),
            "start_date": _iso(task["start"]),
            "end_date": _iso(task["end"]),
            "retry_at": _iso(task["retry"]),
            "state_reason": None,
        }

    def _tasks(self, params, _body, dag, run):
        if (dag, run) not in self.story.runs:
            return 404, {"detail": "no such run"}
        tasks = self.story.runs[dag, run]["tasks"].items()
        return 200, {"task_instances": _page([self._task(*task) for task in tasks], params)}

    def _tries(self, _params, _body, dag, run, block):
        told = self.story.runs[dag, run]
        tries = [*told["old"][block], told["tasks"][block]]
        return 200, {"task_instances": [self._task(block, t) for t in reversed(tries)]}

    def _log(self, _params, _body, dag, run, block, attempt):
        at = self.story.now.isoformat()
        return 200, {
            "content": [
                {"event": "::group::Log message source details"},
                {"timestamp": at, "event": "INFO Started Extract, try 1.", "level": "info"},
                {"timestamp": at, "event": "At most 106 MB of memory were used", "level": "info"},
            ]
        }

    def _clear(self, _params, body, dag):
        # Left out, these two are true in Airflow, and nothing or too little would run again.
        assert body["dry_run"] is False and body["only_failed"] is False
        self.story.clear((dag, body["dag_run_id"]), body["task_ids"])
        return 200, {}

    def _mark_run(self, _params, body, dag, run):
        if (dag, run) not in self.story.runs:
            return 404, {"detail": "no such run"}
        self.story.end_run((dag, run), {"success": "succeeded", "failed": "failed"}[body["state"]])
        return 200, {}

    def _mark_task(self, _params, body, dag, run, block):
        words = {"success": "succeeded"}
        self.story.mark((dag, run), block, words.get(body["new_state"], body["new_state"]))
        return 200, {}


def _iso(moment: datetime | None) -> str | None:
    return moment.isoformat() if moment else None


def _page(found: list, params) -> list:
    start = int(params.get("offset", 0))
    return found[start : start + int(params["limit"])]
