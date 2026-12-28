"""The tools of the assistant. Each file has those of one specialist.

A tool is a function with ``@tool``: it gets a ``Work`` and what the model asked for, already
checked, and returns plain data for the model. To add one, write it in the file of its specialist;
nothing else changes.

A tool only reads, always as the person who asks: it finds a project with ``Work.project``, which
checks their role. The ones in ``changes`` only write a proposal down for them to confirm.
"""

from __future__ import annotations

import json
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, get_type_hints
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from nexus_kpi import registry
from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from nexus_api.assistant import privacy
from nexus_api.assistant.model import ToolCall, ToolResult, ToolSpec
from nexus_api.config import get_settings
from nexus_api.deps import ProjectAccess, fail
from nexus_api.models import Account, Model, Project
from nexus_api.routers.registry import find_model, list_models

logger = logging.getLogger(__name__)

MOST_LETTERS = 40_000  # of one result: about 12,000 tokens


@dataclass
class Work:
    """For whom a tool works, and how it shows something in the chat."""

    db: Session
    caller: Account
    chat_id: int | None = None
    # Sends an event to the portal: a card, a proposal, a screen to open or to print.
    show: Callable[[dict[str, Any]], None] = field(default=lambda event: None)

    def project(self, key: str) -> Project:
        """The project, if the person is a member of it."""
        return ProjectAccess("viewer")(key, self.db, self.caller)

    def model(self, project: Project, key: str | None) -> Model:
        """One of its models; without a key, the only one it has. A wrong key is answered with
        the right ones, so nobody guesses."""
        models = list_models(project, self.db)
        if key is None and len(models) == 1:
            return models[0]
        try:
            return find_model(self.db, project, key or "")
        except HTTPException as no:
            keys = [model.key for model in models]
            there = f"Its models are: {', '.join(keys)}." if keys else "It has no models."
            raise fail(404, "not-found", f"There is no such model in this project. {there}") from no


class Asked(BaseModel):
    """What the model writes to use a tool. An unknown field is a mistake it can correct."""

    model_config = ConfigDict(extra="forbid")


class InProject(Asked):
    project: str


@dataclass(frozen=True)
class Tool:
    name: str
    about: str
    who: str  # the specialist that has it, or "orchestrator"
    doing: str  # what the chat says while it works, with the fields that were asked for
    asked: type[BaseModel]
    run: Callable[[Work, Any], Any]

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(self.name, self.about, _schema(self.asked))

    def says(self, given: Any) -> str:
        known = {k: v for k, v in given.items() if v is not None} if isinstance(given, dict) else {}
        if "kpi" in known:
            known["kpi"] = _labels().get(str(known["kpi"]), known["kpi"])  # ks is shown as KS
        try:
            return self.doing.format(**known)
        except (KeyError, IndexError, ValueError):
            return self.doing.partition(" {")[0]


def _labels() -> dict[str, str]:
    return {k["name"]: k["label"] for kind in registry.catalog() for k in kind["kpis"]}


TOOLS: dict[str, Tool] = {}


def tool(who: str, about: str, doing: str, name: str = ""):
    """Adds a function to the tools of a specialist. Its second argument says what it takes."""

    def add(run: Callable[[Work, Any], Any]):
        asked = next(v for k, v in get_type_hints(run).items() if k not in ("work", "return"))
        known = name or run.__name__
        TOOLS[known] = Tool(known, " ".join(about.split()), who, doing, asked, run)
        return run

    return add


def tools_of(*who: str) -> list[Tool]:
    """In a fixed order, so that what the service keeps can be used again."""
    from nexus_api.assistant.tools import (  # noqa: F401 - registers the tools
        changes,
        data,
        going,
        measures,
        over_time,
        pipelines,
        training,
    )

    return sorted((t for t in TOOLS.values() if t.who in who), key=lambda t: t.name)


def use(work: Work, call: ToolCall, allowed: list[Tool]) -> ToolResult:
    """Does what the model asked. Whatever goes wrong is told to it, so that it can correct it."""
    chosen = next((t for t in allowed if t.name == call.name), None)
    if chosen is None:
        return ToolResult(call.id, f"There is no tool called {call.name}.", is_error=True)
    try:
        asked = chosen.asked.model_validate(call.input)
        text = as_text(chosen.run(work, asked))
    except ValidationError as wrong:
        said = "; ".join(
            f"{'.'.join(map(str, e['loc'])) or 'input'}: {e['msg']}" for e in wrong.errors()[:5]
        )
        return ToolResult(call.id, f"It was not used. {said}", is_error=True)
    except HTTPException as no:
        work.db.rollback()
        detail = no.detail if isinstance(no.detail, dict) else {"message": str(no.detail)}
        return ToolResult(call.id, as_text(detail["message"]), is_error=True)
    except SQLAlchemyError:
        work.db.rollback()
        logger.exception("the tool %s could not read the database", chosen.name)
        return ToolResult(call.id, "Nexus could not read its database.", is_error=True)
    if len(text) > MOST_LETTERS:
        return ToolResult(call.id, "That is too much at once. Ask for less.", is_error=True)
    return ToolResult(call.id, text)


MOMENT = re.compile(r'"(\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?)(?:Z|\+00:00)"')


def _local(moment: re.Match[str]) -> str:
    at = datetime.fromisoformat(moment[1]).replace(tzinfo=UTC)
    return f'"{at.astimezone(ZoneInfo(get_settings().timezone)):%Y-%m-%d %H:%M}"'


def as_text(data: Any) -> str:
    """Data for the model, with every time in the time zone of this installation.

    Names written by people cannot look like tags of the instructions."""
    said = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False, default=str)
    said = MOMENT.sub(_local, privacy.people(said))
    return said.replace("<", "‹").replace(">", "›")


def _schema(asked: type[BaseModel]) -> dict[str, Any]:
    schema = asked.model_json_schema()
    kinds = schema.pop("$defs", {})

    def plain(node: Any) -> Any:
        if isinstance(node, list):
            return [plain(item) for item in node]
        if not isinstance(node, dict):
            return node
        if "$ref" in node:
            return plain(kinds[node["$ref"].rpartition("/")[2]])
        return {
            key: {name: plain(value) for name, value in item.items()}
            if key == "properties"
            else plain(item)
            for key, item in node.items()
            if key != "title" or not isinstance(item, str)
        }

    found = plain(schema)
    found.pop("description", None)
    return found
