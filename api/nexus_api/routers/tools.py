"""The maps that the members of a project add to it."""

from fastapi import APIRouter, status
from sqlalchemy import func, select

from nexus_api import audit
from nexus_api.deps import Caller, Db, Editable, Viewable, fail
from nexus_api.models import Project, ProjectTool
from nexus_api.schemas import ToolIn, ToolOut, ToolPatch

router = APIRouter(prefix="/projects/{project_key}/tools", tags=["tools"])

MOST_TOOLS = 30


def find_tool(db, project: Project, tool_id: int) -> ProjectTool:
    tool = db.get(ProjectTool, tool_id)
    if tool is None or tool.project_id != project.id:
        raise fail(404, "not-found", "There is no such map in this project.")
    return tool


@router.get("", response_model=list[ToolOut])
def list_tools(project: Viewable, db: Db):
    return db.scalars(
        select(ProjectTool).where(ProjectTool.project_id == project.id).order_by(ProjectTool.id)
    ).all()


@router.post("", response_model=ToolOut, status_code=status.HTTP_201_CREATED)
def add_tool(body: ToolIn, project: Editable, db: Db, caller: Caller):
    count = db.scalar(select(func.count()).where(ProjectTool.project_id == project.id))
    if count >= MOST_TOOLS:
        raise fail(409, "too-many", f"A project can have up to {MOST_TOOLS} maps.")
    tool = ProjectTool(
        project_id=project.id,
        kind=body.kind,
        name=body.name.strip() or "Map",
        settings=body.settings.model_dump(exclude_none=True),
        created_by=caller.user_name,
    )
    db.add(tool)
    audit.record(
        db, caller.user_name, "tool.added", project=project, target=tool.name, kind=tool.kind
    )
    db.commit()
    return tool


@router.patch("/{tool_id}", response_model=ToolOut)
def change_tool(tool_id: int, body: ToolPatch, project: Editable, db: Db, caller: Caller):
    """Change the name, the kind of map or the settings."""
    tool = find_tool(db, project, tool_id)
    detail = {}
    if body.name and body.name.strip() and body.name.strip() != tool.name:
        detail["name"] = tool.name = body.name.strip()
    if body.kind and body.kind != tool.kind:
        detail["kind"] = tool.kind = body.kind
    if body.settings is not None:
        settings = body.settings.model_dump(exclude_none=True)
        if settings.get("state") != tool.settings.get("state"):
            detail["state"] = settings.get("state") or "Mexico"
        if settings["areas"] != tool.settings.get("areas", []):
            detail["areas"] = ", ".join(a["name"] for a in settings["areas"]) or "none"
        tool.settings = settings
    if detail:
        audit.record(
            db, caller.user_name, "tool.changed", project=project, target=tool.name, **detail
        )
    db.commit()
    return tool


@router.delete("/{tool_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_tool(tool_id: int, project: Editable, db: Db, caller: Caller):
    """Remove a map from the project. The evaluations it shows are not touched."""
    tool = find_tool(db, project, tool_id)
    db.delete(tool)
    audit.record(
        db, caller.user_name, "tool.removed", project=project, target=tool.name, kind=tool.kind
    )
    db.commit()
