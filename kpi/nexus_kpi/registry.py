from __future__ import annotations

import importlib
import pkgutil
import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from importlib.metadata import entry_points
from typing import Any

import numpy as np
import pandas as pd

PLUGIN_GROUP = "nexus_kpi.plugins"

Columns = Mapping[str, Any]  # role ("prediction", "target", ...) -> column name(s) in the data


@dataclass(frozen=True)
class Scored:
    """The scored records of one evaluation, and which column plays which role."""

    frame: pd.DataFrame
    columns: Columns
    options: Mapping[str, Any] = field(default_factory=dict)

    def has(self, role: str) -> bool:
        return bool(self.columns.get(role))

    def name(self, role: str) -> str:
        """Column name mapped to a role."""
        return self.columns[role]

    def series(self, role: str) -> pd.Series:
        return self.frame[self.columns[role]]

    def numbers(self, role: str) -> np.ndarray:
        """The column of a role as floats."""
        return self.series(role).to_numpy(dtype=float)

    @property
    def target(self) -> np.ndarray:
        return self.series("target").to_numpy()

    @property
    def prediction(self) -> np.ndarray:
        return self.series("prediction").to_numpy()

    def subset(self, mask: pd.Series) -> Scored:
        return Scored(self.frame[mask], self.columns, self.options)


@dataclass(frozen=True)
class ModelType:
    name: str
    label: str
    roles: dict[str, str]  # required role -> what the column must contain
    optional_roles: dict[str, str] = field(default_factory=dict)
    # Raises ValueError, in words for the person who chose the columns, when the
    # data cannot belong to this model type.
    check: Callable[[Scored], None] | None = None


@dataclass(frozen=True)
class Kpi:
    name: str
    label: str
    fn: Callable[[Scored], float]
    model_types: tuple[str, ...]
    needs: tuple[str, ...]
    higher_is_better: bool
    unit: str  # "ratio" (0 to 1), "number" or "percent"
    description: str


@dataclass(frozen=True)
class Graphic:
    name: str
    fn: Callable[[Scored], list[dict[str, Any]]]
    model_types: tuple[str, ...]
    needs: tuple[str, ...]


MODEL_TYPES: dict[str, ModelType] = {}
KPIS: dict[str, Kpi] = {}
GRAPHICS: dict[str, Graphic] = {}

DEFAULT_NEEDS = ("prediction", "target")


def _add(registry: dict, kind: str, name: str, item: Any) -> None:
    if name in registry:
        raise ValueError(f"{kind} '{name}' is already registered")
    registry[name] = item


def model_type(
    name: str,
    *,
    label: str,
    roles: dict[str, str],
    optional_roles: dict[str, str] | None = None,
    check: Callable[[Scored], None] | None = None,
) -> ModelType:
    """Declare a model type and the columns its scored data must have.

    ``check`` may refuse data that cannot belong to the model type by raising
    ``ValueError`` with a message for the person who chose the columns.
    """
    item = ModelType(name, label, roles, optional_roles or {}, check)
    _add(MODEL_TYPES, "model type", name, item)
    return item


def kpi(
    name: str,
    *,
    label: str,
    model_types: tuple[str, ...],
    needs: tuple[str, ...] = DEFAULT_NEEDS,
    higher_is_better: bool = True,
    unit: str = "ratio",
):
    """Register ``fn(data: Scored) -> float`` as a KPI for one or more model types.

    ``needs`` lists the roles the KPI reads. A KPI whose roles are not all mapped is
    left out of the evaluation, so a KPI may ask for a column of its own (for example
    ``exposure``) without forcing every evaluation to supply it.
    """

    def register(fn):
        doc = " ".join((fn.__doc__ or "").split())
        item = Kpi(name, label, fn, tuple(model_types), tuple(needs), higher_is_better, unit, doc)
        _add(KPIS, "KPI", name, item)
        return fn

    return register


def graphic(name: str, *, model_types: tuple[str, ...], needs: tuple[str, ...] = DEFAULT_NEEDS):
    """Register ``fn(data: Scored) -> list[chart]`` as a graphic for model types.

    A chart is a plain dict built with the helpers in ``nexus_kpi.charts._spec``.
    """

    def register(fn):
        _add(GRAPHICS, "graphic", name, Graphic(name, fn, tuple(model_types), tuple(needs)))
        return fn

    return register


def unregister(*names: str) -> None:
    """Remove registrations by name. Meant for tests of plug-ins."""
    for registry in (MODEL_TYPES, KPIS, GRAPHICS):
        for name in names:
            registry.pop(name, None)


_discovered = False
_discovering = threading.RLock()


def discover() -> None:
    """Import every built-in module, then any installed plug-in package.

    Two evaluations can start at the same time: the second one waits for the first to end, or it
    would find the registries half empty.
    """
    global _discovered
    if _discovered:
        return
    with _discovering:
        if not _discovered:
            _import_all()
            _discovered = True


def _import_all() -> None:
    for package_name in ("nexus_kpi.model_types", "nexus_kpi.kpis", "nexus_kpi.charts"):
        package = importlib.import_module(package_name)
        for info in pkgutil.iter_modules(package.__path__):
            if not info.name.startswith("_"):
                importlib.import_module(f"{package_name}.{info.name}")
    for entry in entry_points(group=PLUGIN_GROUP):
        entry.load()


def kpis_for(model_type_name: str) -> list[Kpi]:
    return [k for k in KPIS.values() if model_type_name in k.model_types]


def graphics_for(model_type_name: str) -> list[Graphic]:
    return [g for g in GRAPHICS.values() if model_type_name in g.model_types]


def known_roles(model_type_name: str) -> dict[str, str]:
    """Every role an evaluation of this model type may map, with its meaning."""
    spec = MODEL_TYPES[model_type_name]
    roles = {**spec.roles, **spec.optional_roles}
    for item in [*kpis_for(model_type_name), *graphics_for(model_type_name)]:
        for role in item.needs:
            roles.setdefault(role, f"used by {item.name}")
    return roles


def catalog() -> list[dict[str, Any]]:
    """What each model type offers: its input roles, KPIs and graphics."""
    discover()
    return [
        {
            "name": m.name,
            "label": m.label,
            "roles": m.roles,
            "optional_roles": {
                role: text for role, text in known_roles(m.name).items() if role not in m.roles
            },
            "kpis": [
                {
                    "name": k.name,
                    "label": k.label,
                    "description": k.description,
                    "higher_is_better": k.higher_is_better,
                    "unit": k.unit,
                    "needs": list(k.needs),
                }
                for k in kpis_for(m.name)
            ],
            "graphics": [g.name for g in graphics_for(m.name)],
        }
        for m in MODEL_TYPES.values()
    ]
