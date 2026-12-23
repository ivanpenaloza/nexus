from sklearn.metrics import accuracy_score, f1_score

from nexus_kpi.kpis import kpi
from nexus_kpi.types import KpiResult


@kpi("categorical.overall", label="Accuracy and F1", model_types=("categorical",))
def compute(dataset, options):
    labels = list(dataset.classes)
    return KpiResult(
        summary={
            "accuracy": float(accuracy_score(dataset.y_true, dataset.y_pred)),
            "macro_f1": float(
                f1_score(dataset.y_true, dataset.y_pred, labels=labels, average="macro",
                         zero_division=0)
            ),
            "weighted_f1": float(
                f1_score(dataset.y_true, dataset.y_pred, labels=labels, average="weighted",
                         zero_division=0)
            ),
        }
    )
