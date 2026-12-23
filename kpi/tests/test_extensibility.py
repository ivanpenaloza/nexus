"""Adding a model type, a KPI or a graphic must not need a change to any existing module."""

import importlib
import sys
import textwrap

import pandas as pd
import pytest

from nexus_kpi import evaluate
from nexus_kpi.engine import catalog
from nexus_kpi.graphics import GRAPHICS
from nexus_kpi.kpis import KPIS
from nexus_kpi.model_types import MODEL_TYPES

PLUGIN = textwrap.dedent(
    """
    import numpy as np
    from nexus_kpi import Dataset, KpiResult, graphic, kpi, model_type

    @model_type("regression", label="Numeric target", columns={"y_true": "observed", "y_pred": "predicted"})
    def prepare(table):
        return Dataset(y_true=table["y_true"].to_numpy(float), y_pred=table["y_pred"].to_numpy(float), classes=())

    @kpi("regression.mae", label="Mean absolute error", model_types=("regression",))
    def mae(dataset, options):
        errors = np.abs(dataset.y_true - dataset.y_pred)
        return KpiResult(summary={"mae": float(errors.mean())}, data={"errors": errors.tolist()})

    @graphic("regression.error_histogram", title="Errors", kpi="regression.mae")
    def histogram(result):
        return {"data": [{"type": "histogram", "x": result.data["errors"]}], "layout": {}}

    # A new KPI and graphic for a model type that already exists.
    @kpi("binary.event_count", label="Event count", model_types=("binary",))
    def event_count(dataset, options):
        return KpiResult(summary={"events": float(dataset.y_true.sum())})

    @graphic("binary.event_tile", title="Events", kpi="binary.event_count")
    def event_tile(result):
        return {"data": [{"type": "indicator", "value": result.summary["events"]}], "layout": {}}
    """
)


@pytest.fixture
def plugin(tmp_path, monkeypatch):
    (tmp_path / "nexus_plugin_example.py").write_text(PLUGIN)
    monkeypatch.syspath_prepend(str(tmp_path))
    catalog()  # built-ins are loaded first
    importlib.import_module("nexus_plugin_example")
    yield
    sys.modules.pop("nexus_plugin_example", None)
    MODEL_TYPES.remove("regression")
    for name in ("regression.mae", "binary.event_count"):
        KPIS.remove(name)
    for name in ("regression.error_histogram", "binary.event_tile"):
        GRAPHICS.remove(name)


def test_new_model_type_with_its_own_kpi_and_graphic(plugin):
    report = evaluate("regression", pd.DataFrame({"y_true": [1.0, 2.0, 4.0], "y_pred": [1.0, 3.0, 2.0]}))
    assert report["kpis"] == [
        {"name": "regression.mae", "label": "Mean absolute error", "summary": {"mae": 1.0}}
    ]
    assert [f["name"] for f in report["figures"]] == ["regression.error_histogram"]
    assert "regression" in {m["name"] for m in catalog()}


def test_new_kpi_and_graphic_on_existing_model_type(plugin, binary_table):
    report = evaluate("binary", binary_table)
    assert "binary.event_count" in {k["name"] for k in report["kpis"]}
    assert "binary.event_tile" in {f["name"] for f in report["figures"]}


def test_plugin_leaves_nothing_behind(binary_table):
    assert "binary.event_count" not in {k["name"] for k in evaluate("binary", binary_table)["kpis"]}


def test_kpi_modules_do_not_import_graphics():
    catalog()
    for name, module in list(sys.modules.items()):
        if name.startswith("nexus_kpi.kpis."):
            imported = {getattr(v, "__module__", "") or "" for v in vars(module).values()}
            assert not any(m.startswith("nexus_kpi.graphics") for m in imported), name
