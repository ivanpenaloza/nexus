"""The adapter of ``JobRunner`` for the container beside Nexus: jobs are folders that both see.

What each file is, in ``runner/nexus_runner/__init__.py``.
"""

from __future__ import annotations

import json
import re
import shutil
import time
from pathlib import Path
from typing import Any
from uuid import uuid4

from nexus_api.making.jobs import Job, Progress
from nexus_api.making.told import words

QUIET_SECONDS = 15  # without a sign of the runner, nothing would run a job
LEFT = ("model.ubj", "model.pkl", "scores.f64")
MOST_READ = 5 * 1024 * 1024
NAME = re.compile(r"^[a-z0-9][a-z0-9-]*$")


class FolderJobs:
    def __init__(self, root: Path) -> None:
        self.root = root

    def _folder(self, job: str) -> Path:
        if not NAME.match(job):
            raise ValueError(f"'{job}' cannot be the name of a job")
        return self.root / job

    def libraries(self) -> list[str] | None:
        about = _json(self.root / "runner.json")
        if about is None or time.time() - about["at"] > QUIET_SECONDS:
            return None
        return about["libraries"]

    def start(self, job: Job) -> None:
        folder = self._folder(job.id)
        if folder.exists():
            return
        draft = self.root / f".{job.id}.{uuid4().hex}"
        try:
            for path, text in job.files.items():
                file = draft / "in" / "code" / path
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(text, encoding="utf-8")
            for name in ("in/code", "in/data", "out"):
                (draft / name).mkdir(parents=True, exist_ok=True)
            for name, write in job.tables.items():
                write(draft / "in" / "data" / f"{name}.parquet")
            if job.model is not None:
                (draft / "in" / "model").mkdir()
                shutil.copyfile(job.model, draft / "in" / "model" / job.model.name)
            about = {"kind": job.kind, "train": job.train, "predict": job.predict}
            about |= {"settings": dict(job.settings), "most_hours": job.most_hours}
            (draft / "job.json").write_text(json.dumps(about))
            draft.rename(folder)
        finally:
            shutil.rmtree(draft, ignore_errors=True)

    def progress(self, job: str) -> Progress | None:
        folder = self._folder(job)
        if not folder.is_dir():
            return None
        # Read first: if it ends while the rest is read, the next look has everything.
        end = _json(folder / "out" / "end.json")
        begun = (folder / "out" / "started").exists()
        return Progress(
            state=end["state"] if end else "running" if begun else "waiting",
            problem=words(end["problem"]) if end else None,
            events=_lines(folder / "out" / "events.jsonl"),
            log=_text(folder / "out" / "log.txt"),
            was_lost=bool(end and end.get("lost")),
        )

    def left(self, job: str) -> Path | None:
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
