"""Shared maths for KPIs and charts of multi-class models."""

import numpy as np
import pandas as pd

from nexus_kpi.registry import Scored


def class_table(data: Scored) -> pd.DataFrame:
    """Confusion matrix: one row per observed class, one column per predicted class."""
    observed = data.series("target").astype(str)
    predicted = data.series("prediction").astype(str)
    classes = sorted(set(observed) | set(predicted))
    table = pd.crosstab(observed, predicted).reindex(index=classes, columns=classes, fill_value=0)
    return table


def per_class(data: Scored) -> pd.DataFrame:
    """Precision, recall, F1 and number of observed records of every class."""
    table = class_table(data)
    hits = np.diag(table.to_numpy()).astype(float)
    predicted = table.sum(axis=0).to_numpy(dtype=float)
    observed = table.sum(axis=1).to_numpy(dtype=float)
    with np.errstate(divide="ignore", invalid="ignore"):
        precision = np.where(predicted > 0, hits / predicted, 0.0)
        recall = np.where(observed > 0, hits / observed, 0.0)
        f1 = np.where(precision + recall > 0, 2 * precision * recall / (precision + recall), 0.0)
    return pd.DataFrame(
        {"precision": precision, "recall": recall, "f1": f1, "records": observed},
        index=table.index,
    )
