"""The time written on records.

Sample projects need a past: ``pretend`` lets the seed write yesterday's runs with
yesterday's date. Sessions never use this clock, so nobody's sign-in can be extended.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import UTC, datetime

from nexus_api.config import get_settings

_pretended: ContextVar[datetime | None] = ContextVar("pretended_time", default=None)


def now() -> datetime:
    return _pretended.get() or datetime.now(UTC)


def aware(moment: datetime) -> datetime:
    """SQLite, used in tests, gives times back without their zone; they are in UTC."""
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


@contextmanager
def pretend(at: datetime) -> Iterator[None]:
    """Make ``now`` answer ``at``. Refused in production, where dates are evidence."""
    if get_settings().environment == "production":
        raise RuntimeError("the clock cannot be changed in production")
    if at.tzinfo is None:
        raise ValueError("give a time with its time zone")
    token = _pretended.set(at)
    try:
        yield
    finally:
        _pretended.reset(token)
