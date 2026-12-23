import numpy as np
import pandas as pd
import pytest
from michelangelo.gen.api.v2.chart_pb2 import ChartType

from nexus_kpi.cli import main
from nexus_kpi.report import MODEL_LABEL, MODEL_TYPE_LABEL, evaluate, name_report
from tests.conftest import COLUMNS, GEO


def test_binary_report_has_kpis_per_segment_and_every_graphic(scored):
    result = evaluate(
        scored, "binary", {**COLUMNS, **GEO}, segment_columns=["region"], min_segment_row_count=50
    )
    summary = result.summary_df.set_index("region")
    titles = [chart.title for chart in result.report("t").spec.charts]

    assert set(summary.index) == {"GLOBAL", "north", "south"}
    assert 0.5 < summary.loc["GLOBAL", "ks"] < 0.7
    assert summary.loc["GLOBAL", "gini"] == pytest.approx(
        2 * summary.loc["GLOBAL", "auc"] - 1, abs=1e-5
    )
    for expected in (
        "Metrics",
        "ROC Curve",
        "Kolmogorov-Smirnov",
        "Lift by decile",
        "Cumulative gain",
        "Calibration",
        "Map by defaulted",
    ):
        assert expected in titles


def test_threshold_option_reaches_the_kpis(scored):
    low = evaluate(scored, "binary", COLUMNS, options={"threshold": 0.2}).summary_df.iloc[0]
    high = evaluate(scored, "binary", COLUMNS, options={"threshold": 0.8}).summary_df.iloc[0]
    assert low["recall"] > high["recall"] and low["precision"] < high["precision"]


def test_sanity_check_fails_the_evaluation_but_keeps_the_report(scored):
    check = {"metric": "ks", "threshold": 0.99, "operator": ">=", "datasets": ["test"]}
    result = evaluate(scored, "binary", COLUMNS, sanity_checks=[check])
    assert not result.passed and "ks" in result.failure_message()
    assert len(result.report("t").spec.charts) > 3


def test_categorical_report_counts_classes_itself():
    rng = np.random.default_rng(1)
    target = rng.integers(0, 3, 900)
    predicted = np.where(rng.random(900) < 0.8, target, rng.integers(0, 3, 900))
    result = evaluate(
        pd.DataFrame({"y": target, "p": predicted}),
        "categorical",
        {"prediction": "p", "target": "y"},
    )
    assert 0.8 < result.summary_df["class_accuracy"].iloc[0] < 0.92
    assert [c.title for c in result.extra_charts] == ["Observed and predicted classes"]


def test_name_report_sets_identity_and_labels(scored):
    report = name_report(
        evaluate(scored, "binary", COLUMNS).report("t"),
        project="credit-cards",
        model="Default XGB v2",
        model_type="binary",
    )
    assert report.metadata.namespace == "credit-cards"
    assert report.metadata.name.startswith("default-xgb-v2-")
    assert report.metadata.labels[MODEL_LABEL] == "default-xgb-v2"
    assert report.metadata.labels[MODEL_TYPE_LABEL] == "binary"


def test_report_with_a_map_stays_small_enough_to_store(scored):
    big = pd.concat([scored] * 4, ignore_index=True)
    report = evaluate(big, "binary", {**COLUMNS, **GEO}).report("t")
    points = next(c for c in report.spec.charts if c.chart_type == ChartType.CHART_TYPE_POINT_CHART)
    assert sum(len(s.points) for s in points.point_chart.point_sets) == 3000
    assert report.ByteSize() < 1_000_000


def test_cli_dry_run_reports_and_gates(scored, tmp_path, capsys):
    path = tmp_path / "scores.csv"
    scored.to_csv(path, index=False)
    base = [
        str(path),
        "--project",
        "p",
        "--model",
        "m",
        "--model-type",
        "binary",
        "--column",
        "prediction=score",
        "--column",
        "target=defaulted",
        "--dry-run",
    ]

    assert main([*base, "--require", "ks>=0.3"]) == 0
    assert "gini" in capsys.readouterr().out
    assert main([*base, "--require", "ks>=0.99"]) == 1
