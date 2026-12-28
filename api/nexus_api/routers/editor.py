"""What VS Code asks of Nexus: the files of one model, and nothing else.

It comes with a key made for that (``making/editors.py``). The person is looked for in the project
each time, so nobody goes on writing after they are taken out of it.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from nexus_api.clock import aware, now
from nexus_api.deps import ROLES, Db, bearer_token, fail
from nexus_api.making import workspace
from nexus_api.models import (
    Account,
    AccountSession,
    EditorKey,
    Model,
    Project,
    ProjectMember,
    Workspace,
)
from nexus_api.security import token_digest

router = APIRouter(prefix="/editor", tags=["VS Code"])

Path = Annotated[str, Field(min_length=1, max_length=workspace.LONGEST_PATH)]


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
        "workspace": space.id,  # another one, when the model was made again with the same name
        "files": [{"path": file.path, "version": file.version} for file in space.files],
        "folders": workspace.folders_of(space),
    }


@router.get("/file")
def read_file(path: Path, key: Key, db: Db):
    file = next((one for one in _files(db, key).files if one.path == path), None)
    if file is None:
        raise fail(404, "not-found", "That is no longer there.")
    return {"path": file.path, "version": file.version, "text": file.text}


class FileIn(BaseModel):
    path: Path
    text: str
    version: int | None  # the one it was read with; none for a new file


@router.put("/file")
def save_file(body: FileIn, key: Key, db: Db):
    _, file = workspace.save(
        db, key.project, key.model, body.path, body.text, body.version, key.account.email
    )
    db.commit()
    return {"path": file.path, "version": file.version}


class RemoveIn(BaseModel):
    path: Path
    version: int  # the one that the person saw


@router.post("/remove")
def remove_file(body: RemoveIn, key: Key, db: Db):
    _, undo = workspace.remove(
        db, key.project, key.model, body.path, body.version, key.account.email
    )
    db.commit()
    return {"undo": undo}
