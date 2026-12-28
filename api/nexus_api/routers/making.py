"""Making models: files, trainings, versions and production.

Shapes: portal/src/making/types.ts.
"""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from nexus_api import audit, emails
from nexus_api.deps import Caller, Db, Editable, Viewable, bearer_token, fail
from nexus_api.mail import Mail
from nexus_api.making import (
    editors,
    loop,
    production,
    scoring,
    system,
    trainings,
    versions,
    workspace,
)
from nexus_api.making.recipe import Kind, WrongRecipe
from nexus_api.making.recipe import read as read_recipe
from nexus_api.models import (
    Account,
    AccountSession,
    Model,
    ModelVersion,
    Project,
    ProjectMember,
)
from nexus_api.routers.registry import find_model
from nexus_api.security import token_digest
from nexus_api.training import Source

everything = APIRouter(prefix="/projects/{project_key}", tags=["making models"])
router = APIRouter(prefix="/projects/{project_key}/models/{model_key}", tags=["making models"])

Path = Annotated[str, Field(min_length=1, max_length=workspace.LONGEST_PATH)]


def _can_edit(db: Session, project: Project, caller: Account) -> bool:
    return db.get(ProjectMember, (project.id, caller.id)).role != "viewer"


def _version(model: Model, number: int) -> ModelVersion:
    found = next((v for v in model.versions if v.version == number), None)
    if found is None:
        raise fail(404, "not-found", "This model has no such version.")
    return found


@everything.get("/system")
def whole_system(project: Viewable, db: Db):
    """The process of the project, from the files to the scores, in numbers."""
    return system.out(db, project)


# Files ---------------------------------------------------------------


def _settle(
    db: Session, project: Project, model: Model, caller: Account, *, to_train: bool = False
) -> None:
    """What the person has just written in VS Code comes to Nexus before the files are used."""
    place = editors.get_editors()
    if place is None:
        return
    db.commit()  # VS Code saves with other connections, and nothing is held while it does
    why = place.settle(editors.Bench(caller.id, project.key, model.key), to_train=to_train)
    if why:
        raise fail(409, "not-saved", why)


@router.get("/workspace")
def see_files(model_key: str, project: Viewable, db: Db):
    model = find_model(db, project, model_key)
    return workspace.out(db, model, workspace.of(db, model))


@router.get("/workspace/state")
def see_state(model_key: str, project: Viewable, db: Db):
    """The same without the text of the files, to ask it often."""
    model = find_model(db, project, model_key)
    return workspace.state(db, model, workspace.of(db, model))


@router.post("/workspace", status_code=201)
def create_files(model_key: str, project: Editable, db: Db, caller: Caller):
    """The first files of a model, which work as they are."""
    model = find_model(db, project, model_key)
    space = workspace.create(db, project, model, caller.email)
    db.commit()
    return workspace.out(db, model, space)


class FileIn(BaseModel):
    path: Path
    text: str
    version: int | None  # the one it was read with; none for a new file


@router.put("/workspace/file")
def save_file(model_key: str, body: FileIn, project: Editable, db: Db, caller: Caller):
    model = find_model(db, project, model_key)
    space, file = workspace.save(
        db, project, model, body.path, body.text, body.version, caller.email
    )
    db.commit()
    files = workspace.texts(space)
    try:
        recipe = read_recipe(files, model.model_type)
    except WrongRecipe:
        recipe = None
    return {
        "path": file.path,
        "version": file.version,
        "kind": recipe.kind if recipe else "other",
        "train_file": recipe.train if recipe else None,
        "why_not": workspace.why_not(db, model, files),
    }


class PlaceIn(BaseModel):
    path: Path


class MoveIn(BaseModel):
    path: Path
    to: Path


@router.post("/workspace/folder")
def new_folder(model_key: str, body: PlaceIn, project: Editable, db: Db, caller: Caller):
    model = find_model(db, project, model_key)
    space = workspace.new_folder(db, project, model, body.path, caller.email)
    db.commit()
    return workspace.out(db, model, space)


@router.post("/workspace/move")
def move(model_key: str, body: MoveIn, project: Editable, db: Db, caller: Caller):
    """Another name or another folder, for a file or a folder with what is inside."""
    model = find_model(db, project, model_key)
    space = workspace.move(db, project, model, body.path, body.to, caller.email)
    db.commit()
    return workspace.out(db, model, space)


@router.post("/workspace/remove")
def remove(model_key: str, body: PlaceIn, project: Editable, db: Db, caller: Caller):
    model = find_model(db, project, model_key)
    space, undo = workspace.remove(db, project, model, body.path, caller.email)
    db.commit()
    return workspace.out(db, model, space, undo)


class CodeIn(BaseModel):
    code: str = Field(max_length=32)


@router.post("/workspace/restore")
def restore(model_key: str, body: CodeIn, project: Editable, db: Db, caller: Caller):
    """The files as they were before a change that took something away."""
    model = find_model(db, project, model_key)
    _settle(db, project, model, caller)
    space, undo = workspace.restore(db, project, model, body.code, caller.email)
    db.commit()
    return workspace.out(db, model, space, undo)


class KindIn(BaseModel):
    kind: Kind


@router.post("/workspace/kind")
def set_kind(model_key: str, body: KindIn, project: Editable, db: Db, caller: Caller):
    model = find_model(db, project, model_key)
    _settle(db, project, model, caller)
    space, undo = workspace.set_kind(db, project, model, body.kind, caller.email)
    db.commit()
    return workspace.out(db, model, space, undo)


class UnsavedIn(BaseModel):
    path: str = Field(max_length=400)
    text: str = Field(max_length=200_000)
    seen: float = 0


class OpeningIn(BaseModel):
    unsaved: list[UnsavedIn] = Field(default=[], max_length=20)


@router.post("/vscode")
def open_vscode(
    model_key: str,
    project: Editable,
    db: Db,
    caller: Caller,
    token: Annotated[str, Depends(bearer_token)],
    body: OpeningIn | None = None,
):
    """Leaves VS Code ready with the files of this model, and says how the browser goes in.

    ``unsaved`` is what a window had written when it lost its server.
    """
    model = find_model(db, project, model_key)
    place = editors.get_editors()
    if place is None:
        raise fail(404, "not-found", "This Nexus has no VS Code. Use the simple editor.")
    if workspace.of(db, model) is None:
        raise fail(409, "not-ready", "Create the files of this model first.")
    bench = editors.Bench(caller.id, project.key, model.key, token_digest(token))
    left = [editors.Unsaved(one.path, one.text, one.seen) for one in body.unsaved] if body else []
    mine = token_digest(token)
    db.commit()  # nothing is held while this waits for its turn, nor while VS Code gets ready
    try:
        with editors.one_at_a_time(mine, bench):
            session = db.get(AccountSession, mine)
            if session is None:  # they logged out in the meantime
                raise fail(401, "no-session", "Your session in Nexus ended.")
            key = editors.new_key(db, session, model)
            workspace.said_once(db, project, model, caller.email, "code.vscode-opened")
            db.commit()  # VS Code comes for the files with the key before this ends
            entrance = place.open(bench, key, left)
    except editors.EditorsDown as no:
        raise fail(503, "unavailable", str(no)) from no
    return {"address": entrance.address, "fields": dict(entrance.fields)}


# Trainings ---------------------------------------------------------------


@router.get("/trainings")
def list_trainings(model_key: str, project: Viewable, db: Db, caller: Caller, source: Source):
    model = find_model(db, project, model_key)
    can_edit = _can_edit(db, project, caller)
    return trainings.of_model(db, project, model, source, can_edit=can_edit)


class TrainIn(BaseModel):
    long: bool = False


@router.post("/trainings", status_code=201)
def train(
    model_key: str,
    project: Editable,
    db: Db,
    caller: Caller,
    source: Source,
    body: TrainIn | None = None,
):
    """Tries the files as they are now. The results are on validation records.

    A long one runs in a machine of its own, that goes on while the server is off.
    """
    model = find_model(db, project, model_key)
    _settle(db, project, model, caller, to_train=True)
    training = trainings.start(
        db, project, model, caller.email, source, long=body is not None and body.long
    )
    db.commit()
    loop.wake.set()
    return trainings.detail(training, can_edit=True)


@router.get("/trainings/{key}")
def one_training(
    model_key: str, key: str, project: Viewable, db: Db, caller: Caller, source: Source
):
    model = find_model(db, project, model_key)
    if not key.isdigit() or len(key) > 9:
        return trainings.recorded_detail(project, model, source, key)
    training = trainings.find(db, model, key)
    return trainings.detail(training, can_edit=_can_edit(db, project, caller))


@router.post("/trainings/{key}/stop")
def stop_training(model_key: str, key: str, project: Editable, db: Db, caller: Caller):
    model = find_model(db, project, model_key)
    training = trainings.find(db, model, key, lock=True)
    trainings.stop(db, project, model, training, caller.email)
    db.commit()
    loop.wake.set()
    return trainings.detail(training, can_edit=True)


@router.post("/trainings/{key}/open-code")
def open_code(model_key: str, key: str, project: Editable, db: Db, caller: Caller):
    """The files exactly as they were in a training. Those of now are kept, to go back."""
    model = find_model(db, project, model_key)
    training = trainings.find(db, model, key)
    _settle(db, project, model, caller)
    files, folders = dict(training.files), list(training.folders)
    space, undo = workspace.replace(
        db,
        project,
        model,
        lambda _: (files, folders),
        caller.email,
        "code.opened",
        run=training.number,
    )
    db.commit()
    return workspace.out(db, model, space, undo)


class NotesIn(BaseModel):
    notes: str = Field(default="", max_length=2000)


@router.post("/trainings/{key}/version", status_code=202)
def make_version(
    model_key: str, key: str, body: NotesIn, project: Editable, db: Db, caller: Caller
):
    """Nexus scores the test records and measures them. A version is made if the limits are met."""
    model = find_model(db, project, model_key)
    training = trainings.find(db, model, key, lock=True)
    versions.start(db, project, model, training, body.notes, caller.email)
    db.commit()
    loop.wake.set()
    return trainings.detail(training, can_edit=True)


# Production ---------------------------------------------------------------


@router.get("/production")
def see_production(
    model_key: str, project: Viewable, db: Db, source: Source, version: int | None = None
):
    model = find_model(db, project, model_key)
    return production.out(db, project, model, source, version)


class OwnerIn(BaseModel):
    owner: str = Field(max_length=254)


@router.post("/versions/{version}/ask")
def ask_for_production(
    model_key: str,
    version: int,
    body: OwnerIn,
    project: Editable,
    db: Db,
    caller: Caller,
    source: Source,
    mailer: Mail,
):
    """Asks an owner to put a version in production. Only they can do it."""
    model = find_model(db, project, model_key)
    chosen, owner = _version(model, version), emails.tidy(body.owner)
    production.ask(db, project, model, chosen, owner, caller.email, mailer)
    db.commit()
    return production.out(db, project, model, source, None)


class VersionNumber(BaseModel):
    version: int


class CustomerIn(VersionNumber):
    customer: str = Field(min_length=1, max_length=200)


@router.post("/scorings", status_code=202)
def score_everyone(model_key: str, body: VersionNumber, project: Editable, db: Db, caller: Caller):
    """Every customer of the newest day. The scores go to gold."""
    model = find_model(db, project, model_key)
    made = scoring.ask(db, _version(model, body.version), caller.email)
    db.commit()
    loop.wake.set()
    return scoring.out(made)


@router.post("/score")
def score_customer(
    model_key: str, body: CustomerIn, project: Editable, db: Db, caller: Caller
) -> dict[str, Any]:
    """The probability of one customer, now. It is about one record, so only editors can ask."""
    model = find_model(db, project, model_key)
    version = _version(model, body.version)
    # Written before the answer goes out, so nobody sees a customer without it being known.
    target = f"{model.key} v{version.version}"
    audit.record(db, caller.email, "customer.scored", project=project, target=target)
    db.commit()
    return scoring.one_customer(db, version, body.customer) | {"version": body.version}


@router.post("/score/some-customer")
def some_customer(model_key: str, body: VersionNumber, project: Editable, db: Db):
    """The code of one that exists, to try with."""
    model = find_model(db, project, model_key)
    return {"customer": scoring.some_customer(db, _version(model, body.version))}
