"""VS Code in the browser. Nexus only knows this port; where each one runs is an adapter.

Today it is one container beside Nexus (``one_editor``), for the people of one computer. In
Kubernetes each person has their own: write a class with the methods of ``Editors``, choose it in
``_connect`` and add it to ``tests/test_editors_contract.py``.
"""

from __future__ import annotations

import secrets
from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache
from typing import Protocol

from sqlalchemy import delete
from sqlalchemy.orm import Session

from nexus_api.config import get_settings
from nexus_api.models import AccountSession, EditorKey, Model
from nexus_api.security import token_digest


@dataclass(frozen=True)
class Bench:
    """The files of one model, for one person."""

    person: int
    project: str
    model: str


@dataclass(frozen=True)
class Entrance:
    """The browser goes in by sending these fields, as a form, to this address."""

    address: str
    fields: Mapping[str, str]


class EditorsDown(Exception):
    """VS Code is not on, or could not get ready."""


class Editors(Protocol):
    def open(self, bench: Bench, key: str) -> Entrance:
        """Leaves VS Code ready, with the files inside. With the key it reads and saves them in
        Nexus (``routers/editor.py``). Raises ``EditorsDown``."""


def new_key(db: Session, session: AccountSession, model: Model) -> str:
    """Opens only the files and the trainings of one model, and only while the session lasts.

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

    return OneEditor.of(settings)
