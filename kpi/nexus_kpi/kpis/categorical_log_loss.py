from sklearn.metrics import log_loss

from nexus_kpi.kpis import kpi
from nexus_kpi.types import KpiResult, Skip


@kpi("categorical.log_loss", label="Log loss", model_types=("categorical",))
def compute(dataset, options):
    if dataset.y_score is None:
        raise Skip("needs one proba_<class> column per class")
    loss = log_loss(dataset.y_true, dataset.y_score, labels=list(dataset.classes))
    return KpiResult(summary={"log_loss": float(loss)})
