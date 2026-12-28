"""Models and their versions."""

from fastapi import APIRouter, status
from nexus_kpi import registry as kpi_registry
from sqlalchemy import select

from nexus_api import audit
from nexus_api.deps import Caller, Db, Editable, Owned, Viewable, fail
from nexus_api.making import loop, production
from nexus_api.models import Model, ModelVersion, Project
from nexus_api.schemas import ModelIn, ModelOut, StageIn, VersionIn, VersionOut

router = APIRouter(prefix="/projects/{project_key}/models", tags=["models"])


def find_model(db, project: Project, model_key: str) -> Model:
    model = db.scalar(select(Model).where(Model.project_id == project.id, Model.key == model_key))
    if model is None:
        raise fail(404, "not-found", "There is no such model in this project.")
    return model


@router.get("", response_model=list[ModelOut])
def list_models(project: Viewable, db: Db):
    return db.scalars(
        select(Model).where(Model.project_id == project.id).order_by(Model.name)
    ).all()


@router.post("", response_model=ModelOut, status_code=status.HTTP_201_CREATED)
def register_model(body: ModelIn, project: Editable, db: Db, caller: Caller):
    """Register a model. It starts with version 1, in development."""
    kpi_registry.discover()
    if body.model_type not in kpi_registry.MODEL_TYPES:
        raise fail(422, "unknown-model-type", f"There is no model type '{body.model_type}'.")
    if db.scalar(select(Model).where(Model.project_id == project.id, Model.key == body.key)):
        raise fail(409, "key-taken", "This project already has a model with that identifier.")
    model = Model(
        project_id=project.id,
        key=body.key,
        name=body.name.strip(),
        model_type=body.model_type,
        description=body.description.strip(),
        created_by=caller.email,
    )
    model.versions.append(ModelVersion(version=1, created_by=caller.email))
    db.add(model)
    audit.record(
        db,
        caller.email,
        "model.registered",
        project=project,
        target=model.key,
        model_type=model.model_type,
    )
    db.commit()
    return model


@router.get("/{model_key}", response_model=ModelOut)
def get_model(model_key: str, project: Viewable, db: Db):
    return find_model(db, project, model_key)


@router.post(
    "/{model_key}/versions", response_model=VersionOut, status_code=status.HTTP_201_CREATED
)
def add_version(model_key: str, body: VersionIn, project: Editable, db: Db, caller: Caller):
    model = find_model(db, project, model_key)
    version = ModelVersion(
        version=(model.versions[-1].version + 1 if model.versions else 1),
        notes=body.notes.strip(),
        created_by=caller.email,
    )
    model.versions.append(version)
    audit.record(
        db,
        caller.email,
        "model.version-added",
        project=project,
        target=f"{model.key} v{version.version}",
    )
    db.commit()
    return version


@router.put("/{model_key}/versions/{version}/stage", response_model=VersionOut)
def set_stage(model_key: str, version: int, body: StageIn, project: Owned, db: Db, caller: Caller):
    """Move a version to another stage. Only a project owner may, and it is recorded.

    Putting a version in production retires the version that was there.
    """
    model = find_model(db, project, model_key)
    # Held, so two owners at once cannot leave two versions in production.
    db.execute(select(Model.id).where(Model.id == model.id).with_for_update())
    held = select(ModelVersion).where(ModelVersion.model_id == model.id)
    db.scalars(held.execution_options(populate_existing=True)).all()
    chosen = next((v for v in model.versions if v.version == version), None)
    if chosen is None:
        raise fail(404, "not-found", "This model has no such version.")
    before = chosen.stage
    if body.stage == "production":
        production.check_approver(db, chosen, caller.email)
        for other in model.versions:
            if other.stage == "production" and other is not chosen:
                other.stage = "retired"
    chosen.stage = body.stage
    audit.record(
        db,
        caller.email,
        "model.stage-changed",
        project=project,
        target=f"{model.key} v{version}",
        before=before,
        after=body.stage,
    )
    db.commit()
    loop.wake.set()  # a version in production scores the customers at once
    return chosen
