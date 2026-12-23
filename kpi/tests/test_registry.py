"""Adding a model type, a KPI or a graphic must not need a change to any existing module."""

import importlib
import sys
import textwrap

import pandas as pd
import pytest

from nexus_kpi import evaluator_config, model_types
from nexus_kpi.registry import unregister
from nexus_kpi.report import evaluate
from tests.conftest import COLUMNS, GEO

PLUGIN = textwrap.dedent(
    """
    import torch
    from michelangelo.gen.api.v2.chart_pb2 import Chart
    from torchmetrics import Metric

    from nexus_kpi import graphic, kpi, model_type

    model_type("fraud", label="Fraud flag", roles={"prediction": "score", "target": "flag"})

    @kpi("event_count", model_types=("binary", "fraud"))
    class EventCount(Metric):
        _metric_type = "classification"

        def __init__(self, **kwargs):
            super().__init__(**kwargs)
            self.add_state("events", default=torch.tensor(0), dist_reduce_fx="sum")

        def update(self, preds, target):
            self.events += target.sum()

        def compute(self):
            return self.events.float()

    @graphic("row_count", model_types=("binary", "fraud"), roles=("target",))
    def row_count(df, params):
        return [Chart(title=f"{len(df)} rows")]
    """
)


@pytest.fixture
def plugin(tmp_path, monkeypatch):
    (tmp_path / "nexus_plugin_example.py").write_text(PLUGIN)
    monkeypatch.syspath_prepend(str(tmp_path))
    model_types()  # built-ins are loaded first
    importlib.import_module("nexus_plugin_example")
    yield
    sys.modules.pop("nexus_plugin_example", None)
    unregister("fraud", "event_count", "row_count")


def test_builtin_model_types():
    offered = {m["name"]: m for m in model_types()}
    assert {"ks", "gini", "auc", "top_decile_lift"} <= set(offered["binary"]["kpis"])
    assert {"ks_curve", "lift_by_decile", "cumulative_gain", "calibration", "geo_map"} == set(
        offered["binary"]["graphics"]
    )
    assert set(offered["categorical"]["graphics"]) == {"class_distribution", "geo_map"}


def test_config_is_what_the_michelangelo_evaluator_reads():
    from michelangelo.lib.evaluator.config import load_config_from_dict

    config = load_config_from_dict(evaluator_config("binary", {**COLUMNS, **GEO}))
    ks = next(m for m in config.metrics if m.name == "ks")
    geo = next(b for b in config.chart_builders if b.name == "geo_map")

    assert ks.metric == "nexus_kpi.metrics.ks.BinaryKS"
    assert (ks.columns.prediction_col, ks.columns.target_col) == ("score", "defaulted")
    assert geo.builder == "nexus_kpi.charts.geo_map.build"
    assert set(geo.columns) == {
        "lat",
        "lng",
        "customer_id",
        "region",
        "credit_limit",
        "score",
        "defaulted",
    }
    assert geo.max_samples == 3000


def test_map_is_left_out_without_coordinates():
    names = [b["name"] for b in evaluator_config("binary", COLUMNS)["chart_builders"]]
    assert "geo_map" not in names and "ks_curve" in names


def test_bad_requests_are_rejected():
    with pytest.raises(KeyError, match="unknown model type"):
        evaluator_config("regression", COLUMNS)
    with pytest.raises(ValueError, match="needs a column for: target"):
        evaluator_config("binary", {"prediction": "score"})
    with pytest.raises(ValueError, match="no role named: weight"):
        evaluator_config("binary", {**COLUMNS, "weight": "w"})
    with pytest.raises(ValueError, match="num_classes"):
        evaluator_config("categorical", COLUMNS)


def test_plugin_adds_a_model_type_a_kpi_and_a_graphic(plugin, scored):
    fraud = evaluate(scored, "fraud", COLUMNS)
    assert fraud.summary_df.columns.tolist() == ["event_count"]
    assert fraud.summary_df["event_count"].iloc[0] == scored["defaulted"].sum()
    assert [chart.title for chart in fraud.extra_charts] == ["3000 rows"]

    binary = evaluate(scored, "binary", COLUMNS)
    assert "event_count" in binary.summary_df.columns
    assert "3000 rows" in [chart.title for chart in binary.extra_charts]


def test_plugin_leaves_nothing_behind(scored):
    assert "event_count" not in evaluate(scored, "binary", COLUMNS).summary_df.columns


def test_kpi_modules_do_not_import_chart_code():
    model_types()
    for name, module in list(sys.modules.items()):
        if name.startswith("nexus_kpi.metrics."):
            imported = {getattr(v, "__module__", "") or "" for v in vars(module).values()}
            assert not any(m.startswith("nexus_kpi.charts") for m in imported), name


def test_registering_a_name_twice_is_an_error(plugin):
    from nexus_kpi import model_type

    with pytest.raises(ValueError, match="already registered"):
        model_type("fraud", label="again", roles={})
    assert isinstance(pd.DataFrame(model_types()), pd.DataFrame)
