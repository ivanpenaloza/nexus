"""Pipelines, their runs, the calendar and the engine. Shapes: portal/src/pipelines/types.ts."""

from __future__ import annotations

import json
import re
from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from nexus_blocks import catalogue, files, templates
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from nexus_api import audit
from nexus_api.clock import aware, now
from nexus_api.config import get_settings
from nexus_api.deps import Caller, Db, Editable, Viewable, fail
from nexus_api.models import (
    AuditRecord,
    BlockRun,
    EnginePart,
    Evaluation,
    Model,
    PastJob,
    Pipeline,
    PipelineRun,
    Project,
    ProjectMember,
    SeedProject,
)
from nexus_api.pipelines import actions, calendar, parts, publish, show, sync
from nexus_api.pipelines.engine import Engine, EngineDown, EngineLine, EngineRefused
from nexus_api.tracker import get_tracker

everywhere = APIRouter(tags=["pipelines"])
router = APIRouter(prefix="/projects/{project_key}", tags=["pipelines"])

MOST_DAYS = 62
PREVIEW_ROWS = 50
RECENT_HOURS = 6
PLACE_MB = 512
Values = dict[str, dict[str, Any]]


# Who sees what ---------------------------------------------------------------


def _mine(db: Session, caller) -> dict[int, tuple[Project, str]]:
    """The projects the person is in, with their role in each."""
    found = db.execute(
        select(Project, ProjectMember.role)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(ProjectMember.account_id == caller.id)
    )
    return {project.id: (project, role) for project, role in found}


def _pipelines(db: Session, projects) -> list[Pipeline]:
    return list(
        db.scalars(
            select(Pipeline)
            .where(Pipeline.project_id.in_(projects))
            .order_by(Pipeline.project_id, Pipeline.id)
            .options(selectinload(Pipeline.versions))
        )
    )


def _role(db: Session, project: Project, caller) -> str:
    return db.get(ProjectMember, (project.id, caller.id)).role


def find_pipeline(db: Session, project: Project, key: str) -> Pipeline:
    found = db.scalar(
        select(Pipeline).where(Pipeline.project_id == project.id, Pipeline.key == key)
    )
    if found is None:
        raise fail(404, "not-found", "This project has no such pipeline.")
    return found


def _viewed(project: Viewable, pipeline_key: str, db: Db) -> Pipeline:
    return find_pipeline(db, project, pipeline_key)


def _edited(project: Editable, pipeline_key: str, db: Db) -> Pipeline:
    return find_pipeline(db, project, pipeline_key)


Seen = Annotated[Pipeline, Depends(_viewed)]
Changed = Annotated[Pipeline, Depends(_edited)]


def _find_run(db: Session, pipeline: Pipeline, number: int) -> PipelineRun:
    run = db.scalar(
        select(PipelineRun).where(
            PipelineRun.pipeline_id == pipeline.id, PipelineRun.number == number
        )
    )
    if run is None:
        raise fail(404, "not-found", "This pipeline has no such run.")
    return run


# All projects together ---------------------------------------------------------------


@everywhere.get("/pipelines")
def list_pipelines(db: Db, caller: Caller):
    mine = _mine(db, caller)
    return {
        "now": show.when(now()),
        "engine": parts.brief(db),
        "pipelines": [
            show.pipeline_out(db, p, mine[p.project_id][1]) for p in _pipelines(db, mine)
        ],
    }


@everywhere.get("/schedule-check")
def schedule_check(schedule: str, caller: Caller):
    """The five fields in words, with the next times."""
    actions.check_schedule(schedule, None)
    zone = get_settings().timezone
    times = calendar.next_times(schedule, zone, now())
    return {"text": calendar.in_words(schedule), "next_runs": [show.when(t) for t in times]}


@everywhere.get("/schedule")
def schedule(first: date, last: date, db: Db, caller: Caller):
    """Everything that ran, was missed or will run between two days."""
    if not 0 <= (last - first).days < MOST_DAYS:
        raise fail(422, "bad-days", f"Ask for up to {MOST_DAYS} days, the first one first.")
    zone = ZoneInfo(get_settings().timezone)
    start, end = (
        datetime.combine(day, time(0), zone).astimezone(UTC)
        for day in (first, last + timedelta(days=1))
    )
    pipelines = {p.id: p for p in _pipelines(db, _mine(db, caller))}
    at = func.coalesce(PipelineRun.started_at, PipelineRun.expected_at)
    runs = db.scalars(
        select(PipelineRun)
        .where(PipelineRun.pipeline_id.in_(pipelines))
        .where(PipelineRun.expected_at.between(start, end) | at.between(start, end))
        .options(selectinload(PipelineRun.blocks), selectinload(PipelineRun.version))
    )
    items = []
    for run in runs:
        # A past day is drawn when it really ran, not on the day it is about.
        moment = aware(
            run.started_at or run.expected_at if run.trigger == "past" else run.expected_at
        )
        if not start <= moment < end or (run.trigger == "past" and run.started_at is None):
            continue
        brief = show.run_brief(run)
        limit = show.limit_of(run)
        items.append(
            _item(pipelines[run.pipeline_id], moment, limit)
            | {
                name: brief[name]
                for name in (
                    "state",
                    "number",
                    "trigger",
                    "as_of",
                    "started_at",
                    "finished_at",
                    "is_late",
                    "problem",
                )
            }
        )
    for pipeline in pipelines.values():
        version = pipeline.current
        if pipeline.wanted != "on" or not version.schedule or end <= now():
            continue
        for moment in calendar.between(version.schedule, version.timezone, max(start, now()), end):
            limit = calendar.limit(moment, version.finish_by, version.timezone)
            if moment < end:
                items.append(_item(pipeline, moment, limit))
    items.sort(key=lambda item: item["at"])
    return {"now": show.when(now()), "items": items}


def _item(pipeline: Pipeline, at: datetime, limit: datetime | None) -> dict[str, Any]:
    return {
        "project": pipeline.project.key,
        "pipeline": pipeline.key,
        "at": show.when(at),
        "state": "planned",
        "number": None,
        "trigger": "schedule",
        "as_of": calendar.day_of(at, pipeline.current.timezone).isoformat(),
        "started_at": None,
        "finished_at": None,
        "is_late": False,
        "finish_by_at": show.when(limit),
        "problem": None,
    }


@everywhere.get("/past-jobs")
def past_jobs(db: Db, caller: Caller):
    """The past days asked for in the last week, newest first."""
    found = db.scalars(
        select(PastJob)
        .join(Pipeline)
        .where(Pipeline.project_id.in_(_mine(db, caller)))
        .where(
            PastJob.state.in_(("running", "paused"))
            | (PastJob.created_at > now() - timedelta(days=7))
        )
        .order_by(PastJob.id.desc())
    )
    return [_job(db, job) for job in found]


def _job(db: Session, job: PastJob) -> dict[str, Any]:
    counts = dict(
        db.execute(
            select(PipelineRun.state, func.count())
            .where(PipelineRun.past_job_id == job.id)
            .group_by(PipelineRun.state)
        ).all()
    )
    return {
        "id": job.id,
        "project": job.pipeline.project.key,
        "pipeline": job.pipeline.key,
        "pipeline_name": job.pipeline.name,
        "first": job.first,
        "last": job.last,
        "which": job.which,
        "state": job.state,
        "total": job.days,
        "done": counts.get("succeeded", 0),
        "failed": counts.get("failed", 0) + counts.get("stopped", 0),
        "created_by": job.created_by,
        "created_at": show.when(job.created_at),
    }


class PastJobIn(BaseModel):
    state: Literal["running", "paused", "stopped"]


@everywhere.put("/past-jobs/{job_id}")
def set_past_job(job_id: int, body: PastJobIn, db: Db, caller: Caller):
    job = db.get(PastJob, job_id)
    role = _mine(db, caller).get(job.pipeline.project_id, (None, None))[1] if job else None
    if role is None:
        raise fail(404, "not-found", "There are no such past days.")
    if role == "viewer":
        raise fail(403, "not-allowed", "Your role in this project is viewer; this needs editor.")
    actions.set_past_job(db, job, body.state, caller.user_name)
    return _job(db, job)


# The engine ---------------------------------------------------------------

SAID = {
    "pipeline.published": "Published",
    "pipeline.paused": "Paused",
    "pipeline.turned-on": "Turned on",
    "pipeline.schedule-changed": "Changed the time of",
    "run.started": "Started",
    "run.stopped-by-hand": "Stopped",
    "run.again": "Ran again",
    "run.marked": "Marked",
    "past-days.started": "Asked for",
    "past-days.paused": "Paused the past days of",
    "past-days.resumed": "Went on with the past days of",
    "past-days.stopped": "Stopped the past days of",
}


@everywhere.get("/engine")
def engine_state(db: Db, caller: Caller, engine: Engine):
    """What the engine is doing. Blocks of projects the person is not in have no names."""
    mine = _mine(db, caller)
    known = {part.name: part for part in db.scalars(select(EnginePart))}
    api = known["api"].detail if "api" in known else {}
    blocks = _engine_blocks(db, mine)
    changes = db.scalars(
        select(AuditRecord)
        .where(AuditRecord.project_id.in_(mine), AuditRecord.action.in_(SAID))
        .order_by(AuditRecord.id.desc())
        .limit(20)
    )
    return parts.brief(db) | {
        "now": show.when(now()),
        "version": api.get("version"),
        "checked_at": api.get("checked_at"),
        "screen": engine.screen if engine else None,
        "places": {"used": 0, "total": 3} | api.get("places", {}) | {"mb": PLACE_MB},
        "parts": [
            *(_part(name, known.get(name), engine) for name in ("scheduler", "reader", "api")),
            _part("mlflow", known.get("mlflow"), get_tracker()),
        ],
        "running": [b for b in blocks if b["state"] == "running"],
        "waiting": [b for b in blocks if b["state"] in ("waiting", "queued", "retrying")],
        "recent": _recent_blocks(db, mine),
        "pipelines": [_published(pipeline) for pipeline in _pipelines(db, mine)],
        "changes": [
            {"at": show.when(r.at), "user": r.user_name, "text": f"{SAID[r.action]} {r.target}"}
            for r in changes
        ],
    }


def _part(name: str, part: EnginePart | None, tool: Any) -> dict[str, Any]:
    return {
        "name": name,
        "state": "off" if tool is None else part.state if part else "down",
        "last_at": show.when(part.last_at) if part else None,
        "history": part.history if part else [],
    }


def _published(pipeline: Pipeline) -> dict[str, Any]:
    version = pipeline.current
    return {
        "project": pipeline.project.key,
        "project_name": pipeline.project.name,
        "key": pipeline.key,
        "name": pipeline.name,
        "version": version.number,
        "engine_id": version.engine_id,
        "wanted": pipeline.wanted,
        "in_engine": version.in_engine or "missing",
        "read_at": show.when(version.read_at),
        "problem": version.ready_problem,
    }


def _engine_blocks(db: Session, mine) -> list[dict[str, Any]]:
    """The blocks that run now, and those that wait for a place, a time or another block."""
    runs = db.scalars(
        select(PipelineRun)
        .where(PipelineRun.state.in_(sync.MOVING))
        .order_by(PipelineRun.id)
        .options(selectinload(PipelineRun.blocks))
    ).all()
    found = []
    for run in runs:
        last, usual = show.newest(run), show.usual_blocks(db, run.pipeline_id)
        for step in run.version.definition["steps"]:
            block = last.get(step["id"])
            state = show.state_of(run, block)
            if state in ("running", "waiting", "queued", "retrying"):
                found.append(_engine_block(run, step, state, block, usual, mine))
    return found


def _recent_blocks(db: Session, mine) -> list[dict[str, Any]]:
    found = db.scalars(
        select(BlockRun)
        .where(BlockRun.finished_at > now() - timedelta(hours=RECENT_HOURS))
        .order_by(BlockRun.started_at.desc())
        .limit(300)
        .options(selectinload(BlockRun.run))
    ).all()
    blocks = []
    for block in reversed(found):
        step = show.step_of(block.run, block.block)
        if step and block.started_at and block.run.trigger != "sample":
            blocks.append(_engine_block(block.run, step, block.state, block, {}, mine))
    return blocks


def _engine_block(
    run: PipelineRun,
    step: dict[str, Any],
    state: str,
    block: BlockRun | None,
    usual: dict[str, float],
    mine,
) -> dict[str, Any]:
    is_mine = run.pipeline.project_id in mine
    named = {
        "project": run.pipeline.project.key,
        "pipeline": run.pipeline.key,
        "pipeline_name": run.pipeline.name,
        "run": run.number,
        "block": step["id"],
        "title": step["title"],
    }
    return (named if is_mine else dict.fromkeys(named)) | {
        "state": state,
        "places": catalogue()[step["block"]].places,
        "started_at": show.when(block.started_at) if block else None,
        "finished_at": show.when(block.finished_at) if block else None,
        "usual_seconds": usual.get(step["id"]),
    }


# New pipelines ---------------------------------------------------------------


def _is_sample(db: Session, project: Project) -> bool:
    return db.get(SeedProject, project.id) is not None


@router.get("/pipeline-choices")
def pipeline_choices(project: Viewable, db: Db):
    models = db.scalars(select(Model).where(Model.project_id == project.id).order_by(Model.id))
    evaluations = db.scalars(
        select(Evaluation)
        .where(Evaluation.project_id == project.id, Evaluation.status == "succeeded")
        .order_by(Evaluation.id.desc())
        .limit(100)
    )
    return {
        "can_score": _is_sample(db, project),
        "models": [
            {
                "key": model.key,
                "name": model.name,
                "versions": [
                    {"number": v.version, "stage": v.stage, "has_file": bool(v.training_run)}
                    for v in model.versions
                ],
            }
            for model in models
            if any(v.training_run for v in model.versions)
        ],
        "evaluations": [
            {
                "id": e.id,
                "name": e.name,
                "model_name": e.model.name,
                "filename": e.upload.filename,
            }
            for e in evaluations
        ],
    }


class PipelineIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    kind: Literal["score", "train", "repeat"]
    model: str | None = None
    version: int | None = None
    baseline: int | None = None
    evaluation: int | None = None
    schedule: str | None = Field(default=None, max_length=60)
    finish_by: str | None = None


@router.post("/pipelines", status_code=201)
def create_pipeline(body: PipelineIn, project: Editable, db: Db, caller: Caller):
    name = body.name.strip()
    key = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:63].strip("-")
    if not key:
        raise fail(422, "bad-name", "The name needs at least one letter or digit.")
    taken = select(Pipeline.id).where(Pipeline.project_id == project.id, Pipeline.key == key)
    if db.scalar(taken):
        raise fail(409, "name-taken", "This project already has a pipeline with that name.")
    actions.check_schedule(body.schedule, body.finish_by)
    model, definition, description, mode = _material(db, project, body)
    pipeline = Pipeline(
        project=project,
        model=model,
        key=key,
        name=name,
        description=description,
        created_by=caller.user_name,
    )
    db.add(pipeline)
    try:
        publish.add_version(
            db,
            pipeline,
            definition,
            by=caller.user_name,
            mode=mode,
            model_version=body.version if body.kind == "score" else None,
            schedule=body.schedule,
            finish_by=body.finish_by,
        )
    except publish.NotPublished as wrong:
        db.rollback()
        raise fail(422, "not-published", str(wrong)) from wrong
    audit.record(
        db,
        caller.user_name,
        "pipeline.published",
        project=project,
        target=f"{name}, version 1",
        pipeline=key,
    )
    db.commit()
    sync.wake.set()
    return show.pipeline_out(db, pipeline, _role(db, project, caller))


def _material(db: Session, project: Project, body: PipelineIn):
    """The model, the blocks, what it does in words, and how it is used."""
    if body.kind == "repeat":
        evaluation = db.get(Evaluation, body.evaluation) if body.evaluation else None
        if evaluation is None or evaluation.project_id != project.id:
            raise fail(404, "not-found", "This project has no such evaluation.")
        definition = templates.repeat_evaluation(
            file=evaluation.upload.stored_as,
            filename=evaluation.upload.filename,
            columns=evaluation.columns,
            options=evaluation.options,
            segments=evaluation.segments,
            checks=evaluation.checks,
        )
        said = f"Evaluates {evaluation.upload.filename} again, as in {evaluation.name}."
        return evaluation.model, definition, said, "manual"
    if not _is_sample(db, project):
        message = "Scoring and training need a source of data, and only sample projects have one."
        raise fail(409, "no-data", message)
    model = db.scalar(
        select(Model).where(Model.project_id == project.id, Model.key == (body.model or ""))
    )
    if model is None:
        raise fail(404, "not-found", "This project has no such model.")
    if body.kind == "train":
        return model, templates.training(), f"Trains a new version of {model.name}.", "manual"
    if body.version is None:
        raise fail(422, "no-version", "Choose the version that gives the scores.")
    if body.baseline == body.version:
        raise fail(422, "same-version", "Compare with another version.")
    stages = {v.version: v.stage for v in model.versions}
    said = f"Scores the customers of each day with version {body.version}"
    said += f", beside version {body.baseline}." if body.baseline else "."
    mode = "production" if stages.get(body.version) == "production" else "trial"
    return model, templates.scoring(body.version, body.baseline), said, mode


# One pipeline ---------------------------------------------------------------


@router.get("/pipelines/{pipeline_key}")
def one_pipeline(pipeline: Seen, db: Db, caller: Caller, engine: Engine):
    role = _role(db, pipeline.project, caller)
    detail = show.pipeline_detail(db, pipeline, role, engine)
    return detail | {"now": show.when(now()), "engine": parts.brief(db)}


class WantedIn(BaseModel):
    wanted: Literal["on", "pausing", "paused"]


@router.put("/pipelines/{pipeline_key}/wanted")
def set_wanted(body: WantedIn, pipeline: Changed, db: Db, caller: Caller):
    actions.set_wanted(db, pipeline, body.wanted, caller.user_name)
    return show.pipeline_out(db, pipeline, _role(db, pipeline.project, caller))


class ScheduleIn(BaseModel):
    schedule: str | None = Field(max_length=60)
    finish_by: str | None


@router.put("/pipelines/{pipeline_key}/schedule")
def change_schedule(body: ScheduleIn, pipeline: Changed, db: Db, caller: Caller):
    actions.change_schedule(db, pipeline, body.schedule, body.finish_by, caller.user_name)
    return show.pipeline_out(db, pipeline, _role(db, pipeline.project, caller))


@router.get("/pipelines/{pipeline_key}/past-days")
def past_days(
    first: date, last: date, which: Literal["empty", "failed", "all"], pipeline: Seen, db: Db
):
    days = actions.past_days(db, pipeline, first, last, which)
    count = sum(day["will_run"] for day in days)
    usual = show.usual_seconds(show.newest_runs(db, pipeline.id, 28))
    return {
        "days": [
            {
                "day": day["day"],
                "will_run": day["will_run"],
                "has": {"number": run.number, "state": run.state} if (run := day["run"]) else None,
            }
            for day in days
        ],
        "count": count,
        "seconds": usual * count if usual else None,
    }


class PastDaysIn(BaseModel):
    first: date
    last: date
    which: Literal["empty", "failed", "all"]


@router.post("/pipelines/{pipeline_key}/past-days", status_code=201)
def run_past_days(body: PastDaysIn, pipeline: Changed, db: Db, caller: Caller):
    by = caller.user_name
    return _job(db, actions.run_past_days(db, pipeline, body.first, body.last, body.which, by))


# Runs ---------------------------------------------------------------


@router.get("/pipelines/{pipeline_key}/runs")
def list_runs(pipeline: Seen, db: Db, limit: Annotated[int, Query(ge=1, le=400)] = 30):
    runs = show.newest_runs(db, pipeline.id, limit + 1)
    return {"runs": [show.run_row(r) for r in runs[-limit:]], "more": len(runs) > limit}


class RunIn(BaseModel):
    as_of: date
    note: str = Field(default="", max_length=500)
    settings: Values = {}


@router.post("/pipelines/{pipeline_key}/runs", status_code=201)
def start_run(body: RunIn, pipeline: Changed, db: Db, caller: Caller):
    run = actions.start(
        db, pipeline, body.as_of, caller.user_name, note=body.note, settings=body.settings
    )
    return show.run_detail(db, run)


@router.get("/pipelines/{pipeline_key}/runs/{number}")
def one_run(number: int, pipeline: Seen, db: Db):
    return show.run_detail(db, _find_run(db, pipeline, number))


@router.post("/pipelines/{pipeline_key}/runs/{number}/stop")
def stop_run(number: int, pipeline: Changed, db: Db, caller: Caller, engine: Engine):
    run = _find_run(db, pipeline, number)
    actions.stop(db, engine, run, caller.user_name)
    return show.run_detail(db, run)


class AgainIn(BaseModel):
    block: str | None = None
    note: str = Field(default="", max_length=500)


@router.post("/pipelines/{pipeline_key}/runs/{number}/again")
def run_again(
    number: int, body: AgainIn, pipeline: Changed, db: Db, caller: Caller, engine: Engine
):
    run = _find_run(db, pipeline, number)
    run = actions.again(db, engine, run, body.block, body.note.strip(), caller.user_name)
    return show.run_detail(db, run)


class MarkIn(BaseModel):
    block: str | None = None
    state: Literal["succeeded", "failed", "skipped"]
    reason: str = Field(min_length=1, max_length=500)


@router.post("/pipelines/{pipeline_key}/runs/{number}/mark")
def mark_run(number: int, body: MarkIn, pipeline: Changed, db: Db, caller: Caller, engine: Engine):
    run = _find_run(db, pipeline, number)
    actions.mark(db, engine, run, body.block, body.state, body.reason.strip(), caller.user_name)
    return show.run_detail(db, run)


# One block ---------------------------------------------------------------


def _step(run: PipelineRun, block: str) -> dict[str, Any]:
    step = show.step_of(run, block)
    if step is None:
        raise fail(404, "not-found", "The run has no such block.")
    return step


def _attempt(run: PipelineRun, block: str, attempt: int | None) -> BlockRun | None:
    tries = show.tries_of(run, block)
    if attempt is None:
        return tries[-1] if tries else None
    found = next((t for t in tries if t.attempt == attempt), None)
    if found is None:
        raise fail(404, "not-found", "The block has no such try.")
    return found


BLOCK = "/pipelines/{pipeline_key}/runs/{number}/blocks/{block}"


@router.get(BLOCK)
def one_block(number: int, block: str, pipeline: Seen, db: Db, attempt: int | None = None):
    run = _find_run(db, pipeline, number)
    return show.block_detail(db, run, _step(run, block), _attempt(run, block, attempt))


@router.get(BLOCK + "/log")
def block_log(
    number: int,
    block: str,
    pipeline: Seen,
    db: Db,
    engine: Engine,
    attempt: int | None = None,
    with_engine: bool = False,
):
    """What the block said, from the storage; with ``with_engine``, also what the engine said."""
    run = _find_run(db, pipeline, number)
    _step(run, block)
    chosen = _attempt(run, block, attempt)
    if chosen is None:
        return {"lines": [], "is_finished": run.state not in sync.MOVING}
    path = files.root() / show.folder_of(run) / block / f"try-{chosen.attempt}" / "log.jsonl"
    lines = [json.loads(line) for line in _whole_lines(path)]
    found = [line | {"from": "block"} for line in lines]
    if with_engine and run.engine_run_id:
        found += _engine_lines(engine, run, block, chosen.attempt)
        found.sort(key=lambda line: line["at"] or "")
    return {"lines": found, "is_finished": chosen.state in sync.ENDED}


def _whole_lines(path) -> list[str]:
    try:
        text = path.read_text()
    except FileNotFoundError:
        return []
    return text[: text.rfind("\n") + 1].splitlines()  # the last one can be half written


def _engine_lines(engine: Engine, run: PipelineRun, block: str, attempt: int) -> list[dict]:
    try:
        if engine is None:
            raise EngineDown
        said = engine.log(run.engine_id, run.engine_run_id, block, attempt)
    except EngineDown:
        text = "The engine is not answering, so its own lines are not here."
        said = [EngineLine(None, "WARN", text)]
    except EngineRefused:
        said = [EngineLine(None, "WARN", "The engine no longer has its own lines of this try.")]
    return [
        {"at": show.when(line.at), "level": line.level, "text": line.text, "from": "engine"}
        for line in said
    ]


@router.get(BLOCK + "/table")
def block_table(number: int, block: str, output: str, pipeline: Changed, db: Db, caller: Caller):
    """The first rows of a table. They are single records, so only editors see them."""
    run = _find_run(db, pipeline, number)
    _step(run, block)
    made = show.newest(run).get(block)
    about = ((made.result if made else None) or {}).get("outputs", {}).get(output)
    if about is None or about["kind"] != "table":
        raise fail(404, "not-found", "The block has no such table.")
    path = files.root() / about["key"]
    if not path.is_file():
        raise fail(404, "not-found", "The file of this table is no longer there.")
    columns, rows = _first_rows(path)
    target = f"{pipeline.name}, run {run.number}: {output}"
    audit.record(db, caller.user_name, "records.opened", project=pipeline.project, target=target)
    db.commit()
    return {"columns": columns, "rows": rows, "total": about["rows"]}


def _first_rows(path) -> tuple[list[str], list[list[Any]]]:
    from pyarrow.parquet import ParquetFile

    table = next(ParquetFile(path).iter_batches(PREVIEW_ROWS), None)
    if table is None:
        return ParquetFile(path).schema_arrow.names, []
    plain = (str, int, float, type(None))
    rows = [
        [
            None if value != value else value if isinstance(value, plain) else str(value)
            for value in row.values()
        ]
        for row in table.to_pylist()
    ]
    return table.schema.names, rows
