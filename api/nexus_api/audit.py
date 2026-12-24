from typing import Any

from sqlalchemy.orm import Session

from nexus_api.models import AuditRecord, Project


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
    db.add(
        AuditRecord(
            user_name=user_name,
            action=action,
            project_id=project.id if project else None,
            target=target,
            detail=detail,
        )
    )
