import numpy as np

from nexus_kpi.charts._proto import bar_chart, line_chart
from nexus_kpi.registry import graphic


def _deciles(df, params):
    bins = int(params.get("bins", 10))
    scores = df[params["prediction_col"]].to_numpy(dtype=float)
    events = df[params["target_col"]].to_numpy(dtype=float)
    groups = np.array_split(events[np.argsort(-scores, kind="stable")], bins)
    return bins, groups, events


@graphic("lift_by_decile", model_types=("binary",), roles=("prediction", "target"))
def lift_by_decile(df, params):
    """Event rate of each score decile relative to the overall event rate."""
    bins, groups, events = _deciles(df, params)
    overall = events.mean()
    lift = [float(g.mean() / overall) if len(g) else 0.0 for g in groups]
    deciles = list(range(1, bins + 1))
    return [
        bar_chart(
            "Lift by decile",
            "Decile (1 = highest scores)",
            "Lift",
            [("Lift", deciles, lift)],
            description="A lift of 1 means the decile has the average event rate.",
        )
    ]


@graphic("cumulative_gain", model_types=("binary",), roles=("prediction", "target"))
def cumulative_gain(df, params):
    """Share of all events captured as more of the population is taken, best scores first."""
    _, groups, events = _deciles(df, params)
    population = np.r_[0, np.cumsum([len(g) for g in groups]) / len(events)]
    gain = np.r_[0, np.cumsum([g.sum() for g in groups]) / events.sum()]
    return [
        line_chart(
            "Cumulative gain",
            "Share of population",
            "Share of events captured",
            [("Model", population, gain), ("Random", [0, 1], [0, 1])],
        )
    ]
