"""The KPIs of a place, and of each state for the country map."""

from typing import Any

import numpy as np
import pandas as pd

from nexus_kpi import geo
from nexus_kpi.registry import Scored

MIN_SHOWN = 5  # a smaller place could give away one customer
MIN_CASES = 30  # with fewer events (or records, when there are no events) a KPI is mostly chance


def state_codes(values: pd.Series) -> pd.Series:
    """Two-digit codes, also when a file turned 09 into 9 or 9.0; anything else is empty."""
    numbers = pd.to_numeric(values, errors="coerce")
    known = numbers.between(1, 32) & (numbers % 1 == 0)
    return numbers.where(known).map(lambda n: f"{int(n):02d}", na_action="ignore")


def positions(data: Scored) -> tuple[np.ndarray, np.ndarray] | None:
    """Longitude and latitude of every record; not a number where there is none."""
    if not (data.has("latitude") and data.has("longitude")):
        return None
    lng, lat = (
        pd.to_numeric(data.series(role), errors="coerce").to_numpy(dtype=float)
        for role in ("longitude", "latitude")
    )
    known = (np.abs(lat) <= 85) & (np.abs(lng) <= 180)
    return np.where(known, lng, np.nan), np.where(known, lat, np.nan)


def places_of(data: Scored) -> pd.Series | None:
    """The municipality of every record, from its position."""
    found = positions(data)
    if found is None:
        return None
    codes = pd.Series(geo.municipality_codes(*found), index=data.frame.index)
    return codes.where(codes != "")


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


def average_outcome(data: Scored, model_type: str) -> float | None:
    """What really happened: the share of events, or the average number."""
    if model_type == "multiclass":
        return None
    return float(data.numbers("target").mean())


def measure(part: Scored, model_type: str, kpi_values) -> dict[str, Any] | None:
    """The numbers of one place; nothing when it is too small to show."""
    rows = len(part.frame)
    if rows < MIN_SHOWN:
        return None
    cases = events(part, model_type)
    few = (rows if cases is None else cases) < MIN_CASES
    values = kpi_values(part)
    return {
        "rows": rows,
        "events": cases,
        "few": few,
        "average_score": average_score(part, model_type),
        "average_outcome": average_outcome(part, model_type),
        "kpis": dict.fromkeys(values) if few else values,
    }


def by_code(data: Scored, codes: pd.Series, model_type: str, kpi_values) -> list[dict[str, Any]]:
    """One entry per code that has enough records, in order of code."""
    results = []
    for code in sorted(codes.dropna().unique()):
        numbers = measure(data.subset(codes == code), model_type, kpi_values)
        if numbers:
            results.append({"code": code, **numbers})
    return results


def by_region(data: Scored, model_type: str, kpi_values) -> list[dict[str, Any]]:
    """One entry per state: from the column with its code, or else from the positions."""
    if data.has("region"):
        codes = state_codes(data.series("region"))
    else:
        found = places_of(data)
        if found is None:
            return []
        codes = found.str[:2]
    return by_code(data, codes, model_type, kpi_values)
