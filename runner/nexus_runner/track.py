"""What the code of a person gets as ``track``: it draws the curve in Nexus."""

from __future__ import annotations

import copy
import math
import sys
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.metrics import log_loss, roc_auc_score

PATIENCE = 20  # epochs without improvement


@dataclass
class Data:
    """The records to learn from. ``outcome`` is the column with what happened."""

    train: pd.DataFrame
    validation: pd.DataFrame


def measures(outcome: pd.Series, scores: Any) -> dict[str, float]:
    return {
        "auc": float(roc_auc_score(outcome, scores)),
        "logloss": float(log_loss(outcome, scores, labels=[0, 1])),
    }


class Network:
    """The steps that prepare the records and a network of PyTorch, as one model.

    The network gives one number for each record, before the sigmoid (a logit).
    """

    def __init__(self, steps: tuple[Any, ...], network: Any) -> None:
        self.steps, self.network = steps, network

    def predict_proba(self, records: pd.DataFrame) -> np.ndarray:
        """No and yes for each record, as the models of scikit-learn."""
        import torch

        for step in self.steps:
            records = step.transform(records)
        was_learning = self.network.training
        self.network.eval()
        try:
            with torch.no_grad():
                made = self.network(torch.as_tensor(np.asarray(records), dtype=torch.float32))
        finally:
            self.network.train(was_learning)
        yes = torch.sigmoid(made.double()).numpy()
        if yes.size != len(yes):
            raise ValueError("the network must give one number for each record.")
        yes = yes.reshape(-1)
        return np.column_stack([1 - yes, yes])


def _whole(steps: tuple[Any, ...]) -> Any:
    from sklearn.pipeline import make_pipeline

    # Only a person who uses PyTorch waits for it to load, which their own code already did.
    torch = sys.modules.get("torch")
    if torch is not None and isinstance(steps[-1], torch.nn.Module):
        return Network(steps[:-1], steps[-1])
    return make_pipeline(*steps)


class Track(xgb.callback.TrainingCallback):
    """For trees it is a callback of XGBoost. For a network it is called after each epoch, with
    the steps that prepare the records and the network; it says when to stop."""

    def __init__(self, data: Data, say: Callable[..., None]) -> None:
        super().__init__()
        self.data, self.say = data, say
        self.best: Any = None
        self.best_step: int | None = None
        self._least = math.inf

    def _point(self, step: int, train: dict[str, float], validation: dict[str, float]) -> None:
        self.say(
            point={
                "step": step,
                **{f"train_{name}": value for name, value in train.items()},
                **{f"val_{name}": value for name, value in validation.items()},
            }
        )
        if validation["logloss"] < self._least:
            self._least, self.best_step = validation["logloss"], step

    # Trees ---------------------------------------------------------------

    def after_iteration(self, model: Any, epoch: int, evals_log: dict[str, Any]) -> bool:
        found = {
            part: {name: values[-1] for name, values in evals_log.get(part, {}).items()}
            for part in ("train", "validation")
        }
        if all({"auc", "logloss"} <= set(values) for values in found.values()):
            self._point(epoch, found["train"], found["validation"])
        return False

    # Networks ---------------------------------------------------------------

    def __call__(self, epoch: int, *steps: Any) -> bool:
        whole = _whole(steps)
        columns = list(getattr(steps[0], "feature_names_in_", []))
        if not columns:
            raise ValueError("track needs a first step that learned from the table with its names.")

        def of(records: pd.DataFrame) -> dict[str, float]:
            return measures(records["outcome"], whole.predict_proba(records[columns])[:, 1])

        self._point(epoch, of(self.data.train), of(self.data.validation))
        if self.best_step == epoch:
            self.best = copy.deepcopy(whole)
        return epoch - (self.best_step or 0) >= PATIENCE
