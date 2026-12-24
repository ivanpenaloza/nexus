"""KPIs of how well a binary model orders the records, whatever the threshold."""

import numpy as np

from nexus_kpi.kpis._binary import (
    area,
    precision_recall_points,
    roc_points,
    scores_and_events,
    top_fraction,
)
from nexus_kpi.registry import Scored, kpi

BINARY = ("binary",)


@kpi("auc", label="AUC", model_types=BINARY)
def auc(data: Scored) -> float:
    """Probability that a random event is scored above a random non-event."""
    fpr, tpr, _ = roc_points(*scores_and_events(data))
    return area(fpr, tpr)


@kpi("gini", label="Gini", model_types=BINARY)
def gini(data: Scored) -> float:
    """Gini coefficient of the score ranking: 2 x AUC - 1."""
    return 2 * auc(data) - 1


@kpi("ks", label="KS", model_types=BINARY)
def ks(data: Scored) -> float:
    """Largest gap between the cumulative score distributions of events and non-events."""
    fpr, tpr, _ = roc_points(*scores_and_events(data))
    return float(np.abs(tpr - fpr).max())


@kpi("average_precision", label="Average precision", model_types=BINARY)
def average_precision(data: Scored) -> float:
    """Area under the precision-recall curve."""
    recall, precision = precision_recall_points(*scores_and_events(data))
    return float(np.sum(np.diff(np.r_[0.0, recall]) * precision))


@kpi("top_decile_lift", label="Top decile lift", model_types=BINARY, unit="number")
def top_decile_lift(data: Scored) -> float:
    """Event rate among the highest-scored tenth, divided by the overall event rate."""
    top, everyone = top_fraction(data)
    return float(top.mean() / everyone.mean())


@kpi("top_decile_capture", label="Top decile capture", model_types=BINARY)
def top_decile_capture(data: Scored) -> float:
    """Share of all events found among the highest-scored tenth."""
    top, everyone = top_fraction(data)
    return float(top.sum() / everyone.sum())
