"""Pipelines, their runs, the calendar, the engine and what people did."""

from __future__ import annotations

from datetime import date
from typing import Any

from pydantic import Field

from nexus_api.assistant import ownership
from nexus_api.assistant.privacy import clean, clean_problem, people
from nexus_api.assistant.tools import Asked, InProject, Work, tool
from nexus_api.assistant.tools.measures import Nothing
from nexus_api.models import PipelineRun
from nexus_api.pipelines import show
from nexus_api.pipelines.engine import get_engine
from nexus_api.routers import pipelines as routes
from nexus_api.routers.projects import activity as list_activity

RUN = ("number", "state", "trigger", "as_of", "started_at", "finished_at", "seconds", "is_late")
RUN += ("blocks_done", "blocks_total", "current_block", "failed_block", "requested_by")
PIPELINE = ("project", "project_name", "name", "model", "model_version", "mode", "schedule")
PIPELINE += ("schedule_text", "timezone", "finish_by", "wanted", "paused_by", "next_runs")
PIPELINE += ("usual_seconds", "runs_total", "needs_person")


def run_out(brief: dict[str, Any]) -> dict[str, Any]:
    return {k: brief[k] for k in RUN} | {"problem": clean_problem(brief["problem"])}


@tool(
    "pipelines",
    """Every pipeline of the person's projects: when it runs, its last run, and whether it needs
    someone. Also whether the engine is working.""",
    "Reading your pipelines",
)
def pipelines(work: Work, asked: Nothing) -> Any:
    found = routes.list_pipelines(work.db, work.caller)
    return {
        "now": found["now"],
        "engine": found["engine"],
        "pipelines": [
            {"pipeline": p["key"], **{k: p[k] for k in PIPELINE}}
            | {"last_run": run_out(p["last_run"]) if p["last_run"] else None}
            for p in found["pipelines"]
        ],
    }


class OnePipeline(InProject):
    pipeline: str


class PipelineRuns(OnePipeline):
    runs: int = Field(10, ge=1, le=40, description="How many of its last runs")


@tool(
    "pipelines",
    "One pipeline: its blocks in order with their settings, its versions and its last runs.",
    "Reading the pipeline {pipeline}",
)
def read_pipeline(work: Work, asked: PipelineRuns) -> Any:
    project = work.project(asked.project)
    pipeline = routes.find_pipeline(work.db, project, asked.pipeline)
    role = routes._role(work.db, project, work.caller)
    found = show.pipeline_detail(work.db, pipeline, role, None)
    runs = show.newest_runs(work.db, pipeline.id, asked.runs)
    return {k: found[k] for k in PIPELINE} | {
        "about": clean(found["description"]),
        "created_by": pipeline.created_by,
        "created_by_this_person": ownership.is_theirs(pipeline.created_by, work.caller),
        "blocks": [
            {
                "block": b["id"],
                "title": b["title"],
                "about": b["about"],
                "usual_seconds": b["usual_seconds"],
                "settings": {f["label"]: f["value"] for f in b["fields"]},
            }
            for b in found["blocks"]
        ],
        "versions": [
            {k: v[k] for k in ("number", "schedule_text", "created_by", "created_at", "changes")}
            for v in found["versions"][-10:]
        ],
        "last_runs": [run_out(show.run_brief(run)) for run in runs],
    }


class OneRun(OnePipeline):
    run: int = Field(description="Number of the run")


@tool(
    "pipelines",
    """One run: the state of each block, what it measured, why it failed and what people did to
    it. Use it to explain a failure.""",
    "Reading run {run} of {pipeline}",
)
def read_run(work: Work, asked: OneRun) -> Any:
    project = work.project(asked.project)
    pipeline = routes.find_pipeline(work.db, project, asked.pipeline)
    run: PipelineRun = routes._find_run(work.db, pipeline, asked.run)
    found = show.run_detail(work.db, run)
    return run_out(found) | {
        "note": clean(found["note"]),
        "evaluation": found["evaluation"],
        "blocks": [
            {
                "block": b["id"],
                "title": b["title"],
                "state": b["state"],
                "tries": len(b["attempts"]),
                "seconds": b["seconds"],
                "usual_seconds": b["usual_seconds"],
                "why_it_stopped": clean_problem(b["message"]) if b["state"] == "failed" else None,
                "measured": [{k: m[k] for k in show.METRIC} for m in b["metrics"]],
            }
            for b in found["blocks"]
        ],
        "what_people_did": [
            {"at": a["at"], "user": a["user"], "text": clean(a["text"])} for a in found["actions"]
        ],
    }


class Days(Asked):
    first: date
    last: date = Field(description="At most 62 days after the first")
    pipeline: str | None = Field(None, description="Key of a pipeline; empty for all")


@tool(
    "pipelines",
    "What ran, was missed or will run between two days, in every pipeline of the person.",
    "Reading the calendar from {first} to {last}",
)
def calendar(work: Work, asked: Days) -> Any:
    found = routes.schedule(asked.first, asked.last, work.db, work.caller)
    names = ("at", "project", "pipeline", "state", "number", "as_of", "is_late", "finish_by_at")
    items = [i for i in found["items"] if asked.pipeline in (None, i["pipeline"])]
    return {
        "now": found["now"],
        "total": len(items),
        "items": [
            {k: i[k] for k in names} | {"problem": clean_problem(i["problem"])} for i in items[:120]
        ],
    }


@tool(
    "pipelines",
    """What the engine is doing now: its parts, its places, and the blocks that run or wait.
    Blocks of projects the person is not in have no name.""",
    "Reading the engine",
)
def engine(work: Work, asked: Nothing) -> Any:
    found = routes.engine_state(work.db, work.caller, get_engine())
    block = ("project", "pipeline", "run", "title", "state", "started_at", "usual_seconds")
    return {k: found[k] for k in ("now", "state", "message", "version", "places")} | {
        "parts": [{k: p[k] for k in ("name", "state", "last_at")} for p in found["parts"]],
        "running": [{k: b[k] for k in block} for b in found["running"]],
        "waiting": [{k: b[k] for k in block} for b in found["waiting"][:40]],
        "changes": found["changes"],
    }


class Activity(InProject):
    count: int = Field(30, ge=1, le=100)


@tool(
    "pipelines",
    "Who changed what in a project, newest first.",
    "Reading the activity of {project}",
)
def activity(work: Work, asked: Activity) -> Any:
    return [
        {
            "at": show.when(line.at),
            "user": line.user_name,
            "action": line.action,
            "about": clean(people(line.target)),
        }
        for line in list_activity(work.project(asked.project), work.db, asked.count)
    ]
