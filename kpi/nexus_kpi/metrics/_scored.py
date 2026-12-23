import torch
from torchmetrics import Metric
from torchmetrics.utilities import dim_zero_cat


class ScoredBinaryMetric(Metric):
    """Base for KPIs that need every score and label at once (ranking-based KPIs)."""

    is_differentiable = False
    full_state_update = False
    # Tells Michelangelo's evaluator to pass float scores and integer labels.
    _metric_type = "classification"

    def __init__(self, **kwargs) -> None:
        super().__init__(**kwargs)
        self.add_state("scores", default=[], dist_reduce_fx="cat")
        self.add_state("labels", default=[], dist_reduce_fx="cat")

    def update(self, preds: torch.Tensor, target: torch.Tensor) -> None:
        self.scores.append(preds.detach().flatten().float())
        self.labels.append(target.detach().flatten().long())

    def collected(self) -> tuple[torch.Tensor, torch.Tensor]:
        return dim_zero_cat(self.scores), dim_zero_cat(self.labels)
