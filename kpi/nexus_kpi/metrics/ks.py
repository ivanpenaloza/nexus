import torch
from torchmetrics.functional.classification import binary_roc

from nexus_kpi.metrics._scored import ScoredBinaryMetric
from nexus_kpi.registry import kpi


@kpi("ks", model_types=("binary",))
class BinaryKS(ScoredBinaryMetric):
    """Kolmogorov-Smirnov statistic: the largest gap between the cumulative score
    distributions of events and non-events. 0 is no separation, 1 is perfect."""

    higher_is_better = True

    def compute(self) -> torch.Tensor:
        scores, labels = self.collected()
        fpr, tpr, _ = binary_roc(scores, labels)
        return (tpr - fpr).abs().max()
