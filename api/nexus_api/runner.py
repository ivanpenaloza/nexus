"""Runs an evaluation: reads the file, computes the report, stores the result.

Today this runs in the API process. The job runner (a container per run) will
call the same ``run`` function.
"""

import logging

from nexus_kpi import evaluate
from sqlalchemy.orm import Session

from nexus_api import audit, storage
from nexus_api.clock import now
from nexus_api.db import new_session
from nexus_api.models import Evaluation, Project

log = logging.getLogger(__name__)


def run(evaluation_id: int, db: Session | None = None) -> None:
    owns_session = db is None
    db = db or new_session()
    try:
        evaluation = db.get(Evaluation, evaluation_id)
        if evaluation is None or evaluation.status not in ("queued", "running"):
            return
        evaluation.status = "running"
        db.commit()
        try:
            frame = storage.read(evaluation.upload.stored_as)
            evaluation.report = evaluate(
                frame,
                evaluation.model.model_type,
                evaluation.columns,
                options=evaluation.options,
                segments=evaluation.segments,
                checks=evaluation.checks,
            )
            evaluation.status = "succeeded"
        except ValueError as problem:
            # Something about the data or the column mapping: tell the person what.
            evaluation.status, evaluation.error = "failed", str(problem)
        except Exception:  # noqa: BLE001 - a failed run must not take the API down
            log.exception("evaluation %s failed", evaluation_id)
            evaluation.status = "failed"
            evaluation.error = "The evaluation stopped because of an internal error."
        evaluation.finished_at = now()
        audit.record(
            db,
            evaluation.created_by,
            f"evaluation.{evaluation.status}",
            project=db.get(Project, evaluation.project_id),
            target=evaluation.name,
            evaluation_id=evaluation.id,
        )
        db.commit()
    finally:
        if owns_session:
            db.close()
