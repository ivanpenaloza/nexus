import torch

from nexus_kpi.metrics._scored import ScoredBinaryMetric
from nexus_kpi.registry import kpi


class _TopFraction(ScoredBinaryMetric):
    higher_is_better = True

    def __init__(self, fraction: float = 0.1, **kwargs) -> None:
        super().__init__(**kwargs)
        if not 0 < fraction <= 1:
            raise ValueError(f"fraction must be in (0, 1]; got {fraction}")
        self.fraction = fraction

    def top_labels(self) -> tuple[torch.Tensor, torch.Tensor]:
        scores, labels = self.collected()
        size = max(1, int(round(self.fraction * labels.numel())))
        order = torch.argsort(scores, descending=True, stable=True)
        return labels[order[:size]].float(), labels.float()


@kpi("top_decile_lift", model_types=("binary",))
class TopFractionLift(_TopFraction):
    """Event rate among the highest-scored fraction, divided by the overall event rate."""

    def compute(self) -> torch.Tensor:
        top, everyone = self.top_labels()
        return top.mean() / everyone.mean()


@kpi("top_decile_capture", model_types=("binary",))
class TopFractionCapture(_TopFraction):
    """Share of all events found among the highest-scored fraction."""

    def compute(self) -> torch.Tensor:
        top, everyone = self.top_labels()
        return top.sum() / everyone.sum()
