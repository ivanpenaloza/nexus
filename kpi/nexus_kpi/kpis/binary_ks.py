import numpy as np

from nexus_kpi.kpis import kpi
from nexus_kpi.kpis._util import thin
from nexus_kpi.types import KpiResult


@kpi("binary.ks", label="Kolmogorov-Smirnov", model_types=("binary",))
def compute(dataset, options):
    order = np.argsort(dataset.y_score, kind="stable")
    scores = dataset.y_score[order]
    events = dataset.y_true[order]
    cum_events = np.cumsum(events) / events.sum()
    cum_non_events = np.cumsum(1 - events) / (1 - events).sum()
    # Tied scores cannot be separated by a threshold: compare only at the last row of each tie.
    last_of_tie = np.r_[scores[1:] != scores[:-1], True]
    gap = np.abs(cum_events - cum_non_events) * last_of_tie
    at = int(np.argmax(gap))
    score, events_curve, non_events_curve = thin(
        scores[last_of_tie], cum_events[last_of_tie], cum_non_events[last_of_tie]
    )
    return KpiResult(
        summary={"ks": float(gap[at]), "score_at_ks": float(scores[at])},
        data={"score": score, "cum_events": events_curve, "cum_non_events": non_events_curve},
    )
