"""Running code that people wrote. Nexus only knows this port; where it runs is an adapter.

On one computer it is a container beside Nexus (``folder_jobs``), and on a server it is Kubernetes
(``kubernetes_jobs``). For another place, write a class with the methods of ``JobRunner``, choose it
in ``_connect`` and add it to ``tests/test_jobs_contract.py``.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal, Protocol

from nexus_api.config import get_settings

ENDED = ("finished", "failed", "stopped")


@dataclass(frozen=True)
class Job:
    """``train`` leaves a model; ``score`` leaves one probability for each record, as numbers of 8
    bytes one after another (little-endian), and nothing else."""

    id: str
    kind: Literal["train", "score"]
    files: Mapping[str, str]  # the code: path -> text
    train: str
    predict: str
    settings: Mapping[str, Any]
    # The name of each table, as "validation", and what writes it. The code can read them, so they
    # never have the answers of the test.
    tables: Mapping[str, Callable[[Path], None]]
    model: Path | None = None
    # How many hours it can take, where long work is let finish. 0 is the usual limit of its kind.
    most_hours: int = 0
    # Long jobs have a place of their own, that can be off until one of them needs it, and that
    # goes on while Nexus is off. Only where ``has_long`` says so.
    place: Literal["short", "long"] = "short"


@dataclass(frozen=True)
class Progress:
    state: Literal["waiting", "running", "finished", "failed", "stopped"]
    problem: str | None = None
    # What the code did, as it says itself; see ``told``.
    events: list[dict[str, Any]] = field(default_factory=list)
    log: str = ""
    # The place stopped while it ran, so the code was not to blame and it can be asked again.
    was_lost: bool = False
    # When the code last saved how far it was. ``again`` goes on from there.
    saved_at: datetime | None = None
    # While it waits: "machine" is that its machine is turning on, and "turn" that others go first.
    waits_for: Literal["machine", "turn"] | None = None


class JobRunner(Protocol):
    def has_long(self) -> bool:
        """Whether there is a place for long jobs."""

    def libraries(self) -> list[str] | None:
        """What the code can use, as "xgboost-cpu 3.5.0", and Python. None while nothing would
        run it."""

    def start(self, job: Job) -> None:
        """Asks for it. Asking twice for the same id runs it once."""

    def progress(self, job: str) -> Progress | None:
        """None when there is no such job. A place that does not answer for a while is not a job
        that failed: it stays as it was."""

    def again(self, job: str) -> None:
        """Asks again for one that was lost, from what it had saved. Nothing happens with one that
        was not lost, so asking twice is asking once."""

    def left(self, job: str) -> Path | None:
        """The only file that it left: a model or the scores. It comes from code of people."""

    def stop(self, job: str) -> None:
        """Nothing happens when it already ended."""

    def forget(self, job: str) -> None:
        """Takes away everything of it."""

    def ended(self) -> list[str]:
        """The jobs that ended and nobody has forgotten."""


def packages(libraries: Sequence[str]) -> dict[str, str]:
    """The ones that a file as uv.lock names, with their version. Python is not one."""
    found = dict(one.split(" ", 1) for one in libraries)
    return {name: version for name, version in found.items() if name != "Python"}


def get_runner() -> JobRunner | None:
    """Where the code runs in this installation; None when it has no such place."""
    return _connect()


@lru_cache
def _connect() -> JobRunner | None:
    settings = get_settings()
    if not settings.jobs_folder:
        return None
    if settings.jobs_place == "kubernetes":
        from nexus_api.making.kubernetes_jobs import connect

        return connect(settings)
    from nexus_api.making.folder_jobs import FolderJobs

    return FolderJobs(Path(settings.jobs_folder))
