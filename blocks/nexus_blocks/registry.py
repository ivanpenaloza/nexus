"""How a block says what it is: its name and version, what it reads, writes and lets people set."""

from __future__ import annotations

import inspect
import math
from collections.abc import Callable
from dataclasses import dataclass, field
from functools import cached_property
from importlib import import_module
from typing import Any, Literal, get_args, get_origin

from pydantic import BaseModel, ConfigDict, Field

PLACE_MB = 512  # the memory of one place in Airflow's pool "blocks"
PLACES = 3
MODULES = (
    "extract_sample",
    "extract_file",
    "data_clean",
    "data_join",
    "data_training",
    "features",
    "train",
    "score",
    "evaluate",
    "check",
)


class BlockError(Exception):
    """The data or a setting is wrong. Trying again would end the same way, so nobody does."""

    def __init__(self, message: str, **detail: Any) -> None:
        super().__init__(message)
        self.detail = detail


class OutsideError(Exception):
    """Another system did not answer. Airflow tries again some minutes later."""


class Config(BaseModel):
    """The settings of a block. A setting it does not have is refused."""

    model_config = ConfigDict(extra="forbid")


def setting(default: Any, title: str, *, unit: str = "", per_run: bool = False, **rules: Any):
    """A setting as people see it. ``per_run`` lets them change it for a single run."""
    return Field(
        default, title=title, json_schema_extra={"unit": unit, "per_run": per_run}, **rules
    )


@dataclass(frozen=True)
class Port:
    """Something a block reads or writes."""

    kind: Literal["table", "model", "report"] = "table"
    optional: bool = False


@dataclass(frozen=True)
class Block:
    name: str
    version: int
    stage: str
    label: str
    config: type[Config]
    fn: Callable[..., None]
    inputs: dict[str, Port] = field(default_factory=dict)
    outputs: dict[str, Port] = field(default_factory=dict)
    memory_mb: int = PLACE_MB
    timeout_minutes: int = 30

    @property
    def id(self) -> str:
        return f"{self.name}@{self.version}"

    @property
    def places(self) -> int:
        """How many places of the pool it takes while it runs."""
        return max(1, math.ceil(self.memory_mb / PLACE_MB))

    @cached_property
    def about(self) -> str:
        return inspect.cleandoc(self.fn.__doc__ or "")

    @cached_property
    def code(self) -> str:
        return inspect.getsource(self.fn)

    def fields(self, values: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        """Its settings, ready to draw as a form."""
        return [
            _field(
                name, info, (values or {}).get(name, info.get_default(call_default_factory=True))
            )
            for name, info in self.config.model_fields.items()
        ]


BLOCKS: dict[str, Block] = {}


def block(name: str, *, version: int = 1, **about: Any):
    """Registers a function as a block. Raise the version when its meaning changes."""

    def register(fn: Callable[..., None]) -> Callable[..., None]:
        made = Block(name=name, version=version, fn=fn, **about)
        if made.id in BLOCKS and BLOCKS[made.id].fn.__module__ != fn.__module__:
            raise ValueError(f"there are two blocks called {made.id}")
        BLOCKS[made.id] = made
        return fn

    return register


def catalogue() -> dict[str, Block]:
    for name in MODULES:
        import_module(f"nexus_blocks.{name}")
    return BLOCKS


def _field(name: str, info: Any, value: Any) -> dict[str, Any]:
    extra = info.json_schema_extra or {}
    kind, options = _kind(info.annotation)
    limits = {
        limit: getattr(rule, limit)
        for rule in info.metadata
        for limit in ("ge", "le")
        if hasattr(rule, limit)
    }
    return {
        "name": name,
        "label": info.title or name,
        "help": info.description or "",
        "unit": extra.get("unit", ""),
        "per_run": bool(extra.get("per_run")),
        "kind": kind,
        "options": options,
        "min": limits.get("ge"),
        "max": limits.get("le"),
        "value": value,
    }


def _kind(annotation: Any) -> tuple[str, list[Any]]:
    """What to draw for a type: a number, a choice, several choices, a switch or text."""
    parts = [a for a in get_args(annotation) if a is not type(None)]
    if get_origin(annotation) is Literal:
        return "choice", list(get_args(annotation))
    if get_origin(annotation) is list:
        inner = parts[0] if parts else Any
        return ("choices", list(get_args(inner))) if get_origin(inner) is Literal else ("data", [])
    if type(None) in get_args(annotation) and len(parts) == 1:
        return _kind(parts[0])
    if annotation is bool:
        return "switch", []
    if annotation in (int, float):
        return "number", []
    return ("text", []) if annotation is str else ("data", [])
