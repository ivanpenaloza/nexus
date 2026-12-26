"""What Nexus asks of whatever runs its pipelines. This is the port; Airflow is an adapter.

``PipelineEngine`` and the types below only use the words of Nexus. The screens, the actions of
people and the loop know nothing else, so none of them changes when the engine does. For another
engine, write its adapter and choose it in ``_connect``; ``tests/test_engine_contract.py`` says
what every adapter must do.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, datetime
from functools import lru_cache
from typing import Annotated, Any, Literal, Protocol

from fastapi import Depends

from nexus_api.config import get_settings

Wanted = Literal["on", "pausing", "paused"]
BlockState = Literal[
    "waiting", "queued", "running", "retrying", "succeeded", "failed", "skipped", "not_run"
]


class EngineDown(Exception):
    """The engine did not answer. What was asked can be asked again later."""


class EngineRefused(Exception):
    """The engine answered no, and asking again would not change that."""


class NotThere(EngineRefused):
    """It does not have that pipeline or run, or not yet."""


class AlreadyThere(EngineRefused):
    """It already has a run with that name."""


@dataclass(frozen=True)
class PlannedBlock:
    id: str
    title: str
    places: int
    timeout_minutes: int
    retries: int
    retry_minutes: int
    spec: dict[str, Any]  # everything the block needs, for ``nexus_blocks``


@dataclass(frozen=True)
class Plan:
    """A published pipeline: all that an engine needs to run it. It never changes."""

    id: str
    title: str
    description: str
    project: str
    mode: str
    schedule: str | None  # five cron fields, read in ``timezone``
    timezone: str
    starts: datetime  # only times after this one count
    max_hours: int
    blocks: tuple[PlannedBlock, ...]
    order: tuple[tuple[str, str], ...]  # (before, after)


@dataclass(frozen=True)
class RunRequest:
    """A run that a person asked for."""

    id: str
    as_of: date
    settings: dict[str, dict[str, Any]] = field(default_factory=dict)
    requested_by: str | None = None
    note: str = ""


@dataclass(frozen=True)
class Part:
    is_ok: bool
    last_at: datetime | None


@dataclass(frozen=True)
class Health:
    version: str
    places_total: int
    places_used: int
    parts: dict[str, Part]  # scheduler and reader


@dataclass(frozen=True)
class Published:
    """A pipeline as the engine has it. ``problem``: why it cannot read it."""

    id: str
    wanted: Wanted | None
    read_at: datetime | None
    problem: str | None = None


@dataclass(frozen=True)
class EngineRun:
    pipeline: str
    id: str
    state: Literal["queued", "running", "succeeded", "failed"]
    is_scheduled: bool
    expected_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


@dataclass(frozen=True)
class BlockTry:
    """One try of a block. Number 0: it never started, but its end is already known.

    ``retry_at`` can arrive a moment after the state ``retrying``.
    """

    block: str
    attempt: int
    state: BlockState
    started_at: datetime | None
    finished_at: datetime | None
    retry_at: datetime | None = None
    reason: str | None = None


@dataclass(frozen=True)
class EngineLine:
    at: datetime | None
    level: Literal["INFO", "WARN", "ERROR"]
    text: str


class PipelineEngine(Protocol):
    """Every method that asks or tells raises ``EngineDown`` when the engine does not answer."""

    name: str  # as people know it
    screen: str | None  # its own screen, where it can be opened

    # What there is
    def health(self) -> Health: ...

    def published(self) -> list[Published]: ...

    def runs(self, since: datetime | None) -> list[EngineRun]:
        """The runs that changed since a moment, or all; only those of Nexus."""

    def run(self, pipeline: str, run: str) -> EngineRun: ...

    def blocks(self, pipeline: str, run: str) -> list[BlockTry]:
        """The newest try of each block. A block has its next number as soon as it must run again,
        so a try that ended never changes."""

    def tries(self, pipeline: str, run: str, block: str) -> list[BlockTry]:
        """Every try of a block, oldest first."""

    def log(self, pipeline: str, run: str, block: str, attempt: int) -> list[EngineLine]:
        """What the engine itself said about a try, without what the block said."""

    def files(self, plan: Plan) -> dict[str, str]:
        """What the engine is given for a pipeline, for people who want to see it."""

    # What it is told
    def publish(self, plans: Iterable[Plan]) -> None:
        """Leaves the engine with exactly these pipelines."""

    def set_wanted(self, pipeline: str, wanted: Wanted) -> None: ...

    def start(self, pipeline: str, request: RunRequest) -> None: ...

    def stop(self, pipeline: str, run: str, note: str) -> None:
        """Ends a run at once; the blocks that did not start never will."""

    def run_again(self, pipeline: str, run: str, blocks: list[str]) -> None:
        """New tries of these blocks in the same run. The old ones stay."""

    def mark_run(
        self, pipeline: str, run: str, state: Literal["succeeded", "failed"], note: str
    ) -> None: ...

    def mark_block(
        self,
        pipeline: str,
        run: str,
        block: str,
        state: Literal["succeeded", "failed", "skipped"],
        note: str,
    ) -> None: ...


def get_engine() -> PipelineEngine | None:
    """The engine of this installation; None when it has none."""
    return _connect()


@lru_cache
def _connect() -> PipelineEngine | None:
    settings = get_settings()
    if not settings.airflow_url:
        return None
    from nexus_api.pipelines.airflow.adapter import AirflowEngine

    return AirflowEngine.connect(settings)


Engine = Annotated[PipelineEngine | None, Depends(get_engine)]
