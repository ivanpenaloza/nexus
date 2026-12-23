import numpy as np

from nexus_kpi.charts._proto import line_chart
from nexus_kpi.registry import graphic


@graphic("calibration", model_types=("binary",), roles=("prediction", "target"))
def build(df, params):
    """Observed event rate against mean predicted probability, in equal-sized score bins."""
    bins = int(params.get("bins", 10))
    scores = df[params["prediction_col"]].to_numpy(dtype=float)
    events = df[params["target_col"]].to_numpy(dtype=float)
    edges = np.quantile(scores, np.linspace(0, 1, bins + 1))
    index = np.clip(np.searchsorted(edges, scores, side="right") - 1, 0, bins - 1)
    predicted, observed = [], []
    for b in range(bins):
        mask = index == b
        if mask.any():
            predicted.append(float(scores[mask].mean()))
            observed.append(float(events[mask].mean()))
    return [
        line_chart(
            "Calibration",
            "Mean predicted probability",
            "Observed event rate",
            [("Model", predicted, observed), ("Perfect calibration", [0, 1], [0, 1])],
        )
    ]
