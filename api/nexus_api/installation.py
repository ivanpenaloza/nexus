"""What this database is for: local, dev or production.

The answer is written once, at the first start, and never changes. The database itself
refuses sample data unless the answer is local or dev (see migration 0002).
"""

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from nexus_api.config import get_settings
from nexus_api.models import Installation


def confirm(db: Session) -> str:
    """Remember the environment on the first start; refuse to run if it differs later."""
    wanted = get_settings().environment
    known = db.scalar(select(Installation.environment))
    if known is None:
        db.add(Installation(id=1, environment=wanted))
        try:
            db.commit()
            return wanted
        except IntegrityError:  # another process started at the same moment
            db.rollback()
            known = db.scalar(select(Installation.environment))
    if known != wanted:
        raise RuntimeError(
            f"This database belongs to '{known}' but NEXUS_ENVIRONMENT says '{wanted}'."
        )
    return known
