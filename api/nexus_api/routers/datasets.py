"""The data of a project: bronze as it arrived, silver clean, gold ready to use.

Shapes: portal/src/data/types.ts.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, UploadFile
from nexus_blocks import files, lake
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from nexus_api import audit, tables
from nexus_api.deps import Caller, Db, Editable, Viewable, fail
from nexus_api.models import Dataset, Project
from nexus_api.pipelines import datasets, sync
from nexus_api.routers.pipelines import first_rows
from nexus_api.routers.registry import find_model

router = APIRouter(prefix="/projects/{project_key}", tags=["data"])

HIDDEN = "hidden"
Percent = Annotated[float, Field(ge=0, le=100)]


def _detail(db: Session, project: Project, dataset: Dataset) -> dict[str, Any]:
    return tables.detail(db, dataset, datasets.tables_of(db, project.id))


def _saved(db: Session, project: Project, dataset: Dataset) -> dict[str, Any]:
    """Everything is written down at once, and the loop is told that there is something to do."""
    db.commit()
    sync.wake.set()
    return _detail(db, project, dataset)


@router.get("/datasets")
def list_datasets(project: Viewable, db: Db):
    """Every table of the project, and the buckets where the levels are."""
    found = datasets.tables_of(db, project.id)
    return {
        "buckets": {name: lake.bucket(name) for name in ("bronze", "silver", "gold", "ml")},
        "tables": [tables.out(db, dataset, found) for dataset in found.values()],
    }


@router.post("/datasets/look")
def look_at_file(file: UploadFile, project: Editable):
    """What the columns of a file seem to be, before creating its table. Nothing is kept."""
    return tables.look(file.file, file.filename or "file")


class TableIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    rules: dict[str, Any]


@router.post("/datasets", status_code=201)
def create_dataset(body: TableIn, project: Editable, db: Db, caller: Caller):
    rules = tables.rules_of(body.rules)
    dataset = tables.create(db, project, body.name, body.description, rules, caller.email)
    return _saved(db, project, dataset)


class JoinedIn(BaseModel):
    table: str
    columns: list[str] = Field(default=[], max_length=500)
    within: int | None = Field(default=None, ge=0, le=3650)


class Joined(BaseModel):
    base: str
    columns: list[str] = Field(default=[], max_length=500)
    tables: list[JoinedIn] = Field(default=[], max_length=20)
    least_found: Percent = 50


class SharedIn(Joined):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)


@router.post("/shared-tables", status_code=201)
def create_shared_table(body: SharedIn, project: Editable, db: Db, caller: Caller):
    """A table in gold, made from clean ones and made again when they change."""
    about = body.model_dump(include={"base", "columns", "tables", "least_found"})
    dataset = tables.create_shared(db, project, body.name, body.description, about, caller.email)
    return _saved(db, project, dataset)


class TrainingIn(BaseModel):
    model: str
    features: str
    outcomes: str
    test_share: float = Field(default=20, ge=5, le=50)
    test_customers: float = Field(default=25, ge=5, le=50)
    validation_share: float = Field(default=15, ge=5, le=50)
    most_without: Percent = 2


class SharedChange(Joined):
    then_prepare: TrainingIn | None = None


@router.put("/shared-tables/{table_key}")
def change_shared_table(
    table_key: str, body: SharedChange, project: Editable, db: Db, caller: Caller
):
    """Other sources or features. The training set that follows is made by itself."""
    dataset = tables.find(db, project, table_key)
    then = None
    if asked := body.then_prepare:
        if asked.features != dataset.key:
            raise fail(422, "bad-tables", "The training set must use this same table.")
        model = find_model(db, project, asked.model)
        then = model, asked.model_dump(exclude={"model"})
    about = body.model_dump(exclude={"then_prepare"})
    tables.change_shared(db, project, dataset, about, then, caller.email)
    return _saved(db, project, dataset)


@router.post("/training-sets", status_code=201)
def prepare_training_set(body: TrainingIn, project: Editable, db: Db, caller: Caller):
    model = find_model(db, project, body.model)
    about = body.model_dump(exclude={"model"})
    return _saved(db, project, tables.prepare_training(db, project, model, about, caller.email))


@router.get("/datasets/{table_key}")
def one_dataset(table_key: str, project: Viewable, db: Db):
    return _detail(db, project, tables.find(db, project, table_key))


@router.put("/datasets/{table_key}/rules")
def change_rules(table_key: str, body: dict[str, Any], project: Editable, db: Db, caller: Caller):
    dataset = tables.find(db, project, table_key)
    tables.change_rules(db, dataset, tables.rules_of(body), caller.email)
    return _saved(db, project, dataset)


@router.post("/datasets/{table_key}/versions", status_code=201)
def upload_version(table_key: str, file: UploadFile, project: Editable, db: Db, caller: Caller):
    """Keeps a file in bronze. Nexus cleans it, and then makes what is made from it."""
    dataset = tables.find(db, project, table_key)
    tables.upload(db, dataset, file.file, file.filename or "file", caller.email)
    return _saved(db, project, dataset)


@router.post("/datasets/{table_key}/versions/{number}/again", status_code=201)
def use_new_rules(table_key: str, number: int, project: Editable, db: Db, caller: Caller):
    """The same file as a new version, with the rules that the table has now."""
    dataset = tables.find(db, project, table_key)
    tables.again(db, dataset, number, caller.email)
    return _saved(db, project, dataset)


@router.get("/datasets/{table_key}/versions/{number}/records")
def records(
    table_key: str,
    number: int,
    layer: Literal["quarantine", "silver", "gold", "training"],
    project: Editable,
    db: Db,
    caller: Caller,
    split: Literal["train", "validation", "test"] = "train",
):
    """The first rows. They are single records, so only editors see them.

    The rows of a file as it arrived have real ids, so of them only the bad ones can be seen, with
    the columns that say who a customer is hidden: the number of the row is enough to find it.
    """
    dataset = tables.find(db, project, table_key)
    level = "bronze" if layer == "quarantine" else layer
    version = next((v for v in dataset.versions if (v.layer, v.number) == (level, number)), None)
    folder = version and version.address
    if version and layer == "quarantine":
        folder = (version.detail.get("quarantine") or {}).get("address")
    if not folder:
        raise fail(404, "not-found", "There are no such records.")
    path = files.root() / folder / (lake.split_file(split) if layer == "training" else lake.PART)
    if not path.is_file():
        raise fail(404, "not-found", "The file of this table is no longer there.")
    columns, rows = first_rows(path)
    if layer == "quarantine":
        known = {c["name"]: c["kind"] for c in version.rules["columns"]}
        shown = [known.get(name, "personal") not in ("id", "personal") for name in columns]
        shown[:2] = [True, True]  # the number of the row and the reasons, which Nexus wrote
        rows = [
            [
                value if see or value is None else HIDDEN
                for see, value in zip(shown, row, strict=True)
            ]
            for row in rows
        ]
    target = f"{dataset.name}, version {number} in {layer}"
    audit.record(db, caller.email, "records.opened", project=project, target=target)
    db.commit()
    total = version.rows
    if layer == "quarantine":
        total = version.detail["quarantine"]["rows"]
    elif layer == "training":
        total = version.detail["parts"][split]["rows"]
    return {"columns": columns, "rows": rows, "total": total}
