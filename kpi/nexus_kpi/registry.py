from __future__ import annotations

import importlib
import pkgutil
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from importlib.metadata import entry_points
from typing import Any

PLUGIN_GROUP = "nexus_kpi.plugins"

Columns = Mapping[str, str]  # role ("prediction", "target", ...) -> column name in the data


@dataclass(frozen=True)
class ModelType:
    name: str
    label: str
    roles: dict[str, str]  # required role -> what the column must contain
    optional_roles: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class Kpi:
    name: str
    metric: str  # import path of a torchmetrics.Metric class
    model_types: tuple[str, ...]
    params: Callable[[Mapping[str, Any]], dict[str, Any]]


@dataclass(frozen=True)
class Graphic:
    name: str
    builder: str  # import path of fn(df, params) -> list[Chart]
    model_types: tuple[str, ...]
    roles: tuple[str, ...]  # roles whose columns the builder reads
    needs: tuple[str, ...]  # roles that must be mapped, or the graphic is left out
    params: dict[str, Any]
    max_samples: int


MODEL_TYPES: dict[str, ModelType] = {}
KPIS: dict[str, Kpi] = {}
GRAPHICS: dict[str, Graphic] = {}


def _add(registry: dict, kind: str, name: str, item: Any) -> None:
    if name in registry:
        raise ValueError(f"{kind} '{name}' is already registered")
    registry[name] = item


def model_type(
    name: str, *, label: str, roles: dict[str, str], optional_roles: dict[str, str] | None = None
) -> ModelType:
    """Declare a model type and the columns its scored dataset must have."""
    item = ModelType(name, label, roles, optional_roles or {})
    _add(MODEL_TYPES, "model type", name, item)
    return item


def kpi(
    name: str,
    *,
    model_types: tuple[str, ...],
    metric: str | None = None,
    params: dict[str, Any] | Callable[[Mapping[str, Any]], dict[str, Any]] | None = None,
):
    """Register a KPI for one or more model types.

    Use it as a decorator on a ``torchmetrics.Metric`` class, or call it with
    ``metric=`` to register a class that already exists, such as one of TorchMetrics' own.
    ``params`` are the metric's constructor arguments; pass a function of the
    evaluation options when they depend on the data (for example the number of classes).
    """
    resolve = params if callable(params) else (lambda _options, fixed=params or {}: dict(fixed))

    def register(cls: type | None = None):
        path = metric or f"{cls.__module__}.{cls.__qualname__}"
        _add(KPIS, "KPI", name, Kpi(name, path, tuple(model_types), resolve))
        return cls

    return register() if metric else register


def graphic(
    name: str,
    *,
    model_types: tuple[str, ...],
    roles: tuple[str, ...],
    needs: tuple[str, ...] | None = None,
    params: dict[str, Any] | None = None,
    max_samples: int = 200_000,
):
    """Register a chart builder ``fn(df, params) -> list[Chart]`` for model types.

    The builder receives ``params`` plus one ``<role>_col`` entry per mapped role.
    ``needs`` lists the roles without which the graphic is skipped (default: all of
    ``roles``); roles outside ``needs`` are optional extras such as hover columns.
    """

    def register(fn):
        _add(
            GRAPHICS,
            "graphic",
            name,
            Graphic(
                name,
                f"{fn.__module__}.{fn.__qualname__}",
                tuple(model_types),
                tuple(roles),
                tuple(roles if needs is None else needs),
                dict(params or {}),
                max_samples,
            ),
        )
        return fn

    return register


def unregister(*names: str) -> None:
    """Remove registrations by name. Meant for tests of plug-ins."""
    for registry in (MODEL_TYPES, KPIS, GRAPHICS):
        for name in names:
            registry.pop(name, None)


_discovered = False


def discover() -> None:
    """Import every built-in module, then any installed plug-in package."""
    global _discovered
    if _discovered:
        return
    _discovered = True
    for package_name in ("nexus_kpi.model_types", "nexus_kpi.metrics", "nexus_kpi.charts"):
        package = importlib.import_module(package_name)
        for info in pkgutil.iter_modules(package.__path__):
            if not info.name.startswith("_"):
                importlib.import_module(f"{package_name}.{info.name}")
    for entry in entry_points(group=PLUGIN_GROUP):
        entry.load()


def model_types() -> list[dict[str, Any]]:
    """What each model type offers: its input roles, KPIs and graphics."""
    discover()
    return [
        {
            "name": m.name,
            "label": m.label,
            "roles": m.roles,
            "optional_roles": m.optional_roles,
            "kpis": [k.name for k in KPIS.values() if m.name in k.model_types],
            "graphics": [g.name for g in GRAPHICS.values() if m.name in g.model_types],
        }
        for m in MODEL_TYPES.values()
    ]


def evaluator_config(
    model_type: str,
    columns: Columns,
    *,
    options: Mapping[str, Any] | None = None,
    segment_columns: list[str] | None = None,
    sanity_checks: list[dict[str, Any]] | None = None,
    min_segment_row_count: int = 0,
) -> dict[str, Any]:
    """Build the configuration Michelangelo's evaluator needs for a model type.

    The result is a plain dict in the shape ``load_config_from_dict`` and the
    evaluator workflow task accept, so the same configuration drives a notebook,
    a script and a pipeline.

    Args:
        model_type: Name of a registered model type.
        columns: Which column of the data plays each role, e.g.
            ``{"prediction": "score", "target": "label"}``.
        options: Values KPIs may need to configure themselves, e.g. ``num_classes``.
        segment_columns: Columns to split every KPI by.
        sanity_checks: Thresholds that fail the evaluation, in the evaluator's shape.
        min_segment_row_count: Smallest segment to report.
    """
    discover()
    if model_type not in MODEL_TYPES:
        raise KeyError(f"unknown model type '{model_type}'; known: {sorted(MODEL_TYPES)}")
    spec = MODEL_TYPES[model_type]
    missing = sorted(set(spec.roles) - set(columns))
    if missing:
        raise ValueError(f"model type '{model_type}' needs a column for: {', '.join(missing)}")
    unknown = sorted(set(columns) - set(spec.roles) - set(spec.optional_roles))
    if unknown:
        raise ValueError(f"model type '{model_type}' has no role named: {', '.join(unknown)}")

    options = options or {}
    metric_columns = {"prediction_col": columns["prediction"], "target_col": columns["target"]}
    metrics = [
        {"name": k.name, "metric": k.metric, "params": k.params(options), "columns": metric_columns}
        for k in KPIS.values()
        if model_type in k.model_types
    ]
    builders = []
    for g in GRAPHICS.values():
        if model_type not in g.model_types or not set(g.needs) <= set(columns):
            continue
        mapped = [role for role in g.roles if role in columns]
        builders.append(
            {
                "name": g.name,
                "builder": g.builder,
                "columns": sorted({c for role in mapped for c in _as_list(columns[role])}),
                "params": {**g.params, **{f"{role}_col": columns[role] for role in mapped}},
                "max_samples": g.max_samples,
            }
        )
    config: dict[str, Any] = {"metrics": metrics, "chart_builders": builders}
    if segment_columns:
        config["segment_columns"] = list(segment_columns)
        config["min_segment_row_count"] = min_segment_row_count
    if sanity_checks:
        config["sanity_checks"] = list(sanity_checks)
    return config


def _as_list(value: Any) -> list[str]:
    return list(value) if isinstance(value, list | tuple) else [value]
