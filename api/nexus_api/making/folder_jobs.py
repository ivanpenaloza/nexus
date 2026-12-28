"""The adapter of ``JobRunner`` for the container beside Nexus: jobs are folders that both see.

What each file is, in ``runner/nexus_runner/__init__.py``.
"""

from __future__ import annotations

import json
import re
import shutil
import time
from collections.abc import Iterator
from contextlib import suppress
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

from nexus_blocks import files

from nexus_api.making.jobs import ENDED, Job, Progress
from nexus_api.making.told import words

QUIET_SECONDS = 15  # without a sign of the runner, nothing would run a job
LEFT = ("model.ubj", "model.pkl", "scores.f64")
MOST_READ = 5 * 1024 * 1024
NAME = re.compile(r"^[a-z0-9][a-z0-9-]*$")
GOES_ON = "The place where the code runs stopped. It goes on from what was saved."
BEGINS_AGAIN = "The place where the code runs stopped. It begins again: nothing was saved yet."


class FolderJobs:
    def __init__(self, root: Path) -> None:
        self.root = root

    def _folder(self, job: str) -> Path:
        if not NAME.match(job):
            raise ValueError(f"'{job}' cannot be the name of a job")
        return self.root / job

    def has_long(self) -> bool:
        return False  # the container beside Nexus is off when Nexus is off

    def libraries(self) -> list[str] | None:
        about = _json(self.root / "runner.json")
        if about is None or time.time() - about["at"] > QUIET_SECONDS:
            return None
        return about["libraries"]

    def start(self, job: Job) -> None:
        folder = self._folder(job.id)
        if self.has(job.id):
            return
        draft = self.root / f".{job.id}.{uuid4().hex}"
        try:
            for path, text in job.files.items():
                file = draft / "in" / "code" / path
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(text, encoding="utf-8")
            # The progress too: what the runner writes there is of root, and only the owner of a
            # folder can take away what others left in it.
            for name in ("in/code", "in/data", "out/progress"):
                (draft / name).mkdir(parents=True, exist_ok=True)
            for name, write in job.tables.items():
                write(draft / "in" / "data" / f"{name}.parquet")
            if job.model is not None:
                (draft / "in" / "model").mkdir()
                shutil.copyfile(job.model, draft / "in" / "model" / job.model.name)
            about = {"kind": job.kind, "train": job.train, "predict": job.predict}
            about |= {"settings": dict(job.settings), "most_hours": job.most_hours}
            about |= {"place": job.place, "asked": _mark()}
            (draft / "job.json").write_text(json.dumps(about))
            draft.rename(folder)
        finally:
            shutil.rmtree(draft, ignore_errors=True)

    def progress(self, job: str) -> Progress | None:
        folder = self._folder(job)
        if not folder.is_dir():
            return None
        _ask_again(folder)
        # Read first: if it ends while the rest is read, the next look has everything.
        end = _json(folder / "out" / "end.json")
        begun = (folder / "out" / "started").exists()
        state = end["state"] if end else "running" if begun else "waiting"
        return Progress(
            state=state,
            problem=words(end["problem"]) if end else None,
            events=_lines(folder / "out" / "events.jsonl"),
            log=_text(folder / "out" / "log.txt"),
            was_lost=bool(end and end.get("lost")),
            saved_at=_saved_at(folder),
            waits_for="turn" if state == "waiting" and self._goes_after(folder) else None,
        )

    def again(self, job: str) -> None:
        folder = self._folder(job)
        end = _json(folder / "out" / "end.json")
        if end is None or not end.get("lost"):
            return
        out = folder / "out"
        # Written as another file, because the one that is there is of the runner.
        said = _text(out / "log.txt")
        said += "" if not said or said.endswith("\n") else "\n"
        _write(out / "log.txt", said + (GOES_ON if _saved_at(folder) else BEGINS_AGAIN) + "\n")
        about = _json(folder / "job.json") or {}
        _write(folder / "job.json", json.dumps(about | {"asked": _mark()}))
        # How it ended goes last: until then it is still one that was lost.
        for name in (*LEFT, "started", "end.json"):
            (out / name).unlink(missing_ok=True)

    def left(self, job: str) -> Path | None:
        _ask_again(self._folder(job))
        found = (self._folder(job) / "out" / name for name in LEFT)
        return next((path for path in found if path.is_file()), None)

    def stop(self, job: str) -> None:
        folder = self._folder(job)
        if folder.is_dir():
            (folder / "stop").touch()

    def forget(self, job: str) -> None:
        shutil.rmtree(self._folder(job), ignore_errors=True)

    def ended(self) -> list[str]:
        return [path.parent.parent.name for path in self.root.glob("[!.]*/out/end.json")]

    def _goes_after(self, folder: Path) -> bool:
        """Whether another job of its kind is running: the runner does one of each at a time."""
        kind = (_json(folder / "job.json") or {}).get("kind")
        for started in self.root.glob("[!.]*/out/started"):
            other = started.parent.parent
            if (started.parent / "end.json").exists():
                continue
            if (_json(other / "job.json") or {}).get("kind") == kind:
                return True
        return False

    # What an adapter that runs the same folders in another way also needs ----------------------

    def has(self, job: str) -> bool:
        return (self._folder(job) / "job.json").exists()

    def about(self, job: str) -> dict[str, Any] | None:
        """What was asked. "asked" is another one each time that it is asked."""
        return _json(self._folder(job) / "job.json")

    def is_stopping(self, job: str) -> bool:
        return (self._folder(job) / "stop").exists()

    def stopping(self) -> Iterator[str]:
        """Those that somebody asked to stop and that have not ended."""
        for path in self.root.glob("[!.]*/stop"):
            if not (path.parent / "out" / "end.json").exists():
                yield path.parent.name

    def end(self, job: str, state: str, problem: str | None = None, *, lost: bool = False) -> None:
        """Written here only when no runner is left to say it."""
        if state not in ENDED:
            raise ValueError(f"'{state}' is not an end")
        about = {"state": state, "problem": problem} | ({"lost": True} if lost else {})
        _write(self._folder(job) / "out" / "end.json", json.dumps(about))


def _ask_again(folder: Path) -> None:
    """The folder of the long jobs is shared, and what the other machine has just written there
    would look as if it was missing."""
    for name in ("out", "out/progress"):
        with suppress(FileNotFoundError):
            files.ask_again(folder / name)


def _mark() -> str:
    return uuid4().hex[:8]


def _saved_at(folder: Path) -> datetime | None:
    about = _json(folder / "out" / "progress" / "progress.json")
    try:
        return datetime.fromtimestamp(about["at"], UTC) if about else None
    except (KeyError, TypeError, ValueError, OverflowError, OSError):
        return None


def _write(path: Path, text: str) -> None:
    draft = path.with_name(f".{path.name}.{uuid4().hex}")
    draft.write_text(text, encoding="utf-8")
    draft.replace(path)


def _json(path: Path) -> dict[str, Any] | None:
    try:
        return json.loads(path.read_text())
    except (FileNotFoundError, ValueError):
        return None


def _text(path: Path) -> str:
    try:
        with path.open("rb") as file:
            return file.read(MOST_READ).decode("utf-8", "replace").replace("\x00", "")
    except FileNotFoundError:
        return ""


def _lines(path: Path) -> list[dict[str, Any]]:
    found = []
    for line in _text(path).splitlines():
        try:
            event = json.loads(line)
        except (ValueError, RecursionError):  # the last one, half written
            continue
        if isinstance(event, dict):
            found.append(event)
    return found
