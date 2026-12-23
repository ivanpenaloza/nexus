from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

from nexus_kpi.registry import Registry
from nexus_kpi.types import Dataset, KpiResult

KpiFunction = Callable[[Dataset, Mapping[str, Any]], KpiResult]


@dataclass(frozen=True)
class Kpi:
    name: str
    label: str
    model_types: tuple[str, ...]
    compute: KpiFunction


KPIS: Registry[Kpi] = Registry("KPI")


def kpi(name: str, *, label: str, model_types: tuple[str, ...]):
    """Register a KPI calculation for one or more model types.

    The function receives the dataset and the request options, and returns a KpiResult.
    It must not import or produce anything graphical.
    """

    def register(compute: KpiFunction):
        KPIS.add(name, Kpi(name, label, tuple(model_types), compute))
        return compute

    return register


def for_model_type(model_type: str) -> list[Kpi]:
    return [k for k in KPIS if model_type in k.model_types]
