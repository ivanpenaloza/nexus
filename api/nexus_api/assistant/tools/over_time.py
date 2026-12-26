"""Every evaluation of a model in some months, one line for each version.

``choose_evaluations`` takes one evaluation for each version, because a table of KPIs is only fair
on the same records. When a person asks for all the ones of a year, nothing may be left out
without saying it: this takes them all, and compares two versions only in the months that both
were measured on the same records.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import date
from itertools import combinations
from typing import Any

from pydantic import Field

from nexus_api.assistant import rank
from nexus_api.assistant.screens import Place, link
from nexus_api.assistant.tools import Work, tool
from nexus_api.assistant.tools.measures import (
    MOST_COMPARED,
    MOST_EVALUATIONS,
    Choice,
    _chosen,
    _models,
    _named,
    _never_measured,
    brief,
    kpis_of,
    luck,
    number,
)
from nexus_api.deps import fail
from nexus_api.models import Evaluation
from nexus_api.routers.comparisons import _margins
from nexus_api.routers.evaluations import find_evaluation, latest_evaluations

MOST_DRAWN = 400  # a year of one evaluation a day; the oldest are left out, and it is said
MOST_KPIS = 12
MOST_PAIRS = 10
MOST_LUCK = 3


class Period(Choice):
    evaluations: list[int] | None = Field(
        None, max_length=MOST_DRAWN, description="Only these ids; empty for every one that fits"
    )
    kpis: list[str] | None = Field(None, description="Only these KPIs; empty for the main four")


@tool(
    "models",
    """Compares every evaluation of a period, such as all the ones of 2026, or more than 8, with
    all their versions and months. It leaves none out. The chat shows a chart with a line for each
    version, where the person changes the KPI. For the evaluations of a year, give records_from
    and records_to with its first and last day, and not made_in_year.""",
    "Comparing every evaluation of {project}",
)
def compare_over_time(work: Work, asked: Period) -> Any:
    found = _every_one(work, asked)
    dated = sorted((e for e in found if _day(e)), key=lambda e: (_day(e), e.id))
    left_out = _left_out(work, asked, found) + [
        {"evaluation": e.id, "name": e.name, "version": rank.name_of(e), "why": why}
        for group, why in [
            ([e for e in found if not _day(e)], "it does not say the days of its records"),
            (dated[:-MOST_DRAWN], f"the chart holds the newest {MOST_DRAWN}"),
        ]
        for e in group
    ]
    dated = dated[-MOST_DRAWN:]
    never = _never_measured(work, asked, found) if not asked.evaluations else []
    if not found:
        return {
            "problem": "No evaluation fits. Say it, and offer with ask_person what there is.",
            "this_project_has": _what_there_is(work, asked),
            "left_out": left_out[:MOST_EVALUATIONS],
            "versions_never_evaluated": never,
        }
    if len({_day(e) for e in dated}) < 2:
        return {
            "problem": "These evaluations are not about different days, so there is nothing to "
            "follow over time. Compare them with compare_evaluations, up to "
            f"{MOST_COMPARED}, or put every version in order with best_version.",
            "evaluations": [brief(e) for e in (dated or found)[:MOST_EVALUATIONS]],
            "left_out": left_out[:MOST_EVALUATIONS],
            "versions_never_evaluated": never,
        }
    if len({e.model.model_type for e in dated}) > 1:
        return {"problem": "These models make different kinds of prediction. Choose one model."}

    known = {
        k["name"]: k for e in dated for k in e.report["kpis"] if k["name"] not in rank.DESCRIPTIVE
    }
    if unknown := [name for name in asked.kpis or [] if name not in known]:
        message = f"There is no KPI called {', '.join(unknown)}. There are: {', '.join(known)}."
        raise fail(422, "no-such-kpi", message)
    main = asked.kpis or list(known)[:4]
    _draw(work, asked, dated, [known[k] for k in dict.fromkeys([*main, *known])], left_out)
    shown = dated[-MOST_EVALUATIONS:]
    return {
        "evaluations_compared": len(dated),
        "their_records": {"from": _day(dated[0]), "to": max(e.data_to or _day(e) for e in dated)},
        "each_version": _each_version(dated, main),
        "versions_against_each_other": _pairs(dated, [known[k] for k in asked.kpis or known], main),
        "evaluations": [brief(e) | {"kpis": kpis_of(e, main)} for e in shown],
        "older_ones_only_in_the_chart": len(dated) - len(shown),
        "left_out": left_out[:MOST_EVALUATIONS],
        "versions_never_evaluated": never,
        "screen_compare": "It can open with these evaluations."
        if len(dated) <= MOST_COMPARED
        else f"It holds {MOST_COMPARED} evaluations, so it cannot open with these "
        f"{len(dated)}: do not offer it for all of them. The chart in the chat has them all.",
        "note": "Each month has other customers, so a version that goes up or down from one month "
        "to the next may only have had other customers. Only versions_against_each_other says "
        "which version is better.",
    }


def _day(evaluation: Evaluation) -> date | None:
    return evaluation.data_from or evaluation.data_to


def _every_one(work: Work, asked: Period) -> list[Evaluation]:
    if not asked.evaluations:
        return _chosen(work, asked)
    project = work.project(asked.project)
    found = [find_evaluation(work.db, project, i) for i in dict.fromkeys(asked.evaluations)]
    if unfinished := [str(e.id) for e in found if e.status != "succeeded"]:
        message = f"These evaluations have no results: {', '.join(unfinished)}."
        raise fail(409, "not-finished", message)
    return found


def _left_out(work: Work, asked: Period, found: list[Evaluation]) -> list[dict[str, Any]]:
    """The ones that are only partly in the period, or that do not say their days: the person
    asked for all of them, so they hear about these."""
    if asked.evaluations or not (asked.records_from or asked.records_to):
        return []
    here = {e.id for e in found}
    out = []
    for model in _models(work, asked):
        for e in latest_evaluations(work.db, model):
            if e.id in here or not asked.fits(e.model_version):
                continue
            first, last = _day(e), e.data_to or e.data_from
            if first is None or last is None:
                why = "it does not say the days of its records"
            elif last < (asked.records_from or last) or first > (asked.records_to or first):
                continue  # it is about another time
            else:
                why = "only a part of its records is of this period"
            named = {"evaluation": e.id, "name": e.name, "version": rank.name_of(e)}
            out.append(named | {"why": why})
    return out


def _what_there_is(work: Work, asked: Period) -> list[dict[str, Any]]:
    out = []
    for model in _models(work, asked):
        found = latest_evaluations(work.db, model)
        days = [day for e in found for day in (e.data_from, e.data_to) if day]
        out.append(
            {
                "model": model.name,
                "evaluations_from": min(days, default=None),
                "evaluations_to": max(days, default=None),
            }
        )
    return out


def _by_version(evaluations: list[Evaluation]) -> dict[tuple, list[Evaluation]]:
    """Oldest version first, and its evaluations in order of their days."""
    groups: dict[tuple, list[Evaluation]] = {}
    for one in sorted(evaluations, key=lambda e: (e.model_id, e.model_version_id or 0)):
        groups.setdefault(rank._which(one), []).append(one)
    return {which: sorted(group, key=lambda e: (_day(e), e.id)) for which, group in groups.items()}


def _each_version(evaluations: list[Evaluation], kpis: list[str]) -> list[dict[str, Any]]:
    return [
        {
            "version": rank.name_of(group[0]),
            "stage": group[0].model_version.stage if group[0].model_version else None,
            "evaluations": len(group),
            "first": group[0].name,
            "last": group[-1].name,
            "kpis": {name: _in_short(group, name) for name in kpis},
        }
        for group in _by_version(evaluations).values()
    ]


def _in_short(group: list[Evaluation], kpi: str) -> dict[str, Any] | None:
    known = [(v, e.name) for e in group if (v := rank.values(e).get(kpi)) is not None]
    if not known:
        return None
    lowest, highest = min(known, key=lambda k: k[0]), max(known, key=lambda k: k[0])
    return {
        "average": number(sum(v for v, _ in known) / len(known)),
        "first": number(known[0][0]),
        "last": number(known[-1][0]),
        "lowest": {"value": number(lowest[0]), "in": lowest[1]},
        "highest": {"value": number(highest[0]), "in": highest[1]},
    }


def _pairs(
    evaluations: list[Evaluation], kpis: list[dict[str, Any]], main: list[str]
) -> dict[str, Any]:
    """Two versions at a time, only on the records that both were measured on; newest first."""
    groups = {
        which: {rank.records_of(e): e for e in group}
        for which, group in _by_version(evaluations).items()
    }
    together, never = [], []
    for old, new in reversed(list(combinations(groups.values(), 2))):
        both = [(new[r], old[r]) for r in old if r in new]  # in order of their days
        names = [rank.name_of(next(iter(group.values()))) for group in (new, old)]
        if both:
            together.append((names, both))
        else:
            never.append(" and ".join(names))
    out = [
        {
            "version": names[0],
            "against": names[1],
            "on_the_same_records": [mine.name for mine, _ in both],
            "kpis": (ahead := {k["name"]: _ahead(both, k) for k in kpis}),
            "kpis_where_it_was_worse_some_time": [k for k, v in ahead.items() if v["worse_in"]],
        }
        for names, both in together[:MOST_PAIRS]
    ]
    newest = [both[-1] for _, both in together[:MOST_LUCK]]
    with ThreadPoolExecutor(MOST_LUCK) as pool:  # each takes some seconds, the first time
        list(pool.map(lambda pair: _margins(pair[0].id, pair[1].id), newest))
    for one, (mine, theirs) in zip(out, newest, strict=False):
        one["luck"] = {"only_in": mine.name, "kpis": luck(mine, theirs, main)}
    for one in out[MOST_LUCK:]:
        one["luck"] = "Not calculated: do not say whether these differences could be luck."
    return {
        "newest_first": out,
        "more_pairs": max(0, len(together) - MOST_PAIRS),
        "never_measured_on_the_same_records": never[:MOST_PAIRS],
    }


def _ahead(both: list[tuple[Evaluation, Evaluation]], kpi: dict[str, Any]) -> dict[str, Any]:
    values = [(rank.values(a).get(kpi["name"]), rank.values(b).get(kpi["name"])) for a, b in both]
    differences = [a - b for a, b in values if a is not None and b is not None]
    sign = 1 if kpi["higher_is_better"] else -1
    return {
        "better_in": sum(d * sign > 0 for d in differences),
        "worse_in": sum(d * sign < 0 for d in differences),
        "of": len(differences),
        "average_difference": number(sum(differences) / len(differences)) if differences else None,
    }


def _draw(work: Work, asked: Period, found: list[Evaluation], kpis, left_out) -> None:
    models = {e.model.key: e.model.name for e in found}
    ids = [e.id for e in found]
    place = Place(screen="project", project=asked.project, tab="evaluations")
    if len(ids) <= MOST_COMPARED:
        place = Place(screen="compare", project=asked.project, evaluations=ids)
    elif len(models) == 1:
        place = Place(screen="model", project=asked.project, model=next(iter(models)))
    about = next(iter(models.values())) if len(models) == 1 else f"{len(models)} models"
    work.show(
        {
            "type": "card",
            "card": {
                "kind": "over_time",
                "title": f"{len(ids)} evaluations of {about}",
                "to": link(work.db, work.caller, place).to,
                "opens": "Compare" if place.screen == "compare" else about,
                "evaluations": [_named(e) for group in _by_version(found).values() for e in group],
                "kpis": [
                    {k: item[k] for k in ("name", "label", "unit", "higher_is_better")}
                    | {
                        "values": [
                            rank.values(e).get(item["name"])
                            for group in _by_version(found).values()
                            for e in group
                        ]
                    }
                    for item in kpis[:MOST_KPIS]
                ],
                "left_out": [
                    {k: one[k] for k in ("name", "version", "why")} for one in left_out[:20]
                ],
            },
        }
    )
