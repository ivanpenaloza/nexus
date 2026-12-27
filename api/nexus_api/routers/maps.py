"""What the maps draw: the borders of Mexico, and the numbers of any place."""

import json
from datetime import timedelta
from functools import lru_cache
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from nexus_kpi import geo
from nexus_kpi.places import HEXAGON_METRES, Places
from sqlalchemy import select

from nexus_api import audit, places
from nexus_api.clock import now
from nexus_api.deps import Caller, Db, Editable, Viewable, fail
from nexus_api.models import AuditRecord, Evaluation, Project, ProjectTool
from nexus_api.routers.evaluations import find_evaluation
from nexus_api.routers.tools import find_tool
from nexus_api.schemas import (
    HexagonsOut,
    Municipality,
    PlaceNumbers,
    RecordsOut,
    SavedArea,
    Shape,
    StateCode,
)

borders = APIRouter(prefix="/borders", tags=["maps"])
router = APIRouter(prefix="/projects/{project_key}", tags=["maps"])

WRITTEN_AGAIN_AFTER = timedelta(hours=1)


@lru_cache(maxsize=40)
def _border_file(name: str) -> bytes:
    if name == "states":
        content = geo.states()
    elif name == "names":
        content = geo.names()
    else:
        content = geo.municipalities(name)
    return json.dumps(content, ensure_ascii=False, separators=(",", ":")).encode()


def _borders(name: str) -> Response:
    headers = {"Cache-Control": "private, max-age=86400"}
    return Response(_border_file(name), media_type="application/json", headers=headers)


@borders.get("/states")
def state_borders(_caller: Caller):
    """The 32 states as GeoJSON."""
    return _borders("states")


@borders.get("/names")
def municipality_names(_caller: Caller):
    """The name of every municipality by its code."""
    return _borders("names")


@borders.get("/states/{state}")
def municipality_borders(state: StateCode, _caller: Caller):
    """The municipalities of one state as GeoJSON, with the exact border of the state."""
    return _borders(state)


def _places(db, project: Project, evaluation_id: int) -> tuple[Evaluation, Places]:
    evaluation = find_evaluation(db, project, evaluation_id)
    return evaluation, places_of(evaluation)


def places_of(evaluation: Evaluation) -> Places:
    if evaluation.status != "succeeded":
        raise fail(409, "no-report", "This evaluation has no results.")
    return places.of(evaluation)


def _view(
    west: Annotated[float, Query(ge=-180, le=180)],
    south: Annotated[float, Query(ge=-90, le=90)],
    east: Annotated[float, Query(ge=-180, le=180)],
    north: Annotated[float, Query(ge=-90, le=90)],
):
    return west, south, east, north


View = Annotated[tuple[float, float, float, float], Depends(_view)]
Level = Annotated[int, Query(ge=0, lt=len(HEXAGON_METRES))]


@router.get("/evaluations/{evaluation_id}/municipalities", response_model=list[Municipality])
def by_municipality(evaluation_id: int, state: StateCode, project: Viewable, db: Db):
    """The numbers of each municipality of a state that has enough records."""
    return _places(db, project, evaluation_id)[1].municipalities(state)


@router.get("/evaluations/{evaluation_id}/hexagons", response_model=HexagonsOut)
def by_hexagon(
    evaluation_id: int,
    view: View,
    project: Viewable,
    db: Db,
    level: Level = 0,
):
    """The records in view gathered in hexagons of a fixed size."""
    return hexagons_out(_places(db, project, evaluation_id)[1], view, level)


def hexagons_out(data: Places, view: View, level: int) -> dict:
    found = data.hexagons(view, level)
    return {"metres": HEXAGON_METRES[level], "hexagons": found}


@router.get("/evaluations/{evaluation_id}/records", response_model=RecordsOut)
def single_records(evaluation_id: int, view: View, project: Editable, db: Db, caller: Caller):
    """Where each customer is: only for editors, and written in the activity log."""
    evaluation, data = _places(db, project, evaluation_id)
    found = data.records(view)
    recently = select(AuditRecord.id).where(
        AuditRecord.project_id == project.id,
        AuditRecord.user_name == caller.email,
        AuditRecord.action == "records.opened",
        AuditRecord.target == evaluation.name,
        AuditRecord.at > now() - WRITTEN_AGAIN_AFTER,
    )
    if found["records"] and db.scalar(recently.limit(1)) is None:
        audit.record(
            db,
            caller.email,
            "records.opened",
            project=project,
            target=evaluation.name,
            evaluation_id=evaluation.id,
        )
        db.commit()
    return found


@router.post("/evaluations/{evaluation_id}/area", response_model=PlaceNumbers | None)
def measure_area(evaluation_id: int, shape: Shape, project: Editable, db: Db):
    """The numbers of an area that is being drawn; empty when it has too few records."""
    return _places(db, project, evaluation_id)[1].area(shape.states, shape.polygon)


@router.get("/tools/{tool_id}/areas", response_model=list[SavedArea])
def saved_areas(tool_id: int, evaluation: int, project: Viewable, db: Db):
    """The numbers of the areas saved in a map, which every member can see."""
    tool = find_tool(db, project, tool_id)
    return areas_out(tool, _places(db, project, evaluation)[1])


def areas_out(tool: ProjectTool, data: Places) -> list[dict]:
    return [
        {"id": area["id"], "numbers": data.area(area.get("states"), area.get("polygon"))}
        for area in tool.settings.get("areas", [])
    ]
