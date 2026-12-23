"""Shared look for every figure, matching the Studio theme."""

from typing import Any

PRIMARY = "#003746"
ACCENT = "#FF1B44"
TEAL = "#008294"
LIGHT_TEAL = "#A0D6E2"
PALE = "#EDF6F7"
GREEN = "#02AD59"
MUTED = "#939DA1"
SERIES = [PRIMARY, ACCENT, TEAL, GREEN, "#450A27", LIGHT_TEAL]
HEAT_SCALE = [[0, "#FFFFFF"], [0.5, LIGHT_TEAL], [1, PRIMARY]]


def layout(title: str, x: str, y: str, **extra: Any) -> dict[str, Any]:
    axis = {"gridcolor": "#DAE9EE", "linecolor": "#C8D6DC", "zeroline": False}
    base = {
        "title": {"text": title, "font": {"size": 16, "color": PRIMARY}},
        "font": {"family": "Figtree, Manrope, system-ui, sans-serif", "color": PRIMARY},
        "paper_bgcolor": "#FFFFFF",
        "plot_bgcolor": "#FFFFFF",
        "colorway": SERIES,
        "margin": {"l": 56, "r": 24, "t": 56, "b": 96},
        "xaxis": {**axis, "title": {"text": x}},
        "yaxis": {**axis, "title": {"text": y}},
        "legend": {"orientation": "h", "yanchor": "top", "y": -0.22},
    }
    base.update(extra)
    return base


def reference_line(x: list[float], y: list[float], name: str) -> dict[str, Any]:
    return {
        "type": "scatter",
        "mode": "lines",
        "x": x,
        "y": y,
        "name": name,
        "line": {"color": MUTED, "dash": "dash", "width": 1},
        "hoverinfo": "skip",
    }
