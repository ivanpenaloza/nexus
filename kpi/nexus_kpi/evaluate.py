from __future__ import annotations

import math
import operator
from collections.abc import Mapping
from typing import Any

import pandas as pd

from nexus_kpi.kpis._classes import per_class
from nexus_kpi.regions import average_outcome, average_score, by_region, events
from nexus_kpi.registry import (
    MODEL_TYPES,
    Columns,
    Scored,
    discover,
    graphics_for,
    known_roles,
    kpis_for,
)

OPERATORS = {
    ">=": operator.ge,
    ">": operator.gt,
    "<=": operator.le,
    "<": operator.lt,
}
MAX_SEGMENT_VALUES = 50  # enough for the 32 states of Mexico
UNCOMPUTABLE = (ValueError, ZeroDivisionError, FloatingPointError)


def evaluate(
    frame: pd.DataFrame,
    model_type: str,
    columns: Columns,
    *,
    options: Mapping[str, Any] | None = None,
    segments: list[str] | None = None,
    checks: list[dict[str, Any]] | None = None,
    min_segment_rows: int = 30,
) -> dict[str, Any]:
    """Compute a model type's KPIs and graphics over scored records.

    Args:
        frame: The scored records, one row per record.
        model_type: Name of a registered model type.
        columns: Which column plays each role, e.g.
            ``{"prediction": "score", "target": "defaulted"}``.
        options: Values KPIs may read, e.g. ``{"threshold": 0.4}``.
        segments: Columns to split every KPI by.
        checks: Thresholds, e.g. ``{"kpi": "ks", "operator": ">=", "threshold": 0.3}``.
        min_segment_rows: Segments smaller than this are left out.

    Returns:
        A report as plain data: KPIs, segments, KPIs per class and per state, charts
        and check results.
    """
    data = prepare(frame, model_type, columns, options)

    kpis = _kpis(data, model_type)
    values = {item["name"]: item["value"] for item in kpis}
    return {
        "model_type": model_type,
        "rows": int(len(data.frame)),
        "rows_dropped": int(len(frame) - len(data.frame)),
        "columns": dict(data.columns),
        "options": dict(data.options),
        "kpis": kpis,
        "segments": _segments(data, model_type, segments or [], min_segment_rows),
        "events": events(data, model_type),
        "average_score": average_score(data, model_type),
        "average_outcome": average_outcome(data, model_type),
        "regions": by_region(data, model_type, lambda part: values_of(part, model_type)),
        "classes": _classes(data) if model_type == "multiclass" else [],
        "charts": _charts(data, model_type),
        "checks": _checks(values, checks or []),
    }


def prepare(
    frame: pd.DataFrame,
    model_type: str,
    columns: Columns,
    options: Mapping[str, Any] | None = None,
) -> Scored:
    """The records that can be measured, after checking that the columns make sense."""
    discover()
    if model_type not in MODEL_TYPES:
        raise ValueError(f"unknown model type '{model_type}'; known: {sorted(MODEL_TYPES)}")
    spec = MODEL_TYPES[model_type]
    columns = {role: name for role, name in columns.items() if name}
    missing = sorted(set(spec.roles) - set(columns))
    if missing:
        raise ValueError(f"model type '{model_type}' needs a column for: {', '.join(missing)}")
    unknown = sorted(set(columns) - set(known_roles(model_type)))
    if unknown:
        raise ValueError(f"model type '{model_type}' has no role named: {', '.join(unknown)}")
    absent = sorted({c for name in columns.values() for c in _as_list(name)} - set(frame.columns))
    if absent:
        raise ValueError(f"the data has no column named: {', '.join(absent)}")

    required = [columns[role] for role in spec.roles]
    clean = frame.dropna(subset=required)
    if clean.empty:
        raise ValueError("no rows have both a prediction and a target")
    data = Scored(clean, columns, dict(options or {}))
    if spec.check:
        spec.check(data)
    return data


def _mapped(needs: tuple[str, ...], data: Scored) -> bool:
    return all(data.has(role) for role in needs)


def _kpis(data: Scored, model_type: str) -> list[dict[str, Any]]:
    results = []
    for item in kpis_for(model_type):
        if not _mapped(item.needs, data):
            continue
        results.append(
            {
                "name": item.name,
                "label": item.label,
                "value": _number(item.fn, data),
                "unit": item.unit,
                "higher_is_better": item.higher_is_better,
                "description": item.description,
            }
        )
    return results


def values_of(data: Scored, model_type: str) -> dict[str, float | None]:
    """Every KPI of the model type by name."""
    return {item["name"]: item["value"] for item in _kpis(data, model_type)}


def _number(fn, data: Scored) -> float | None:
    """A KPI that cannot be computed on this data (one class only, no rows) is empty."""
    try:
        value = float(fn(data))
    except UNCOMPUTABLE:
        return None
    return value if math.isfinite(value) else None


def _segments(
    data: Scored, model_type: str, segment_columns: list[str], min_rows: int
) -> list[dict[str, Any]]:
    results = []
    for column in segment_columns:
        if column not in data.frame.columns:
            raise ValueError(f"the data has no column named: {column}")
        counts = data.frame[column].value_counts(dropna=True)
        for value in counts.index[:MAX_SEGMENT_VALUES]:
            part = data.subset(data.frame[column] == value)
            if len(part.frame) < min_rows:
                continue
            results.append(
                {
                    "column": column,
                    "value": str(value),
                    "rows": int(len(part.frame)),
                    "kpis": values_of(part, model_type),
                }
            )
    return results


def _classes(data: Scored) -> list[dict[str, Any]]:
    """The KPIs of each class as data, for rules and other systems; the charts draw them."""
    scores = per_class(data).astype({"records": int})
    return [{"class": str(name), **row} for name, row in scores.to_dict("index").items()]


def _charts(data: Scored, model_type: str) -> list[dict[str, Any]]:
    charts = []
    for item in graphics_for(model_type):
        if not _mapped(item.needs, data):
            continue
        try:
            built = item.fn(data)
        except UNCOMPUTABLE:
            # The same data that leaves a KPI empty (one outcome only) leaves its chart out.
            continue
        charts.extend({"graphic": item.name, **chart} for chart in built)
    # Maps are wide and tall: they close the report, whatever file they were defined in.
    return sorted(charts, key=lambda chart: chart["type"] == "map")


def _checks(values: dict[str, float | None], checks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    results = []
    for check in checks:
        name, symbol = check["kpi"], check.get("operator", ">=")
        if name not in values:
            raise ValueError(f"cannot check '{name}': it is not a KPI of this evaluation")
        if symbol not in OPERATORS:
            raise ValueError(f"unknown operator '{symbol}'; use one of {sorted(OPERATORS)}")
        threshold, value = float(check["threshold"]), values[name]
        results.append(
            {
                "kpi": name,
                "operator": symbol,
                "threshold": threshold,
                "value": value,
                "passed": value is not None and bool(OPERATORS[symbol](value, threshold)),
            }
        )
    return results


def _as_list(value: Any) -> list[str]:
    return list(value) if isinstance(value, list | tuple) else [value]
