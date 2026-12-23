from sklearn.metrics import precision_recall_fscore_support

from nexus_kpi.kpis import kpi
from nexus_kpi.types import KpiResult


@kpi("categorical.per_class", label="Precision and recall by class", model_types=("categorical",))
def compute(dataset, options):
    labels = list(dataset.classes)
    precision, recall, f1, support = precision_recall_fscore_support(
        dataset.y_true, dataset.y_pred, labels=labels, average=None, zero_division=0
    )
    return KpiResult(
        data={
            "classes": [str(c) for c in labels],
            "precision": precision.tolist(),
            "recall": recall.tolist(),
            "f1": f1.tolist(),
            "support": [int(s) for s in support],
        }
    )
