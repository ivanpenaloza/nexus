from nexus_kpi.charts._proto import bar_chart
from nexus_kpi.registry import graphic


@graphic("class_distribution", model_types=("categorical",), roles=("prediction", "target"))
def build(df, params):
    """How many records are observed in each class and how many are predicted in it."""
    observed = df[params["target_col"]].value_counts().sort_index()
    predicted = df[params["prediction_col"]].value_counts().reindex(observed.index, fill_value=0)
    classes = [float(c) for c in observed.index]
    return [
        bar_chart(
            "Observed and predicted classes",
            "Class",
            "Records",
            [("Observed", classes, observed.tolist()), ("Predicted", classes, predicted.tolist())],
            width=None,
        )
    ]
