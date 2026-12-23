from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np


@dataclass(frozen=True)
class Dataset:
    """A scored dataset, already validated by its model type."""

    y_true: np.ndarray
    classes: tuple[Any, ...]
    y_pred: np.ndarray | None = None
    # Binary: P(class 1), shape (n,). Categorical: P per class, shape (n, len(classes)).
    y_score: np.ndarray | None = None


@dataclass(frozen=True)
class KpiResult:
    """Output of one KPI: headline numbers plus the series a graphic needs."""

    summary: dict[str, float] = field(default_factory=dict)
    data: dict[str, Any] = field(default_factory=dict)


class Skip(Exception):
    """Raised by a KPI that cannot be computed for this dataset (e.g. no probabilities)."""


class InvalidDataset(ValueError):
    """Raised by a model type when the input table cannot be used."""
