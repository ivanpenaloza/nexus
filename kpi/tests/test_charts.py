import numpy as np
import pandas as pd
from michelangelo.gen.api.v2.chart_pb2 import ChartType

from nexus_kpi.charts import calibration, geo_map, ks_curve, lift_gain

PARAMS = {"prediction_col": "score", "target_col": "defaulted"}
GEO_PARAMS = {**PARAMS, "latitude_col": "lat", "longitude_col": "lng"}


def test_ks_curve_gap_matches_perfect_separation():
    df = pd.DataFrame({"score": [0.1, 0.2, 0.8, 0.9], "defaulted": [0, 0, 1, 1]})
    (chart,) = ks_curve.build(df, PARAMS)
    events, non_events = chart.line_chart.lines
    gaps = [abs(a.y - b.y) for a, b in zip(events.points, non_events.points, strict=True)]
    assert chart.chart_type == ChartType.CHART_TYPE_LINE_CHART
    assert max(gaps) == 1.0


def test_lift_and_gain(scored):
    (lift,) = lift_gain.lift_by_decile(scored, PARAMS)
    (gain,) = lift_gain.cumulative_gain(scored, PARAMS)
    bars = [point.y for point in lift.bar_chart.bars[0].points]
    model = gain.line_chart.lines[0].points
    assert len(bars) == 10 and bars[0] > 1 > bars[-1]
    assert (model[0].x, model[0].y) == (0, 0)
    assert (model[-1].x, model[-1].y) == (1, 1)


def test_calibration_of_a_calibrated_model_follows_the_diagonal():
    rng = np.random.default_rng(3)
    score = rng.random(50000)
    df = pd.DataFrame({"score": score, "defaulted": (rng.random(50000) < score).astype(int)})
    (chart,) = calibration.build(df, PARAMS)
    assert all(abs(point.x - point.y) < 0.03 for point in chart.line_chart.lines[0].points)


def test_map_is_a_point_chart_on_longitude_and_latitude(scored):
    params = {**GEO_PARAMS, "id_col": "customer_id", "hover_col": ["region", "credit_limit"]}
    (chart,) = geo_map.build(scored.head(200), params)
    sets = {s.line_name: s.points for s in chart.point_chart.point_sets}
    first = scored.iloc[0]
    point = next(p for p in sets[str(first.defaulted)] if p.point_label == first.customer_id)

    assert chart.chart_type == ChartType.CHART_TYPE_POINT_CHART
    assert (chart.point_chart.x_axis, chart.point_chart.y_axis) == ("longitude", "latitude")
    assert set(sets) == {"0", "1"} and sum(map(len, sets.values())) == 200
    assert (point.x, point.y) == (first.lng, first.lat)
    assert dict(point.point_metadata) == {
        "defaulted": str(first.defaulted),
        "score": f"{first.score:.4g}",
        "region": first.region,
        "credit_limit": str(first.credit_limit),
    }


def test_map_drops_records_without_a_valid_position(scored):
    df = scored.head(10).copy()
    df.loc[df.index[0], "lat"] = np.nan
    df.loc[df.index[1], "lat"] = 123.0
    df.loc[df.index[2], "lng"] = -200.0
    (chart,) = geo_map.build(df, GEO_PARAMS)
    assert sum(len(s.points) for s in chart.point_chart.point_sets) == 7
    assert geo_map.build(df.assign(lat=np.nan), GEO_PARAMS) == []


def test_map_bands_a_continuous_colour_and_caps_categories(scored):
    (by_score,) = geo_map.build(scored, {**GEO_PARAMS, "color_col": "score"})
    names = [s.line_name for s in by_score.point_chart.point_sets]
    assert len(names) == 5 and all(" to " in name for name in names)
    assert names == sorted(names, key=lambda name: float(name.split(" ")[0]))

    many = scored.assign(branch=[f"b{i % 30}" for i in range(len(scored))])
    (by_branch,) = geo_map.build(many, {**GEO_PARAMS, "color_col": "branch"})
    assert len(by_branch.point_chart.point_sets) == 8
    assert "Other" in {s.line_name for s in by_branch.point_chart.point_sets}
