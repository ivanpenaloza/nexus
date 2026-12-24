import json

import pytest
from sklearn import metrics as sk

from nexus_kpi import evaluate
from tests.conftest import AMOUNTS, CLASSES


def kpis(report):
    return {item["name"]: item["value"] for item in report["kpis"]}


def test_multiclass_kpis_match_scikit_learn(classified):
    values = kpis(evaluate(classified, "multiclass", CLASSES))
    y, p = classified["segment"], classified["predicted_segment"]

    assert values["class_accuracy"] == pytest.approx(sk.accuracy_score(y, p))
    assert values["macro_f1"] == pytest.approx(sk.f1_score(y, p, average="macro"))
    assert values["weighted_f1"] == pytest.approx(sk.f1_score(y, p, average="weighted"))
    assert values["macro_precision"] == pytest.approx(sk.precision_score(y, p, average="macro"))
    assert values["macro_recall"] == pytest.approx(sk.recall_score(y, p, average="macro"))
    assert values["cohen_kappa"] == pytest.approx(sk.cohen_kappa_score(y, p))


def test_multiclass_charts_show_every_class(classified):
    report = evaluate(classified, "multiclass", CLASSES)
    confusion = next(c for c in report["charts"] if c["graphic"] == "class_confusion")
    assert confusion["y_labels"] == ["high", "low", "medium"]
    expected = sk.confusion_matrix(
        classified["segment"], classified["predicted_segment"], labels=["high", "low", "medium"]
    )
    assert confusion["values"] == expected.tolist()

    by_class = next(c for c in report["charts"] if c["title"] == "KPIs by class")
    recall = {row[0]: row[2] for row in by_class["rows"]}
    expected_recall = sk.recall_score(
        classified["segment"],
        classified["predicted_segment"],
        average=None,
        labels=["high", "low", "medium"],
    )
    assert recall["high"] == pytest.approx(expected_recall[0], abs=1e-6)
    as_data = {c["class"]: c for c in report["classes"]}
    assert as_data["high"]["recall"] == pytest.approx(expected_recall[0])
    assert sum(c["records"] for c in report["classes"]) == len(classified)
    json.dumps(report, allow_nan=False)


def test_a_class_that_is_only_predicted_does_not_distort_the_averages():
    import pandas as pd

    frame = pd.DataFrame(
        {"segment": ["a", "a", "b", "b"], "predicted_segment": ["a", "c", "b", "b"]}
    )
    values = kpis(evaluate(frame, "multiclass", CLASSES))
    assert values["macro_recall"] == pytest.approx((0.5 + 1.0) / 2)


def test_regression_kpis_match_scikit_learn(valued):
    values = kpis(evaluate(valued, "regression", AMOUNTS))
    y, p = valued["spend"], valued["predicted_spend"]

    assert values["mae"] == pytest.approx(sk.mean_absolute_error(y, p))
    assert values["rmse"] == pytest.approx(sk.mean_squared_error(y, p) ** 0.5)
    assert values["r2"] == pytest.approx(sk.r2_score(y, p))
    assert values["mape"] == pytest.approx(sk.mean_absolute_percentage_error(y, p))
    assert values["bias"] == pytest.approx((p - y).mean())


def test_regression_charts(valued):
    report = evaluate(valued, "regression", AMOUNTS)
    assert [c["title"] for c in report["charts"]] == ["Predicted against observed", "Errors"]
    json.dumps(report, allow_nan=False)


def test_the_map_closes_the_report(classified):
    classified["lat"], classified["lng"] = 25.6, -100.3
    columns = {**CLASSES, "latitude": "lat", "longitude": "lng"}
    report = evaluate(classified, "multiclass", columns)
    assert [c["type"] for c in report["charts"]][-1] == "map"
