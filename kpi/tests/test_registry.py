"""Adding a model type, a KPI or a graphic needs one new file and no edits elsewhere."""

import importlib
import subprocess
import sys
import textwrap

import pandas as pd
import pytest

from nexus_kpi import catalog, evaluate, registry

PLUGIN = '''
from nexus_kpi.charts._spec import bar_chart
from nexus_kpi.registry import Scored, graphic, kpi, model_type

model_type(
    "collections",
    label="Collections (amount recovered)",
    roles={"prediction": "predicted recovery", "target": "amount recovered"},
)


@kpi("recovery_ratio", label="Recovery ratio", model_types=("collections",))
def recovery_ratio(data: Scored) -> float:
    """Amount recovered as a share of what was predicted."""
    return data.numbers("target").sum() / data.numbers("prediction").sum()


@kpi(
    "expected_loss",
    label="Expected loss",
    model_types=("binary",),
    needs=("prediction", "exposure"),
    higher_is_better=False,
    unit="number",
)
def expected_loss(data: Scored) -> float:
    """Sum of probability of default times the amount exposed."""
    return float((data.numbers("prediction") * data.numbers("exposure")).sum())


@graphic("recovered_total", model_types=("collections",))
def recovered_total(data: Scored):
    return [bar_chart("Recovered", "", "Amount", [("Total", ["all"], [data.numbers("target").sum()])])]
'''


@pytest.fixture
def plugin(tmp_path, monkeypatch):
    (tmp_path / "bank_plugin.py").write_text(textwrap.dedent(PLUGIN))
    monkeypatch.syspath_prepend(str(tmp_path))
    importlib.import_module("bank_plugin")
    yield
    registry.unregister("collections", "recovery_ratio", "expected_loss", "recovered_total")
    sys.modules.pop("bank_plugin", None)


def test_built_in_model_types_are_discovered():
    names = {item["name"] for item in catalog()}
    assert {"binary", "multiclass", "regression"} <= names
    binary = next(item for item in catalog() if item["name"] == "binary")
    assert {"auc", "gini", "ks"} <= {k["name"] for k in binary["kpis"]}
    assert "latitude" in binary["optional_roles"]


def test_a_new_model_type_with_its_own_kpi_and_graphic(plugin):
    frame = pd.DataFrame({"predicted": [100.0, 200.0], "recovered": [90.0, 150.0]})
    report = evaluate(frame, "collections", {"prediction": "predicted", "target": "recovered"})

    assert report["kpis"][0]["name"] == "recovery_ratio"
    assert report["kpis"][0]["value"] == pytest.approx(0.8)
    assert report["kpis"][0]["description"] == "Amount recovered as a share of what was predicted."
    assert report["charts"][0]["title"] == "Recovered"


def test_a_kpi_with_its_own_column_appears_only_when_that_column_is_mapped(plugin, scored):
    columns = {"prediction": "score", "target": "defaulted"}
    without = evaluate(scored, "binary", columns)
    assert "expected_loss" not in {k["name"] for k in without["kpis"]}

    with_exposure = evaluate(scored, "binary", {**columns, "exposure": "credit_limit"})
    value = next(k["value"] for k in with_exposure["kpis"] if k["name"] == "expected_loss")
    assert value == pytest.approx((scored["score"] * scored["credit_limit"]).sum())


def test_the_same_name_cannot_be_registered_twice():
    registry.discover()
    with pytest.raises(ValueError, match="KPI 'auc' is already registered"):
        registry.kpi("auc", label="AUC", model_types=("binary",))(lambda data: 0.0)


def test_two_evaluations_that_start_together_find_every_model_type():
    """In a new process, because the registries are filled only once."""
    script = """
import time
from concurrent.futures import ThreadPoolExecutor
from nexus_kpi import registry

slowly = registry.importlib.import_module
def import_module(name):
    time.sleep(0.01)
    return slowly(name)
registry.importlib.import_module = import_module

def known(_):
    registry.discover()
    return len(registry.MODEL_TYPES), len(registry.KPIS)

with ThreadPoolExecutor(4) as pool:
    found = set(pool.map(known, range(4)))
assert len(found) == 1 and (0, 0) not in found, found
"""
    done = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True)
    assert done.returncode == 0, done.stderr
