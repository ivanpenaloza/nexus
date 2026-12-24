"""Shared maths for KPIs and charts of binary models."""

import numpy as np

from nexus_kpi.registry import Scored


def scores_and_events(data: Scored) -> tuple[np.ndarray, np.ndarray]:
    return data.numbers("prediction"), data.numbers("target")


def roc_points(scores: np.ndarray, events: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """False positive rate, true positive rate and threshold, one point per distinct score."""
    positives, negatives = events.sum(), (1 - events).sum()
    if positives == 0 or negatives == 0:
        raise ValueError("both outcomes are needed")
    order = np.argsort(-scores, kind="stable")
    scores, events = scores[order], events[order]
    # Tied scores cannot be separated by a threshold: keep the last row of each tie.
    last_of_tie = np.r_[scores[1:] != scores[:-1], True]
    tpr = np.cumsum(events)[last_of_tie] / positives
    fpr = np.cumsum(1 - events)[last_of_tie] / negatives
    return np.r_[0.0, fpr], np.r_[0.0, tpr], np.r_[np.inf, scores[last_of_tie]]


def precision_recall_points(scores: np.ndarray, events: np.ndarray):
    positives = events.sum()
    if positives == 0:
        raise ValueError("at least one event is needed")
    order = np.argsort(-scores, kind="stable")
    scores, events = scores[order], events[order]
    last_of_tie = np.r_[scores[1:] != scores[:-1], True]
    hits = np.cumsum(events)[last_of_tie]
    taken = (np.arange(len(events)) + 1)[last_of_tie]
    return hits / positives, hits / taken  # recall, precision


def area(x: np.ndarray, y: np.ndarray) -> float:
    return float(np.sum(np.diff(x) * (y[1:] + y[:-1]) / 2))


def confusion(data: Scored) -> tuple[int, int, int, int]:
    """True positives, false positives, false negatives, true negatives at the threshold."""
    scores, events = scores_and_events(data)
    predicted = scores >= float(data.options.get("threshold", 0.5))
    actual = events == 1
    return (
        int((predicted & actual).sum()),
        int((predicted & ~actual).sum()),
        int((~predicted & actual).sum()),
        int((~predicted & ~actual).sum()),
    )


def top_fraction(data: Scored) -> tuple[np.ndarray, np.ndarray]:
    """Outcomes of the highest-scored fraction (default: the top tenth), and all outcomes."""
    scores, events = scores_and_events(data)
    fraction = float(data.options.get("top_fraction", 0.1))
    size = max(1, int(round(fraction * len(events))))
    return events[np.argsort(-scores, kind="stable")[:size]], events
