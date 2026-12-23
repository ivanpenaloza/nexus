from sklearn.metrics import confusion_matrix

from nexus_kpi.kpis import kpi
from nexus_kpi.model_types.binary import labels_at
from nexus_kpi.types import KpiResult


def _ratio(numerator: int, denominator: int) -> float:
    return float(numerator / denominator) if denominator else 0.0


@kpi("binary.confusion", label="Confusion matrix at threshold", model_types=("binary",))
def compute(dataset, options):
    threshold = float(options.get("threshold", 0.5))
    matrix = confusion_matrix(dataset.y_true, labels_at(dataset, threshold), labels=[0, 1])
    tn, fp, fn, tp = (int(v) for v in matrix.ravel())
    precision, recall = _ratio(tp, tp + fp), _ratio(tp, tp + fn)
    return KpiResult(
        summary={
            "threshold": threshold,
            "accuracy": _ratio(tp + tn, tp + tn + fp + fn),
            "precision": precision,
            "recall": recall,
            "specificity": _ratio(tn, tn + fp),
            "f1": _ratio(2 * precision * recall, precision + recall) if precision + recall else 0.0,
        },
        data={"matrix": matrix.tolist(), "labels": ["0", "1"]},
    )
