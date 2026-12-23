from sklearn.metrics import confusion_matrix

from nexus_kpi.kpis import kpi
from nexus_kpi.types import KpiResult


@kpi("categorical.confusion", label="Confusion matrix", model_types=("categorical",))
def compute(dataset, options):
    labels = list(dataset.classes)
    matrix = confusion_matrix(dataset.y_true, dataset.y_pred, labels=labels)
    return KpiResult(data={"matrix": matrix.tolist(), "labels": [str(c) for c in labels]})
