"""The adapter of ``Editors`` for the container beside Nexus: ``editor/`` has what is inside.

Everybody of this computer shares its VS Code, its terminal and the login of Kiro. That is right
for one person on their own computer, and never for a server: ``of`` does not allow it.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Sequence
from dataclasses import asdict
from typing import Any
from urllib.parse import urlencode

import httpx

from nexus_api.config import Settings
from nexus_api.making.editors import Bench, EditorsDown, Entrance, Unsaved

log = logging.getLogger(__name__)

OFF = "VS Code is not on. Try again in a moment, or use the simple editor."
MOST_WAIT = 20  # the door answers in 15 seconds or less


class OneEditor:
    def __init__(self, door: httpx.Client, screen: str, password: str) -> None:
        self.door, self.screen, self.password = door, screen.rstrip("/"), password

    @classmethod
    def of(cls, settings: Settings) -> OneEditor:
        if settings.environment != "local":
            raise RuntimeError("One VS Code for everybody is only for a computer, not a server.")
        door = httpx.Client(base_url=settings.editor_door, timeout=30)
        return cls(door, settings.editor_screen, settings.editor_password.get_secret_value())

    def open(self, bench: Bench, key: str, left: Sequence[Unsaved] = ()) -> Entrance:
        folder = self.leave(bench, key, left)
        to = urlencode({"to": f"/?{urlencode({'folder': folder})}"})
        return Entrance(f"{self.screen}/login?{to}", {"password": self.password})

    def leave(self, bench: Bench, key: str, left: Sequence[Unsaved]) -> str:
        """The folder with the files of the model, ready to be opened."""
        try:
            kept = json.dumps([asdict(one) for one in left])
            return self._ask("/open", bench, key=key, left=kept)["folder"]
        except (httpx.HTTPError, ValueError, KeyError) as no:
            raise EditorsDown(OFF) from no

    def settle(self, bench: Bench, *, to_train: bool = False) -> str | None:
        try:
            return self._ask("/settle", bench, to_train="yes" if to_train else "no")["why"]
        except (httpx.HTTPError, ValueError, KeyError) as no:
            # What Nexus has is what there is: nobody waits for a VS Code that is not there.
            log.warning("VS Code did not say whether everything is saved: %r", no)
            return None

    def _ask(self, path: str, bench: Bench, **more: str) -> dict[str, Any]:
        about = {"person": f"p{bench.person}", "project": bench.project, "model": bench.model}
        answer = self.door.post(
            path,
            json=about | more,
            headers={"X-Nexus-Door": self.password} if self.password else {},
            timeout=MOST_WAIT if path == "/settle" else self.door.timeout,
        )
        answer.raise_for_status()
        return answer.json()
