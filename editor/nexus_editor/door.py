"""Where Nexus asks for the folder of a model, and where the extension asks how it is going.

Both say the password of this container in a header. It is not reachable from outside.
"""

from __future__ import annotations

import hmac
import json
import logging
import os
import re
import threading
import time
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from nexus_editor.mirror import Mirror
from nexus_editor.nexus import Nexus, Refused, Unreachable

log = logging.getLogger("nexus-editor")

NAME = re.compile(r"^[a-z0-9][a-z0-9_-]{0,100}$")
LOOK, SLOW_LOOK = 1.0, 30.0
IN_USE = 60.0  # the extension asks every second or two while a window is open
MOST_BODY = 100_000
MOST_WAIT = 15.0


class Wrong(Exception):
    pass


class Bench:
    """One model that one person has open."""

    def __init__(self, folder: Path, notes: Path, nexus: Nexus) -> None:
        self.nexus, self.mirror = nexus, Mirror(folder, notes, nexus)
        self.seen, self.next_look = time.monotonic(), 0.0


class Benches:
    def __init__(self, home: Path, address: str) -> None:
        self.work, self.notes, self.address = home / "work", home / ".nexus" / "work", address
        self.open_ones: dict[str, Bench] = {}
        self.lock = threading.Lock()
        for file in self.notes.glob("*/*/*/key"):
            # The container started again; a window that was open goes on.
            self._bench(str(file.parent.relative_to(self.notes)), file.read_text())

    def _bench(self, place: str, key: str) -> Bench:
        nexus = Nexus(self.address, key)
        with self.lock:
            found = self.open_ones.get(place)
            if found is None:
                found = Bench(self.work / place, self.notes / place, nexus)
                self.open_ones[place] = found
        found.nexus.key = key
        found.seen = time.monotonic()
        return found

    def open(self, person: str, project: str, model: str, key: str) -> str:
        if not all(NAME.match(part) for part in (person, project, model)) or not key:
            raise Wrong("Those names cannot be a folder.")
        place = f"{person}/{project}/{model}"
        bench = self._bench(place, key)
        bench.mirror.open()
        kept = self.notes / place / "key"
        kept.parent.mkdir(parents=True, exist_ok=True)
        with os.fdopen(os.open(kept, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as file:
            file.write(key)
        return str(self.work / place)

    def of(self, folder: str) -> Bench:
        try:
            place = str(Path(folder).relative_to(self.work))
        except ValueError:
            place = ""
        found = self.open_ones.get(place)
        if found is None:
            raise Wrong("This folder is not of a model of Nexus.")
        found.seen = time.monotonic()
        return found

    def turn(self) -> None:
        for place, bench in list(self.open_ones.items()):
            at = time.monotonic()
            if at < bench.next_look:
                continue
            bench.next_look = at + (LOOK if at - bench.seen < IN_USE else SLOW_LOOK)
            try:
                bench.mirror.turn()
            except Exception:
                log.exception("%s could not be looked at", place)

    def saved(self, bench: Bench) -> None:
        """Waits until Nexus has what is in the folder."""
        until = time.monotonic() + MOST_WAIT
        bench.mirror.turn()
        while True:
            time.sleep(0.3)  # two looks, so nothing is half written
            bench.mirror.turn()
            why = bench.mirror.not_saved()
            if why is None:
                return
            if time.monotonic() > until or not bench.mirror.waiting:
                raise Wrong(why)


def _train(benches: Benches, bench: Bench) -> Any:
    benches.saved(bench)
    return bench.nexus.train()


def _resolve(bench: Bench, path: str, keep: str) -> Any:
    if keep not in ("mine", "theirs"):
        raise Wrong("Say which one stays.")
    bench.mirror.resolve(path, keep)
    return bench.mirror.state()


def _actions(benches: Benches) -> dict[tuple[str, str], Callable[[dict[str, str]], Any]]:
    return {
        ("POST", "/open"): lambda ask: {
            "folder": benches.open(ask["person"], ask["project"], ask["model"], ask["key"])
        },
        ("GET", "/state"): lambda ask: benches.of(ask["folder"]).mirror.state(),
        ("POST", "/resolve"): lambda ask: _resolve(
            benches.of(ask["folder"]), ask["path"], ask["keep"]
        ),
        ("POST", "/train"): lambda ask: _train(benches, benches.of(ask["folder"])),
        ("GET", "/training"): lambda ask: benches.of(ask["folder"]).nexus.training(ask["key"]),
        ("POST", "/stop"): lambda ask: benches.of(ask["folder"]).nexus.stop(ask["key"]),
    }


def server(benches: Benches, password: str, port: int) -> ThreadingHTTPServer:
    actions = _actions(benches)

    class Door(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def do_GET(self) -> None:
            address = urlparse(self.path)
            self._answer(address.path, {k: v[0] for k, v in parse_qs(address.query).items()})

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length") or 0)
            if length > MOST_BODY:
                self.close_connection = True
                return self._say(413, {"message": "That is too much."})
            content = self.rfile.read(length)
            try:
                asked = {str(k): str(v) for k, v in json.loads(content or b"{}").items()}
            except (ValueError, AttributeError):
                return self._say(400, {"message": "That is not understood."})
            self._answer(urlparse(self.path).path, asked)

        def _answer(self, path: str, asked: dict[str, str]) -> None:
            said = self.headers.get("X-Nexus-Door", "")
            if not hmac.compare_digest(said.encode(), password.encode()):
                return self._say(401, {"message": "That is not the password."})
            action = actions.get((self.command, path))
            if action is None:
                return self._say(404, {"message": "There is nothing here."})
            try:
                self._say(200, action(asked))
            except KeyError as missing:
                self._say(400, {"message": f"{missing} is missing."})
            except Wrong as no:
                self._say(409, {"message": str(no)})
            except Refused as no:
                self._say(no.status, {"message": str(no)})
            except Unreachable as no:
                self._say(503, {"message": str(no)})

        def _say(self, status: int, what: Any) -> None:
            content = json.dumps(what).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def log_message(self, *_: Any) -> None:
            pass  # one line each second says nothing

    return ThreadingHTTPServer(("0.0.0.0", port), Door)
