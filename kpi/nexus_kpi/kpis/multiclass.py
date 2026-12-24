import numpy as np

from nexus_kpi.kpis._classes import class_table, per_class
from nexus_kpi.registry import Scored, kpi

MULTICLASS = ("multiclass",)


def _observed_only(data: Scored):
    """Classes that appear in the target; a class that is only predicted has no recall."""
    scores = per_class(data)
    return scores[scores["records"] > 0]


@kpi("class_accuracy", label="Accuracy", model_types=MULTICLASS)
def class_accuracy(data: Scored) -> float:
    """Share of records whose predicted class is the observed class."""
    table = class_table(data).to_numpy()
    return float(np.trace(table) / table.sum())


@kpi("macro_f1", label="Macro F1", model_types=MULTICLASS)
def macro_f1(data: Scored) -> float:
    """F1 averaged over classes, every class counting the same."""
    return float(_observed_only(data)["f1"].mean())


@kpi("weighted_f1", label="Weighted F1", model_types=MULTICLASS)
def weighted_f1(data: Scored) -> float:
    """F1 averaged over classes, weighted by how many records each class has."""
    scores = _observed_only(data)
    return float(np.average(scores["f1"], weights=scores["records"]))


@kpi("macro_precision", label="Macro precision", model_types=MULTICLASS)
def macro_precision(data: Scored) -> float:
    """Precision averaged over classes, every class counting the same."""
    return float(_observed_only(data)["precision"].mean())


@kpi("macro_recall", label="Macro recall", model_types=MULTICLASS)
def macro_recall(data: Scored) -> float:
    """Recall averaged over classes, every class counting the same."""
    return float(_observed_only(data)["recall"].mean())


@kpi("cohen_kappa", label="Cohen's kappa", model_types=MULTICLASS, unit="number")
def cohen_kappa(data: Scored) -> float:
    """Agreement between predicted and observed classes beyond what chance would give."""
    table = class_table(data).to_numpy(dtype=float)
    total = table.sum()
    agreed = np.trace(table) / total
    by_chance = float(table.sum(axis=0) @ table.sum(axis=1)) / total**2
    return float((agreed - by_chance) / (1 - by_chance))
