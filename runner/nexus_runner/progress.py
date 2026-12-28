"""What a training saves in the middle, to go on from there if its machine stops.

It is written and opened only by the process where the code of the person runs. Everybody else
moves it as a closed box: opening it runs what is inside.
"""

from __future__ import annotations

import math
import pickle
import random
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np

from nexus_runner import LARGEST_FILE, SAVED, libraries

MOST_POINTS = 20_000  # of the curve that are kept; Nexus draws fewer


class Progress:
    def __init__(self, folder: Path, every: float, say: Callable[..., None]) -> None:
        """``every``: the seconds between one time and the next."""
        self.path, self.every, self.say = folder / SAVED, every, say
        self.last = time.monotonic()

    def read(self) -> dict[str, Any] | None:
        """What was saved, if there is something and it can be used."""
        if not self.path.is_file():
            return None
        try:
            saved = pickle.loads(self.path.read_bytes())
            # With other libraries it could go on as another model, without anybody knowing.
            if saved["libraries"] == libraries():
                return saved
            why = "it was saved with other versions of the libraries"
        except Exception as wrong:  # noqa: BLE001 - then it is trained from the beginning
            why = f"{type(wrong).__name__}: {wrong}"
        print(f"What was saved cannot be used, so it begins again: {why}", flush=True)
        return None

    def is_time(self) -> bool:
        return time.monotonic() - self.last >= self.every

    def write(self, step: int, part: int, points: list[dict[str, Any]], training: Any) -> None:
        """A training never fails because it could not be saved."""
        try:
            about = {"libraries": libraries(), "step": step, "part": part}
            about |= {"points": points[:MOST_POINTS], "told": len(points)}
            # Closed apart: the classes inside are found only when the code of the person is there.
            made = pickle.dumps(about | {"training": pickle.dumps((training, _luck()))})
            if len(made) > LARGEST_FILE:
                raise ValueError("it is too large")
            draft = self.path.with_suffix(".part")
            draft.write_bytes(made)
            draft.replace(self.path)
            self.say(saved=step)
        except Exception as wrong:  # noqa: BLE001
            print(f"This training cannot save its progress: {wrong}", flush=True)
            self.every = math.inf
        self.last = time.monotonic()


def opened(training: bytes) -> tuple[Any, Any]:
    """What the training had, and its luck, to give back with ``same_luck_as``."""
    return pickle.loads(training)


def _luck() -> dict[str, Any]:
    """Where the random numbers go on."""
    luck = {"random": random.getstate(), "numpy": np.random.get_state()}
    if torch := sys.modules.get("torch"):
        luck["torch"] = torch.get_rng_state()
    return luck


def same_luck_as(luck: dict[str, Any]) -> None:
    random.setstate(luck["random"])
    np.random.set_state(luck["numpy"])
    if "torch" in luck:
        import torch

        torch.set_rng_state(luck["torch"])


def keep(part: Any) -> Any:
    """What has to be saved of a model, or of what makes it learn."""
    if hasattr(part, "state_dict") and hasattr(part, "load_state_dict"):  # PyTorch
        return part.state_dict()
    if hasattr(part, "__dict__") and not isinstance(part, type) and not callable(part):
        return vars(part)  # scikit-learn
    raise TypeError(f"track.epochs saves networks and optimizers, not {type(part).__name__}.")


def give_back(part: Any, kept: Any) -> None:
    """Into the same object, because the code of the person already uses it."""
    if hasattr(part, "load_state_dict"):
        part.load_state_dict(kept)
    else:
        vars(part).clear()
        vars(part).update(kept)
