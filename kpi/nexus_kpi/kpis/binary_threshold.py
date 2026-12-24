"""KPIs of a binary model's decisions at one threshold (option ``threshold``, default 0.5)."""

import numpy as np

from nexus_kpi.kpis._binary import confusion, scores_and_events
from nexus_kpi.registry import Scored, kpi

BINARY = ("binary",)


@kpi("accuracy", label="Accuracy", model_types=BINARY)
def accuracy(data: Scored) -> float:
    """Share of records classified correctly at the threshold."""
    tp, fp, fn, tn = confusion(data)
    return (tp + tn) / (tp + fp + fn + tn)


@kpi("precision", label="Precision", model_types=BINARY)
def precision(data: Scored) -> float:
    """Share of predicted events that are events."""
    tp, fp, _, _ = confusion(data)
    return tp / (tp + fp)


@kpi("recall", label="Recall", model_types=BINARY)
def recall(data: Scored) -> float:
    """Share of events that are predicted as events."""
    tp, _, fn, _ = confusion(data)
    return tp / (tp + fn)


@kpi("f1", label="F1", model_types=BINARY)
def f1(data: Scored) -> float:
    """Harmonic mean of precision and recall."""
    tp, fp, fn, _ = confusion(data)
    return 2 * tp / (2 * tp + fp + fn)


@kpi("calibration_error", label="Calibration error", model_types=BINARY, higher_is_better=False)
def calibration_error(data: Scored) -> float:
    """Average gap between predicted probability and observed event rate, over ten score bins."""
    scores, events = scores_and_events(data)
    index = np.clip((scores * 10).astype(int), 0, 9)
    gap = 0.0
    for b in range(10):
        mask = index == b
        if mask.any():
            gap += mask.mean() * abs(scores[mask].mean() - events[mask].mean())
    return float(gap)


@kpi("event_rate", label="Event rate", model_types=BINARY)
def event_rate(data: Scored) -> float:
    """Share of records whose observed outcome is 1."""
    _, events = scores_and_events(data)
    return float(events.mean())
