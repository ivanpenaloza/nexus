"""The KPIs of each state, for the country map."""

from typing import Any

import pandas as pd

from nexus_kpi.registry import Scored

MIN_SHOWN = 5  # a smaller place could give away one customer
MIN_CASES = 30  # with fewer events (or records, when there are no events) a KPI is mostly chance


def state_codes(values: pd.Series) -> pd.Series:
    """Two-digit codes, also when a file turned 09 into 9 or 9.0; anything else is empty."""
    numbers = pd.to_numeric(values, errors="coerce")
    known = numbers.between(1, 32) & (numbers % 1 == 0)
    return numbers.where(known).map(lambda n: f"{int(n):02d}", na_action="ignore")


def events(data: Scored, model_type: str) -> int | None:
    """Records with the rarer of the two outcomes; only a binary model has events."""
    if model_type != "binary":
        return None
    positive = int(data.numbers("target").sum())
    return min(positive, len(data.frame) - positive)


def average_score(data: Scored, model_type: str) -> float | None:
    if model_type == "multiclass":
        return None
    return float(data.numbers("prediction").mean())


def by_region(data: Scored, model_type: str, kpi_values) -> list[dict[str, Any]]:
    """One entry per state. ``kpi_values(data)`` gives the KPIs of a part as a dict."""
    if not data.has("region"):
        return []
    codes = state_codes(data.series("region"))
    results = []
    for code in sorted(codes.dropna().unique()):
        part = data.subset(codes == code)
        rows = len(part.frame)
        if rows < MIN_SHOWN:
            continue
        cases = events(part, model_type)
        few = (rows if cases is None else cases) < MIN_CASES
        values = kpi_values(part)
        results.append(
            {
                "code": code,
                "rows": rows,
                "events": cases,
                "few": few,
                "average_score": average_score(part, model_type),
                "kpis": dict.fromkeys(values) if few else values,
            }
        )
    return results
