from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_api.db import get_db
from nexus_api.models import Account, AccountSession, Project, ProjectMember
from nexus_api.security import token_digest

Db = Annotated[Session, Depends(get_db)]

ROLES = ("viewer", "editor", "owner")  # each role can do what the ones before it can


def fail(code: int, error: str, message: str) -> HTTPException:
    return HTTPException(code, detail={"error": error, "message": message})


def bearer_token(authorization: Annotated[str | None, Header()] = None) -> str:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise fail(status.HTTP_401_UNAUTHORIZED, "no-session", "Log in to continue.")
    return token


def current_account(db: Db, token: Annotated[str, Depends(bearer_token)]) -> Account:
    session = db.get(AccountSession, token_digest(token))
    expires = session.expires_at if session else None
    if expires is not None and expires.tzinfo is None:
        expires = expires.replace(tzinfo=UTC)  # SQLite returns naive datetimes
    if session is None or expires <= datetime.now(UTC):
        raise fail(status.HTTP_401_UNAUTHORIZED, "no-session", "Log in to continue.")
    return session.account


Caller = Annotated[Account, Depends(current_account)]


class ProjectAccess:
    """Loads the project in the path and checks the caller's role in it."""

    def __init__(self, minimum: str = "viewer") -> None:
        self.minimum = minimum

    def __call__(self, project_key: str, db: Db, caller: Caller) -> Project:
        project = db.scalar(select(Project).where(Project.key == project_key))
        if project is None:
            raise fail(status.HTTP_404_NOT_FOUND, "not-found", "There is no such project.")
        member = db.get(ProjectMember, (project.id, caller.id))
        if member is None:
            raise fail(
                status.HTTP_403_FORBIDDEN, "not-a-member", "You are not a member of this project."
            )
        if ROLES.index(member.role) < ROLES.index(self.minimum):
            raise fail(
                status.HTTP_403_FORBIDDEN,
                "not-allowed",
                f"Your role in this project is {member.role}; this needs {self.minimum}.",
            )
        return project


Viewable = Annotated[Project, Depends(ProjectAccess("viewer"))]
Editable = Annotated[Project, Depends(ProjectAccess("editor"))]
Owned = Annotated[Project, Depends(ProjectAccess("owner"))]
