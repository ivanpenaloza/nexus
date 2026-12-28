"""Pipelines and runs as the portal gets them; the shapes are in ``portal/src/pipelines/types.ts``.

Everything here is read from Nexus' own tables and storage, so it also works without the engine.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime
from statistics import median
from typing import Any

from nexus_blocks import catalogue, files, lake
from nexus_blocks.definition import inputs_of, order
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from nexus_api.clock import aware, now
from nexus_api.models import BlockRun, Pipeline, PipelineRun, PipelineVersion
from nexus_api.pipelines import calendar, datasets, publish
from nexus_api.pipelines.engine import PipelineEngine
from nexus_api.pipelines.sync import MOVING

RECENT, USUAL_OF = 14, 10
METRIC = ("label", "value", "unit", "at_least", "at_most")


def when(moment: datetime | None) -> str | None:
    return aware(moment).isoformat().replace("+00:00", "Z") if moment else None


def seconds(thing: PipelineRun | BlockRun) -> float | None:
    if not (thing.started_at and thing.finished_at):
        return None
    return round((aware(thing.finished_at) - aware(thing.started_at)).total_seconds(), 1)


# Runs ---------------------------------------------------------------


def titles(version: PipelineVersion) -> dict[str, str]:
    return {step["id"]: step["title"] for step in version.definition["steps"]}


def newest(run: PipelineRun) -> dict[str, BlockRun]:
    """The last try of each block that has had one."""
    return {block.block: block for block in sorted(run.blocks, key=lambda b: b.attempt)}


def tries_of(run: PipelineRun, block: str) -> list[BlockRun]:
    """The tries that really started, oldest first."""
    mine = (b for b in run.blocks if b.block == block and b.started_at)
    return sorted(mine, key=lambda b: b.attempt)


def state_of(run: PipelineRun, block: BlockRun | None) -> str:
    if block and block.state != "waiting":
        return block.state
    return "not_run" if run.state not in MOVING else "waiting"


def limit_of(run: PipelineRun) -> datetime | None:
    if run.trigger not in ("schedule", "sample"):
        return None
    version = run.version
    return calendar.limit(aware(run.expected_at), version.finish_by, version.timezone)


def is_late(run: PipelineRun) -> bool:
    limit = limit_of(run)
    if limit is None or run.state == "missed":
        return False
    return (aware(run.finished_at) if run.finished_at else now()) > limit


def run_brief(run: PipelineRun) -> dict[str, Any]:
    names, last = titles(run.version), newest(run)
    going = next(
        (
            names[step]
            for state in ("running", "retrying", "queued")
            for step in names
            if step in last and last[step].state == state
        ),
        None,
    )
    failed = next((s for s in names if s in last and last[s].state == "failed"), None)
    has_failed = run.state == "failed"
    return {
        "number": run.number,
        "state": run.state,
        "trigger": run.trigger,
        "as_of": run.as_of.isoformat(),
        "expected_at": when(run.expected_at),
        "started_at": when(run.started_at),
        "finished_at": when(run.finished_at),
        "seconds": seconds(run),
        "is_late": is_late(run),
        "blocks_done": sum(block.state == "succeeded" for block in last.values()),
        "blocks_total": len(names),
        "current_block": going if run.state in MOVING else None,
        "failed_block": {"id": failed, "title": names[failed]} if has_failed and failed else None,
        "problem": _problem(run, last.get(failed)) if has_failed else None,
        "requested_by": run.requested_by,
    }


def _problem(run: PipelineRun, failed: BlockRun | None) -> str:
    if failed and failed.message:
        return failed.message
    if run.engine_run_id is None and run.actions:
        return run.actions[-1]["text"]
    limit = publish.most_hours() * 3600 - 60
    if (seconds(run) or 0) >= limit:
        return f"It was still going after {publish.most_hours()} hours, so it was ended."
    return "It was marked as failed."


def tracks_of(run: PipelineRun) -> dict[str, float | None]:
    return {
        name: metric["value"]
        for block in newest(run).values()
        if block.state == "succeeded"
        for name, metric in (block.result or {}).get("metrics", {}).items()
        if metric.get("track")
    }


def run_row(run: PipelineRun) -> dict[str, Any]:
    last = newest(run)
    cells = []
    for step in titles(run.version):
        block, tries = last.get(step), tries_of(run, step)
        cells.append(
            {
                "id": step,
                "state": state_of(run, block),
                "attempts": len(tries),
                "started_at": when(tries[-1].started_at) if tries else None,
                "finished_at": when(tries[-1].finished_at) if tries else None,
                "seconds": seconds(tries[-1]) if tries else None,
            }
        )
    version = {"version": run.version.number, "cells": cells, "tracks": tracks_of(run)}
    return run_brief(run) | version


def run_detail(db: Session, run: PipelineRun) -> dict[str, Any]:
    usual = usual_blocks(db, run.pipeline_id)
    can_change = is_in_engine(run)
    has_ended = run.state not in MOVING
    return run_brief(run) | {
        "pipeline": run.pipeline.key,
        "version": run.version.number,
        "engine_id": run.engine_id,
        "engine_run_id": run.engine_run_id,
        "note": run.note,
        "settings": run.settings,
        "blocks": [_run_block(run, step, usual) for step in titles(run.version)],
        "actions": run.actions,
        "can": {
            "stop": not has_ended,
            "again": has_ended and can_change,
            "again_as_new": has_ended and not can_change,
            "mark": can_change,
        },
        "evaluation": run.evaluation_id,
    }


def is_in_engine(run: PipelineRun) -> bool:
    """The engine keeps the runs of a version while it is the current one, or while they go."""
    if run.engine_run_id is None or run.state == "requested":
        return False  # on its way at most
    return run.version.retired_at is None or run.state in MOVING


def _run_block(run: PipelineRun, step: str, usual: dict[str, float]) -> dict[str, Any]:
    last, tries = newest(run).get(step), tries_of(run, step)
    latest = tries[-1] if tries else None
    return {
        "id": step,
        "title": titles(run.version)[step],
        "state": state_of(run, last),
        "attempts": [
            {
                "attempt": block.attempt,
                "state": block.state,
                "started_at": when(block.started_at),
                "finished_at": when(block.finished_at),
                "seconds": seconds(block),
                "message": block.message,
            }
            for block in tries
        ],
        "started_at": when(latest.started_at) if latest else None,
        "finished_at": when(latest.finished_at) if latest else None,
        "seconds": seconds(latest) if latest else None,
        "usual_seconds": usual.get(step),
        "retry_at": when(last.retry_at) if last else None,
        "metrics": metrics_of(latest),
        "message": latest.message if latest else None,
    }


def metrics_of(block: BlockRun | None) -> list[dict[str, Any]]:
    found = ((block.result if block else None) or {}).get("metrics", {})
    return [{"name": name, **{k: m[k] for k in METRIC}} for name, m in found.items()]


# Pipelines ---------------------------------------------------------------


def newest_runs(db: Session, pipeline_id: int, limit: int) -> list[PipelineRun]:
    """Oldest first, in the order of the days they were for."""
    found = db.scalars(
        select(PipelineRun)
        .where(PipelineRun.pipeline_id == pipeline_id)
        .order_by(PipelineRun.expected_at.desc(), PipelineRun.id.desc())
        .limit(limit)
        .options(selectinload(PipelineRun.blocks), selectinload(PipelineRun.version))
    ).all()
    return list(reversed(found))


def usual_blocks(db: Session, pipeline_id: int) -> dict[str, float]:
    """How long each block takes: the middle of its last ten good runs."""
    found = db.execute(
        select(BlockRun.block, BlockRun.started_at, BlockRun.finished_at)
        .join(PipelineRun)
        .where(PipelineRun.pipeline_id == pipeline_id, BlockRun.state == "succeeded")
        .order_by(BlockRun.id.desc())
        .limit(30 * USUAL_OF)
    )
    times: dict[str, list[float]] = {}
    for name, started, finished in found:
        kept = times.setdefault(name, [])
        if started and finished and len(kept) < USUAL_OF:
            kept.append((finished - started).total_seconds())
    return {name: round(median(kept), 1) for name, kept in times.items() if kept}


def usual_seconds(runs: Iterable[PipelineRun]) -> float | None:
    good = [s for run in runs if run.state == "succeeded" and (s := seconds(run)) is not None]
    return round(median(good[-USUAL_OF:]), 1) if good else None


def _needs_person(pipeline: Pipeline, runs: list[PipelineRun]) -> str | None:
    if pipeline.current.ready == "error":
        return "It cannot be read"
    ended = [run for run in runs if run.state not in MOVING]
    if runs and runs[-1].state in MOVING and is_late(runs[-1]):
        return "It is late"
    if ended and ended[-1].state == "failed":
        return "The last run failed"
    if ended and ended[-1].state == "missed":
        return "The last run was missed"
    return None


def next_runs(pipeline: Pipeline, count: int = 5) -> list[str]:
    version = pipeline.current
    if pipeline.wanted != "on" or not version.schedule:
        return []
    return [when(t) for t in calendar.next_times(version.schedule, version.timezone, now(), count)]


def pipeline_out(db: Session, pipeline: Pipeline, role: str) -> dict[str, Any]:
    version, runs = pipeline.current, newest_runs(db, pipeline.id, 2 * RECENT)
    total, first = db.execute(
        select(func.count(), func.min(PipelineRun.as_of)).where(
            PipelineRun.pipeline_id == pipeline.id
        )
    ).one()
    model = pipeline.model
    return {
        "project": pipeline.project.key,
        "project_name": pipeline.project.name,
        "role": role,
        "key": pipeline.key,
        "name": pipeline.name,
        "description": pipeline.description,
        "model": model.key if model else None,
        "model_name": model.name if model else None,
        "model_version": version.model_version,
        "mode": version.mode,
        "version": version.number,
        "engine_id": version.engine_id,
        "schedule": version.schedule,
        "schedule_text": datasets.when_in_words(version),
        "starts_with": datasets.starts_with(version.definition),
        "timezone": version.timezone,
        "finish_by": version.finish_by,
        "wanted": pipeline.wanted,
        "paused_by": pipeline.paused_by,
        "paused_at": when(pipeline.paused_at),
        "ready": version.ready,
        "ready_problem": version.ready_problem,
        "next_runs": next_runs(pipeline),
        "usual_seconds": usual_seconds(runs),
        "runs_total": total,
        "first_day": first.isoformat() if first else None,
        "last_run": run_brief(runs[-1]) if runs else None,
        "recent": [run_brief(run) for run in runs[-RECENT:]],
        "needs_person": _needs_person(pipeline, runs),
    }


def pipeline_detail(
    db: Session, pipeline: Pipeline, role: str, engine: PipelineEngine | None
) -> dict[str, Any]:
    version = pipeline.current
    counts = dict(
        db.execute(
            select(PipelineRun.version_id, func.count())
            .where(PipelineRun.pipeline_id == pipeline.id)
            .group_by(PipelineRun.version_id)
        ).all()
    )
    usual = usual_blocks(db, pipeline.id)
    return pipeline_out(db, pipeline, role) | {
        "blocks": [block_info(version, step, usual) for step in version.definition["steps"]],
        "connections": [
            {
                "from": c["from"].partition(".")[0],
                "to": c["to"].partition(".")[0],
                "output": c["from"].partition(".")[2],
            }
            for c in version.definition["connections"]
        ],
        "versions": [
            {
                "number": v.number,
                "engine_id": v.engine_id,
                "mode": v.mode,
                "model_version": v.model_version,
                "schedule": v.schedule,
                "schedule_text": datasets.when_in_words(v),
                "finish_by": v.finish_by,
                "notes": v.notes,
                "created_by": v.created_by,
                "created_at": when(v.created_at),
                "retired_at": when(v.retired_at),
                "runs": counts.get(v.id, 0),
                "changes": changes(before, v) if before else [],
            }
            for before, v in zip([None, *pipeline.versions], pipeline.versions, strict=False)
        ],
        "tracks": _tracks(db, pipeline),
        "tries": publish.RETRIES + 1,
        "retry_minutes": publish.RETRY_MINUTES,
        "files": [
            {"name": name, "content": content}
            for name, content in (engine.files(publish.plan_of(version)) if engine else {}).items()
        ],
    }


def block_info(
    version: PipelineVersion,
    step: dict[str, Any],
    usual: dict[str, float],
    values: dict[str, Any] | None = None,
) -> dict[str, Any]:
    block = catalogue()[step["block"]]
    return {
        "id": step["id"],
        "title": step["title"],
        "block": block.id,
        "stage": block.stage,
        "about": block.about,
        "at": step["at"],
        "places": block.places,
        "timeout_minutes": publish.most_minutes(block),
        "usual_seconds": usual.get(step["id"]),
        "fields": block.fields(step["config"] if values is None else values),
        "code": block.code,
    }


def _tracks(db: Session, pipeline: Pipeline) -> list[dict[str, Any]]:
    """The numbers drawn run after run, as the last good run described them."""
    found: dict[str, dict[str, Any]] = {}
    for run in reversed(newest_runs(db, pipeline.id, 2 * RECENT)):
        if run.state != "succeeded":
            continue
        for block in newest(run).values():
            for name, metric in (block.result or {}).get("metrics", {}).items():
                if metric.get("track"):
                    found[name] = {"name": name} | {k: metric[k] for k in METRIC if k != "value"}
        break
    return list(found.values())


def changes(before: PipelineVersion, after: PipelineVersion) -> list[str]:
    """What is different in a version, one sentence each."""
    said = []
    if before.schedule != after.schedule:
        old, new = calendar.in_words(before.schedule), calendar.in_words(after.schedule)
        said.append(f"It runs: {new}. Before: {old}.")
    if before.finish_by != after.finish_by:
        was = before.finish_by or "no limit"
        said.append(f"It must end by {after.finish_by or 'no limit'}. Before: {was}.")
    if before.mode != after.mode:
        said.append(f"It is now {after.mode}. Before: {before.mode}.")
    if before.model_version != after.model_version:
        said.append(f"It uses version {after.model_version}, not {before.model_version}.")
    old = {step["id"]: step for step in before.definition["steps"]}
    new = {step["id"]: step for step in after.definition["steps"]}
    said += [f"New block: {new[name]['title']}." for name in new if name not in old]
    said += [f"Without the block {old[name]['title']}." for name in old if name not in new]
    said += [
        f"Other settings in {new[name]['title']}."
        for name in new
        if name in old and new[name]["config"] != old[name]["config"]
    ]
    return said


# One block of one run ---------------------------------------------------------------


def block_detail(
    db: Session, run: PipelineRun, step: dict[str, Any], block: BlockRun | None
) -> dict[str, Any]:
    """``block`` is the try everything is about; None when it has not had one."""
    result = (block.result if block else None) or {}
    own = run.settings.get(step["id"], {})
    usual = usual_blocks(db, run.pipeline_id)
    info = block_info(run.version, step, usual)
    values = catalogue()[step["block"]].fields(step["config"] | own)
    names = titles(run.version)
    comparison, against = _comparison(run, step, result)
    return {
        "run": run_brief(run),
        "info": info,
        "block": _run_block(run, step["id"], usual),
        "attempt": block.attempt if block else 0,
        "problem": _block_problem(block, result),
        "metrics": metrics_of(block),
        "inputs": _inputs(run, step, names),
        "outputs": [_port(name, made, None) for name, made in result.get("outputs", {}).items()],
        "settings": [field | {"changed": field["name"] in own} for field in values],
        "rules": [
            {k: rule[k] for k in ("name", *METRIC, "met")}
            | {"step": names.get(rule["step"], rule["step"])}
            for rule in result.get("rules", [])
        ],
        "comparison": comparison,
        "comparison_with": against,
        "evaluation": run.evaluation_id if result.get("evaluation") else None,
    }


def _block_problem(block: BlockRun | None, result: dict[str, Any]) -> dict[str, Any] | None:
    if block is None or block.state != "failed":
        return None
    said = result.get("error") or {"kind": "outside", "message": block.message}
    empty = dict.fromkeys(("detail", "setting", "measure", "share", "limit", "rows"))
    return empty | {"parts": []} | said


def _inputs(run: PipelineRun, step: dict[str, Any], names: dict[str, str]) -> list[dict[str, Any]]:
    block, last = catalogue()[step["block"]], newest(run)
    found = []
    for port, source in inputs_of(run.version.definition, step["id"]).items():
        origin, _, output = source.partition(".")
        giver = last.get(origin)
        made = ((giver.result if giver else None) or {}).get("outputs", {}).get(output)
        came_from = {"id": origin, "title": names[origin]}
        found.append(_port(port, made or {"kind": block.inputs[port].kind}, came_from))
    return found


def _port(name: str, made: dict[str, Any], source: dict[str, str] | None) -> dict[str, Any]:
    key = made.get("key")
    return {
        "name": name,
        "from": source,
        "kind": made["kind"],
        "rows": made.get("rows"),
        "bytes": made.get("bytes"),
        "columns": made.get("columns", []),
        "model_version": made.get("version"),
        "is_there": (files.root() / key).is_file() if key else "run_id" in made,
    }


def _comparison(
    run: PipelineRun, step: dict[str, Any], result: dict[str, Any]
) -> tuple[list[dict[str, Any]], str]:
    """The KPIs beside those of the other version, when the block compared them."""
    made = result.get("outputs", {}).get("report")
    report = files.read_json(made["key"]) if made else None
    found = (report or {}).get("comparison") or []
    return found, step["config"].get("baseline", "") if found else ""


def folder_of(run: PipelineRun) -> str:
    """Where the files of a run are. The runs of a sample were never in the engine."""
    return lake.run_folder(run.engine_id, run.engine_run_id or f"sample-{run.number}")


def step_of(run: PipelineRun, name: str) -> dict[str, Any] | None:
    return next((s for s in run.version.definition["steps"] if s["id"] == name), None)


def after(run: PipelineRun, name: str) -> list[str]:
    """A block and every one that needs it, in order."""
    from nexus_blocks.definition import before

    definition = run.version.definition
    return [s for s in order(definition) if s == name or name in before(definition, s)]
