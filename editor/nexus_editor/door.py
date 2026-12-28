"""Where Nexus asks for the folder of a model and for what is not saved yet, and where the
extension asks how it is going.

The extension cannot be called, so it is always asking: an answer waits a moment, and comes at once
when its window has to save.

Both say the password of this container in a header. It is not reachable from outside.
"""

from __future__ import annotations

import hmac
import json
import logging
import os
import queue
import re
import signal
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from nexus_editor import programs
from nexus_editor.mirror import Mirror
from nexus_editor.nexus import Nexus, Refused, Unreachable

log = logging.getLogger("nexus-editor")

NAME = re.compile(r"^[a-z0-9][a-z0-9_-]{0,100}$")
LOOK, SLOW_LOOK = 1.0, 30.0
IN_USE = 60.0  # the extension asks every second or two while a window is open
MOST_BODY = 5_000_000  # with what a window had not saved when it lost its server
NOT_SAID = (
    "VS Code did not say that it saved what you wrote. Look at it, and press Train "
    "again to use what is saved."
)


@dataclass(frozen=True)
class Limits:
    """In seconds. Together they stay under the time that Nexus waits for an answer."""

    is_open: float = IN_USE  # a window that has asked nothing for longer was closed
    answers: float = 5.0  # one that asked so lately can be told to save
    saves: float = 4.0  # and has this long to say that it did
    settles: float = 14.0  # everything, also that
    between_looks: float = 0.3
    listens: float = 10.0  # the longest that the answer to a window waits


class Wrong(Exception):
    pass


@dataclass
class Window:
    """One window of VS Code. Its extension gives it a name when it starts."""

    seen: float
    told: int = 0  # the last save that it was asked for
    saved: int = 0  # the last one that it did
    unsaved: str = ""  # a file that VS Code could not save then
    is_silent: bool = False  # it did not answer the last time, so nobody waits for it again


@dataclass
class Windows:
    """Those that show one model. Nothing here waits for the mirror, nor the mirror for this."""

    limits: Limits
    ones: dict[str, Window] = field(default_factory=dict)
    save: int = 0  # how many times they were asked to save
    is_missed: bool = False  # none answered, and who trains does not know it yet
    changed: threading.Condition = field(default_factory=threading.Condition)

    def listen(self, name: str, saved: int, unsaved: str, wait: float) -> int:
        """A window says what it did. Ends when it has to save again, or after ``wait``."""
        with self.changed:
            at = time.monotonic()
            for old in [key for key, one in self.ones.items() if at - one.seen > IN_USE]:
                del self.ones[old]
            one = self.ones.setdefault(name, Window(at))
            one.seen = at
            if saved > one.saved:
                one.saved, one.unsaved, one.is_silent = saved, unsaved, False
                self.changed.notify_all()
            self.changed.wait_for(lambda: one.told < self.save, min(wait, self.limits.listens))
            one.told, one.seen = self.save, time.monotonic()
            return self.save

    def is_any_open(self) -> bool:
        with self.changed:
            at = time.monotonic()
            return any(at - one.seen <= self.limits.is_open for one in self.ones.values())

    def ask_to_save(self) -> str | None:
        """Every window saves what was written in it. Says a file that VS Code could not save.

        One that does not answer was probably closed: its extension lives a little longer. So it
        is missed only when no other one answers, as the same page does after it is loaded again.
        """
        with self.changed:
            at = time.monotonic()
            self.save += 1
            number = self.save
            self.changed.notify_all()
            asked = [
                one
                for one in self.ones.values()
                if at - one.seen <= self.limits.answers and not one.is_silent
            ]
            self.changed.wait_for(
                lambda: all(one.saved >= number for one in asked), self.limits.saves
            )
            for one in asked:
                one.is_silent = one.saved < number
            said = [one for one in asked if not one.is_silent]
            if asked:
                self.is_missed = not said
            return next((one.unsaved for one in said if one.unsaved), None)


class Bench:
    """One model that one person has open."""

    def __init__(self, folder: Path, notes: Path, nexus: Nexus, limits: Limits) -> None:
        self.nexus, self.mirror = nexus, Mirror(folder, notes, nexus)
        self.windows = Windows(limits)
        self.seen, self.looked = time.monotonic(), float("-inf")
        self.is_cut = False  # a window was open when the container ended, and nobody knows of it
        self.are_told = False  # its terminals, that they have to end


class Benches:
    def __init__(self, home: Path, address: str, limits: Limits | None = None) -> None:
        self.limits = limits or Limits()
        self.work, self.notes, self.address = home / "work", home / ".nexus" / "work", address
        self.open_ones: dict[str, Bench] = {}
        self.lock, self.began = threading.Lock(), time.monotonic()
        for file in self.notes.glob("*/*/*/key"):
            # The container started again; a window that was open goes on.
            bench = self._bench(str(file.parent.relative_to(self.notes)), file.read_text())
            bench.is_cut = time.time() - file.stat().st_mtime < IN_USE

    def _bench(self, place: str, key: str) -> Bench:
        nexus = Nexus(self.address, key)
        with self.lock:
            found = self.open_ones.get(place)
            if found is None:
                found = Bench(self.work / place, self.notes / place, nexus, self.limits)
                self.open_ones[place] = found
        found.nexus.key = key
        found.seen = time.monotonic()
        return found

    def open(
        self, person: str, project: str, model: str, key: str, left: list[dict[str, Any]] = ()
    ) -> str:
        """``left`` is what a window had not saved when it lost its server."""
        if not all(NAME.match(part) for part in (person, project, model)) or not key:
            raise Wrong("Those names cannot be a folder.")
        place = f"{person}/{project}/{model}"
        bench = self._bench(place, key)
        bench.mirror.bring_back(left)
        bench.is_cut = False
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

    def quiet_for(self) -> float:
        """Seconds since a window of any model was open, or since this started."""
        return time.monotonic() - max([self.began, *(one.seen for one in self.open_ones.values())])

    def turn(self) -> None:
        for place, bench in list(self.open_ones.items()):
            at = time.monotonic()
            is_used = at - bench.seen < IN_USE
            if at - bench.looked < (LOOK if is_used else SLOW_LOOK):
                continue
            bench.looked = at
            try:
                if is_used:
                    bench.are_told = False
                    (self.notes / place / "key").touch(exist_ok=True)  # see is_cut
                else:
                    # First as when a terminal is closed, and then what did not want to end.
                    how = signal.SIGKILL if bench.are_told else signal.SIGHUP
                    programs.end(self.work / place, how)
                    bench.are_told = True
                bench.mirror.turn()
            except Exception:
                log.exception("%s could not be looked at", place)

    def settle(self, person: str, project: str, model: str, to_train: bool = False) -> str | None:
        """Leaves in Nexus what this person has in VS Code. Says why, when it could not.

        To train, everything has to be there. Other changes of the files only stop for text that
        they would write over, and not for a file that Nexus will never take.
        """
        bench = self.open_ones.get(f"{person}/{project}/{model}")
        if bench is None:
            return None
        if not bench.windows.is_any_open():
            if not (to_train and bench.is_cut):
                return None
            bench.is_cut = False
            return NOT_SAID
        bench.is_cut = False
        until = time.monotonic() + self.limits.settles
        unsaved = bench.windows.ask_to_save()
        if unsaved:
            return f"VS Code could not save {unsaved}. Save it there first."
        if to_train and bench.windows.is_missed:
            bench.windows.is_missed = False  # said once: pressing again goes on
            return NOT_SAID
        # Apart, because one look can be longer than this when Nexus is slow.
        said: queue.Queue[str | None] = queue.Queue()
        threading.Thread(
            target=lambda: said.put(self._save(bench, until, to_train)), daemon=True
        ).start()
        try:
            return said.get(timeout=max(0.0, until - time.monotonic()))
        except queue.Empty:
            return "What you wrote in VS Code takes too long to be saved. Try again in a moment."

    def _save(self, bench: Bench, until: float, to_train: bool) -> str | None:
        """Waits until Nexus has what is in the folder. Says why, when it does not."""
        try:
            bench.mirror.turn()
            while True:
                time.sleep(self.limits.between_looks)  # two looks, so nothing is half written
                bench.mirror.turn()
                why = bench.mirror.not_saved(also_refused=to_train)
                if why is None or time.monotonic() > until or not bench.mirror.state()["waiting"]:
                    return why
        except Refused as no:
            return str(no)
        except Exception:
            log.exception("What is in VS Code could not be saved")
            return "What you wrote in VS Code could not be saved. Open this model again."


def _state(bench: Bench, ask: dict[str, str]) -> Any:
    try:
        saved, wait = int(ask.get("saved", 0)), float(ask.get("wait", 0))
    except ValueError as no:
        raise Wrong("That is not a number.") from no
    save = bench.windows.listen(ask["window"], saved, ask.get("unsaved", ""), wait)
    return bench.mirror.state() | {"save": save}


def _left(ask: dict[str, str]) -> list[dict[str, Any]]:
    try:
        return [
            {"path": str(one["path"]), "text": str(one["text"]), "seen": float(one["seen"])}
            for one in json.loads(ask.get("left", "[]"))
        ]
    except (ValueError, TypeError, LookupError) as no:
        raise Wrong("What was left cannot be read.") from no


def _resolve(bench: Bench, path: str, keep: str) -> Any:
    if keep not in ("mine", "theirs"):
        raise Wrong("Say which one stays.")
    bench.mirror.resolve(path, keep)
    return bench.mirror.state()


def _actions(benches: Benches) -> dict[tuple[str, str], Callable[[dict[str, str]], Any]]:
    return {
        ("POST", "/open"): lambda ask: {
            "folder": benches.open(
                ask["person"], ask["project"], ask["model"], ask["key"], _left(ask)
            )
        },
        ("POST", "/settle"): lambda ask: {
            "why": benches.settle(
                ask["person"], ask["project"], ask["model"], ask.get("to_train") == "yes"
            )
        },
        ("GET", "/state"): lambda ask: _state(benches.of(ask["folder"]), ask),
        ("POST", "/resolve"): lambda ask: _resolve(
            benches.of(ask["folder"]), ask["path"], ask["keep"]
        ),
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
            try:
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(content)))
                self.end_headers()
                self.wfile.write(content)
            except ConnectionError:
                self.close_connection = True  # the window was closed while its answer waited

        def log_message(self, *_: Any) -> None:
            pass  # one line each second says nothing

    return ThreadingHTTPServer(("0.0.0.0", port), Door)
