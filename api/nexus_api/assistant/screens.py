"""Every screen that the assistant can open, and what the person has in front of them.

The model never writes an address: it names a screen and a thing, Nexus checks that the person can
see it and builds the address here. ``tests/test_assistant_screens.py`` compares this list with
the routes of the portal, so a new screen cannot be forgotten.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Literal
from urllib.parse import parse_qs, urlencode

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from nexus_api import tables
from nexus_api.deps import ProjectAccess, fail
from nexus_api.models import Account
from nexus_api.pipelines import show
from nexus_api.routers.comparisons import _find as find_comparison
from nexus_api.routers.evaluations import find_evaluation
from nexus_api.routers.pipelines import _find_run as find_run
from nexus_api.routers.pipelines import find_pipeline
from nexus_api.routers.registry import find_model

# The names are the ones the model uses; the paths are written as in portal/src/app.tsx.
PATHS = {
    "projects": "/",
    "project": "/p/:project",
    "model": "/p/:project/models/:model",
    "training_runs": "/p/:project/models/:model/runs",
    "system": "/p/:project/system",
    "features": "/p/:project/data-and-features",
    "editor": "/p/:project/models/:model/editor",
    "vscode": "/p/:project/models/:model/vscode",
    "production": "/p/:project/models/:model/production",
    "new_evaluation": "/p/:project/evaluations/new",
    "evaluation": "/p/:project/evaluations/:evaluation",
    "compare": "/p/:project/compare",
    "table": "/p/:project/data/:table",
    "pipelines": "/pipelines",
    "schedules": "/schedules",
    "engine": "/engine",
    "shared": "/shared",
    "pipeline": "/p/:project/pipelines/:pipeline",
    "pipeline_control": "/p/:project/pipelines/:pipeline/control",
    "block": "/p/:project/pipelines/:pipeline/runs/:run/:block",
}
ScreenName = Literal[
    "projects",
    "project",
    "model",
    "training_runs",
    "system",
    "features",
    "editor",
    "vscode",
    "production",
    "new_evaluation",
    "evaluation",
    "compare",
    "table",
    "pipelines",
    "schedules",
    "engine",
    "shared",
    "pipeline",
    "pipeline_control",
    "block",
]
Tab = Literal["models", "evaluations", "data", "pipelines", "map", "people", "activity"]
PRINTABLE = ("evaluation", "compare")


class Place(BaseModel):
    """A screen, and the thing it is about."""

    model_config = ConfigDict(extra="forbid")

    screen: ScreenName
    project: str | None = Field(None, description="Key of the project")
    tab: Tab | None = Field(None, description="Only for the screen project")
    model: str | None = Field(None, description="Key of the model")
    evaluation: int | None = Field(None, description="Id of the evaluation")
    evaluations: list[int] | None = Field(
        None, description="For compare: the ids of 2 to 8 evaluations", max_length=8
    )
    comparison: int | None = Field(None, description="For compare: id of a saved comparison")
    table: str | None = Field(None, description="Key of the table, for table")
    pipeline: str | None = Field(None, description="Key of the pipeline")
    run: int | None = Field(None, description="Number of the run, for pipeline and block")
    block: str | None = Field(None, description="Id of the block, for block")


@dataclass(frozen=True)
class Link:
    to: str
    title: str


def link(db: Session, caller: Account, place: Place) -> Link:
    """The address of something that exists and that the person can see."""
    path = PATHS[place.screen]
    needed = re.findall(r":(\w+)", path)
    missing = [name for name in needed if getattr(place, name) is None]
    if missing:
        raise fail(422, "missing", f"This screen also needs: {', '.join(missing)}.")
    title, query = _check(db, caller, place)
    to = re.sub(r":(\w+)", lambda found: str(getattr(place, found[1])), path)
    return Link(f"{to}?{urlencode(query, safe=',')}" if query else to, title)


def _check(db: Session, caller: Account, place: Place) -> tuple[str, dict[str, Any]]:
    simple = {"projects": "Projects", "pipelines": "Pipelines", "schedules": "Schedules"}
    simple |= {"engine": "Engine", "shared": "Shared with me"}
    if place.screen in simple:
        return simple[place.screen], {}
    minimum = "editor" if place.screen in ("new_evaluation", "vscode") else "viewer"
    project = ProjectAccess(minimum)(place.project, db, caller)
    match place.screen:
        case "project":
            tab = place.tab if place.tab != "models" else None
            title = f"{project.name}, {place.tab}" if tab else project.name
            return title, {"tab": tab} if tab else {}
        case "model":
            return find_model(db, project, place.model).name, {}
        case "training_runs":
            return f"Training runs of {find_model(db, project, place.model).name}", {}
        case "system":
            return f"The whole system of {project.name}", {}
        case "features":
            return f"Data and features of {project.name}", {}
        case "editor":
            return f"Files of {find_model(db, project, place.model).name}", {}
        case "vscode":
            return f"{find_model(db, project, place.model).name} in VS Code", {}
        case "production":
            return f"Production of {find_model(db, project, place.model).name}", {}
        case "new_evaluation":
            query = {"model": find_model(db, project, place.model).key} if place.model else {}
            return "New evaluation", query
        case "evaluation":
            return find_evaluation(db, project, place.evaluation).name, {}
        case "compare":
            return _compared(db, project, place)
        case "table":
            return tables.find(db, project, place.table).name, {}
        case _:
            return _pipeline(db, project, place)


def _compared(db: Session, project, place: Place) -> tuple[str, dict[str, Any]]:
    if place.comparison is not None:
        found = find_comparison(db, project, place.comparison)
        return found.name, {"saved": found.id}
    ids = list(dict.fromkeys(place.evaluations or []))
    if len(ids) < 2:
        raise fail(422, "too-few", "Comparing needs from 2 to 8 evaluations.")
    for number in ids:
        if find_evaluation(db, project, number).status != "succeeded":
            raise fail(409, "not-finished", f"Evaluation {number} has not finished.")
    return f"Compare {len(ids)} evaluations", {"ids": ",".join(map(str, ids))}


def _pipeline(db: Session, project, place: Place) -> tuple[str, dict[str, Any]]:
    pipeline = find_pipeline(db, project, place.pipeline)
    if place.screen == "pipeline_control":
        return f"Control of {pipeline.name}", {}
    if place.run is None:
        return pipeline.name, {}
    run = find_run(db, pipeline, place.run)
    if place.screen == "pipeline":
        return f"{pipeline.name}, run {run.number}", {"run": run.number}
    step = show.step_of(run, place.block)
    if step is None:
        raise fail(404, "not-found", "The run has no such block.")
    return f"{step['title']}, run {run.number}", {}


def _parts(path: str) -> dict[str, Any]:
    """The screen of an address and the names written in it. As in the portal, it can end in / and
    capital letters are the same."""
    path = path.rstrip("/") or "/"
    for name, pattern in PATHS.items():
        shape = re.sub(r":(\w+)", r"(?P<\1>[^/]+)", pattern)
        if found := re.fullmatch(shape, path, re.IGNORECASE):
            return {"screen": name, **found.groupdict()}
    return {}


def seen(db: Session, caller: Account, path: str, search: str) -> dict[str, Any]:
    """What is on the person's screen. Only what they can see; anything else is left out."""
    values = _parts(path)
    name = values.get("screen")
    asked = {key: value[0] for key, value in parse_qs(search.lstrip("?")).items()}
    if name == "project" and asked.get("tab"):
        values["tab"] = asked["tab"]
    if name == "pipeline" and asked.get("run"):
        values["run"] = asked["run"]
    if name == "compare" and asked.get("saved"):
        values["comparison"] = asked["saved"]
    elif name == "compare":
        values["evaluations"] = [part for part in asked.get("ids", "").split(",") if part][:8]
    try:
        place = Place.model_validate(values)
        title = link(db, caller, place).title
    except (ValueError, HTTPException):
        return _only_project(db, caller, name, values.get("project"))
    return place.model_dump(exclude_none=True) | {"title": title}


def _only_project(
    db: Session, caller: Account, name: str | None, key: str | None
) -> dict[str, Any]:
    """Compare before anything is chosen, or something that is gone: the project is still known.
    Nothing is said of someone else's project."""
    try:
        project = ProjectAccess("viewer")(key, db, caller) if key else None
    except HTTPException:
        project = None
    if project is None:
        return {}
    screen = "compare" if name == "compare" else "project"
    return {"screen": screen, "project": project.key, "title": project.name}
