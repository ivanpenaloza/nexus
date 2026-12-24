import json

import numpy as np
import pytest
from sklearn import metrics as sk

from nexus_kpi import evaluate
from tests.conftest import BINARY, GEO


def kpis(report):
    return {item["name"]: item["value"] for item in report["kpis"]}


def test_ranking_kpis_match_scikit_learn(scored):
    values = kpis(evaluate(scored, "binary", BINARY))
    y, s = scored["defaulted"], scored["score"]
    fpr, tpr, _ = sk.roc_curve(y, s)

    assert values["auc"] == pytest.approx(sk.roc_auc_score(y, s))
    assert values["gini"] == pytest.approx(2 * sk.roc_auc_score(y, s) - 1)
    assert values["ks"] == pytest.approx(np.max(tpr - fpr))
    assert values["average_precision"] == pytest.approx(sk.average_precision_score(y, s))


def test_threshold_kpis_match_scikit_learn(scored):
    values = kpis(evaluate(scored, "binary", BINARY, options={"threshold": 0.4}))
    y, predicted = scored["defaulted"], scored["score"] >= 0.4

    assert values["accuracy"] == pytest.approx(sk.accuracy_score(y, predicted))
    assert values["precision"] == pytest.approx(sk.precision_score(y, predicted))
    assert values["recall"] == pytest.approx(sk.recall_score(y, predicted))
    assert values["f1"] == pytest.approx(sk.f1_score(y, predicted))


def test_tied_scores_are_not_separated():
    import pandas as pd

    frame = pd.DataFrame({"score": [0.5, 0.5, 0.5, 0.5], "defaulted": [1, 0, 1, 0]})
    values = kpis(evaluate(frame, "binary", BINARY))
    assert values["auc"] == pytest.approx(0.5)
    assert values["ks"] == pytest.approx(0.0)


def test_top_decile_lift_and_capture(scored):
    values = kpis(evaluate(scored, "binary", BINARY))
    top = scored.sort_values("score", ascending=False, kind="stable").head(300)["defaulted"]
    assert values["top_decile_lift"] == pytest.approx(top.mean() / scored["defaulted"].mean())
    assert values["top_decile_capture"] == pytest.approx(top.sum() / scored["defaulted"].sum())


def test_a_kpi_that_cannot_be_computed_is_empty_not_an_error():
    import pandas as pd

    only_events = pd.DataFrame({"score": [0.2, 0.9], "defaulted": [1, 1]})
    values = kpis(evaluate(only_events, "binary", BINARY))
    assert values["auc"] is None
    assert values["event_rate"] == 1.0


def test_binary_charts_and_report_is_plain_data(scored):
    report = evaluate(scored, "binary", {**BINARY, **GEO})
    titles = [chart["title"] for chart in report["charts"]]
    assert titles == [
        "ROC curve",
        "Precision and recall",
        "Kolmogorov-Smirnov",
        "Confusion matrix",
        "Lift by decile",
        "Cumulative gain",
        "Calibration",
        "Score distribution",
        "Map by defaulted",
    ]
    json.dumps(report, allow_nan=False)
    longest = max(len(s["x"]) for c in report["charts"] if "series" in c for s in c["series"])
    assert longest <= 301


def test_confusion_matrix_counts(scored):
    report = evaluate(scored, "binary", BINARY)
    chart = next(c for c in report["charts"] if c["graphic"] == "binary_confusion")
    expected = sk.confusion_matrix(scored["defaulted"], scored["score"] >= 0.5)
    assert chart["values"] == expected.tolist()
