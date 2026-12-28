"""Nexus, as this container sees it: the files and the trainings of one model."""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

SECONDS = 20


class Refused(Exception):
    """Nexus answered that it cannot be done. ``str`` is written for the person."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status, self.code = status, code


class Closed(Refused):
    """The key no longer opens anything: the session ended, or the person left the project."""


class Unreachable(Exception):
    """Nexus did not answer. What is not saved waits in the folder."""


class Nexus:
    def __init__(self, address: str, key: str) -> None:
        self.address, self.key = address.rstrip("/"), key

    def files(self) -> dict[str, Any]:
        """The version of each file, without its text, and the folders."""
        return self.ask("GET", "/files")

    def text(self, path: str) -> dict[str, Any]:
        return self.ask("GET", f"/file?{urllib.parse.urlencode({'path': path})}")

    def save(self, path: str, text: str, version: int | None) -> int:
        body = {"path": path, "text": text, "version": version}
        return self.ask("PUT", "/file", body)["version"]

    def remove(self, path: str, version: int) -> None:
        self.ask("POST", "/remove", {"path": path, "version": version})

    def train(self) -> dict[str, Any]:
        return self.ask("POST", "/trainings")

    def training(self, key: str) -> dict[str, Any]:
        return self.ask("GET", f"/trainings/{urllib.parse.quote(key, safe='')}")

    def stop(self, key: str) -> dict[str, Any]:
        return self.ask("POST", f"/trainings/{urllib.parse.quote(key, safe='')}/stop")

    def ask(self, method: str, path: str, body: Any = None) -> Any:
        asked = urllib.request.Request(
            f"{self.address}/api/editor{path}",
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {self.key}", "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(asked, timeout=SECONDS) as answer:
                return json.load(answer)
        except urllib.error.HTTPError as no:
            raise refusal(no.code, no.read()) from no
        except (OSError, ValueError) as no:
            raise Unreachable("Nexus does not answer.") from no


def refusal(status: int, content: bytes) -> Exception:
    try:
        detail = json.loads(content)["detail"]
        code, message = detail["error"], detail["message"]
    except (ValueError, KeyError, TypeError):
        if status >= 500:
            return Unreachable("Nexus had a problem.")
        code, message = "error", "Nexus did not accept it."
    return (Closed if status in (401, 403) else Refused)(status, code, message)
