"""Finding things by name, opening screens and printing."""

from __future__ import annotations

import unicodedata
from typing import Any, Literal

from pydantic import Field
from sqlalchemy import select

from nexus_api.assistant.screens import PRINTABLE, Place, link
from nexus_api.assistant.tools import Asked, Work, tool
from nexus_api.deps import fail
from nexus_api.models import Evaluation, Model, Pipeline, SavedComparison
from nexus_api.routers.pipelines import _mine
from nexus_api.routers.shares import shared_with_me as received_by

MOST_FOUND = 25


class Words(Asked):
    words: str = Field(min_length=1, max_length=120, description="Part of a name")


def _plain(text: str) -> str:
    letters = unicodedata.normalize("NFKD", text.lower().replace("-", " "))
    return "".join(c for c in letters if not unicodedata.combining(c))


@tool(
    "orchestrator",
    """Finds projects, models, evaluations, saved comparisons and pipelines by their name, in every
    project of the person. Use it when they name something and you do not know its key.""",
    "Looking for “{words}”",
)
def find(work: Work, asked: Words) -> Any:
    mine = _mine(work.db, work.caller)
    projects = {number: project for number, (project, _) in mine.items()}
    things = [("project", p.key, p.name, p) for p in projects.values()]
    for table, kind in ((Model, "model"), (Pipeline, "pipeline")):
        rows = work.db.scalars(select(table).where(table.project_id.in_(projects)))
        things += [(kind, row.key, row.name, projects[row.project_id]) for row in rows]
    for table, kind in ((SavedComparison, "comparison"), (Evaluation, "evaluation")):
        columns = select(table.id, table.name, table.project_id)
        rows = work.db.execute(
            columns.where(table.project_id.in_(projects)).order_by(table.id.desc())
        )
        things += [(kind, row.id, row.name, projects[row.project_id]) for row in rows]
    wanted = _plain(asked.words).split()
    scored = []
    for kind, key, name, project in things:
        text = _plain(f"{name} {key}")
        points = sum(word in text for word in wanted)
        if points:
            scored.append((points, {"kind": kind, kind: key, "name": name, "project": project.key}))
    best = max((points for points, _ in scored), default=0)
    found = [thing for points, thing in scored if points == best]
    return {"found": found[:MOST_FOUND], "more": max(0, len(found) - MOST_FOUND)}


@tool(
    "orchestrator",
    """Opens a screen of Nexus for the person, now. Use it when they ask to go somewhere, to see
    something or to open it. The chat stays open beside it.""",
    "Opening a screen",
)
def open_screen(work: Work, asked: Place) -> Any:
    found = link(work.db, work.caller, asked)
    work.show({"type": "go", "to": found.to, "title": found.title})
    return {"opened": found.title}


class Printed(Asked):
    screen: Literal["evaluation", "compare"]
    project: str
    evaluation: int | None = None
    evaluations: list[int] | None = Field(None, max_length=8)
    comparison: int | None = None


@tool(
    "orchestrator",
    """Prints the report of an evaluation or a comparison: it opens the screen and then the print
    window, where the person can also save it as a PDF. Only when they ask to print it.""",
    "Preparing to print",
)
def print_screen(work: Work, asked: Printed) -> Any:
    if asked.screen not in PRINTABLE:
        raise fail(422, "cannot-print", "Only reports and comparisons can be printed.")
    found = link(work.db, work.caller, Place(**asked.model_dump()))
    work.show({"type": "print", "to": found.to, "title": found.title})
    return {"printing": found.title}


@tool(
    "orchestrator",
    """What other people shared with the person, newest first: they can only look at it, and it is
    not in their projects, so no other tool reads it. The person opens each one in the screen
    "shared".""",
    "Reading what was shared with you",
)
def shared_with_me(work: Work, asked: Asked) -> Any:
    kinds = {"evaluation": "report"}
    found = [
        {
            "kind": kinds.get(one.kind, one.kind),
            "name": one.name,
            "about": one.about,
            "shared_by": one.shared_by,
            "shared_at": one.shared_at,
            "opened_before": not one.is_new,
        }
        for one in received_by(work.db, work.caller)
    ]
    return {"shared_with_the_person": found[:MOST_FOUND], "how_many": len(found)}
