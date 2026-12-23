import json

import numpy as np
import pandas as pd
import pytest

from nexus_kpi import evaluate
from nexus_kpi.engine import catalog
from nexus_kpi.types import InvalidDataset


def summaries(report):
    return {k["name"]: k["summary"] for k in report["kpis"]}


def test_perfect_binary_model_scores_one():
    table = pd.DataFrame({"y_true": [0, 0, 0, 1, 1, 1], "y_score": [0.1, 0.2, 0.3, 0.7, 0.8, 0.9]})
    kpis = summaries(evaluate("binary", table))
    assert kpis["binary.roc"] == {"auc": 1.0, "gini": 1.0}
    assert kpis["binary.ks"]["ks"] == pytest.approx(1.0)
    assert kpis["binary.confusion"]["accuracy"] == 1.0
    assert kpis["binary.precision_recall"]["average_precision"] == pytest.approx(1.0)


def test_random_binary_model_has_no_separation():
    rng = np.random.default_rng(0)
    table = pd.DataFrame({"y_true": rng.integers(0, 2, 20000), "y_score": rng.random(20000)})
    kpis = summaries(evaluate("binary", table))
    assert kpis["binary.roc"]["auc"] == pytest.approx(0.5, abs=0.02)
    assert kpis["binary.ks"]["ks"] < 0.03
    assert kpis["binary.lift_gain"]["top_decile_lift"] == pytest.approx(1.0, abs=0.1)


def test_constant_score_has_zero_ks():
    table = pd.DataFrame({"y_true": [0, 1, 0, 1], "y_score": [0.5] * 4})
    assert summaries(evaluate("binary", table))["binary.ks"]["ks"] == pytest.approx(0.0)


def test_confusion_matrix_follows_threshold():
    table = pd.DataFrame({"y_true": [0, 0, 1, 1], "y_score": [0.2, 0.6, 0.6, 0.9]})
    low = summaries(evaluate("binary", table, {"threshold": 0.5}))["binary.confusion"]
    high = summaries(evaluate("binary", table, {"threshold": 0.7}))["binary.confusion"]
    assert (low["recall"], low["precision"]) == (1.0, pytest.approx(2 / 3))
    assert (high["recall"], high["precision"]) == (0.5, 1.0)


def test_binary_report_has_every_registered_graphic(binary_table):
    report = evaluate("binary", binary_table)
    offered = next(m for m in catalog() if m["name"] == "binary")
    assert {f["name"] for f in report["figures"]} == {g["name"] for g in offered["graphics"]}
    assert report["rows"] == 2000
    for figure in report["figures"]:
        assert figure["figure"]["data"] and figure["figure"]["layout"]
    json.dumps(report)  # everything must be JSON-serialisable


def test_categorical_report(categorical_table):
    report = evaluate("categorical", categorical_table)
    kpis = summaries(report)
    assert 0.75 < kpis["categorical.overall"]["accuracy"] < 0.95
    assert kpis["categorical.log_loss"]["log_loss"] > 0
    names = {f["name"] for f in report["figures"]}
    assert names == {"categorical.confusion_heatmap", "categorical.per_class_bars"}
    matrix = next(f for f in report["figures"] if f["name"] == "categorical.confusion_heatmap")
    assert np.sum(matrix["figure"]["data"][0]["z"]) == 1500
    json.dumps(report)


def test_categorical_without_probabilities_skips_log_loss(categorical_table):
    table = categorical_table[["y_true", "y_pred"]]
    report = evaluate("categorical", table)
    assert [s["name"] for s in report["skipped"]] == ["categorical.log_loss"]
    assert "categorical.log_loss" not in summaries(report)


@pytest.mark.parametrize(
    "table, message",
    [
        (pd.DataFrame({"y_true": [0, 1]}), "missing columns"),
        (pd.DataFrame({"y_true": [0, 2], "y_score": [0.1, 0.2]}), "only 0 and 1"),
        (pd.DataFrame({"y_true": [1, 1], "y_score": [0.1, 0.2]}), "both 0 and 1"),
        (pd.DataFrame({"y_true": [0, 1], "y_score": [0.1, 1.2]}), "between 0 and 1"),
    ],
)
def test_binary_rejects_bad_input(table, message):
    with pytest.raises(InvalidDataset, match=message):
        evaluate("binary", table)


def test_unknown_model_type():
    with pytest.raises(KeyError, match="unknown model type"):
        evaluate("regression", pd.DataFrame())
