"""The training runs of a model, and which one made each version."""

from fastapi import APIRouter
from nexus_kpi import registry as kpi_registry
from sqlalchemy import select

from nexus_api import audit
from nexus_api.deps import Caller, Db, Editable, Viewable, fail
from nexus_api.models import Evaluation, Model, Upload
from nexus_api.routers.registry import find_model
from nexus_api.schemas import CurveOut, RunsOut, TrainingRunIn, VersionOut
from nexus_api.training import RunSource, Source, SourceUnavailable

router = APIRouter(prefix="/projects/{project_key}/models/{model_key}", tags=["training runs"])


def _unavailable():
    return fail(
        503, "training-unavailable", "The record of training runs did not answer. Try again soon."
    )


def _runs(source: RunSource, project, model: Model):
    try:
        return source.runs(project.key, model.key)
    except SourceUnavailable as problem:
        raise _unavailable() from problem


def _evaluated(db, model: Model) -> dict[int, dict[str, dict[str, float]]]:
    """What Nexus itself measured: version -> file -> KPI -> value. The last one counts."""
    found = db.execute(
        select(Evaluation.model_version_id, Upload.filename, Evaluation.report)
        .join(Upload, Upload.id == Evaluation.upload_id)
        .where(Evaluation.model_id == model.id, Evaluation.status == "succeeded")
        .order_by(Evaluation.id)
    )
    results: dict[int, dict[str, dict[str, float]]] = {}
    for version_id, filename, report in found:
        if version_id is not None:
            results.setdefault(version_id, {})[filename] = {
                k["name"]: k["value"] for k in report["kpis"] if k["value"] is not None
            }
    return results


@router.get("/runs", response_model=RunsOut)
def list_runs(model_key: str, project: Viewable, db: Db, source: Source):
    """Every training run of the model, with its settings and its KPIs.

    The KPIs come from the run itself and from the evaluations of the version it made. They are
    kept apart by the file they were measured on: only runs measured on the same records can be
    compared.
    """
    model = find_model(db, project, model_key)
    kpi_registry.discover()
    kpis = kpi_registry.kpis_for(model.model_type)
    if source is None:
        return {"connected": False, "kpis": kpis_out(kpis), "runs": []}
    made = {v.training_run: v for v in model.versions if v.training_run}
    evaluated = _evaluated(db, model)
    return {
        "connected": True,
        "kpis": kpis_out(kpis),
        "runs": [
            {
                "id": run.id,
                "name": run.name,
                "version": made[run.id].version if run.id in made else None,
                "started_at": run.started_at,
                "settings": run.settings,
                "results": run.results
                | (evaluated.get(made[run.id].id, {}) if run.id in made else {}),
            }
            for run in _runs(source, project, model)
        ],
    }


def kpis_out(kpis) -> list[dict]:
    names = ("name", "label", "unit", "higher_is_better", "description")
    return [{name: getattr(kpi, name) for name in names} for kpi in kpis]


@router.get("/runs/{run_id}/curves", response_model=list[CurveOut])
def run_curves(run_id: str, model_key: str, project: Viewable, db: Db, source: Source):
    """How each measure moved while the run was training."""
    model = find_model(db, project, model_key)
    try:
        curves = source.curves(project.key, model.key, run_id) if source else None
    except SourceUnavailable as problem:
        raise _unavailable() from problem
    if curves is None:
        raise fail(404, "not-found", "This model has no such training run.")
    return curves


@router.put("/versions/{version}/training-run", response_model=VersionOut)
def set_training_run(
    version: int,
    body: TrainingRunIn,
    model_key: str,
    project: Editable,
    db: Db,
    caller: Caller,
    source: Source,
):
    """Say which run trained a version. It must be a run of this model."""
    model = find_model(db, project, model_key)
    chosen = next((v for v in model.versions if v.version == version), None)
    if chosen is None:
        raise fail(404, "not-found", "This model has no such version.")
    name = "none"
    if body.run:
        runs = _runs(source, project, model) if source else []
        run = next((r for r in runs if r.id == body.run), None)
        if run is None:
            raise fail(404, "not-found", "This model has no such training run.")
        other = next((v for v in model.versions if v.training_run == run.id and v != chosen), None)
        if other:
            raise fail(409, "run-taken", f"That run already made version {other.version}.")
        name = run.name
    chosen.training_run = body.run or None
    audit.record(
        db,
        caller.user_name,
        "model.training-run-set",
        project=project,
        target=f"{model.key} v{version}",
        run=name,
    )
    db.commit()
    return chosen
