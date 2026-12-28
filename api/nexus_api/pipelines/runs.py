"""How a run is asked for, by a person or by Nexus itself. The loop in ``sync`` sends it."""

from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from nexus_api.clock import now
from nexus_api.models import Pipeline, PipelineRun, PipelineVersion


def new_run(db: Session, pipeline: Pipeline, version: PipelineVersion, **about: Any) -> PipelineRun:
    """The next number of this pipeline. Its row is locked, so two people never get the same."""
    db.execute(select(Pipeline.id).where(Pipeline.id == pipeline.id).with_for_update())
    last = db.scalar(
        select(func.max(PipelineRun.number)).where(PipelineRun.pipeline_id == pipeline.id)
    )
    run = PipelineRun(pipeline=pipeline, version=version, number=(last or 0) + 1, **about)
    db.add(run)
    db.flush()
    return run


def act(run: PipelineRun, user: str, what: str) -> None:
    run.actions = [*run.actions, {"at": now().isoformat(), "user": user, "text": what}]
