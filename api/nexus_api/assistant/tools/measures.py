"""Projects, models, versions and evaluations, and which version is the best."""

from __future__ import annotations

from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, Field
from sqlalchemy import select

from nexus_api.assistant import ownership, rank
from nexus_api.assistant.privacy import clean
from nexus_api.assistant.screens import Place, link
from nexus_api.assistant.tools import Asked, InProject, Work, tool
from nexus_api.models import Evaluation, Model, ModelVersion, Pipeline
from nexus_api.routers.comparisons import _margins, list_comparisons
from nexus_api.routers.evaluations import find_evaluation, latest_evaluations
from nexus_api.routers.projects import list_projects
from nexus_api.routers.registry import list_models
from nexus_api.schemas import Stage

MOST_EVALUATIONS = 60
MOST_COMPARED = 8
FEWEST_ROWS = 5  # a smaller group could give away one customer
STATES = (
    "Aguascalientes,Baja California,Baja California Sur,Campeche,Coahuila,Colima,Chiapas,"
    "Chihuahua,Ciudad de México,Durango,Guanajuato,Guerrero,Hidalgo,Jalisco,Estado de México,"
    "Michoacán,Morelos,Nayarit,Nuevo León,Oaxaca,Puebla,Querétaro,Quintana Roo,San Luis Potosí,"
    "Sinaloa,Sonora,Tabasco,Tamaulipas,Tlaxcala,Veracruz,Yucatán,Zacatecas"
).split(",")


def number(value: float | None) -> float | None:
    return None if value is None else float(f"{value:.5g}")


def kpis_of(evaluation: Evaluation, only: list[str] | None = None) -> dict[str, float | None]:
    found = rank.values(evaluation)
    return {name: number(v) for name, v in found.items() if not only or name in only}


def brief(evaluation: Evaluation) -> dict[str, Any]:
    version = evaluation.model_version
    return {
        "evaluation": evaluation.id,
        "name": evaluation.name,
        "model": evaluation.model.key,
        "version": version.version if version else None,
        "stage": version.stage if version else None,
        "records_from": evaluation.data_from,
        "records_to": evaluation.data_to,
        "records": (evaluation.report or {}).get("rows"),
    }


# Projects ---------------------------------------------------------------


class Nothing(Asked):
    pass


@tool("models", "Every project of the person, with their role in it.", "Reading your projects")
def projects(work: Work, asked: Nothing) -> Any:
    return [
        {
            "project": p.key,
            "name": p.name,
            "about": clean(p.description),
            "role": p.role,
            "created_by": p.created_by,
            "created_by_this_person": ownership.is_theirs(p.created_by, work.caller),
            "models": p.models,
            "evaluations": p.evaluations,
        }
        for p in list_projects(work.db, work.caller)
    ]


@tool(
    "models",
    """What a project has: its models with their versions and stages, its saved comparisons and
    its pipelines. Start here when you do not know the key of something.""",
    "Reading the project {project}",
)
def read_project(work: Work, asked: InProject) -> Any:
    project = work.project(asked.project)
    pipelines = work.db.scalars(
        select(Pipeline).where(Pipeline.project_id == project.id).order_by(Pipeline.id)
    )
    return {
        "project": project.key,
        "name": project.name,
        "about": clean(project.description),
        "created_by": project.created_by,
        "models": [
            {
                "model": m.key,
                "name": m.name,
                "type": m.model_type,
                "about": clean(m.description),
                "versions": [version_out(v) for v in m.versions],
            }
            for m in list_models(project, work.db)
        ],
        "saved_comparisons": [
            {
                "comparison": c.id,
                "name": c.name,
                "evaluations": c.settings["evaluations"],
                "created_by": c.created_by,
            }
            for c in list_comparisons(project, work.db)
        ],
        "pipelines": [
            {"pipeline": p.key, "name": p.name, "created_by": p.created_by} for p in pipelines
        ],
    }


def version_out(version: ModelVersion) -> dict[str, Any]:
    return {
        "version": version.version,
        "stage": version.stage,
        "made_on": version.created_at.date(),
        "made_by": version.created_by,
        "notes": clean(version.notes),
    }


# Evaluations ---------------------------------------------------------------


class Choice(InProject):
    """Which evaluations. What is left out does not limit them."""

    model: str | None = Field(None, description="Key of the model; empty for every model")
    versions: list[int] | None = Field(None, description="Numbers of the versions")
    made_in_year: int | None = Field(
        None,
        description="Only versions that were made or registered in this year. An older version can "
        "have evaluations of this year: for those, use records_from and records_to",
    )
    stage: Stage | None = None
    records_from: date | None = Field(None, description="Only records of this day or later")
    records_to: date | None = Field(None, description="Only records of this day or earlier")

    def fits(self, version: ModelVersion | None) -> bool:
        if version is None:
            return not (self.versions or self.made_in_year or self.stage)
        return (
            (not self.versions or version.version in self.versions)
            and (not self.made_in_year or version.created_at.year == self.made_in_year)
            and (not self.stage or version.stage == self.stage)
        )

    def has_days(self, evaluation: Evaluation) -> bool:
        first = evaluation.data_from or evaluation.data_to
        last = evaluation.data_to or evaluation.data_from
        if self.records_from and (first is None or first < self.records_from):
            return False
        return not (self.records_to and (last is None or last > self.records_to))


def _models(work: Work, asked: Choice) -> list[Model]:
    project = work.project(asked.project)
    if asked.model:
        return [work.model(project, asked.model)]
    return list(list_models(project, work.db))


def _chosen(work: Work, asked: Choice) -> list[Evaluation]:
    found = [
        one
        for model in _models(work, asked)
        for one in latest_evaluations(work.db, model)
        if asked.fits(one.model_version) and asked.has_days(one)
    ]
    return sorted(found, key=lambda one: one.id)


def _never_measured(work: Work, asked: Choice, found: list[Evaluation]) -> list[str]:
    measured = {one.model_version_id for one in found}
    return [
        f"{model.name} v{version.version}"
        for model in _models(work, asked)
        for version in model.versions
        if asked.fits(version) and version.id not in measured
    ]


class Evaluations(Choice):
    kpis: list[str] | None = Field(None, description="Only these KPIs; empty for the main four")


@tool(
    "models",
    """The finished evaluations of a model, or of a whole project, with their KPIs, in order of
    the days of their records. Evaluations are on test records: ones people brought to measure a
    version, not the ones it was trained on.""",
    "Reading the evaluations of {project}",
)
def evaluations(work: Work, asked: Evaluations) -> Any:
    found = sorted(_chosen(work, asked), key=lambda e: (e.data_from or date.min, e.id))
    shown = found[-MOST_EVALUATIONS:]
    main = asked.kpis or [k["name"] for k in shown[-1].report["kpis"][:4]] if shown else []
    return {
        "evaluations": [brief(one) | {"kpis": kpis_of(one, main)} for one in shown],
        "older_ones_left_out": len(found) - len(shown),
        "note": None
        if asked.kpis
        else "Only the main KPIs are here. Others, such as calibration, can say the opposite: "
        "compare_evaluations has every KPI.",
        "versions_never_evaluated": _never_measured(work, asked, found),
    }


class OneEvaluation(InProject):
    evaluation: int


@tool(
    "models",
    """One evaluation in full: every KPI with what it means, whether it passed its checks, and its
    KPIs for each segment.""",
    "Reading evaluation {evaluation}",
)
def read_evaluation(work: Work, asked: OneEvaluation) -> Any:
    project = work.project(asked.project)
    one = find_evaluation(work.db, project, asked.evaluation)
    if one.report is None:
        return brief(one) | {"state": one.status, "problem": "It has no results."}
    report = one.report
    return brief(one) | {
        "created_by": one.created_by,
        "events": report.get("events"),
        "average_prediction": number(report.get("average_score")),
        "average_outcome": number(report.get("average_outcome")),
        "kpis": [
            {k: item[k] for k in ("name", "label", "unit", "higher_is_better", "description")}
            | {"value": number(item["value"])}
            for item in report["kpis"]
        ],
        "checks": report["checks"],
        "segments": [
            {
                "column": s["column"],
                "value": clean(s["value"]),
                "records": s["rows"],
                "kpis": {k: number(v) for k, v in list(s["kpis"].items())[:4]},
            }
            for s in report["segments"][:80]
            if s["rows"] >= FEWEST_ROWS
        ],
    }


class ByPlace(OneEvaluation):
    kpi: str = Field(description="Name of the KPI, as in ks")


@tool(
    "models",
    "One KPI of an evaluation in each state of Mexico. States with few cases have no KPI.",
    "Reading evaluation {evaluation} by state",
)
def evaluation_by_state(work: Work, asked: ByPlace) -> Any:
    project = work.project(asked.project)
    one = find_evaluation(work.db, project, asked.evaluation)
    return brief(one) | {
        "states": [
            {
                "state": STATES[int(place["code"]) - 1],
                "records": place["rows"],
                "average_outcome": number(place["average_outcome"]),
                asked.kpi: number(place["kpis"].get(asked.kpi)),
            }
            for place in (one.report or {}).get("regions") or []
            if place["rows"] >= FEWEST_ROWS
        ],
    }


# Comparing and choosing ---------------------------------------------------------------


@tool(
    "models",
    """Chooses the evaluations to put some versions side by side, as in versions 1 and 3. It takes
    only one evaluation for each version, all on the same records when there are any, and leaves
    the other months out: for all of them, use compare_over_time. Use it before
    compare_evaluations and before opening Compare.""",
    "Choosing evaluations of {project}",
)
def choose_evaluations(work: Work, asked: Choice) -> Any:
    found = _chosen(work, asked)
    group = rank.together(found)
    here = {rank._which(one) for one in group}
    others = {rank._which(one): one for one in found if rank._which(one) not in here}
    return {
        "on_the_same_records": [brief(one) for one in group],
        "evaluations_that_fit": len(found),
        "not_on_those_records": [
            brief(newest)
            | {"measured_on": [one.name for one in found if rank._which(one) == which]}
            for which, newest in others.items()
        ],
        "versions_never_evaluated": _never_measured(work, asked, found),
        "note": f"This is {len(group)} of the {len(found)} evaluations that fit. If they asked for "
        "all of them, or for a period, use compare_over_time instead. A version that is not on "
        "those records can still share older ones with some of the others: choose again with only "
        f"those versions. Compare takes up to {MOST_COMPARED} evaluations; with more, ask which "
        "ones.",
    }


class Compared(InProject):
    evaluations: list[int] = Field(min_length=2, max_length=MOST_COMPARED)
    kpis: list[str] | None = Field(None, description="Only these KPIs; empty for all")


@tool(
    "models",
    """Compares 2 to 8 evaluations: their KPIs side by side, and whether the differences with the
    first one could be luck. For more, or for a whole period, use compare_over_time. The chat
    shows bars of its first four KPIs; curves, such as ROC, are only on the screen compare, so
    open it when they ask for one.""",
    "Comparing evaluations of {project}",
)
def compare_evaluations(work: Work, asked: Compared) -> Any:
    project = work.project(asked.project)
    ids = list(dict.fromkeys(asked.evaluations))
    found = [find_evaluation(work.db, project, number) for number in ids]
    place = link(
        work.db, work.caller, Place(screen="compare", project=project.key, evaluations=ids)
    )
    first, *others = found
    if any(one.model.model_type != first.model.model_type for one in others):
        return {"problem": "These models make different kinds of prediction."}
    known = [k for k in first.report["kpis"] if not asked.kpis or k["name"] in asked.kpis]
    work.show(
        {
            "type": "card",
            "card": {
                "kind": "comparison",
                "title": place.title,
                "to": place.to,
                "evaluations": [_named(one) for one in found],
                "same_records": len({rank.records_of(one) for one in found}) == 1,
                "kpis": [
                    {k: item[k] for k in ("name", "label", "unit", "higher_is_better")}
                    | {"values": [rank.values(one).get(item["name"]) for one in found]}
                    for item in known[:4]
                ],
            },
        }
    )
    return {
        "same_records": len({rank.records_of(one) for one in found}) == 1,
        "evaluations": [brief(one) | {"kpis": kpis_of(one, asked.kpis)} for one in found],
        "differences_with_the_first": [
            {"evaluation": one.id, "kpis": luck(one, first, [k["name"] for k in known])}
            for one in others[:3]
        ],
    }


def _named(evaluation: Evaluation) -> dict[str, Any]:
    return {
        "id": evaluation.id,
        "name": evaluation.name,
        "version": rank.name_of(evaluation),
        "records": evaluation.report["rows"],
        "records_from": evaluation.data_from and evaluation.data_from.isoformat(),
        "records_to": evaluation.data_to and evaluation.data_to.isoformat(),
    }


def luck(one: Evaluation, other: Evaluation, kpis: list[str]) -> dict[str, Any]:
    """How far each difference could move by luck: 95 of 100 samples fall in the range."""
    ranges = _margins(one.id, other.id)["ranges"]
    mine, theirs = rank.values(one), rank.values(other)
    return {
        name: {
            "difference": number(mine[name] - theirs[name]),
            "from": number(ranges[name][0]),
            "to": number(ranges[name][1]),
            "could_be_luck": ranges[name][0] <= 0 <= ranges[name][1],
        }
        for name in kpis
        if name in ranges and mine.get(name) is not None and theirs.get(name) is not None
    }


class Limit(BaseModel):
    kpi: str
    operator: Literal[">=", ">", "<=", "<"]
    value: float = Field(description="Ratios from 0 to 1: 40% is 0.4")


class Rule(Choice):
    kpi: str = Field(description="The KPI that decides, as in ks, auc or f1")
    limits: list[Limit] = Field([], description="What a version must also meet")


@tool(
    "models",
    """The best version under a rule: the KPI that decides and, if the person wants, limits on
    others. Nexus calculates it, on the same records for every version, and says whether the lead
    could be luck. It also shows the ranking in the chat.""",
    "Ranking the versions of {project} by {kpi}",
)
def best_version(work: Work, asked: Rule) -> Any:
    found = _chosen(work, asked)
    limits = [rank.Limit(x.kpi, x.operator, x.value) for x in asked.limits]
    result = rank.rank(found, asked.kpi, limits)
    best = result.best_first
    lead = luck(best[0], best[1], [asked.kpi]).get(asked.kpi) if len(best) > 1 else None
    kpi = {k: result.kpi[k] for k in ("name", "label", "unit", "higher_is_better")}
    if best:
        ids = [one.id for one in best[:MOST_COMPARED]]
        name = "compare" if len(ids) > 1 else "evaluation"
        place = Place(screen=name, project=asked.project, evaluations=ids, evaluation=ids[0])
        records = _named(best[0])
        work.show(
            {
                "type": "card",
                "card": {
                    "kind": "ranking",
                    "title": f"Versions by {kpi['label']}",
                    "to": link(work.db, work.caller, place).to,
                    "kpi": kpi,
                    "limits": [vars(limit) for limit in limits],
                    "rows": [_named(e) | {"value": rank.values(e)[asked.kpi]} for e in best],
                    "left_out": [
                        {"version": rank.name_of(e), "why": why} for e, why in result.left_out
                    ],
                    "elsewhere": result.elsewhere,
                    "records": {k: records[k] for k in ("records", "records_from", "records_to")},
                    "lead": lead,
                },
            }
        )
    return {
        "kpi": kpi,
        "best_first": [brief(e) | {"kpis": kpis_of(e)} for e in best],
        "lead_of_the_first_over_the_second": lead,
        "outside_the_limits": [brief(e) | {"why": why} for e, why in result.left_out],
        "not_measured_on_these_records": result.elsewhere,
        "versions_never_evaluated": _never_measured(work, asked, found),
    }
