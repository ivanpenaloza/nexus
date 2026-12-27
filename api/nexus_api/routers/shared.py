"""What can be read through a share. There is only GET here: nothing can be changed.

Each endpoint first asks ``sharing.Reach`` for the thing, and answers in the shape of the endpoint
of the project with the same name, so the portal draws it with the same pages. Three things never
come out: single records, who made each thing, and the reason of a failure, which can quote a value
of the file.
"""

from fastapi import APIRouter
from nexus_kpi import catalog

from nexus_api import sharing
from nexus_api.models import Model, SharePerson
from nexus_api.routers import comparisons, evaluations, maps, runs
from nexus_api.routers.projects import _out as project_out
from nexus_api.routers.shares import model_key, thing_id
from nexus_api.schemas import (
    ComparisonOut,
    CurveOut,
    EvaluationDetail,
    EvaluationOut,
    HexagonsOut,
    HistoryOut,
    MarginsOut,
    ModelOut,
    Municipality,
    PlacesOut,
    ProjectOut,
    RunsOut,
    SavedArea,
    SharedOut,
    StateCode,
    ToolOut,
)
from nexus_api.sharing import WITH_HEXAGONS, WITH_TOWNS, Shared
from nexus_api.training import Source

router = APIRouter(prefix="/shared", tags=["shared"])

PROJECT = "shared"  # instead of its key, which is not part of what was shared


@router.get("", response_model=SharedOut)
def open_share(reach: Shared):
    share, visitor = reach.share, reach.visitor
    person = reach.db.get(SharePerson, (share.id, visitor.email)) if visitor else None
    out = SharedOut(
        kind=share.kind,
        id=thing_id(share),
        model=model_key(reach.db, share),
        view=share.view,
        name=sharing.name_of(reach.db, share),
        shared_by=person.added_by if person else share.created_by,
        email=visitor.email if visitor else None,
    )
    sharing.write_down(reach)
    return out


@router.get("/project", response_model=ProjectOut)
def project(reach: Shared):
    """The project when it is what was shared; otherwise only that its visitor cannot change it."""
    if reach.share.kind != "project":
        nothing = {"name": "", "description": "", "created_by": ""}
        return ProjectOut(key=PROJECT, role="viewer", created_at=reach.share.created_at, **nothing)
    out = project_out(reach.db, reach.whole_project(), "viewer")
    return out.model_copy(update={"key": PROJECT, "created_by": ""})


@router.get("/catalog")
def model_types(_reach: Shared):
    return catalog()


@router.get("/borders/states")
def state_borders(_reach: Shared):
    return maps._borders("states")


@router.get("/borders/names")
def municipality_names(_reach: Shared):
    return maps._borders("names")


@router.get("/borders/states/{state}")
def municipality_borders(state: StateCode, _reach: Shared):
    return maps._borders(state)


# Models ---------------------------------------------------------------------------------


def _model(model: Model, *, in_a_map: bool) -> ModelOut:
    out = ModelOut.model_validate(model)
    hidden = {"created_by": ""} | ({"notes": "", "training_run": None} if in_a_map else {})
    versions = [version.model_copy(update=hidden) for version in out.versions]
    return out.model_copy(update={"created_by": "", "versions": versions})


@router.get("/models", response_model=list[ModelOut])
def list_models(reach: Shared):
    """Every model of a project, or the one that a map shows."""
    in_a_map = reach.share.kind == "map"
    return [_model(model, in_a_map=in_a_map) for model in reach.mapped_models()]


@router.get("/models/{model_key}", response_model=ModelOut)
def get_model(model_key: str, reach: Shared):
    return _model(reach.model(model_key), in_a_map=False)


@router.get("/models/{model_key}/places", response_model=PlacesOut)
def model_by_place(model_key: str, reach: Shared):
    model = reach.mapped_model(model_key)
    return evaluations.places_out(evaluations.latest_evaluations(reach.db, model, by_state=True))


@router.get("/models/{model_key}/history", response_model=HistoryOut)
def model_history(model_key: str, reach: Shared):
    model, only = reach.compared(model_key)
    if only is not None:  # an older one is not replaced here by a later one that was not shared
        finished = [one for one in only if one.status == "succeeded"]
        return comparisons.history_out(evaluations.in_order(finished))
    return comparisons.history_out(evaluations.latest_evaluations(reach.db, model))


@router.get("/models/{model_key}/runs", response_model=RunsOut)
def list_runs(model_key: str, reach: Shared, source: Source):
    model, only = reach.compared(model_key)
    return runs.runs_out(reach.db, source, reach.project, model, only)


@router.get("/models/{model_key}/runs/{run_id}/curves", response_model=list[CurveOut])
def run_curves(run_id: str, model_key: str, reach: Shared, source: Source):
    model, only = reach.compared(model_key)
    if only is not None and run_id not in {
        e.model_version.training_run for e in only if e.model_version
    }:
        raise sharing.outside()
    return runs.curves_out(source, reach.project, model, run_id)


# Evaluations ----------------------------------------------------------------------------


def _hide(out: EvaluationOut) -> EvaluationOut:
    return out.model_copy(update={"created_by": "", "error": None})


@router.get("/evaluations", response_model=list[EvaluationOut])
def list_evaluations(reach: Shared, model: str | None = None):
    if model is None:
        found = evaluations.evaluations_out(reach.db, reach.whole_project(), None)
    else:
        found = evaluations.evaluations_out(reach.db, reach.project, reach.model(model))
    return [_hide(one) for one in found]


@router.get("/evaluations/{evaluation_id}", response_model=EvaluationDetail)
def get_evaluation(evaluation_id: int, reach: Shared):
    detail = _hide(evaluations._out(reach.report(evaluation_id), EvaluationDetail))
    if detail.report:
        detail.report = evaluations._without_records(detail.report)
    return detail


@router.get("/evaluations/{evaluation_id}/margins", response_model=MarginsOut)
def difference_margins(evaluation_id: int, against: int, reach: Shared):
    return comparisons.margins_between(reach.report(evaluation_id), reach.report(against))


# Comparisons ----------------------------------------------------------------------------


@router.get("/comparisons", response_model=list[ComparisonOut])
def list_comparisons(reach: Shared):
    found = comparisons.list_comparisons(reach.whole_project(), reach.db)
    return [_comparison(one) for one in found]


@router.get("/comparisons/{comparison_id}", response_model=ComparisonOut)
def get_comparison(comparison_id: int, reach: Shared):
    out = _comparison(reach.comparison(comparison_id))
    if reach.share.kind == "comparison":
        as_shared = {"name": reach.share.name, "settings": reach.share.settings}
        out = ComparisonOut(**out.model_dump() | as_shared)
    return out


def _comparison(found) -> ComparisonOut:
    return ComparisonOut.model_validate(found).model_copy(update={"created_by": ""})


# Maps -----------------------------------------------------------------------------------


@router.get("/tools", response_model=list[ToolOut])
def list_maps(reach: Shared):
    found = [ToolOut.model_validate(tool) for tool in reach.maps()]
    return [tool.model_copy(update={"created_by": ""}) for tool in found]


@router.get("/tools/{tool_id}/areas", response_model=list[SavedArea])
def saved_areas(tool_id: int, evaluation: int, reach: Shared):
    return maps.areas_out(reach.map(tool_id), maps.places_of(reach.mapped(evaluation)))


@router.get("/evaluations/{evaluation_id}/municipalities", response_model=list[Municipality])
def by_municipality(evaluation_id: int, state: StateCode, reach: Shared):
    return maps.places_of(reach.mapped(evaluation_id, WITH_TOWNS)).municipalities(state)


@router.get("/evaluations/{evaluation_id}/hexagons", response_model=HexagonsOut)
def by_hexagon(evaluation_id: int, view: maps.View, reach: Shared, level: maps.Level = 0):
    data = maps.places_of(reach.mapped(evaluation_id, WITH_HEXAGONS))
    return maps.hexagons_out(data, view, level)
