"""Uploaded files and the evaluations run on them."""

import re

from fastapi import APIRouter, BackgroundTasks, UploadFile, status
from nexus_kpi import registry as kpi_registry
from sqlalchemy import select

from nexus_api import audit, runner, storage
from nexus_api.config import get_settings
from nexus_api.deps import Caller, Db, Editable, Viewable, fail
from nexus_api.models import Evaluation, Model, Project, ProjectMember, Upload
from nexus_api.routers.registry import find_model
from nexus_api.schemas import EvaluationDetail, EvaluationIn, EvaluationOut, PlacesOut, UploadOut

router = APIRouter(prefix="/projects/{project_key}", tags=["evaluations"])

HEADLINE_KPIS = 4


@router.post("/uploads", response_model=UploadOut, status_code=status.HTTP_201_CREATED)
def upload_file(file: UploadFile, project: Editable, db: Db, caller: Caller):
    """Upload scored records (.csv or .parquet) and get back the columns found."""
    content = file.file.read()
    limit = get_settings().max_upload_mb
    if len(content) > limit * 1024 * 1024:
        raise fail(413, "too-large", f"The file is larger than {limit} MB.")
    filename = file.filename or "upload"
    try:
        stored_as = storage.save(project.key, filename, content)
    except ValueError as problem:
        raise fail(422, "unsupported-file", str(problem)) from problem
    try:
        frame = storage.read(stored_as)
    except Exception as problem:  # noqa: BLE001 - any unreadable file gets the same answer
        storage.remove(stored_as)
        raise fail(422, "unreadable-file", "The file could not be read as a table.") from problem
    if frame.empty:
        storage.remove(stored_as)
        raise fail(422, "empty-file", "The file has no rows.")
    upload = Upload(
        project_id=project.id,
        filename=filename,
        stored_as=stored_as,
        size_bytes=len(content),
        rows=len(frame),
        columns=storage.describe(frame),
        created_by=caller.email,
    )
    db.add(upload)
    audit.record(
        db, caller.email, "file.uploaded", project=project, target=filename, rows=len(frame)
    )
    db.commit()
    return upload


def _out(evaluation: Evaluation, schema=EvaluationOut):
    report = evaluation.report or {}
    kpis = report.get("kpis", [])
    checks = report.get("checks", [])
    base = {
        "id": evaluation.id,
        "name": evaluation.name,
        "status": evaluation.status,
        "model": evaluation.model.key,
        "model_name": evaluation.model.name,
        "model_type": evaluation.model.model_type,
        "version": evaluation.model_version.version if evaluation.model_version else None,
        "filename": evaluation.upload.filename,
        "rows": report.get("rows"),
        "headline": [
            {"label": k["label"], "value": k["value"], "unit": k["unit"]}
            for k in kpis[:HEADLINE_KPIS]
        ],
        "checks_passed": all(c["passed"] for c in checks) if checks else None,
        "error": evaluation.error,
        "created_by": evaluation.created_by,
        "created_at": evaluation.created_at,
        "finished_at": evaluation.finished_at,
    }
    if schema is EvaluationDetail:
        base |= {
            "columns": evaluation.columns,
            "options": evaluation.options,
            "segments": evaluation.segments,
            "data_from": evaluation.data_from,
            "data_to": evaluation.data_to,
            "report": evaluation.report,
        }
    return schema(**base)


@router.get("/evaluations", response_model=list[EvaluationOut])
def list_evaluations(project: Viewable, db: Db, model: str | None = None):
    return evaluations_out(db, project, find_model(db, project, model) if model else None)


def evaluations_out(db, project: Project, model: Model | None) -> list[EvaluationOut]:
    query = select(Evaluation).where(Evaluation.project_id == project.id)
    if model:
        query = query.where(Evaluation.model_id == model.id)
    return [_out(e) for e in db.scalars(query.order_by(Evaluation.id.desc()))]


@router.post("/evaluations", response_model=EvaluationOut, status_code=status.HTTP_201_CREATED)
def start_evaluation(
    body: EvaluationIn, project: Editable, db: Db, caller: Caller, tasks: BackgroundTasks
):
    """Start an evaluation of a model on an uploaded file."""
    model = find_model(db, project, body.model)
    upload = db.get(Upload, body.upload_id)
    if upload is None or upload.project_id != project.id:
        raise fail(404, "not-found", "There is no such uploaded file in this project.")
    version = None
    if body.version is not None:
        version = next((v for v in model.versions if v.version == body.version), None)
        if version is None:
            raise fail(404, "not-found", "This model has no such version.")
    _check_columns(model.model_type, body, upload)

    evaluation = Evaluation(
        project_id=project.id,
        model=model,
        model_version=version,
        upload=upload,
        name=body.name.strip(),
        columns=body.columns,
        options=body.options,
        segments=body.segments,
        checks=[check.model_dump() for check in body.checks],
        data_from=body.data_from,
        data_to=body.data_to,
        created_by=caller.email,
    )
    db.add(evaluation)
    db.flush()
    audit.record(
        db,
        caller.email,
        "evaluation.started",
        project=project,
        target=evaluation.name,
        evaluation_id=evaluation.id,
        model=model.key,
    )
    db.commit()
    if get_settings().run_evaluations_inline:
        runner.run(evaluation.id, db)
        db.refresh(evaluation)
    else:
        tasks.add_task(runner.run, evaluation.id)
    return _out(evaluation)


def _check_columns(model_type: str, body: EvaluationIn, upload: Upload) -> None:
    """Refuse a mapping that cannot work before anything is queued."""
    kpi_registry.discover()
    spec = kpi_registry.MODEL_TYPES[model_type]
    mapped = {role: name for role, name in body.columns.items() if name}
    missing = sorted(set(spec.roles) - set(mapped))
    if missing:
        raise fail(422, "missing-columns", f"Choose a column for: {', '.join(missing)}.")
    unknown = sorted(set(mapped) - set(kpi_registry.known_roles(model_type)))
    if unknown:
        raise fail(422, "unknown-roles", f"This model type has no: {', '.join(unknown)}.")
    available = {column["name"] for column in upload.columns}
    wanted = {c for v in mapped.values() for c in (v if isinstance(v, list) else [v])}
    absent = sorted((wanted | set(body.segments)) - available)
    if absent:
        raise fail(422, "no-such-column", f"The file has no column named: {', '.join(absent)}.")


def find_evaluation(db, project: Project, evaluation_id: int) -> Evaluation:
    evaluation = db.get(Evaluation, evaluation_id)
    if evaluation is None or evaluation.project_id != project.id:
        raise fail(404, "not-found", "There is no such evaluation in this project.")
    return evaluation


def _without_records(report: dict) -> dict:
    """The report without single records: maps have only areas, and charts with a point for each
    record are left out."""
    charts = [_areas_only(c) if c["type"] == "map" else c for c in report["charts"]]
    return {**report, "charts": [c for c in charts if c["type"] != "scatter"]}


def _areas_only(chart: dict) -> dict:
    about = re.sub(r" ?Points are a sample of [\d,]+\.", "", chart.get("description", ""))
    return {**chart, "groups": [], "description": about}


@router.get("/evaluations/{evaluation_id}", response_model=EvaluationDetail)
def get_evaluation(evaluation_id: int, project: Viewable, db: Db, caller: Caller):
    detail = _out(find_evaluation(db, project, evaluation_id), EvaluationDetail)
    role = db.get(ProjectMember, (project.id, caller.id)).role
    if role == "viewer" and detail.report:
        detail.report = _without_records(detail.report)
    return detail


def latest_evaluations(db, model: Model, *, by_state: bool = False) -> list[Evaluation]:
    """The finished evaluations of a model, in order of the days of their records.

    When the same version was evaluated twice on the same days, only the last one counts.
    ``by_state`` leaves out those without KPIs for each state.
    """
    found = db.scalars(
        select(Evaluation)
        .where(Evaluation.model_id == model.id, Evaluation.status == "succeeded")
        .order_by(Evaluation.id)
    )
    latest = {}
    for e in found:
        if by_state and not e.report.get("regions"):
            continue
        same_days = (e.data_from, e.data_to) if e.data_from or e.data_to else e.id
        latest[e.model_version_id, same_days] = e
    return in_order(latest.values())


def in_order(evaluations) -> list[Evaluation]:
    """By the days of their records, and then by version."""
    return sorted(
        evaluations,
        key=lambda e: (
            e.data_from or e.data_to or e.created_at.date(),
            e.model_version.version if e.model_version else 0,
        ),
    )


@router.get("/models/{model_key}/places", response_model=PlacesOut)
def model_by_place(model_key: str, project: Viewable, db: Db):
    """The KPIs of a model in each state, for every evaluation that has them."""
    return places_out(latest_evaluations(db, find_model(db, project, model_key), by_state=True))


def places_out(chosen: list[Evaluation]) -> dict:
    return {
        "kpis": chosen[-1].report["kpis"] if chosen else [],
        "evaluations": [
            {
                "id": e.id,
                "name": e.name,
                "version": e.model_version.version if e.model_version else None,
                "data_from": e.data_from,
                "data_to": e.data_to,
                "has_positions": bool(e.columns.get("latitude") and e.columns.get("longitude")),
                "average_outcome": e.report.get("average_outcome"),
                "kpis": {k["name"]: k["value"] for k in e.report["kpis"]},
                **{
                    key: e.report[key]
                    for key in ("rows", "events", "average_score", "checks", "regions")
                },
            }
            for e in chosen
        ],
    }
