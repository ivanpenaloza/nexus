from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from nexus_kpi.registry import Registry
from nexus_kpi.types import KpiResult

Figure = dict[str, Any]  # Plotly figure: {"data": [...], "layout": {...}}
Renderer = Callable[[KpiResult], Figure]


@dataclass(frozen=True)
class Graphic:
    name: str
    title: str
    kpi: str
    render: Renderer


GRAPHICS: Registry[Graphic] = Registry("graphic")


def graphic(name: str, *, title: str, kpi: str):
    """Register a renderer that draws one KPI's result as a Plotly figure.

    The function receives the KpiResult only. It must not recompute metrics.
    """

    def register(render: Renderer):
        GRAPHICS.add(name, Graphic(name, title, kpi, render))
        return render

    return register


def for_kpi(kpi_name: str) -> list[Graphic]:
    return [g for g in GRAPHICS if g.kpi == kpi_name]
