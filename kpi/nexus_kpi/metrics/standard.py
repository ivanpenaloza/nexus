"""KPIs that TorchMetrics already implements, assigned to model types."""

from nexus_kpi.registry import kpi


def _threshold(options):
    return {"threshold": float(options.get("threshold", 0.5))}


def _classes(average):
    def params(options):
        if "num_classes" not in options:
            raise ValueError("categorical models need the 'num_classes' option")
        return {"num_classes": int(options["num_classes"]), "average": average}

    return params


BINARY = "torchmetrics.classification.Binary"
kpi("auc", model_types=("binary",), metric=f"{BINARY}AUROC")
kpi("average_precision", model_types=("binary",), metric=f"{BINARY}AveragePrecision")
kpi("accuracy", model_types=("binary",), metric=f"{BINARY}Accuracy", params=_threshold)
kpi("precision", model_types=("binary",), metric=f"{BINARY}Precision", params=_threshold)
kpi("recall", model_types=("binary",), metric=f"{BINARY}Recall", params=_threshold)
kpi("f1", model_types=("binary",), metric=f"{BINARY}F1Score", params=_threshold)
kpi(
    "calibration_error",
    model_types=("binary",),
    metric=f"{BINARY}CalibrationError",
    params={"n_bins": 10, "norm": "l1"},
)

MULTI = "torchmetrics.classification.Multiclass"
kpi(
    "class_accuracy",
    model_types=("categorical",),
    metric=f"{MULTI}Accuracy",
    params=_classes("micro"),
)
kpi("macro_f1", model_types=("categorical",), metric=f"{MULTI}F1Score", params=_classes("macro"))
kpi(
    "weighted_f1",
    model_types=("categorical",),
    metric=f"{MULTI}F1Score",
    params=_classes("weighted"),
)
