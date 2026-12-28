"""What a finished run leaves in Nexus: versions of models and of tables, and evaluations."""

from __future__ import annotations

from datetime import date
from typing import Any

from nexus_blocks import files
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_api import audit, storage
from nexus_api.clock import now
from nexus_api.models import Evaluation, Model, ModelVersion, PipelineRun, Project, Upload
from nexus_api.pipelines import datasets


def adopt_version(
    db: Session, model: Model, *, number: int, run_id: str | None, by: str, notes: str
) -> ModelVersion:
    """Writes down a version that MLflow has, or will have. Asking twice changes nothing.

    If a person already made a version with that number, theirs stays and this one gets the next.
    Only version 1 can be filled in, while nobody uses it: every model is born with it.
    """
    versions = db.scalars(select(ModelVersion).where(ModelVersion.model_id == model.id)).all()
    for version in versions:
        if run_id and version.training_run == run_id:
            return version
    taken = next((v for v in versions if v.version == number), None)
    if taken and (number != 1 or taken.training_run or taken.notes or is_used(db, taken)):
        notes = f"{notes} In MLflow it is version {number}."
        number, taken = max(v.version for v in versions) + 1, None
    if taken is None:
        taken = ModelVersion(model=model, version=number, created_by=by)
        db.add(taken)
    taken.training_run, taken.notes = run_id, notes
    audit.record(
        db,
        by,
        "model.version-added",
        project=db.get(Project, model.project_id),
        target=f"{model.key} v{number}",
    )
    db.flush()
    return taken


def is_used(db: Session, version: ModelVersion) -> bool:
    evaluated = select(Evaluation.id).where(Evaluation.model_version_id == version.id)
    return version.stage != "development" or db.scalar(evaluated.limit(1)) is not None


def collect(db: Session, run: PipelineRun) -> None:
    """Takes what the blocks of a run made. Called once for each run, when it ends."""
    by = run.requested_by or "Schedule"
    done = {block.block: block.result for block in run.blocks if block.state == "succeeded"}
    model = run.pipeline.model
    number = run.version.model_version
    for result in done.values():
        for made in (result or {}).get("outputs", {}).values():
            if made["kind"] == "model" and model:
                number = adopt_version(
                    db,
                    model,
                    number=made["version"],
                    run_id=made["run_id"],
                    by=by,
                    notes=f"Trained by the pipeline {run.pipeline.name}, run {run.number}.",
                ).version
    for result in done.values():
        if model and (result or {}).get("evaluation"):
            evaluation = _evaluation(db, run, model, number, result["evaluation"], by)
            run.evaluation_id = evaluation.id
    datasets.collect(db, run)
    from nexus_api import tables  # here, because tables needs the runs that this file collects

    tables.prepare_waiting(db, run)
    run.is_collected = True


def _evaluation(
    db: Session, run: PipelineRun, model: Model, number: int | None, made: dict[str, Any], by: str
) -> Evaluation:
    """The same as one made from an uploaded file, so every other screen can use it."""
    report = {k: v for k, v in files.read_json(made["report"]).items() if k != "comparison"}
    known = db.scalar(
        select(Evaluation)
        .join(Upload, Upload.id == Evaluation.upload_id)
        .where(Evaluation.id == run.evaluation_id, Upload.stored_as == made["records"])
    )
    if known:  # the block ran again on the same records: they need no second evaluation
        known.report, known.options, known.checks = report, made["options"], made["checks"]
        known.finished_at, known.mlflow_run_id = now(), None
        return known
    frame = storage.read(made["records"])
    name = f"{run.pipeline.name}, {run.as_of:%d %b %Y}"
    upload = Upload(
        project_id=run.pipeline.project_id,
        filename=f"{run.pipeline.key}-{run.as_of}-run-{run.number}.parquet",
        stored_as=made["records"],
        size_bytes=(storage.folder() / made["records"]).stat().st_size,
        rows=len(frame),
        columns=storage.describe(frame),
        created_by=by,
    )
    version = db.scalar(
        select(ModelVersion).where(
            ModelVersion.model_id == model.id, ModelVersion.version == number
        )
    )
    first, last = made["days"] or (None, None)
    evaluation = Evaluation(
        project_id=run.pipeline.project_id,
        model=model,
        model_version=version,
        upload=upload,
        name=name[:120],
        status="succeeded",
        columns=made["columns"],
        options=made["options"],
        segments=made["segments"],
        checks=made["checks"],
        data_from=date.fromisoformat(first[:10]) if first else None,
        data_to=date.fromisoformat(last[:10]) if last else None,
        report=report,
        created_by=by,
        finished_at=now(),
    )
    db.add(evaluation)
    db.flush()
    audit.record(
        db,
        by,
        "evaluation.succeeded",
        project=run.pipeline.project,
        target=evaluation.name,
        evaluation_id=evaluation.id,
    )
    return evaluation
