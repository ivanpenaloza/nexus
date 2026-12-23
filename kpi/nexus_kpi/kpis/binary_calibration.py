import numpy as np

from nexus_kpi.kpis import kpi
from nexus_kpi.types import KpiResult


@kpi("binary.calibration", label="Calibration", model_types=("binary",))
def compute(dataset, options):
    bins = int(options.get("bins", 10))
    edges = np.quantile(dataset.y_score, np.linspace(0, 1, bins + 1))
    index = np.clip(np.searchsorted(edges, dataset.y_score, side="right") - 1, 0, bins - 1)
    predicted, observed, count = [], [], []
    for b in range(bins):
        mask = index == b
        if mask.any():
            predicted.append(float(dataset.y_score[mask].mean()))
            observed.append(float(dataset.y_true[mask].mean()))
            count.append(int(mask.sum()))
    weights = np.array(count) / sum(count)
    error = float(np.sum(weights * np.abs(np.array(predicted) - np.array(observed))))
    brier = float(np.mean((dataset.y_score - dataset.y_true) ** 2))
    return KpiResult(
        summary={"expected_calibration_error": error, "brier_score": brier},
        data={"predicted": predicted, "observed": observed, "count": count},
    )
