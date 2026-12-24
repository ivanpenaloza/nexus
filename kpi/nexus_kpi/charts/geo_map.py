"""Records on a map.

Two layers, so the map works for any amount of data: every record is counted in a
grid cell (with the cell's average of the colour column), and a sample of records
is kept as individual points that can be opened.
"""

import numpy as np
import pandas as pd

from nexus_kpi.registry import Scored, graphic

MAX_GROUPS = 8
NUMERIC_BANDS = 5
MAX_POINTS = 2000
MAX_CELLS = 2500
MIN_CELL_RECORDS = 5  # a smaller area could give away where one customer lives
GRIDS = (60, 40, 25, 15, 10, 6)  # cells along the longer side of the area covered
SHOWN = 0.9  # share of the records that a grid must show, or a coarser one is tried


def _is_continuous(values: pd.Series) -> bool:
    return pd.api.types.is_numeric_dtype(values) and values.nunique() > MAX_GROUPS


def _groups(values: pd.Series) -> pd.Series:
    """Turn the colour column into a small number of named groups."""
    if _is_continuous(values):
        bands = pd.qcut(values, NUMERIC_BANDS, duplicates="drop")
        return bands.map(lambda band: f"{band.left:.3g} to {band.right:.3g}").astype(str)
    labels = values.astype(str)
    top = labels.value_counts().index[: MAX_GROUPS - 1]
    return labels.where(labels.isin(top), "Other")


def _cells(rows: pd.DataFrame, lat: str, lng: str, color: str) -> tuple[list[dict], float]:
    """The finest grid that still shows most records, now that small cells are hidden."""
    for grid in GRIDS:
        cells, size = _grid(rows, lat, lng, color, grid)
        if sum(cell["count"] for cell in cells) >= SHOWN * len(rows):
            break
    return cells, size


def _grid(
    rows: pd.DataFrame, lat: str, lng: str, color: str, grid: int
) -> tuple[list[dict], float]:
    span = max(np.ptp(rows[lat]), np.ptp(rows[lng]), 1e-6)
    size = float(span / grid)
    keys = pd.DataFrame(
        {
            "row": np.floor((rows[lat] - rows[lat].min()) / size).astype(int),
            "col": np.floor((rows[lng] - rows[lng].min()) / size).astype(int),
        }
    )
    numeric = pd.api.types.is_numeric_dtype(rows[color])
    keys["value"] = rows[color].to_numpy(dtype=float) if numeric else np.nan
    grouped = keys.groupby(["row", "col"], as_index=False).agg(
        count=("col", "size"), value=("value", "mean")
    )
    grouped = grouped[grouped["count"] >= MIN_CELL_RECORDS]
    grouped = grouped.sort_values("count", ascending=False).head(MAX_CELLS)
    cells = [
        {
            "lat": round(float(rows[lat].min() + (c.row + 0.5) * size), 6),
            "lng": round(float(rows[lng].min() + (c.col + 0.5) * size), 6),
            "count": int(c.count),
            "value": None if np.isnan(c.value) else round(float(c.value), 6),
        }
        for c in grouped.itertuples(index=False)
    ]
    return cells, size


@graphic(
    "geo_map", model_types=("binary", "multiclass", "regression"), needs=("latitude", "longitude")
)
def geo_map(data: Scored):
    """Where the records are, coloured by a column, with each record's details on click."""
    lat, lng = data.name("latitude"), data.name("longitude")
    color = data.name("color") if data.has("color") else data.name("target")
    extra = data.columns.get("hover") or []
    extra = [extra] if isinstance(extra, str) else list(extra)
    details = list(dict.fromkeys([data.name("target"), data.name("prediction"), *extra]))
    id_col = data.name("id") if data.has("id") else None

    rows = data.frame.dropna(subset=[lat, lng])
    rows = rows[rows[lat].between(-90, 90) & rows[lng].between(-180, 180)]
    if rows.empty:
        return []
    cells, cell_size = _cells(rows, lat, lng, color)

    sample = rows if len(rows) <= MAX_POINTS else rows.sample(MAX_POINTS, random_state=0)
    sample = sample.assign(_group=_groups(sample[color]))
    groups = []
    for name, group in sorted(sample.groupby("_group", sort=False), key=lambda g: _sort_key(g[0])):
        points = [
            {
                "lat": round(float(record[lat]), 6),
                "lng": round(float(record[lng]), 6),
                "id": str(record[id_col]) if id_col else "",
                "details": {column: _text(record[column]) for column in details},
            }
            for record in group.to_dict("records")
        ]
        groups.append({"name": str(name), "points": points})

    shown = "" if len(sample) == len(rows) else f" Points are a sample of {len(sample):,}."
    left_out = len(rows) - sum(cell["count"] for cell in cells)
    if left_out:
        shown += f" {left_out:,} are in areas too small to show."
    return [
        {
            "type": "map",
            "title": f"Map by {color}",
            "description": f"{len(rows):,} records, coloured by {color}.{shown}",
            "color_by": color,
            # True when the groups are bands of a number, lowest first: draw them as a
            # light-to-dark scale, not as unrelated colours.
            "ordered": bool(_is_continuous(sample[color])),
            "records": int(len(rows)),
            "cell_size": cell_size,
            "cells": cells,
            "groups": groups,
        }
    ]


def _text(value) -> str:
    if isinstance(value, float | np.floating):
        return f"{value:.4g}"
    return str(value)


def _sort_key(name: str):
    try:
        return (0, float(str(name).split(" ")[0]))
    except ValueError:
        return (1, str(name))
