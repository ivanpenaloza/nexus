"""What the Compare page needs beyond the reports: history, luck and saved comparisons."""

from functools import lru_cache

from fastapi import APIRouter, status
from nexus_kpi.evaluate import prepare
from nexus_kpi.margins import margins
from nexus_kpi.registry import Scored
from sqlalchemy import func, select

from nexus_api import audit, storage
from nexus_api.db import new_session
from nexus_api.deps import Caller, Db, Editable, Viewable, fail
from nexus_api.models import Evaluation, Project, SavedComparison
from nexus_api.routers.evaluations import find_evaluation, latest_evaluations
from nexus_api.routers.registry import find_model
from nexus_api.schemas import (
    ComparisonIn,
    ComparisonOut,
    ComparisonPatch,
    ComparisonSettings,
    HistoryOut,
    MarginsOut,
)

router = APIRouter(prefix="/projects/{project_key}", tags=["comparisons"])

MOST_COMPARISONS = 100


@router.get("/models/{model_key}/history", response_model=HistoryOut)
def model_history(model_key: str, project: Viewable, db: Db):
    """The KPIs of every evaluation of a model, in order of the days of its records."""
    return history_out(latest_evaluations(db, find_model(db, project, model_key)))


def history_out(evaluations: list[Evaluation]) -> dict:
    return {
        "kpis": evaluations[-1].report["kpis"] if evaluations else [],
        "evaluations": [
            {
                "id": e.id,
                "name": e.name,
                "version": e.model_version.version if e.model_version else None,
                "data_from": e.data_from,
                "data_to": e.data_to,
                "kpis": {k["name"]: k["value"] for k in e.report["kpis"]},
                "checks": e.report["checks"],
            }
            for e in evaluations
        ],
    }


@router.get("/evaluations/{evaluation_id}/margins", response_model=MarginsOut)
def difference_margins(evaluation_id: int, against: int, project: Viewable, db: Db):
    """How far each KPI's difference with another evaluation could move by luck."""
    return margins_between(*(find_evaluation(db, project, i) for i in (evaluation_id, against)))


def margins_between(newer: Evaluation, older: Evaluation) -> dict:
    if newer.status != "succeeded" or older.status != "succeeded":
        raise fail(409, "not-finished", "Both evaluations must have finished.")
    if newer.model.model_type != older.model.model_type:
        raise fail(422, "different-kinds", "These models make different kinds of prediction.")
    return _margins(newer.id, older.id)


@lru_cache(maxsize=512)  # a finished evaluation never changes, and this takes some seconds
def _margins(newer_id: int, older_id: int) -> dict:
    with new_session() as db:
        newer, older = db.get(Evaluation, newer_id), db.get(Evaluation, older_id)
        return margins(_scored(newer), _scored(older), newer.model.model_type)


def _scored(evaluation: Evaluation):
    frame = storage.read(evaluation.upload.stored_as)
    data = prepare(frame, evaluation.model.model_type, evaluation.columns, evaluation.options)
    # Only what the KPIs read: a file can have hundreds of other columns.
    names = [n if isinstance(n, list) else [n] for n in data.columns.values()]
    used = list(dict.fromkeys(name for group in names for name in group))
    return Scored(data.frame[used], data.columns, data.options)


def _find(db, project: Project, comparison_id: int) -> SavedComparison:
    found = db.get(SavedComparison, comparison_id)
    if found is None or found.project_id != project.id:
        raise fail(404, "not-found", "There is no such comparison in this project.")
    return found


def _confirm(db, project: Project, settings: ComparisonSettings) -> dict:
    for evaluation_id in settings.evaluations:
        find_evaluation(db, project, evaluation_id)
    return settings.model_dump()


@router.get("/comparisons", response_model=list[ComparisonOut])
def list_comparisons(project: Viewable, db: Db):
    return db.scalars(
        select(SavedComparison)
        .where(SavedComparison.project_id == project.id)
        .order_by(SavedComparison.id.desc())
    ).all()


@router.get("/comparisons/{comparison_id}", response_model=ComparisonOut)
def get_comparison(comparison_id: int, project: Viewable, db: Db):
    return _find(db, project, comparison_id)


@router.post("/comparisons", response_model=ComparisonOut, status_code=status.HTTP_201_CREATED)
def save_comparison(body: ComparisonIn, project: Editable, db: Db, caller: Caller):
    count = db.scalar(select(func.count()).where(SavedComparison.project_id == project.id))
    if count >= MOST_COMPARISONS:
        raise fail(409, "too-many", f"A project can keep up to {MOST_COMPARISONS} comparisons.")
    comparison = SavedComparison(
        project_id=project.id,
        name=body.name.strip() or "Comparison",
        settings=_confirm(db, project, body.settings),
        created_by=caller.email,
    )
    db.add(comparison)
    audit.record(db, caller.email, "comparison.saved", project=project, target=comparison.name)
    db.commit()
    return comparison


@router.patch("/comparisons/{comparison_id}", response_model=ComparisonOut)
def change_comparison(
    comparison_id: int, body: ComparisonPatch, project: Editable, db: Db, caller: Caller
):
    comparison = _find(db, project, comparison_id)
    if body.name and body.name.strip():
        comparison.name = body.name.strip()
    if body.settings is not None:
        comparison.settings = _confirm(db, project, body.settings)
    if db.is_modified(comparison):
        audit.record(
            db, caller.email, "comparison.changed", project=project, target=comparison.name
        )
    db.commit()
    return comparison


@router.delete("/comparisons/{comparison_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_comparison(comparison_id: int, project: Editable, db: Db, caller: Caller):
    """Remove a saved comparison. The evaluations in it are not touched."""
    comparison = _find(db, project, comparison_id)
    db.delete(comparison)
    audit.record(db, caller.email, "comparison.removed", project=project, target=comparison.name)
    db.commit()
