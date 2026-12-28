"""The adapter of ``Editors`` for the container beside Nexus: ``editor/`` has what is inside.

Everybody of this computer shares its VS Code, its terminal and the login of Kiro. That is right
for one person on their own computer, and never for a server: ``of`` does not allow it.
"""

from __future__ import annotations

from urllib.parse import urlencode

import httpx

from nexus_api.config import Settings
from nexus_api.making.editors import Bench, EditorsDown, Entrance

OFF = "VS Code is not on. Try again in a moment, or use the editor of Nexus."


class OneEditor:
    def __init__(self, door: httpx.Client, screen: str, password: str) -> None:
        self.door, self.screen, self.password = door, screen.rstrip("/"), password

    @classmethod
    def of(cls, settings: Settings) -> OneEditor:
        if settings.environment != "local":
            raise RuntimeError("One VS Code for everybody is only for a computer, not a server.")
        door = httpx.Client(base_url=settings.editor_door, timeout=30)
        return cls(door, settings.editor_screen, settings.editor_password.get_secret_value())

    def open(self, bench: Bench, key: str) -> Entrance:
        asked = {"person": f"p{bench.person}", "project": bench.project, "model": bench.model}
        try:
            answer = self.door.post(
                "/open", json=asked | {"key": key}, headers={"X-Nexus-Door": self.password}
            )
            answer.raise_for_status()
            folder = answer.json()["folder"]
        except (httpx.HTTPError, ValueError, KeyError) as no:
            raise EditorsDown(OFF) from no
        to = urlencode({"to": f"/?{urlencode({'folder': folder})}"})
        return Entrance(f"{self.screen}/login?{to}", {"password": self.password})
