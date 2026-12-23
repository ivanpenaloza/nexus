from sklearn.metrics import roc_auc_score, roc_curve

from nexus_kpi.kpis import kpi
from nexus_kpi.kpis._util import thin
from nexus_kpi.types import KpiResult


@kpi("binary.roc", label="ROC, AUC and Gini", model_types=("binary",))
def compute(dataset, options):
    fpr, tpr, _ = roc_curve(dataset.y_true, dataset.y_score)
    auc = float(roc_auc_score(dataset.y_true, dataset.y_score))
    fpr, tpr = thin(fpr, tpr)
    return KpiResult(summary={"auc": auc, "gini": 2 * auc - 1}, data={"fpr": fpr, "tpr": tpr})
