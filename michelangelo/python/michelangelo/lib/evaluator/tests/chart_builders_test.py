"""Tests for michelangelo.lib.evaluator.chart_builders."""

from __future__ import annotations

import sys
import types
from unittest import TestCase

import pandas as pd

from michelangelo.gen.api.v2.chart_pb2 import Chart
from michelangelo.lib.evaluator.chart_builders import (
    build_charts,
    builder_columns,
    resolve_builder,
    run_chart_builders,
)
from michelangelo.lib.evaluator.config import load_config_from_dict
from michelangelo.lib.evaluator.dataframe import evaluate_dataframe
from michelangelo.workflow.schema.evaluator import ChartBuilder
from michelangelo.workflow.schema.exceptions import ConfigurationError

_MODULE = "chart_builders_test_plugin"


def _row_count_chart(df: pd.DataFrame, params: dict) -> list[Chart]:
    return [Chart(title=f"{params.get('prefix', 'rows')}={len(df)}")]


def _broken(df: pd.DataFrame, params: dict) -> list[Chart]:
    raise RuntimeError("boom")


def _not_charts(df: pd.DataFrame, params: dict) -> list[str]:
    return ["not a chart"]


class ChartBuildersTest(TestCase):
    """Chart builders are resolved by import path and run over sampled rows."""

    def setUp(self):
        """Expose the builders above under an importable module name."""
        module = types.ModuleType(_MODULE)
        module.row_count_chart = _row_count_chart
        module.broken = _broken
        module.not_charts = _not_charts
        module.not_callable = 3
        sys.modules[_MODULE] = module
        self.addCleanup(sys.modules.pop, _MODULE, None)
        self.df = pd.DataFrame({"score": range(10), "label": [0, 1] * 5, "other": 1})

    def _builder(self, name: str = "row_count_chart", **kwargs) -> ChartBuilder:
        return ChartBuilder(
            name=name, builder=f"{_MODULE}.{name}", columns=["score", "label"], **kwargs
        )

    def test_builder_receives_only_its_columns_and_params(self):
        """Builder receives only its columns and params."""
        seen = {}

        def capture(df, params):
            seen["columns"] = list(df.columns)
            seen["params"] = params
            return []

        sys.modules[_MODULE].capture = capture
        build_charts(self.df, self._builder("capture", params={"bins": 5}))
        self.assertEqual(seen, {"columns": ["score", "label"], "params": {"bins": 5}})

    def test_rows_are_capped_at_max_samples(self):
        """Rows are capped at max_samples."""
        charts = build_charts(self.df, self._builder(max_samples=4))
        self.assertEqual([chart.title for chart in charts], ["rows=4"])

    def test_missing_column_is_a_configuration_error(self):
        """Missing column is a configuration error."""
        with self.assertRaisesRegex(ConfigurationError, "missing column"):
            build_charts(self.df.drop(columns="label"), self._builder())

    def test_non_chart_result_is_a_configuration_error(self):
        """Non-chart result is a configuration error."""
        with self.assertRaisesRegex(ConfigurationError, "list of Chart"):
            build_charts(self.df, self._builder("not_charts"))

    def test_unresolvable_builders_are_configuration_errors(self):
        """Unresolvable builders are configuration errors."""
        with self.assertRaisesRegex(ConfigurationError, "cannot be imported"):
            resolve_builder("no_such_module_xyz.build")
        with self.assertRaisesRegex(ConfigurationError, "cannot be imported"):
            resolve_builder(f"{_MODULE}.missing")
        with self.assertRaisesRegex(ConfigurationError, "not callable"):
            resolve_builder(f"{_MODULE}.not_callable")

    def test_a_failing_builder_is_left_out_and_the_rest_still_run(self):
        """A failing builder is left out and the rest still run."""
        with self.assertLogs("michelangelo.lib.evaluator.chart_builders", "ERROR"):
            charts = run_chart_builders(
                self.df, [self._builder("broken"), self._builder()]
            )
        self.assertEqual([chart.title for chart in charts], ["rows=10"])

    def test_builder_columns_is_the_union(self):
        """builder_columns is the union."""
        other = ChartBuilder(name="o", builder=f"{_MODULE}.x", columns=["other"])
        self.assertEqual(
            builder_columns([self._builder(), other]), {"score", "label", "other"}
        )
        self.assertEqual(builder_columns([]), set())

    def test_schema_rejects_bad_builders(self):
        """Schema rejects bad builders."""
        for kwargs in (
            {"builder": "nodots", "columns": ["a"]},
            {"builder": "a.b", "columns": []},
            {"builder": "a.b", "columns": ["a"], "max_samples": 0},
        ):
            with self.assertRaises(ConfigurationError):
                ChartBuilder(name="bad", **kwargs)

    def test_evaluate_dataframe_appends_builder_charts_to_the_report(self):
        """evaluate_dataframe appends builder charts to the report."""
        config = load_config_from_dict(
            {
                "metrics": [
                    {
                        "name": "accuracy",
                        "metric": "torchmetrics.classification.BinaryAccuracy",
                        "columns": {"prediction_col": "score", "target_col": "label"},
                    }
                ],
                "chart_builders": [
                    {
                        "name": "rows",
                        "builder": f"{_MODULE}.row_count_chart",
                        "columns": ["score"],
                        "params": {"prefix": "n"},
                    }
                ],
            }
        )
        df = self.df.assign(score=self.df["score"] / 10)
        result = evaluate_dataframe(df, config)
        self.assertEqual([chart.title for chart in result.extra_charts], ["n=10"])
        self.assertEqual(result.report().spec.charts[-1].title, "n=10")
