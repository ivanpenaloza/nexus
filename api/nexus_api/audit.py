from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any

from sqlalchemy.orm import Session

from nexus_api.models import AuditRecord, Project

_through: ContextVar[str | None] = ContextVar("through", default=None)


@contextmanager
def through(what: str) -> Iterator[None]:
    """The lines written inside also say that the person did it through this."""
    token = _through.set(what)
    try:
        yield
    finally:
        _through.reset(token)


def record(
    db: Session,
    user_name: str,
    action: str,
    *,
    project: Project | None = None,
    target: str = "",
    **detail: Any,
) -> None:
    """Add one line to the activity log, in the same transaction as the change."""
    if _through.get():
        detail = {**detail, "through": _through.get()}
    db.add(
        AuditRecord(
            user_name=user_name,
            action=action,
            project_id=project.id if project else None,
            target=target,
            detail=detail,
        )
    )
