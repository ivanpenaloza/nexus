import numpy as np

from nexus_kpi.charts._proto import line_chart
from nexus_kpi.charts._sampling import thin
from nexus_kpi.registry import graphic


@graphic("ks_curve", model_types=("binary",), roles=("prediction", "target"))
def build(df, params):
    """Cumulative score distributions of events and non-events; KS is their widest gap."""
    scores = df[params["prediction_col"]].to_numpy(dtype=float)
    events = df[params["target_col"]].to_numpy(dtype=float)
    order = np.argsort(scores, kind="stable")
    scores, events = scores[order], events[order]
    cum_events = np.cumsum(events) / events.sum()
    cum_non_events = np.cumsum(1 - events) / (1 - events).sum()
    # Tied scores cannot be separated by a threshold: keep the last row of each tie.
    last_of_tie = np.r_[scores[1:] != scores[:-1], True]
    x, y_events, y_non_events = thin(
        scores[last_of_tie], cum_events[last_of_tie], cum_non_events[last_of_tie]
    )
    return [
        line_chart(
            "Kolmogorov-Smirnov",
            "Score",
            "Cumulative share",
            [("Events (1)", x, y_events), ("Non-events (0)", x, y_non_events)],
            description="KS is the widest vertical gap between the two curves.",
        )
    ]
