from nexus_kpi.charts._spec import bar_chart, heatmap, table
from nexus_kpi.kpis._classes import class_table, per_class
from nexus_kpi.registry import Scored, graphic

MULTICLASS = ("multiclass",)


@graphic("class_confusion", model_types=MULTICLASS)
def class_confusion(data: Scored):
    """Records by observed and predicted class."""
    counts = class_table(data)
    return [
        heatmap(
            "Confusion matrix",
            "Predicted class",
            "Observed class",
            counts.columns,
            counts.index,
            counts.to_numpy().tolist(),
            description="The diagonal holds the records classified correctly.",
        )
    ]


@graphic("class_scores", model_types=MULTICLASS)
def class_scores(data: Scored):
    """Precision, recall and F1 of every class."""
    scores = per_class(data)
    rows = [
        [name, row.precision, row.recall, row.f1, int(row.records)]
        for name, row in zip(scores.index, scores.itertuples(index=False), strict=True)
    ]
    return [
        table("KPIs by class", ["Class", "Precision", "Recall", "F1", "Records"], rows),
        bar_chart(
            "F1 by class",
            "Class",
            "F1",
            [("F1", list(scores.index), scores["f1"].tolist())],
        ),
    ]


@graphic("class_distribution", model_types=MULTICLASS)
def class_distribution(data: Scored):
    """How many records are observed in each class and how many are predicted in it."""
    counts = class_table(data)
    classes = list(counts.index)
    return [
        bar_chart(
            "Observed and predicted classes",
            "Class",
            "Records",
            [
                ("Observed", classes, counts.sum(axis=1).tolist()),
                ("Predicted", classes, counts.sum(axis=0).tolist()),
            ],
        )
    ]
