from nexus_kpi.graphics import graphic
from nexus_kpi.graphics.style import ACCENT, PRIMARY, TEAL, layout


@graphic("categorical.per_class_bars", title="Precision, recall and F1 by class",
         kpi="categorical.per_class")
def per_class_bars(result):
    classes = result.data["classes"]
    series = [("precision", "Precision", PRIMARY), ("recall", "Recall", ACCENT), ("f1", "F1", TEAL)]
    return {
        "data": [
            {"type": "bar", "x": classes, "y": result.data[key], "name": name,
             "marker": {"color": color}}
            for key, name, color in series
        ],
        "layout": layout("Precision, recall and F1 by class", "Class", "Score",
                         barmode="group",
                         xaxis={"type": "category", "title": {"text": "Class"}}),
    }
