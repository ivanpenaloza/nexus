"""What people do to pipelines and runs. Each action is written down with who did it."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from nexus_blocks import catalogue
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_api import audit
from nexus_api.clock import aware, now
from nexus_api.deps import fail
from nexus_api.models import DatasetVersion, PastJob, Pipeline, PipelineRun, PipelineVersion
from nexus_api.pipelines import calendar, datasets, parts, publish, show, sync
from nexus_api.pipelines.engine import EngineDown, EngineRefused, NotThere, PipelineEngine

MOST_PAST_DAYS = 100


def _record(db: Session, by: str, action: str, pipeline: Pipeline, target: str, **detail: Any):
    about = {"pipeline": pipeline.key, **detail}
    audit.record(db, by, action, project=pipeline.project, target=target, **about)


def _name(run: PipelineRun) -> str:
    return f"{run.pipeline.name}, run {run.number}"


# Pipelines ---------------------------------------------------------------


def set_wanted(db: Session, pipeline: Pipeline, wanted: str, by: str) -> None:
    if wanted == pipeline.wanted:
        return
    if wanted == "on":
        pipeline.paused_by = pipeline.paused_at = None
        if pipeline.wanted == "paused":
            pipeline.on_since = now()  # what passed while it was paused was not missed
        _record(db, by, "pipeline.turned-on", pipeline, pipeline.name)
    else:
        if pipeline.wanted == "on":
            pipeline.paused_by, pipeline.paused_at = by, now()
            _record(db, by, "pipeline.paused", pipeline, pipeline.name)
    pipeline.wanted = wanted
    db.commit()
    sync.wake.set()


def change_schedule(
    db: Session, pipeline: Pipeline, schedule: str | None, finish_by: str | None, by: str
) -> None:
    check_schedule(schedule, finish_by)
    old = pipeline.current
    only_by_data(old)
    if (old.schedule, old.finish_by) == (schedule, finish_by):
        return
    version = publish.add_version(
        db,
        pipeline,
        old.definition,
        by=by,
        mode=old.mode,
        model_version=old.model_version,
        schedule=schedule,
        finish_by=finish_by,
    )
    before, after = (calendar.in_words(v.schedule) for v in (old, version))
    _record(
        db, by, "pipeline.schedule-changed", pipeline, pipeline.name, before=before, after=after
    )
    db.commit()
    sync.wake.set()


def check_schedule(schedule: str | None, finish_by: str | None) -> None:
    problem = calendar.problem(schedule) if schedule else None
    if problem:
        raise fail(422, "bad-schedule", problem)
    if finish_by and not schedule:
        raise fail(422, "bad-schedule", "Only a pipeline with a schedule can have a time limit.")
    if finish_by and not calendar.CLOCK.match(finish_by):
        raise fail(422, "bad-schedule", "Write the time limit as in 09:30.")


# Runs ---------------------------------------------------------------


def start(
    db: Session,
    pipeline: Pipeline,
    as_of: date,
    by: str,
    *,
    note: str = "",
    settings: dict[str, dict[str, Any]] | None = None,
    why: str = "Started it.",
) -> PipelineRun:
    version = pipeline.current
    if as_of > calendar.day_of(now(), version.timezone):
        raise fail(422, "bad-day", "A run cannot be about a day that has not come yet.")
    own = _own_settings(version, settings or {})
    if datasets.is_about_data(version.definition):
        for step, values in _versions_to_read(db, pipeline).items():
            own[step] = own.get(step, {}) | values
    run = sync.new_run(
        db,
        pipeline,
        version,
        engine_id=version.engine_id,
        trigger="manual",
        as_of=as_of,
        expected_at=now(),
        requested_by=by,
        note=note,
        settings=own,
        actions=[],
    )
    sync.act(run, by, why)
    _record(db, by, "run.started", pipeline, _name(run), run_number=run.number)
    db.commit()
    sync.wake.set()
    return run


def _versions_to_read(db: Session, pipeline: Pipeline) -> dict[str, dict[str, Any]]:
    """What a person did not have to say: which version of each table the run reads."""
    definition = pipeline.current.definition
    not_by_hand(pipeline.current)
    found = datasets.settings_for(definition, datasets.tables_of(db, pipeline.project_id))
    if found is None:
        message = "A table that it reads has no good version yet. Look at it in Data."
        raise fail(409, "no-data", message)
    return found


def not_by_hand(version: PipelineVersion) -> None:
    if datasets.is_cleaning(version.definition):
        message = "This pipeline starts by itself when a file is uploaded. Upload it in Data."
        raise fail(409, "starts-alone", message)


def only_by_data(version: PipelineVersion) -> None:
    if datasets.is_about_data(version.definition):
        message = "This pipeline follows its data: Nexus starts it when a table changes."
        raise fail(409, "starts-alone", message)


def _own_settings(
    version: PipelineVersion, asked: dict[str, dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    """The settings that are really different for this run. Others than ``per_run`` are refused."""
    steps, own = {step["id"]: step for step in version.definition["steps"]}, {}
    for name, values in asked.items():
        if name not in steps:
            raise fail(422, "bad-setting", f"The pipeline has no block called {name}.")
        step = steps[name]
        block = catalogue()[step["block"]]
        fields = {field["name"]: field for field in block.fields(step["config"])}
        for setting in values:
            if setting not in fields or not fields[setting]["per_run"]:
                message = f"{step['title']}: '{setting}' cannot be changed for one run."
                raise fail(422, "bad-setting", message)
        try:
            block.config(**(step["config"] | values))
        except ValidationError as wrong:
            first = wrong.errors()[0]
            label = fields.get(str(first["loc"][0]), {}).get("label", first["loc"][0])
            raise fail(422, "bad-setting", f"{step['title']}, {label}: {first['msg']}.") from wrong
        changed = {k: v for k, v in values.items() if v != fields[k]["value"]}
        if changed:
            own[name] = changed
    return own


def locked(db: Session, run: PipelineRun) -> PipelineRun:
    """Nobody else, the loop included, changes the run until this request ends."""
    db.refresh(run, with_for_update=True)
    return run


def stop(db: Session, engine: PipelineEngine | None, run: PipelineRun, by: str) -> None:
    locked(db, run)
    if run.state not in sync.MOVING:
        raise fail(409, "run-ended", f"Run {run.number} has already ended.")
    run.stopped_by = by
    sync.act(run, by, "Stopped it.")
    _record(db, by, "run.stopped-by-hand", run.pipeline, _name(run), run_number=run.number)
    if not _may_be_in_engine(engine, run):
        run.engine_run_id = None
        run.state, run.finished_at, run.is_collected = "stopped", now(), True
        db.commit()
        return
    note = f"Stopped in Nexus by {by}"
    _do(db, engine, run, lambda e: e.stop(run.engine_id, run.engine_run_id, note))


def _may_be_in_engine(engine: PipelineEngine | None, run: PipelineRun) -> bool:
    """Only a clear no counts as no: when an answer was lost, the engine may be running it."""
    if run.engine_run_id is None:
        return False
    if run.state == "requested" and engine is not None:
        try:
            engine.run(run.engine_id, run.engine_run_id)
        except NotThere:
            return False
        except EngineDown:
            return True
    return True


def again(
    db: Session,
    engine: PipelineEngine | None,
    run: PipelineRun,
    block: str | None,
    note: str,
    by: str,
) -> PipelineRun:
    """New tries in the same run, or a new run for the same day if the engine no longer has it."""
    locked(db, run)
    if run.state in sync.MOVING:
        raise fail(409, "run-going", f"Run {run.number} has not ended yet.")
    if block and show.step_of(run, block) is None:
        raise fail(404, "not-found", "The run has no such block.")
    if not show.is_in_engine(run):
        why = f"Started it to repeat run {run.number}."
        if datasets.is_cleaning(run.version.definition):
            return _clean_again(db, run, by, why)
        settings = _still_there(run)
        return start(db, run.pipeline, run.as_of, by, note=note, settings=settings, why=why)
    if engine is None or not parts.is_up(db):
        raise _down()
    title = show.titles(run.version).get(block or "")
    why = f"Ran it again from {title}." if title else "Ran it again."
    sync.act(run, by, f"{why} {note}".strip())
    _record(db, by, "run.again", run.pipeline, _name(run), run_number=run.number)
    run.stopped_by, run.is_collected = None, False
    steps = show.after(run, block) if block else list(show.titles(run.version))
    _do(db, engine, run, lambda e: e.run_again(run.engine_id, run.engine_run_id, steps))
    return run


def _clean_again(db: Session, run: PipelineRun, by: str, why: str) -> PipelineRun:
    """The same file in a new run: cleaning is always about one version of one table."""
    made = datasets.start(db, run.pipeline, run.settings, by, f"{by}: {why}", started_by=run)
    arrived = select(DatasetVersion).where(
        DatasetVersion.run_id == run.id, DatasetVersion.layer == "bronze"
    )
    for version in db.scalars(arrived):
        version.run = made
    _record(db, by, "run.started", run.pipeline, _name(made), run_number=made.number)
    db.commit()
    sync.wake.set()
    return made


def _still_there(run: PipelineRun) -> dict[str, dict[str, Any]]:
    """The settings of an old run that the present version still has."""
    steps = {step["id"]: step for step in run.pipeline.current.definition["steps"]}
    kept: dict[str, dict[str, Any]] = {}
    for name, values in run.settings.items():
        if name not in steps:
            continue
        block = catalogue()[steps[name]["block"]]
        allowed = {field["name"] for field in block.fields() if field["per_run"]}
        kept[name] = {k: v for k, v in values.items() if k in allowed}
    return kept


def mark(
    db: Session,
    engine: PipelineEngine | None,
    run: PipelineRun,
    block: str | None,
    state: str,
    reason: str,
    by: str,
) -> None:
    locked(db, run)
    if not show.is_in_engine(run):
        raise fail(409, "not-in-engine", "The engine no longer has this run to mark.")
    step = show.step_of(run, block) if block else None
    if block and step is None:
        raise fail(404, "not-found", "The run has no such block.")
    if state == "skipped" and (step is None or show.tries_of(run, block)):
        raise fail(409, "already-started", "Only a block that has not started can be skipped.")
    what = step["title"] if step else "the run"
    sync.act(run, by, f"Marked {what} as {state}: {reason}")
    target = f"{_name(run)}: {what} as {state}"
    _record(db, by, "run.marked", run.pipeline, target, run_number=run.number, reason=reason)
    note = f"{by} in Nexus: {reason}"
    if step is None:
        run.stopped_by = None
        _do(db, engine, run, lambda e: e.mark_run(run.engine_id, run.engine_run_id, state, note))
    else:
        ids = (run.engine_id, run.engine_run_id, block)
        _do(db, engine, run, lambda e: e.mark_block(*ids, state, note))


def _do(
    db: Session,
    engine: PipelineEngine | None,
    run: PipelineRun,
    call: Callable[[PipelineEngine], None],
) -> None:
    """Does it in the engine and brings the run back as it is now; or changes nothing at all."""
    try:
        if engine is None:
            raise EngineDown
        call(engine)
    except EngineDown as silence:
        db.rollback()
        raise _down() from silence
    except EngineRefused as no:
        db.rollback()
        raise fail(409, "engine-refused", f"The engine did not accept it: {no}") from no
    db.commit()
    try:
        sync.Turn(db, engine).look_at(run)
        db.commit()
    except (EngineDown, EngineRefused):
        db.rollback()  # it is done; the loop brings the rest
    sync.wake.set()


def _down():
    message = "The engine is not answering, so nothing was changed. Try again when it is back."
    return fail(503, "engine-down", message)


# Past days ---------------------------------------------------------------


def past_days(
    db: Session, pipeline: Pipeline, first: date, last: date, which: str
) -> list[dict[str, Any]]:
    """Every day the pipeline would have run between two days, and which of them would run now."""
    version = pipeline.current
    only_by_data(version)
    today = calendar.day_of(now(), version.timezone)
    if first > last:
        raise fail(422, "bad-days", "The first day comes after the last one.")
    if last > today:
        raise fail(422, "bad-days", "Choose days until today.")
    if (last - first).days >= MOST_PAST_DAYS:
        raise fail(422, "bad-days", f"Choose up to {MOST_PAST_DAYS} days at a time.")
    runs = db.scalars(
        select(PipelineRun)
        .where(PipelineRun.pipeline_id == pipeline.id, PipelineRun.as_of.between(first, last))
        .order_by(PipelineRun.id)
    ).all()
    found = []
    for day, at in _times_by_day(version, first, last).items():
        there = [run for run in runs if run.as_of == day and run.state != "missed"]
        good = [run for run in there if run.state == "succeeded" or run.state in sync.MOVING]
        shown = (good or there or [None])[-1]
        will_run = {"empty": not there, "failed": not good, "all": True}[which]
        found.append({"day": day, "at": at, "will_run": will_run and at <= now(), "run": shown})
    return found


def _times_by_day(version: PipelineVersion, first: date, last: date) -> dict[date, datetime]:
    """The first time of each day in the schedule; its start when there is none."""
    zone = ZoneInfo(version.timezone)
    # Each one from its own date: a day is not always 24 hours.
    starts = [
        datetime.combine(first + timedelta(days=n), time(0), zone).astimezone(UTC)
        for n in range((last - first).days + 2)
    ]
    if version.schedule:
        times = calendar.between(version.schedule, version.timezone, starts[0], starts[-1])
    else:
        times = starts[:-1]
    found: dict[date, datetime] = {}
    for moment in times:
        day = calendar.day_of(moment, version.timezone)
        if first <= day <= last:
            found.setdefault(day, moment)
    return found


def run_past_days(
    db: Session, pipeline: Pipeline, first: date, last: date, which: str, by: str
) -> PastJob:
    # Locked before choosing, so that two people asking at once do not run a day twice.
    db.execute(select(Pipeline.id).where(Pipeline.id == pipeline.id).with_for_update())
    days = [d for d in past_days(db, pipeline, first, last, which) if d["will_run"]]
    if not days:
        raise fail(409, "nothing-to-run", "None of those days needs a run.")
    job = PastJob(
        pipeline=pipeline, first=first, last=last, which=which, days=len(days), created_by=by
    )
    db.add(job)
    db.flush()
    version = pipeline.current
    for day in days:
        run = sync.new_run(
            db,
            pipeline,
            version,
            past_job=job,
            engine_id=version.engine_id + publish.PAST,
            trigger="past",
            as_of=day["day"],
            expected_at=aware(day["at"]),
            requested_by=by,
            settings={},
            actions=[],
        )
        sync.act(run, by, f"Asked for the past days from {first:%d %b %Y} to {last:%d %b %Y}.")
    target = f"{pipeline.name}, {len(days)} past days"
    _record(db, by, "past-days.started", pipeline, target)
    db.commit()
    sync.wake.set()
    return job


def set_past_job(db: Session, job: PastJob, state: str, by: str) -> None:
    """The day that is running always ends; the others wait, or never start."""
    db.refresh(job, with_for_update=True)
    if job.state in ("stopped", "finished"):
        raise fail(409, "job-ended", "Those past days have already ended.")
    if state == job.state:
        return
    job.state = state
    word = {"running": "resumed", "paused": "paused", "stopped": "stopped"}[state]
    _record(db, by, f"past-days.{word}", job.pipeline, job.pipeline.name)
    if state == "stopped":
        waiting = select(PipelineRun).where(
            PipelineRun.past_job_id == job.id,
            PipelineRun.state == "requested",
            PipelineRun.engine_run_id.is_(None),
        )
        for run in db.scalars(waiting.with_for_update()):
            db.delete(run)  # nothing of it ever ran
    db.commit()
    sync.wake.set()
