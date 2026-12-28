"""VS Code in the browser. Nexus only knows this port; where each one runs is an adapter.

Today it is one container beside Nexus (``one_editor``), for the people of one computer. In
Kubernetes each person has their own: write a class with the methods of ``Editors``, choose it in
``_connect`` and add it to ``tests/test_editors_contract.py``.
"""

from __future__ import annotations

import logging
import secrets
import threading
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from functools import lru_cache
from typing import Protocol

from sqlalchemy import delete
from sqlalchemy.orm import Session

from nexus_api.config import get_settings
from nexus_api.models import AccountSession, EditorKey, Model
from nexus_api.security import token_digest

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Bench:
    """The files of one model, for one person."""

    person: int
    project: str
    model: str


@dataclass(frozen=True)
class Unsaved:
    """What a window of VS Code had not saved when it lost its server."""

    path: str
    text: str
    seen: float  # when the file was written, as that window knew it, in milliseconds


@dataclass(frozen=True)
class Entrance:
    """The browser goes in by sending these fields, as a form, to this address."""

    address: str
    fields: Mapping[str, str]


class EditorsDown(Exception):
    """VS Code is not on, or could not get ready."""


class Editors(Protocol):
    def open(self, bench: Bench, key: str, left: Sequence[Unsaved] = ()) -> Entrance:
        """Leaves VS Code ready, with the files inside. With the key it reads and saves them in
        Nexus (``routers/editor.py``). Raises ``EditorsDown``.

        What was ``left`` goes in its file. If the file changed since, the person chooses."""

    def settle(self, bench: Bench, *, to_train: bool = False) -> str | None:
        """Leaves in Nexus what this person has written in VS Code, also what is not saved there.

        To train, it also answers why when Nexus refuses code, or when VS Code did not say that it
        saved. A result that is not code, as a picture, stays only there and stops nothing. Any
        other change stops only for text that it would write over.

        Answers why when it could not, in words for the person. Without a window open, or when
        VS Code is not on, there is nothing to wait for: it answers None and never raises."""


# Few on purpose: two models that share one only wait for each other a moment.
_TURNS = [threading.Lock() for _ in range(32)]
MOST_TURN = 10.0  # seconds; an opening takes less than one, unless VS Code does not answer


@contextmanager
def one_at_a_time(*whose: object) -> Iterator[None]:
    """Each opening closes the key of the one before. Two at once, as when the page is loaded twice,
    would leave VS Code with a key that is already closed. Raises ``EditorsDown``.

    Who waits here must hold no connection to the database, or the others would have none."""
    turn = _TURNS[hash(whose) % len(_TURNS)]
    if not turn.acquire(timeout=MOST_TURN):
        raise EditorsDown("VS Code is still opening. Try again in a moment.")
    try:
        yield
    finally:
        turn.release()


def new_key(db: Session, session: AccountSession, model: Model) -> str:
    """Opens only the files of one model, and only while the session lasts.

    It is not the key of the session, because the code of people can read it.
    """
    mine = EditorKey.session_digest == session.token_digest
    db.execute(delete(EditorKey).where(mine, EditorKey.model_id == model.id))
    key = secrets.token_urlsafe(32)
    db.add(
        EditorKey(digest=token_digest(key), session_digest=session.token_digest, model_id=model.id)
    )
    return key


def get_editors() -> Editors | None:
    """None when this installation has no VS Code."""
    return _connect()


@lru_cache
def _connect() -> Editors | None:
    settings = get_settings()
    if not settings.editor_door:
        return None
    from nexus_api.making.one_editor import OneEditor

    try:
        return OneEditor.of(settings)
    except RuntimeError as no:
        log.warning("%s Models use the simple editor.", no)
        return None
