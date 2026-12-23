import numpy as np
import pandas as pd

from nexus_kpi.model_types import model_type
from nexus_kpi.types import Dataset, InvalidDataset

PROBA_PREFIX = "proba_"


@model_type(
    "categorical",
    label="Categorical target (several classes)",
    columns={
        "y_true": "observed class",
        "y_pred": "predicted class",
        "proba_<class>": "optional: predicted probability, one column per class",
    },
)
def prepare(table: pd.DataFrame) -> Dataset:
    missing = {"y_true", "y_pred"} - set(table.columns)
    if missing:
        raise InvalidDataset(f"missing columns: {sorted(missing)}")
    proba_columns = [c for c in table.columns if c.startswith(PROBA_PREFIX)]
    rows = table[["y_true", "y_pred", *proba_columns]].dropna()
    y_true = rows["y_true"].astype(str).to_numpy()
    y_pred = rows["y_pred"].astype(str).to_numpy()
    classes = tuple(sorted(set(y_true) | set(y_pred)))
    if len(set(y_true)) < 2:
        raise InvalidDataset("y_true must contain at least two classes")

    y_score = None
    if proba_columns:
        expected = [f"{PROBA_PREFIX}{c}" for c in classes]
        if set(expected) != set(proba_columns):
            raise InvalidDataset(f"probability columns must be exactly: {expected}")
        y_score = rows[expected].to_numpy(dtype=float)
        if not np.allclose(y_score.sum(axis=1), 1.0, atol=1e-3):
            raise InvalidDataset("probability columns must sum to 1 on every row")
    return Dataset(y_true=y_true, y_pred=y_pred, y_score=y_score, classes=classes)
