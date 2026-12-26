"""What the assistant may change for a person: only what that person created.

This is stricter than the screens on purpose. An owner of a project can stop anybody's run on the
screen of the pipeline, but never through the assistant. The rule is here, in code, so no sentence
written in a chat, a name or a note can get around it.

Everything is checked twice: when a change is proposed and again when it is confirmed.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from nexus_api.deps import ProjectAccess, fail
from nexus_api.models import Account, Pipeline, PipelineRun, Project, SavedComparison
from nexus_api.routers.comparisons import _find as find_comparison
from nexus_api.routers.pipelines import _find_run as find_run
from nexus_api.routers.pipelines import find_pipeline


def project(db: Session, caller: Account, key: str) -> Project:
    """A project that the person created and can still change."""
    found = ProjectAccess("editor")(key, db, caller)
    _must_be_theirs(found.created_by, caller, f"the project {found.name}")
    return found


def pipeline(db: Session, caller: Account, project_key: str, key: str) -> Pipeline:
    found = find_pipeline(db, project(db, caller, project_key), key)
    _must_be_theirs(found.created_by, caller, f"the pipeline {found.name}")
    return found


def run(db: Session, caller: Account, project_key: str, key: str, number: int) -> PipelineRun:
    """A run of their pipeline that nobody else started."""
    found = find_run(db, pipeline(db, caller, project_key, key), number)
    if found.requested_by:
        _must_be_theirs(found.requested_by, caller, f"run {number}")
    return found


def comparison(db: Session, caller: Account, project_key: str, number: int) -> SavedComparison:
    found = find_comparison(db, project(db, caller, project_key), number)
    _must_be_theirs(found.created_by, caller, f"the comparison {found.name}")
    return found


def is_theirs(created_by: str, caller: Account) -> bool:
    return created_by.lower() == caller.user_key


def _must_be_theirs(created_by: str, caller: Account, what: str) -> None:
    if not is_theirs(created_by, caller):
        message = (
            f"{created_by} created {what}. Through the assistant, people can only change what "
            "they created themselves."
        )
        raise fail(403, "not-yours", message)
