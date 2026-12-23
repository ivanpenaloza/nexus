"""Evaluate a scored dataset with Michelangelo's evaluator and store the report."""

from __future__ import annotations

import os
import re
import time
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any

from nexus_kpi.registry import Columns, evaluator_config

if TYPE_CHECKING:
    import pandas as pd
    from michelangelo.gen.api.v2.evaluation_report_pb2 import EvaluationReport
    from michelangelo.lib.evaluator.dataframe import EvaluationResult

MODEL_LABEL = "nexus.io/model"
MODEL_TYPE_LABEL = "nexus.io/model-type"


def evaluate(
    df: pd.DataFrame,
    model_type: str,
    columns: Columns,
    *,
    options: Mapping[str, Any] | None = None,
    segment_columns: list[str] | None = None,
    sanity_checks: list[dict[str, Any]] | None = None,
    min_segment_row_count: int = 0,
) -> EvaluationResult:
    """Compute the model type's KPIs and graphics over a DataFrame, without Ray.

    Returns Michelangelo's own result object: ``summary_df`` holds the KPIs,
    ``passed`` tells whether every sanity check held, and ``report()`` renders
    the evaluation report.
    """
    from michelangelo.lib.evaluator.dataframe import evaluate_dataframe

    options = dict(options or {})
    if model_type == "categorical" and "num_classes" not in options:
        seen = set(df[columns["target"]].unique()) | set(df[columns["prediction"]].unique())
        options["num_classes"] = int(max(seen)) + 1
    config = evaluator_config(
        model_type,
        columns,
        options=options,
        segment_columns=segment_columns,
        sanity_checks=sanity_checks,
        min_segment_row_count=min_segment_row_count,
    )
    return evaluate_dataframe(df, config)


def name_report(
    report: EvaluationReport, *, project: str, model: str, model_type: str, name: str | None = None
) -> EvaluationReport:
    """Give a report the identity Michelangelo needs before it can be stored."""
    slug = re.sub(r"[^a-z0-9]+", "-", model.lower()).strip("-") or "model"
    report.metadata.namespace = project
    report.metadata.name = name or f"{slug[:40]}-{time.strftime('%Y%m%d-%H%M%S')}"
    report.metadata.labels[MODEL_LABEL] = slug[:63]
    report.metadata.labels[MODEL_TYPE_LABEL] = model_type
    return report


def push(report: EvaluationReport, *, api_server: str | None = None) -> str:
    """Store a named report through Michelangelo's API. Returns ``project/name``."""
    endpoint = api_server or os.environ.get("MA_API_SERVER")
    if not endpoint:
        raise RuntimeError("set MA_API_SERVER (host:port of Michelangelo's API server)")
    from michelangelo.api.v2 import APIClient
    from michelangelo.workflow.tasks.functions.eval_report_sinks.api import APIClientEvalReportSink

    with APIClient(endpoint=endpoint, caller="nexus-eval") as client:
        APIClientEvalReportSink(svc=client.EvaluationReportService).write(report)
    return f"{report.metadata.namespace}/{report.metadata.name}"
