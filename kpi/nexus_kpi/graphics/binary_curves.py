from nexus_kpi.graphics import graphic
from nexus_kpi.graphics.style import ACCENT, PRIMARY, TEAL, layout, reference_line


def _line(x, y, name, color=PRIMARY):
    return {"type": "scatter", "mode": "lines", "x": x, "y": y, "name": name,
            "line": {"color": color, "width": 2}}


@graphic("binary.roc_curve", title="ROC curve", kpi="binary.roc")
def roc_curve(result):
    auc = result.summary["auc"]
    return {
        "data": [
            _line(result.data["fpr"], result.data["tpr"], f"Model (AUC {auc:.3f})"),
            reference_line([0, 1], [0, 1], "Random"),
        ],
        "layout": layout("ROC curve", "False positive rate", "True positive rate"),
    }


@graphic("binary.ks_curve", title="KS curve", kpi="binary.ks")
def ks_curve(result):
    ks, at = result.summary["ks"], result.summary["score_at_ks"]
    return {
        "data": [
            _line(result.data["score"], result.data["cum_events"], "Events (1)", ACCENT),
            _line(result.data["score"], result.data["cum_non_events"], "Non-events (0)"),
            reference_line([at, at], [0, 1], f"KS {ks:.3f} at score {at:.3f}"),
        ],
        "layout": layout("Kolmogorov-Smirnov", "Score", "Cumulative share"),
    }


@graphic("binary.pr_curve", title="Precision-recall curve", kpi="binary.precision_recall")
def pr_curve(result):
    rate = result.summary["event_rate"]
    ap = result.summary["average_precision"]
    return {
        "data": [
            _line(result.data["recall"], result.data["precision"], f"Model (AP {ap:.3f})", TEAL),
            reference_line([0, 1], [rate, rate], "Event rate"),
        ],
        "layout": layout("Precision-recall", "Recall", "Precision"),
    }


@graphic("binary.calibration_curve", title="Calibration", kpi="binary.calibration")
def calibration_curve(result):
    return {
        "data": [
            {**_line(result.data["predicted"], result.data["observed"], "Model"),
             "mode": "lines+markers", "text": result.data["count"],
             "hovertemplate": "predicted %{x:.3f}<br>observed %{y:.3f}<br>n=%{text}"},
            reference_line([0, 1], [0, 1], "Perfect calibration"),
        ],
        "layout": layout("Calibration", "Mean predicted probability", "Observed event rate"),
    }
