"""The files of a model: how they are kept, and which names they can have.

Everybody of the project works on the same files. Each file knows its version, so nobody writes
over what another person has just saved without being told.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from datetime import timedelta
from typing import Any
from uuid import uuid4

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from nexus_api import audit
from nexus_api.clock import aware, now
from nexus_api.deps import fail
from nexus_api.making import editors, jobs, recipe, starter, training_sets
from nexus_api.making.recipe import Kind, Recipe, WrongRecipe
from nexus_api.models import (
    AuditRecord,
    DatasetVersion,
    Model,
    Project,
    Workspace,
    WorkspaceCopy,
    WorkspaceFile,
)

PART = re.compile(r"^[A-Za-z0-9_.-]+$")
LONGEST_PATH, MOST_FILES, MOST_FOLDERS = 160, 200, 200
LARGEST_FILE, LARGEST_ALL = 200_000, 2_000_000
MOST_COPIES = 20
SAY_AGAIN = timedelta(minutes=30)  # saving is by itself, so the activity says it once in a while
TOGETHER = timedelta(seconds=30)  # files that go away one after another went together

Files = dict[str, str]


# Reading ---------------------------------------------------------------


def of(db: Session, model: Model, *, lock: bool = False) -> Workspace | None:
    asked = select(Workspace).where(Workspace.model_id == model.id)
    if lock:
        asked = asked.with_for_update().execution_options(populate_existing=True)
    return db.scalar(asked)


def _to_change(db: Session, model: Model) -> Workspace:
    """Held until the end of the transaction, so two changes go one after the other."""
    found = of(db, model, lock=True)
    if found is None:
        raise fail(404, "not-found", "This model has no files yet.")
    db.refresh(found, ["files"])
    return found


def texts(space: Workspace) -> Files:
    return {file.path: file.text for file in space.files}


def folders_of(space: Workspace) -> list[str]:
    inside = {above for file in space.files for above in _above(file.path)}
    named = {above for folder in space.folders for above in [folder, *_above(folder)]}
    return sorted(inside | named)


def _above(path: str) -> list[str]:
    parts = path.split("/")[:-1]
    return ["/".join(parts[:end]) for end in range(1, len(parts) + 1)]


def why_not(db: Session, model: Model, files: Files | None) -> str | None:
    """Why this model cannot train now, in words for the person."""
    try:
        ready(db, model, files)
    except WrongRecipe as no:
        return str(no)
    return None


def ready(
    db: Session, model: Model, files: Files | None
) -> tuple[Recipe | None, DatasetVersion, list[str]]:
    """What a training needs. Without files, only what is needed to create them."""
    if model.model_type != "binary":
        raise WrongRecipe(
            "The editor makes models that answer yes or no. For other kinds of model, add a "
            "version and evaluate its records."
        )
    found = recipe.read(files, model.model_type) if files is not None else None
    version = training_sets.version_of(db, model, found.number if found else None)
    if version is None:
        if found and found.number:
            raise WrongRecipe(f"{recipe.FILE} asks for a training set that does not exist.")
        raise WrongRecipe("This model has no training set yet. Prepare it in Data and features.")
    runner = jobs.get_runner()
    libraries = runner.libraries() if runner else None
    if libraries is None:
        raise WrongRecipe("The place where the code runs is not on. Try again in a moment.")
    return found, version, libraries


def state(db: Session, model: Model, space: Workspace | None) -> dict[str, Any]:
    """How the files are, without their text: a page can ask it every few seconds."""
    files = texts(space) if space else None
    return _state(db, model, files, _recipe(model, files))


def _recipe(model: Model, files: Files | None) -> Recipe | None:
    try:
        return recipe.read(files, model.model_type) if files is not None else None
    except WrongRecipe:
        return None


def _state(db: Session, model: Model, files: Files | None, found: Recipe | None) -> dict[str, Any]:
    runner = jobs.get_runner()
    return {
        "exists": files is not None,
        "kind": found.kind if found else "trees" if files is None else "other",
        "train_file": found.train if found else None,
        "why_not": why_not(db, model, files),
        "libraries": (runner.libraries() if runner else None) or [],
        "has_vscode": editors.get_editors() is not None,
    }


def out(db: Session, model: Model, space: Workspace | None, undo: str | None = None):
    files = texts(space) if space else None
    found = _recipe(model, files)
    version = training_sets.version_of(db, model, found.number if found else None)
    return _state(db, model, files, found) | {
        "files": [
            {"path": file.path, "text": file.text, "version": file.version}
            for file in sorted(space.files, key=lambda f: f.path)
        ]
        if space
        else [],
        "folders": folders_of(space) if space else [],
        "training_set": training_sets.used(db, version) if version else None,
        "undo": undo,
    }


# Changing ---------------------------------------------------------------


def create(db: Session, project: Project, model: Model, by: str) -> Workspace:
    if of(db, model) is not None:
        raise fail(409, "already-there", "This model already has its files.")
    try:
        _, version, libraries = ready(db, model, None)
        made = training_sets.opened(version)
    except (WrongRecipe, training_sets.NotUsable) as no:
        raise fail(409, "not-ready", str(no)) from no
    columns = training_sets.features(made, only_numbers=True)
    answer = training_sets.names(made)[2]
    space = Workspace(model_id=model.id, folders=[], changes=0, created_by=by)
    db.add(space)
    _write(space, starter.files(model.name, model.description, columns, answer, libraries), by)
    db.flush()
    _said(db, project, model, by, "code.created")
    return space


def check_name(path: str) -> str:
    parts = path.split("/")
    if len(path) > LONGEST_PATH:
        raise fail(422, "bad-name", "That name is too long.")
    if not all(PART.match(part) and part.strip(".") for part in parts):
        raise fail(422, "bad-name", "Use letters, numbers, . - and _ in names.")
    return path


def _check_place(space: Workspace, path: str) -> None:
    """Nothing is there yet, and what is above it is not a file."""
    files, folders = {file.path for file in space.files}, set(folders_of(space))
    if path in files or path in folders:
        raise fail(409, "name-taken", "That name is already used here.")
    if above := next((one for one in _above(path) if one in files), None):
        raise fail(422, "bad-name", f"{above} is a file.")


def _check_size(space: Workspace) -> None:
    sizes = [len(file.text.encode()) for file in space.files]
    if max(sizes, default=0) > LARGEST_FILE:
        raise fail(413, "too-large", f"A file can have up to {LARGEST_FILE // 1000} KB.")
    if len(sizes) > MOST_FILES or sum(sizes) > LARGEST_ALL or len(space.folders) > MOST_FOLDERS:
        raise fail(413, "too-large", "These are too many files. They are only for code.")


def _next(space: Workspace) -> int:
    space.changes += 1
    return space.changes


def _write(space: Workspace, files: Files, by: str) -> None:
    """These and no others. A file that is equal keeps its version."""
    there = {file.path: file for file in space.files}
    for path, file in there.items():
        if path not in files:
            space.files.remove(file)
    for path, text in files.items():
        file = there.get(path)
        if file is None:
            space.files.append(
                WorkspaceFile(path=path, text=text, version=_next(space), changed_by=by)
            )
        elif file.text != text:
            _put(space, file, text, by)


def _put(space: Workspace, file: WorkspaceFile, text: str, by: str) -> None:
    file.text, file.version = text, _next(space)
    file.changed_by, file.changed_at = by, now()


def save(
    db: Session, project: Project, model: Model, path: str, text: str, version: int | None, by: str
) -> tuple[Workspace, WorkspaceFile]:
    space = _to_change(db, model)
    if "\x00" in text:
        raise fail(422, "not-text", "Only files with text can be here.")
    file = next((file for file in space.files if file.path == path), None)
    if version is not None and file is not None and file.text == text:
        # Sent again because the answer was lost on the way: it is already there.
        return space, file
    if version is None:
        _check_place(space, check_name(path))
        file = WorkspaceFile(path=path, text=text, version=_next(space), changed_by=by)
        space.files.append(file)
        _said(db, project, model, by, "code.file-added", file=path)
    elif file is None:
        raise fail(409, "file-gone", "Someone deleted this file or gave it another name.")
    elif file.version != version:
        raise fail(409, "changed", f"{file.changed_by} saved this file after you opened it.")
    else:
        _put(space, file, text, by)
        said_once(db, project, model, by, "code.changed")
    _check_size(space)
    db.flush()
    return space, file


def new_folder(db: Session, project: Project, model: Model, path: str, by: str) -> Workspace:
    space = _to_change(db, model)
    _check_place(space, check_name(path))
    space.folders = sorted({*space.folders, path})
    _check_size(space)
    _said(db, project, model, by, "code.folder-added", folder=path)
    return space


def move(db: Session, project: Project, model: Model, path: str, to: str, by: str) -> Workspace:
    """Another name or place, for a file or for a folder with everything inside."""
    space = _to_change(db, model)
    _check_there(space, path)
    if to == path:
        return space
    check_name(to)
    if to.startswith(f"{path}/"):
        raise fail(422, "bad-name", "A folder cannot go inside itself.")
    _check_place(space, to)

    def moved(one: str) -> str:
        return to + one[len(path) :] if one == path or one.startswith(f"{path}/") else one

    files = {moved(file.path): file.text for file in space.files}
    for name in files:
        check_name(name)
    folders = {moved(folder) for folder in folders_of(space)}
    _write(space, files, by)
    space.folders = sorted(folders)
    _said(db, project, model, by, "code.moved", what=path, to=to)
    db.flush()
    return space


def remove(
    db: Session, project: Project, model: Model, path: str, by: str, version: int | None = None
) -> tuple[Workspace, str]:
    """With a version, only that file and only if nobody changed it since."""
    space = _to_change(db, model)
    _check_there(space, path)
    if version is not None and version not in [f.version for f in space.files if f.path == path]:
        raise fail(409, "changed", "Someone saved this file after you opened it.")

    def stays(one: str) -> bool:
        return one != path and not one.startswith(f"{path}/")

    files = {name: text for name, text in texts(space).items() if stays(name)}
    if not files:
        raise fail(409, "last-file", "A model needs one file or more.")
    code = (_same_copy(db, space, by, path) if version else None) or keep_copy(db, space, by)
    known = folders_of(space)
    if version is not None:
        # In VS Code the folder went away with its last file. One that stayed here could not be
        # seen nor deleted from there.
        used = {above for name in files for above in _above(name)}
        known = [one for one in space.folders if one in used or one not in _above(path)]
    folders = [folder for folder in known if stays(folder)]
    _write(space, files, by)
    space.folders = folders
    _said(db, project, model, by, "code.removed", what=path)
    db.flush()
    return space, code


def _same_copy(db: Session, space: Workspace, by: str, path: str) -> str | None:
    """VS Code deletes a folder file by file. One copy is enough for all of them, or the copies
    that undo other things would be pushed out."""
    last = db.scalar(
        select(WorkspaceCopy)
        .where(WorkspaceCopy.workspace_id == space.id)
        .order_by(WorkspaceCopy.id.desc())
        .limit(1)
    )
    if last is None or last.created_by != by or now() - aware(last.created_at) > TOGETHER:
        return None
    return last.code if last.files.get(path) == texts(space)[path] else None


def _check_there(space: Workspace, path: str) -> None:
    if path not in {file.path for file in space.files} and path not in folders_of(space):
        raise fail(404, "not-found", "That is no longer there.")


def replace(
    db: Session,
    project: Project,
    model: Model,
    change: Callable[[Files], tuple[Files, list[str] | None]],
    by: str,
    action: str,
    **detail: Any,
) -> tuple[Workspace, str]:
    """Many files at once, after keeping a copy of those of now."""
    space = _to_change(db, model)
    code = keep_copy(db, space, by)
    files, folders = change(texts(space))
    _write(space, files, by)
    if folders is not None:
        space.folders = folders
    _said(db, project, model, by, action, **detail)
    db.flush()
    return space, code


def restore(
    db: Session, project: Project, model: Model, code: str, by: str
) -> tuple[Workspace, str]:
    space = _to_change(db, model)
    copy = db.scalar(
        select(WorkspaceCopy).where(
            WorkspaceCopy.workspace_id == space.id, WorkspaceCopy.code == code
        )
    )
    if copy is None:
        raise fail(404, "not-found", "That copy is no longer there.")
    files, folders = dict(copy.files), list(copy.folders)
    return replace(db, project, model, lambda _: (files, folders), by, "code.restored")


def set_kind(
    db: Session, project: Project, model: Model, kind: Kind, by: str
) -> tuple[Workspace, str]:
    """Only ``nexus.yaml`` changes, and a script that is not there comes back. The models from
    before PyTorch also need it in their ``uv.lock``."""

    def change(files: Files) -> tuple[Files, None]:
        try:
            before = recipe.read(files, model.model_type)
        except WrongRecipe:
            before = None
        made = starter.of_kind(kind, before)
        changed = {made.train: starter.CODE[kind]} | files | {recipe.FILE: recipe.write(made)}
        runner = jobs.get_runner()
        if kind == "pytorch" and "uv.lock" in files and runner:
            libraries = runner.libraries() or []
            changed["uv.lock"] = starter.with_library(files["uv.lock"], "torch", libraries)
        return changed, None

    return replace(db, project, model, change, by, "code.kind-chosen", kind=kind)


def keep_copy(db: Session, space: Workspace, by: str) -> str:
    code = uuid4().hex
    db.add(
        WorkspaceCopy(
            workspace_id=space.id,
            code=code,
            folders=folders_of(space),
            files=texts(space),
            created_by=by,
        )
    )
    db.flush()
    old = (
        select(WorkspaceCopy.id)
        .where(WorkspaceCopy.workspace_id == space.id)
        .order_by(WorkspaceCopy.id.desc())
        .offset(MOST_COPIES)
    )
    db.execute(delete(WorkspaceCopy).where(WorkspaceCopy.id.in_(db.scalars(old).all())))
    return code


def _said(db: Session, project: Project, model: Model, by: str, action: str, **detail: Any):
    audit.record(db, by, action, project=project, target=model.key, **detail)


def said_once(db: Session, project: Project, model: Model, by: str, action: str) -> None:
    last = db.scalar(
        select(AuditRecord)
        .where(AuditRecord.project_id == project.id, AuditRecord.user_name == by)
        .where(AuditRecord.action == action, AuditRecord.target == model.key)
        .order_by(AuditRecord.id.desc())
        .limit(1)
    )
    if last is None or now() - aware(last.at) > SAY_AGAIN:
        _said(db, project, model, by, action)
