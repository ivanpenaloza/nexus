import numpy as np

from nexus_kpi.charts._spec import heatmap, line_chart, thin
from nexus_kpi.kpis._binary import (
    confusion,
    precision_recall_points,
    roc_points,
    scores_and_events,
)
from nexus_kpi.registry import Scored, graphic

BINARY = ("binary",)


@graphic("roc", model_types=BINARY)
def roc(data: Scored):
    """True positive rate against false positive rate at every threshold."""
    fpr, tpr, _ = roc_points(*scores_and_events(data))
    x, y = thin(fpr, tpr)
    return [
        line_chart(
            "ROC curve",
            "False positive rate",
            "True positive rate",
            [("Model", x, y), ("Random", [0, 1], [0, 1])],
            description="The further the curve bows towards the top left, the better.",
        )
    ]


@graphic("precision_recall", model_types=BINARY)
def precision_recall(data: Scored):
    """Precision against recall at every threshold."""
    scores, events = scores_and_events(data)
    recall, precision = thin(*precision_recall_points(scores, events))
    rate = float(events.mean())
    return [
        line_chart(
            "Precision and recall",
            "Recall",
            "Precision",
            [("Model", recall, precision), ("Random", [0, 1], [rate, rate])],
        )
    ]


@graphic("ks_curve", model_types=BINARY)
def ks_curve(data: Scored):
    """Cumulative score distributions of events and non-events; KS is their widest gap."""
    scores, events = scores_and_events(data)
    if events.min() == events.max():
        raise ValueError("both outcomes are needed")
    order = np.argsort(scores, kind="stable")
    scores, events = scores[order], events[order]
    cum_events = np.cumsum(events) / events.sum()
    cum_non_events = np.cumsum(1 - events) / (1 - events).sum()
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


@graphic("binary_confusion", model_types=BINARY)
def binary_confusion(data: Scored):
    """Records by observed and predicted outcome at the threshold."""
    tp, fp, fn, tn = confusion(data)
    threshold = float(data.options.get("threshold", 0.5))
    return [
        heatmap(
            "Confusion matrix",
            "Predicted",
            "Observed",
            ["0", "1"],
            ["0", "1"],
            [[tn, fp], [fn, tp]],
            description=f"Observed against predicted outcome, at a threshold of {threshold:g}.",
        )
    ]
