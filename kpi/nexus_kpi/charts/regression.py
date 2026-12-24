import numpy as np

from nexus_kpi.charts._spec import bar_chart, scatter_chart
from nexus_kpi.registry import Scored, graphic

REGRESSION = ("regression",)
MAX_SCATTER = 2000


@graphic("predicted_vs_observed", model_types=REGRESSION)
def predicted_vs_observed(data: Scored):
    """Each record's prediction against what was observed."""
    observed, predicted = data.numbers("target"), data.numbers("prediction")
    if len(observed) > MAX_SCATTER:
        keep = np.random.default_rng(0).choice(len(observed), MAX_SCATTER, replace=False)
        observed, predicted = observed[keep], predicted[keep]
    low, high = (
        float(min(observed.min(), predicted.min())),
        float(max(observed.max(), predicted.max())),
    )
    return [
        scatter_chart(
            "Predicted against observed",
            "Observed",
            "Predicted",
            [("Records", observed, predicted), ("Perfect prediction", [low, high], [low, high])],
            description="Points on the line are predicted exactly.",
        )
    ]


@graphic("residuals", model_types=REGRESSION)
def residuals(data: Scored):
    """How the errors (prediction minus observed) are spread."""
    errors = data.numbers("prediction") - data.numbers("target")
    counts, edges = np.histogram(errors, bins=30)
    return [
        bar_chart(
            "Errors",
            "Prediction minus observed",
            "Records",
            [("Records", (edges[:-1] + edges[1:]) / 2, counts)],
            description="A good model has errors centred on zero.",
        )
    ]
