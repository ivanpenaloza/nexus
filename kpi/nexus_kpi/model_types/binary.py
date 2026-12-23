import numpy as np
import pandas as pd

from nexus_kpi.model_types import model_type
from nexus_kpi.types import Dataset, InvalidDataset


@model_type(
    "binary",
    label="Binary target (0/1)",
    columns={"y_true": "observed outcome, 0 or 1", "y_score": "predicted probability of 1"},
)
def prepare(table: pd.DataFrame) -> Dataset:
    missing = {"y_true", "y_score"} - set(table.columns)
    if missing:
        raise InvalidDataset(f"missing columns: {sorted(missing)}")
    rows = table[["y_true", "y_score"]].dropna()
    y_true = pd.to_numeric(rows["y_true"], errors="coerce")
    y_score = pd.to_numeric(rows["y_score"], errors="coerce")
    if y_true.isna().any() or y_score.isna().any():
        raise InvalidDataset("y_true and y_score must be numeric")
    if not set(y_true.unique()) <= {0, 1}:
        raise InvalidDataset("y_true must contain only 0 and 1")
    if y_true.nunique() < 2:
        raise InvalidDataset("y_true must contain both 0 and 1")
    if (y_score < 0).any() or (y_score > 1).any():
        raise InvalidDataset("y_score must be a probability between 0 and 1")
    return Dataset(
        y_true=y_true.to_numpy(dtype=int),
        y_score=y_score.to_numpy(dtype=float),
        y_pred=None,
        classes=(0, 1),
    )


def labels_at(dataset: Dataset, threshold: float) -> np.ndarray:
    return (dataset.y_score >= threshold).astype(int)
