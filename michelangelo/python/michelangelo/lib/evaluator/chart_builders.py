"""Chart builders: plug-ins that add their own charts to an evaluation report.

A builder is any callable ``(df: pd.DataFrame, params: dict) -> list[Chart]``,
named in the evaluator configuration by its import path::

    ChartBuilder(
        name="ks",
        builder="my_package.charts.ks_curve.build",
        columns=["score", "label"],
    )

The evaluator samples the declared columns, calls the builder, and appends what
it returns to the report. Builders are a diagnostic, as embedding projections
are: one that fails is logged and left out, never costing the run its metrics.
"""

from __future__ import annotations

import importlib
import logging
from typing import TYPE_CHECKING, Any, Callable

import numpy as np

from michelangelo.gen.api.v2.chart_pb2 import Chart
from michelangelo.workflow.schema.exceptions import ConfigurationError

if TYPE_CHECKING:
    import pandas as pd
    import ray.data

    from michelangelo.workflow.schema.evaluator import ChartBuilder

__all__ = [
    "build_charts",
    "builder_columns",
    "resolve_builder",
    "run_chart_builders",
    "sample_builder_rows",
]

_logger = logging.getLogger(__name__)

# Rows kept per requested row before the exact cut, so a random threshold
# rarely leaves the sample short.
_OVERSAMPLE = 1.2

ChartBuilderFn = Callable[["pd.DataFrame", dict[str, Any]], "list[Chart]"]


def builder_columns(builders: list[ChartBuilder]) -> set[str]:
    """Return the columns every configured builder needs, combined.

    Args:
        builders: The configured chart builders.

    Returns:
        The union of their ``columns``; empty when none is configured.
    """
    return set().union(*(set(builder.columns) for builder in builders))


def resolve_builder(path: str) -> ChartBuilderFn:
    """Import the callable a chart builder names.

    Args:
        path: Dotted import path, ``package.module.function``.

    Returns:
        The callable.

    Raises:
        ConfigurationError: If the module cannot be imported, or the name is
            missing from it or is not callable.
    """
    module_path, _, name = path.rpartition(".")
    try:
        fn = getattr(importlib.import_module(module_path), name)
    except (ImportError, AttributeError, ValueError) as err:
        raise ConfigurationError(
            f"chart builder {path!r} cannot be imported: {err}"
        ) from err
    if not callable(fn):
        raise ConfigurationError(f"chart builder {path!r} is not callable")
    return fn


def build_charts(df: pd.DataFrame, builder: ChartBuilder) -> list[Chart]:
    """Run one builder over a DataFrame holding its columns.

    Args:
        df: Rows to draw. At most ``builder.max_samples`` are used; a larger
            frame is sampled with ``builder.seed``.
        builder: The builder configuration.

    Returns:
        The charts the builder returned.

    Raises:
        ConfigurationError: If the builder cannot be imported, a declared column
            is missing, or it returns something other than a list of ``Chart``.
    """
    missing = sorted(set(builder.columns) - set(df.columns))
    if missing:
        raise ConfigurationError(
            f"chart builder {builder.name!r}: missing column(s) {', '.join(missing)}"
        )
    rows = df[builder.columns]
    if len(rows) > builder.max_samples:
        rows = rows.sample(n=builder.max_samples, random_state=builder.seed)
    charts = resolve_builder(builder.builder)(
        rows.reset_index(drop=True), dict(builder.params)
    )
    if not isinstance(charts, list) or not all(isinstance(c, Chart) for c in charts):
        raise ConfigurationError(
            f"chart builder {builder.name!r} must return a list of Chart messages"
        )
    return charts


def run_chart_builders(df: pd.DataFrame, builders: list[ChartBuilder]) -> list[Chart]:
    """Run every builder over a DataFrame, skipping the ones that fail.

    Args:
        df: Rows to draw, holding every builder's columns.
        builders: The configured chart builders.

    Returns:
        The charts of every builder that succeeded, in configuration order.
    """
    charts: list[Chart] = []
    for builder in builders:
        try:
            charts.extend(build_charts(df, builder))
        except Exception:
            _logger.exception(
                "Chart builder %s: failed, left out of the report", builder.name
            )
    return charts


def sample_builder_rows(
    ray_dataset: ray.data.Dataset, builder: ChartBuilder
) -> pd.DataFrame:
    """Draw up to ``max_samples`` rows of a builder's columns from a Ray dataset.

    Args:
        ray_dataset: The dataset to sample.
        builder: The builder configuration.

    Returns:
        The sampled rows, restricted to ``builder.columns``.
    """
    dataset = ray_dataset.select_columns(sorted(set(builder.columns)))
    threshold = min(1.0, _OVERSAMPLE * builder.max_samples / max(dataset.count(), 1))
    if threshold >= 1.0:
        return dataset.to_pandas()

    def keep(batch: pd.DataFrame) -> pd.DataFrame:
        return batch[np.random.default_rng().random(len(batch)) < threshold]

    return dataset.map_batches(keep, batch_format="pandas").to_pandas()
