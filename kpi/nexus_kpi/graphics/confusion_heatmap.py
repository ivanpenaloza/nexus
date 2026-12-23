from nexus_kpi.graphics import graphic
from nexus_kpi.graphics.style import HEAT_SCALE, layout


def _heatmap(result, title):
    labels = result.data["labels"]
    matrix = result.data["matrix"]
    return {
        "data": [{
            "type": "heatmap", "z": matrix, "x": labels, "y": labels,
            "colorscale": HEAT_SCALE, "showscale": False,
            "text": matrix, "texttemplate": "%{text}",
            "hovertemplate": "actual %{y}<br>predicted %{x}<br>n=%{z}<extra></extra>",
        }],
        "layout": layout(title, "Predicted", "Actual",
                         yaxis={"autorange": "reversed", "type": "category", "automargin": True,
                                "title": {"text": "Actual", "standoff": 12}},
                         xaxis={"type": "category", "title": {"text": "Predicted"}}),
    }


@graphic("binary.confusion_heatmap", title="Confusion matrix", kpi="binary.confusion")
def binary_confusion(result):
    return _heatmap(result, f"Confusion matrix at threshold {result.summary['threshold']:.2f}")


@graphic("categorical.confusion_heatmap", title="Confusion matrix", kpi="categorical.confusion")
def categorical_confusion(result):
    return _heatmap(result, "Confusion matrix")
