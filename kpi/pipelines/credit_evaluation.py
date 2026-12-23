r"""Uniflow pipeline: evaluate a scored credit card dataset and store the report.

Two steps: load the scored records, then run Michelangelo's evaluator task with
the KPIs and graphics that nexus_kpi registers for the model type. The report is
stored through Michelangelo's API when MA_API_SERVER is set.

Run locally from kpi/, using Michelangelo's Python environment with nexus_kpi installed:

    export NEXUS_SCORES=scores.csv _RAY_INIT_KWARGS="{'num_cpus': 4}"
    PYTHONPATH=. python pipelines/credit_evaluation.py

Workflow functions are transpiled for remote execution, so imports live inside
the task bodies and the workflow body uses no f-strings or try/except.
"""

from __future__ import annotations

import michelangelo.uniflow.core as uniflow
from michelangelo.uniflow.plugins.ray import RayTask
from michelangelo.workflow.variables import DatasetVariable


@uniflow.task(config=RayTask(head_cpu=1, head_memory="2Gi"))
def load_scored_records(path: str) -> DatasetVariable:
    """Read the scored records from a CSV or Parquet file."""
    import pandas as pd

    frame = pd.read_parquet(path) if path.endswith(".parquet") else pd.read_csv(path)
    dataset = DatasetVariable.create(frame)
    dataset.save_pandas_dataframe()
    return dataset


@uniflow.task(config=RayTask(head_cpu=2, head_memory="4Gi"))
def evaluate_model(
    records: DatasetVariable, project: str, model: str, model_type: str, min_ks: float
) -> dict:
    """Compute the model type's KPIs and graphics, store the report, and gate on KS."""
    import os

    from michelangelo.lib.evaluator.config import load_config_from_dict
    from michelangelo.workflow.tasks.evaluator import evaluate

    from nexus_kpi import evaluator_config
    from nexus_kpi.report import name_report, push

    config = load_config_from_dict(
        evaluator_config(
            model_type,
            {
                "prediction": "score",
                "target": "defaulted",
                "latitude": "lat",
                "longitude": "lng",
                "id": "customer_id",
                "hover": ["region", "credit_limit"],
            },
            segment_columns=["region"],
            min_segment_row_count=50,
            sanity_checks=[
                {"metric": "ks", "threshold": min_ks, "operator": ">=", "datasets": ["test"]}
            ],
        )
    )
    result = evaluate(config, {"test": records})

    report = name_report(
        result.reports["test"].value, project=project, model=model, model_type=model_type
    )
    stored = push(report) if os.environ.get("MA_API_SERVER") else ""
    titles = [chart.title for chart in report.spec.charts]
    print(f"Report charts: {titles}")
    print(f"Stored: {stored or 'no (MA_API_SERVER is not set)'}")
    return {"stored": stored, "charts": len(titles)}


@uniflow.workflow()
def credit_evaluation(
    path: str,
    project: str = "credit-cards",
    model: str = "default-xgb",
    model_type: str = "binary",
    min_ks: float = 0.2,
):
    """Evaluate one scored dataset end to end."""
    records = load_scored_records(path)
    return evaluate_model(records, project, model, model_type, min_ks)


def main() -> None:
    """Run the pipeline locally on the file named by NEXUS_SCORES."""
    import os

    ctx = uniflow.create_context()
    ctx.run(credit_evaluation, path=os.environ["NEXUS_SCORES"])


if __name__ == "__main__":
    main()
