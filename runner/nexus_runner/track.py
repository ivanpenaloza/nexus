"""What the code of a person gets as ``track``: it draws the curve in Nexus, and saves the training
in the middle, so that it goes on from there if its machine stops.

    xgb.train(..., callbacks=[track])                       # trees: nothing else is needed
    for epoch in track.epochs(100, network, optimizer):     # networks: what has to be saved

A training that went on gives the same model as one that never stopped.
"""

from __future__ import annotations

import copy
import io
import math
import sys
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.metrics import log_loss, roc_auc_score

from nexus_runner.progress import Progress, give_back, keep, opened, same_luck_as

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

    def __init__(
        self, data: Data, say: Callable[..., None], progress: Progress | None = None
    ) -> None:
        super().__init__()
        self.data, self.say, self.progress = data, say, progress
        self.best: Any = None
        self.best_step: int | None = None
        self._least = math.inf
        # What another machine saved. The parts are the trainings that the code makes one after
        # another: those before the saved one are made again, and it goes on in that one.
        self._saved = progress.read() if progress else None
        self._part = 0
        self._points: list[dict[str, Any]] = self._saved["points"] if self._saved else []
        self._already, self._told = self._saved["told"] if self._saved else 0, 0
        self._rounds: _Rounds | None = None
        # Now, and not when it goes on: the curve is on the screen while the checks are repeated.
        for point in self._points:
            self.say(point=point)

    def _point(self, step: int, train: dict[str, float], validation: dict[str, float]) -> None:
        self._told += 1
        if self._told > self._already:  # it was said before the machine stopped
            point = {
                "step": step,
                **{f"train_{name}": value for name, value in train.items()},
                **{f"val_{name}": value for name, value in validation.items()},
            }
            self._points.append(point)
            self.say(point=point)
        if validation["logloss"] < self._least:
            self._least, self.best_step = validation["logloss"], step

    # Saving ---------------------------------------------------------------

    def _begin_part(self) -> tuple[Any, Any] | None:
        """What was saved of this part, with its luck."""
        self._part += 1
        if self._saved is None or self._saved["part"] != self._part:
            return None
        saved, self._saved = self._saved, None
        try:
            return opened(saved["training"])
        except Exception as wrong:  # noqa: BLE001 - then this part is trained from its beginning
            print(f"What was saved cannot be used, so it begins again: {wrong}", flush=True)
            return None

    def _save(self, step: int, training: Callable[[], Any]) -> None:
        # While a part before the saved one is made again, what was saved is worth more.
        if self.progress and self._saved is None and self.progress.is_time():
            self.progress.write(step, self._part, self._points, training())

    # Trees ---------------------------------------------------------------

    def before_training(self, model: Any) -> Any:
        found = self._begin_part()
        if found is None or not isinstance(model, xgb.Booster):
            return model
        (trees, history), luck = found
        self._rounds = _Rounds(trees, history, luck, model.num_boosted_rounds())
        return trees

    def after_iteration(self, model: Any, epoch: int, evals_log: dict[str, Any]) -> bool:
        found = {
            part: {name: values[-1] for name, values in evals_log.get(part, {}).items()}
            for part in ("train", "validation")
        }
        if all({"auc", "logloss"} <= set(values) for values in found.values()):
            self._point(epoch, found["train"], found["validation"])
        if self._rounds is not None:
            if self._rounds.is_last(epoch):
                self._rounds = None
        elif isinstance(model, xgb.Booster):
            # The whole booster and not only its trees: it knows where its random numbers go on.
            self._save(epoch, lambda: (model, (epoch, evals_log)))
        return False

    # Networks ---------------------------------------------------------------

    def epochs(self, most: int, *parts: Any) -> Iterator[int]:
        """The numbers of the epochs, as ``range(most)``. ``parts`` is all that changes from one to
        the next: the network, and with PyTorch also its optimizer."""
        if not parts:
            raise TypeError("track.epochs needs what it has to save, as the network.")
        for part in parts:
            keep(part)  # now, and not after ten minutes: a mistake is said in the first check
        first = 0
        if found := self._begin_part():
            (epoch, kept, curve), luck = found
            for part, one in zip(parts, kept, strict=True):
                give_back(part, one)
            self.best, self.best_step, self._least, self._told = curve
            same_luck_as(luck)
            _say_that_it_goes_on(epoch)
            first = epoch + 1
        for epoch in range(first, most):
            yield epoch
            self._save(epoch, lambda now=epoch: (now, [keep(one) for one in parts], self._curve()))

    def _curve(self) -> tuple[Any, ...]:
        return self.best, self.best_step, self._least, self._told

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


class _Rounds:
    """The rounds that the saved trees already have.

    ``xgb.train`` always counts from 0, and stopping early depends on every round before. So it
    goes through them again, in an instant: nothing is learned, and the measures are the saved ones.
    """

    def __init__(
        self, trees: xgb.Booster, history: tuple[int, dict[str, Any]], luck: Any, before: int
    ) -> None:
        """``before``: the rounds of the model that the training began with, almost always 0."""
        self.trees, self.luck = trees, luck
        self.last, measured = history
        self.done = 0
        self.screen, sys.stdout = sys.stdout, io.StringIO()  # the log has these lines

        def update(*_: Any, **__: Any) -> None:
            self.done += 1

        def eval_set(evals: Any, iteration: int = 0, *_: Any) -> str:
            return f"[{iteration}]" + "".join(
                f"\t{part}-{name}:{values[iteration]!r}"
                for part, names in measured.items()
                for name, values in names.items()
            )

        trees.update, trees.eval_set = update, eval_set
        trees.num_boosted_rounds = lambda: before + self.done

    def is_last(self, epoch: int) -> bool:
        """From the next one on, the trees learn again."""
        if epoch < self.last:
            return False
        del self.trees.update, self.trees.eval_set, self.trees.num_boosted_rounds
        same_luck_as(self.luck)
        sys.stdout = self.screen
        _say_that_it_goes_on(epoch)
        return True


def _say_that_it_goes_on(step: int) -> None:
    print(f"It goes on after step {step}, which was saved", flush=True)
