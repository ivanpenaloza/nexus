import numpy as np

from nexus_kpi.charts._spec import bar_chart, line_chart
from nexus_kpi.kpis._binary import scores_and_events
from nexus_kpi.registry import Scored, graphic

BINARY = ("binary",)
BINS = 10


def _deciles(data: Scored):
    scores, events = scores_and_events(data)
    return np.array_split(events[np.argsort(-scores, kind="stable")], BINS), events


@graphic("lift_by_decile", model_types=BINARY)
def lift_by_decile(data: Scored):
    """Event rate of each score decile relative to the overall event rate."""
    groups, events = _deciles(data)
    overall = events.mean()
    lift = [float(g.mean() / overall) if len(g) and overall else 0.0 for g in groups]
    return [
        bar_chart(
            "Lift by decile",
            "Decile (1 = highest scores)",
            "Lift",
            [("Lift", list(range(1, BINS + 1)), lift)],
            description="A lift of 1 means the decile has the average event rate.",
        )
    ]


@graphic("cumulative_gain", model_types=BINARY)
def cumulative_gain(data: Scored):
    """Share of all events captured as more of the population is taken, best scores first."""
    groups, events = _deciles(data)
    population = np.r_[0, np.cumsum([len(g) for g in groups]) / len(events)]
    gain = np.r_[0, np.cumsum([g.sum() for g in groups]) / max(events.sum(), 1)]
    return [
        line_chart(
            "Cumulative gain",
            "Share of population",
            "Share of events captured",
            [("Model", population, gain), ("Random", [0, 1], [0, 1])],
        )
    ]


@graphic("calibration", model_types=BINARY)
def calibration(data: Scored):
    """Observed event rate against mean predicted probability, in equal-sized score bins."""
    scores, events = scores_and_events(data)
    edges = np.quantile(scores, np.linspace(0, 1, BINS + 1))
    index = np.clip(np.searchsorted(edges, scores, side="right") - 1, 0, BINS - 1)
    predicted, observed = [], []
    for b in range(BINS):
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


@graphic("score_distribution", model_types=BINARY)
def score_distribution(data: Scored):
    """How the scores of events and non-events are spread."""
    scores, events = scores_and_events(data)
    edges = np.linspace(0, 1, 21)
    centres = (edges[:-1] + edges[1:]) / 2
    series = []
    for name, mask in (("Non-events (0)", events == 0), ("Events (1)", events == 1)):
        counts, _ = np.histogram(np.clip(scores[mask], 0, 1), bins=edges)
        series.append((name, centres, counts / max(mask.sum(), 1)))
    return [
        bar_chart(
            "Score distribution",
            "Score",
            "Share of the group",
            series,
            description="The less the two groups overlap, the better the model separates them.",
        )
    ]
