import pytest

from nexus_kpi import evaluate
from tests.conftest import BINARY, GEO


def test_segments_split_every_kpi(scored):
    report = evaluate(scored, "binary", BINARY, segments=["region"])
    assert {(s["column"], s["value"]) for s in report["segments"]} == {
        ("region", "north"),
        ("region", "south"),
    }
    north = next(s for s in report["segments"] if s["value"] == "north")
    alone = evaluate(scored[scored["region"] == "north"], "binary", BINARY)
    assert north["rows"] == alone["rows"]
    assert north["kpis"]["ks"] == pytest.approx(
        next(k["value"] for k in alone["kpis"] if k["name"] == "ks")
    )


def test_small_segments_are_left_out(scored):
    scored.loc[:4, "region"] = "tiny"
    report = evaluate(scored, "binary", BINARY, segments=["region"])
    assert "tiny" not in {s["value"] for s in report["segments"]}


def test_checks_pass_and_fail(scored):
    report = evaluate(
        scored,
        "binary",
        BINARY,
        checks=[
            {"kpi": "ks", "operator": ">=", "threshold": 0.3},
            {"kpi": "calibration_error", "operator": "<=", "threshold": 0.0001},
        ],
    )
    assert [c["passed"] for c in report["checks"]] == [True, False]


def test_rows_without_prediction_or_target_are_dropped_and_counted(scored):
    scored.loc[:9, "score"] = None
    report = evaluate(scored, "binary", BINARY)
    assert report["rows"] == 2990
    assert report["rows_dropped"] == 10


@pytest.mark.parametrize(
    ("columns", "message"),
    [
        ({"prediction": "score"}, "needs a column for: target"),
        ({**BINARY, "weight": "credit_limit"}, "no role named: weight"),
        ({"prediction": "score", "target": "missing"}, "no column named: missing"),
    ],
)
def test_wrong_column_mappings_are_explained(scored, columns, message):
    with pytest.raises(ValueError, match=message):
        evaluate(scored, "binary", columns)


def test_unknown_model_type_is_explained(scored):
    with pytest.raises(ValueError, match="unknown model type 'ranking'"):
        evaluate(scored, "ranking", BINARY)


def test_map_counts_the_records_and_samples_points(scored):
    report = evaluate(scored, "binary", {**BINARY, **GEO})
    chart = next(c for c in report["charts"] if c["type"] == "map")

    assert chart["records"] == 3000
    shown = sum(cell["count"] for cell in chart["cells"])
    assert 2700 <= shown < 3000
    assert f"{3000 - shown:,} are in areas too small to show." in chart["description"]
    assert min(cell["count"] for cell in chart["cells"]) >= 5
    assert sum(len(g["points"]) for g in chart["groups"]) == 2000
    point = chart["groups"][0]["points"][0]
    assert point["id"].startswith("C")
    assert set(point["details"]) == {"defaulted", "score", "region"}
    assert all(0 <= cell["value"] <= 1 for cell in chart["cells"])


def test_a_customer_living_alone_is_not_on_the_map(scored):
    scored.loc[0, ["lat", "lng"]] = [25.7, -100.3]  # far from everyone else
    chart = next(
        c for c in evaluate(scored, "binary", {**BINARY, **GEO})["charts"] if c["type"] == "map"
    )
    assert all(cell["lat"] < 25 for cell in chart["cells"])


def test_every_state_of_mexico_gets_its_own_segment(scored):
    scored["state"] = [f"{i % 32 + 1:02d}" for i in range(len(scored))]
    report = evaluate(scored, "binary", BINARY, segments=["state"])
    assert len(report["segments"]) == 32


def test_map_ignores_impossible_coordinates(scored):
    scored.loc[0, "lat"] = 123.0
    scored.loc[1, "lng"] = None
    chart = next(
        c for c in evaluate(scored, "binary", {**BINARY, **GEO})["charts"] if c["type"] == "map"
    )
    assert chart["records"] == 2998


def test_no_map_without_coordinates(scored):
    report = evaluate(scored, "binary", BINARY)
    assert all(c["type"] != "map" for c in report["charts"])


@pytest.mark.parametrize(
    ("columns", "message"),
    [
        (
            {"prediction": "score", "target": "credit_limit"},
            "target column 'credit_limit' must contain only 0 and 1",
        ),
        (
            {"prediction": "region", "target": "defaulted"},
            "prediction column 'region' must contain numbers",
        ),
    ],
)
def test_data_that_cannot_belong_to_the_model_type_is_refused(scored, columns, message):
    with pytest.raises(ValueError, match=message):
        evaluate(scored, "binary", columns)


def test_every_state_gets_its_kpis_unless_it_has_too_few_events(scored):
    scored["state_code"] = [i % 3 + 8 for i in range(len(scored))]  # 08, 09 and 10 read as numbers
    scored.loc[:39, "state_code"] = 27
    scored.loc[40:42, "state_code"] = 6
    scored.loc[43:49, "state_code"] = 99
    report = evaluate(scored, "binary", {**BINARY, "region": "state_code"})

    states = {r["code"]: r for r in report["regions"]}
    assert set(states) == {"08", "09", "10", "27"}  # 06 is too small to show, 99 is no state
    assert states["27"]["rows"] == 40 and states["27"]["few"]
    assert set(states["27"]["kpis"].values()) == {None}
    assert states["09"]["kpis"]["ks"] > 0.3
    assert 0 < states["09"]["events"] <= states["09"]["rows"] / 2


def test_no_states_without_a_region_column(scored):
    assert evaluate(scored, "binary", BINARY)["regions"] == []
