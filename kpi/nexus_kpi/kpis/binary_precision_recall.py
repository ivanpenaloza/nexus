from sklearn.metrics import average_precision_score, precision_recall_curve

from nexus_kpi.kpis import kpi
from nexus_kpi.kpis._util import thin
from nexus_kpi.types import KpiResult


@kpi("binary.precision_recall", label="Precision-recall", model_types=("binary",))
def compute(dataset, options):
    precision, recall, _ = precision_recall_curve(dataset.y_true, dataset.y_score)
    average_precision = float(average_precision_score(dataset.y_true, dataset.y_score))
    recall, precision = thin(recall, precision)
    return KpiResult(
        summary={
            "average_precision": average_precision,
            "event_rate": float(dataset.y_true.mean()),
        },
        data={"recall": recall, "precision": precision},
    )
