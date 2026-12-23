import numpy as np

from nexus_kpi.kpis import kpi
from nexus_kpi.types import KpiResult


@kpi("binary.lift_gain", label="Lift and gain by decile", model_types=("binary",))
def compute(dataset, options):
    bins = int(options.get("bins", 10))
    order = np.argsort(-dataset.y_score, kind="stable")
    groups = np.array_split(dataset.y_true[order], bins)
    overall_rate = float(dataset.y_true.mean())
    total_events = int(dataset.y_true.sum())

    rate = [float(g.mean()) if len(g) else 0.0 for g in groups]
    lift = [r / overall_rate for r in rate]
    gain = (np.cumsum([g.sum() for g in groups]) / total_events).tolist()
    population = (np.cumsum([len(g) for g in groups]) / len(dataset.y_true)).tolist()
    return KpiResult(
        summary={"top_decile_lift": lift[0], "top_decile_capture": float(gain[0])},
        data={
            "bin": list(range(1, bins + 1)),
            "event_rate": rate,
            "lift": lift,
            "cumulative_gain": gain,
            "cumulative_population": population,
        },
    )
