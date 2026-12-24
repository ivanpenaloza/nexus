"""The numbers of any place of an evaluation: municipalities, hexagons and drawn areas."""

from __future__ import annotations

import math
from collections.abc import Mapping
from functools import cached_property
from typing import Any

import numpy as np
import pandas as pd

from nexus_kpi import geo
from nexus_kpi.evaluate import prepare, values_of
from nexus_kpi.regions import MIN_SHOWN, by_code, measure, positions, state_codes
from nexus_kpi.registry import Columns

# Hexagons keep fixed places and sizes. If they could be moved, two views of nearly the
# same hexagon would give away the customer between them.
HEXAGON_METRES = (8000, 4000, 2000, 1000, 500)  # from the centre to a corner, by level
MOST_HEXAGONS = 4000
MOST_RECORDS = 3000
EARTH = 6378137.0

Bounds = tuple[float, float, float, float]  # west, south, east, north


class Places:
    """The scored records of one evaluation, ready to be asked about any place."""

    def __init__(
        self,
        frame: pd.DataFrame,
        model_type: str,
        columns: Columns,
        options: Mapping[str, Any] | None = None,
    ) -> None:
        self.data = prepare(frame, model_type, columns, options)
        self.model_type = model_type
        self.positions = positions(self.data)

    def _values(self, part) -> dict[str, float | None]:
        return values_of(part, self.model_type)

    @cached_property
    def _codes(self) -> pd.Series:
        lng, lat = self.positions
        codes = pd.Series(geo.municipality_codes(lng, lat), index=self.data.frame.index)
        return codes.where(codes != "")

    def municipalities(self, state: str) -> list[dict[str, Any]]:
        if self.positions is None:
            return []
        here = self._codes.where(self._codes.str[:2] == state)
        return by_code(self.data, here, self.model_type, self._values)

    def hexagons(self, bounds: Bounds, level: int) -> list[dict[str, Any]]:
        """How many records and their averages: a hexagon has too few cases for a KPI."""
        if self.positions is None:
            return []
        size = HEXAGON_METRES[level]
        column, row = _hexagon_of(*self.positions, size)
        table = pd.DataFrame({"column": column, "row": row})
        if self.model_type != "multiclass":
            table["score"] = self.data.numbers("prediction")
            table["outcome"] = self.data.numbers("target")
        else:
            table["score"] = table["outcome"] = np.nan
        found = (
            table.dropna(subset=["column"])
            .groupby(["column", "row"], as_index=False)
            .agg(rows=("score", "size"), score=("score", "mean"), outcome=("outcome", "mean"))
        )
        found = found[found["rows"] >= MIN_SHOWN]
        lng, lat = _centre_of(found["column"].to_numpy(), found["row"].to_numpy(), size)
        seen = _within(bounds, lng, lat)
        found = found.assign(lng=lng, lat=lat)[seen].nlargest(MOST_HEXAGONS, "rows")
        codes = geo.municipality_codes(found["lng"].to_numpy(), found["lat"].to_numpy())
        return [
            {
                "lng": round(h.lng, 6),
                "lat": round(h.lat, 6),
                "municipality": str(code) or None,
                "rows": int(h.rows),
                "average_score": _known(h.score),
                "average_outcome": _known(h.outcome),
            }
            for h, code in zip(found.itertuples(index=False), codes, strict=True)
        ]

    def area(
        self, states: list[str] | None = None, polygon: list[tuple[float, float]] | None = None
    ) -> dict[str, Any] | None:
        """The numbers of some states together, or of a drawn polygon."""
        if states is not None:
            mask = self._states.isin(states)
        elif self.positions is None:
            return None
        else:
            lng, lat = self.positions
            mask = pd.Series(geo.inside([np.array(polygon)], lng, lat), self.data.frame.index)
        return measure(self.data.subset(mask), self.model_type, self._values)

    @cached_property
    def _states(self) -> pd.Series:
        if self.data.has("region"):
            return state_codes(self.data.series("region"))
        if self.positions is None:
            return pd.Series(index=self.data.frame.index, dtype=object)
        return self._codes.str[:2]

    def records(self, bounds: Bounds) -> dict[str, Any]:
        """Single records in view, or only how many there are when they are too many."""
        if self.positions is None:
            return {"total": 0, "records": []}
        lng, lat = self.positions
        chosen = np.flatnonzero(_within(bounds, lng, lat))
        if len(chosen) > MOST_RECORDS:
            return {"total": len(chosen), "records": []}
        data = self.data
        extra = data.columns.get("hover") or []
        extra = [extra] if isinstance(extra, str) else list(extra)
        frame = data.frame.iloc[chosen]
        rows = frame.to_dict("records")
        return {
            "total": len(chosen),
            "records": [
                {
                    "lng": round(float(lng[i]), 6),
                    "lat": round(float(lat[i]), 6),
                    "id": str(row[data.name("id")]) if data.has("id") else "",
                    "prediction": _plain(row[data.name("prediction")]),
                    "outcome": _plain(row[data.name("target")]),
                    "details": {name: str(row[name]) for name in extra},
                }
                for i, row in zip(chosen, rows, strict=True)
            ],
        }


def _known(value: float) -> float | None:
    return round(float(value), 6) if math.isfinite(value) else None


def _plain(value: Any) -> float | str:
    return float(value) if isinstance(value, int | float | np.number) else str(value)


def _within(bounds: Bounds, lng: np.ndarray, lat: np.ndarray) -> np.ndarray:
    west, south, east, north = bounds
    return (lng >= west) & (lng <= east) & (lat >= south) & (lat <= north)


def _hexagon_of(lng: np.ndarray, lat: np.ndarray, size: float) -> tuple[np.ndarray, np.ndarray]:
    """The column and row of the hexagon (pointing up) of each position on a flat map."""
    x = np.radians(lng) * EARTH
    y = np.arcsinh(np.tan(np.radians(lat))) * EARTH
    q, r = (x * math.sqrt(3) / 3 - y / 3) / size, y * 2 / 3 / size
    # The nearest centre: round the three coordinates, then mend the one that moved most.
    rq, rr, rs = np.round(q), np.round(r), np.round(-q - r)
    dq, dr, ds = np.abs(rq - q), np.abs(rr - r), np.abs(rs + q + r)
    fix_q = (dq > dr) & (dq > ds)
    fix_r = ~fix_q & (dr > ds)
    return np.where(fix_q, -rr - rs, rq), np.where(fix_r, -rq - rs, rr)


def _centre_of(q: np.ndarray, r: np.ndarray, size: float) -> tuple[np.ndarray, np.ndarray]:
    x, y = size * math.sqrt(3) * (q + r / 2), size * 1.5 * r
    return np.degrees(x / EARTH), np.degrees(np.arctan(np.sinh(y / EARTH)))
