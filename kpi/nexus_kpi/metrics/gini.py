import torch
from torchmetrics.functional.classification import binary_auroc

from nexus_kpi.metrics._scored import ScoredBinaryMetric
from nexus_kpi.registry import kpi


@kpi("gini", model_types=("binary",))
class BinaryGini(ScoredBinaryMetric):
    """Gini coefficient of the score ranking: 2 x AUC - 1."""

    higher_is_better = True

    def compute(self) -> torch.Tensor:
        scores, labels = self.collected()
        return 2 * binary_auroc(scores, labels) - 1
