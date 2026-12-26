"""Which version is the best under a rule. Nexus calculates it; the AI only asks for it."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from typing import Any

from nexus_kpi.evaluate import OPERATORS

from nexus_api.deps import fail
from nexus_api.models import Evaluation

# They describe the records, not the model: no value is better than another.
DESCRIPTIVE = {"event_rate"}


@dataclass(frozen=True)
class Limit:
    kpi: str
    operator: str
    value: float


@dataclass(frozen=True)
class Ranking:
    kpi: dict[str, Any]
    limits: list[Limit]
    best_first: list[Evaluation]
    # Measured on the same records, but outside a limit or without the KPI, and why.
    left_out: list[tuple[Evaluation, str]]
    # Versions that were asked for and never measured on these records.
    elsewhere: list[str]


def values(evaluation: Evaluation) -> dict[str, float | None]:
    return {kpi["name"]: kpi["value"] for kpi in evaluation.report["kpis"]}


def records_of(evaluation: Evaluation) -> tuple:
    """Two evaluations with the same answer were measured on the same file, for the same days."""
    upload = evaluation.upload
    days = (evaluation.data_from, evaluation.data_to)
    return (evaluation.model.model_type, upload.filename, upload.rows, upload.size_bytes, *days)


def name_of(evaluation: Evaluation) -> str:
    version = evaluation.model_version
    return f"{evaluation.model.name} v{version.version}" if version else evaluation.model.name


def _which(evaluation: Evaluation) -> tuple[int, int | None]:
    return evaluation.model_id, evaluation.model_version_id


def together(evaluations: Iterable[Evaluation]) -> list[Evaluation]:
    """The largest group measured on the same records; among equals, the newest records."""
    groups: dict[tuple, dict[tuple, Evaluation]] = {}
    for one in evaluations:
        groups.setdefault(records_of(one), {})[_which(one)] = one  # the last one counts
    if not groups:
        return []

    def order(group: dict[tuple, Evaluation]) -> tuple:
        some = next(iter(group.values()))
        newest = some.data_to or some.data_from or date.min
        return len(group), newest, max(e.id for e in group.values())

    return list(max(groups.values(), key=order).values())


def rank(evaluations: list[Evaluation], kpi: str, limits: list[Limit]) -> Ranking:
    """The best first, by one KPI, among those within every limit.

    Only evaluations on the same records are put in order: a KPI measured on other customers says
    as much about the customers as about the model.
    """
    group = together(evaluations)
    if not group:
        raise fail(404, "nothing", "There is no finished evaluation to put in order.")
    known = {k["name"]: k for one in group for k in one.report["kpis"]}
    unknown = [name for name in (kpi, *(limit.kpi for limit in limits)) if name not in known]
    if unknown:
        message = f"There is no KPI called {', '.join(unknown)}. There are: {', '.join(known)}."
        raise fail(422, "no-such-kpi", message)
    if kpi in DESCRIPTIVE:
        message = f"{known[kpi]['label']} describes the records, so no value is the best one."
        raise fail(422, "not-a-rule", message)

    inside, left_out = [], []
    for one in group:
        why = _why_not(values(one), known, kpi, limits)
        if why:
            left_out.append((one, why))
        else:
            inside.append(one)
    inside.sort(key=lambda e: values(e)[kpi], reverse=known[kpi]["higher_is_better"])
    here = {_which(one) for one in group}
    elsewhere = sorted({name_of(one) for one in evaluations if _which(one) not in here})
    return Ranking(known[kpi], limits, inside, left_out, elsewhere)


def _why_not(found: dict[str, float | None], known, kpi: str, limits: list[Limit]) -> str:
    if found.get(kpi) is None:
        return f"it has no {known[kpi]['label']}"
    for limit in limits:
        value, label = found.get(limit.kpi), known[limit.kpi]["label"]
        if value is None:
            return f"it has no {label}"
        if not OPERATORS[limit.operator](value, limit.value):
            return f"its {label} is {value:.4g}, and it must be {limit.operator} {limit.value:g}"
    return ""
