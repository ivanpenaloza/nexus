"""What VS Code asks of Nexus: the files and the trainings of one model, and nothing else.

It comes with a key made for that (``making/editors.py``). The person is looked for in the project
each time, so nobody goes on writing after they are taken out of it.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated

from fastapi import APIRouter, Depends

from nexus_api.clock import aware, now
from nexus_api.deps import ROLES, Db, bearer_token, fail
from nexus_api.making import loop, trainings, workspace
from nexus_api.models import (
    Account,
    AccountSession,
    EditorKey,
    Model,
    Project,
    ProjectMember,
    Workspace,
)
from nexus_api.routers.making import FileIn, Path, PlaceIn
from nexus_api.security import token_digest
from nexus_api.training import Source

router = APIRouter(prefix="/editor", tags=["VS Code"])


@dataclass(frozen=True)
class Opened:
    account: Account
    project: Project
    model: Model


def opened(db: Db, token: Annotated[str, Depends(bearer_token)]) -> Opened:
    key = db.get(EditorKey, token_digest(token))
    session = db.get(AccountSession, key.session_digest) if key else None
    if session is None or aware(session.expires_at) <= now():
        raise fail(401, "no-session", "Your session in Nexus ended.")
    model = db.get(Model, key.model_id)
    member = db.get(ProjectMember, (model.project_id, session.account_id)) if model else None
    if member is None or ROLES.index(member.role) < ROLES.index("editor"):
        raise fail(403, "not-allowed", "You can no longer change this model.")
    return Opened(session.account, db.get(Project, model.project_id), model)


Key = Annotated[Opened, Depends(opened)]


def _files(db: Db, key: Opened) -> Workspace:
    space = workspace.of(db, key.model)
    if space is None:
        raise fail(404, "not-found", "This model has no files yet.")
    return space


@router.get("/files")
def list_files(key: Key, db: Db):
    """Asked every second, so it says only the version of each file."""
    space = _files(db, key)
    return {
        "files": [{"path": file.path, "version": file.version} for file in space.files],
        "folders": workspace.folders_of(space),
    }


@router.get("/file")
def read_file(path: Path, key: Key, db: Db):
    file = next((one for one in _files(db, key).files if one.path == path), None)
    if file is None:
        raise fail(404, "not-found", "That is no longer there.")
    return {"path": file.path, "version": file.version, "text": file.text}


@router.put("/file")
def save_file(body: FileIn, key: Key, db: Db):
    _, file = workspace.save(
        db, key.project, key.model, body.path, body.text, body.version, key.account.email
    )
    db.commit()
    return {"path": file.path, "version": file.version}


class RemoveIn(PlaceIn):
    version: int  # the one that the person saw


@router.post("/remove")
def remove_file(body: RemoveIn, key: Key, db: Db):
    _, undo = workspace.remove(
        db, key.project, key.model, body.path, key.account.email, version=body.version
    )
    db.commit()
    return {"undo": undo}


@router.post("/trainings", status_code=201)
def train(key: Key, db: Db, source: Source):
    training = trainings.start(db, key.project, key.model, key.account.email, source)
    db.commit()
    loop.wake.set()
    return trainings.detail(training, can_edit=True)


@router.get("/trainings/{number}")
def one_training(number: str, key: Key, db: Db):
    return trainings.detail(trainings.find(db, key.model, number), can_edit=True)


@router.post("/trainings/{number}/stop")
def stop_training(number: str, key: Key, db: Db):
    training = trainings.find(db, key.model, number, lock=True)
    trainings.stop(db, key.project, key.model, training, key.account.email)
    db.commit()
    loop.wake.set()
    return trainings.detail(training, can_edit=True)
