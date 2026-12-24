"""Helpers that build chart descriptions. The portal draws them; nothing here draws."""

from collections.abc import Iterable, Sequence
from typing import Any

import numpy as np

MAX_POINTS = 300

Series = tuple[str, Sequence[Any], Sequence[float]]  # name, xs, ys


def _values(values: Sequence[Any]) -> list[Any]:
    out = []
    for value in values:
        if isinstance(value, np.generic):
            value = value.item()
        if isinstance(value, float):
            value = round(value, 6)
        out.append(value)
    return out


def _xy(
    kind: str, title: str, x_axis: str, y_axis: str, series: Iterable[Series], description: str
):
    return {
        "type": kind,
        "title": title,
        "description": description,
        "x_axis": x_axis,
        "y_axis": y_axis,
        "series": [{"name": name, "x": _values(xs), "y": _values(ys)} for name, xs, ys in series],
    }


def line_chart(title, x_axis, y_axis, series: Iterable[Series], *, description: str = ""):
    return _xy("line", title, x_axis, y_axis, series, description)


def bar_chart(title, x_axis, y_axis, series: Iterable[Series], *, description: str = ""):
    return _xy("bar", title, x_axis, y_axis, series, description)


def scatter_chart(title, x_axis, y_axis, series: Iterable[Series], *, description: str = ""):
    return _xy("scatter", title, x_axis, y_axis, series, description)


def heatmap(title, x_axis, y_axis, x_labels, y_labels, values, *, description: str = ""):
    """A grid of numbers: ``values[row][column]``, rows labelled by ``y_labels``."""
    return {
        "type": "heatmap",
        "title": title,
        "description": description,
        "x_axis": x_axis,
        "y_axis": y_axis,
        "x_labels": [str(label) for label in x_labels],
        "y_labels": [str(label) for label in y_labels],
        "values": [_values(row) for row in values],
    }


def table(title, columns: Sequence[str], rows: Iterable[Sequence[Any]], *, description: str = ""):
    return {
        "type": "table",
        "title": title,
        "description": description,
        "columns": list(columns),
        "rows": [_values(row) for row in rows],
    }


def thin(*series: np.ndarray, limit: int = MAX_POINTS) -> list[np.ndarray]:
    """Downsample aligned curves to at most ``limit`` points, keeping both ends."""
    size = len(series[0])
    if size <= limit:
        return [np.asarray(s, dtype=float) for s in series]
    keep = np.unique(np.linspace(0, size - 1, limit).round().astype(int))
    return [np.asarray(s, dtype=float)[keep] for s in series]
