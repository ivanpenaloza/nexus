from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import pandas as pd

from nexus_kpi import graphics, kpis
from nexus_kpi.model_types import MODEL_TYPES
from nexus_kpi.registry import discover
from nexus_kpi.types import Skip


def catalog() -> list[dict[str, Any]]:
    """What each model type offers: its input columns, KPIs and graphics."""
    discover()
    out = []
    for model in MODEL_TYPES:
        model_kpis = kpis.for_model_type(model.name)
        out.append({
            "name": model.name,
            "label": model.label,
            "columns": model.columns,
            "kpis": [{"name": k.name, "label": k.label} for k in model_kpis],
            "graphics": [
                {"name": g.name, "title": g.title, "kpi": k.name}
                for k in model_kpis for g in graphics.for_kpi(k.name)
            ],
        })
    return out


def evaluate(
    model_type: str, table: pd.DataFrame, options: Mapping[str, Any] | None = None
) -> dict[str, Any]:
    """Compute every KPI registered for the model type, then render every graphic for them."""
    discover()
    options = options or {}
    dataset = MODEL_TYPES.get(model_type).prepare(table)

    kpi_out, figures, skipped = [], [], []
    for item in kpis.for_model_type(model_type):
        try:
            result = item.compute(dataset, options)
        except Skip as reason:
            skipped.append({"name": item.name, "label": item.label, "reason": str(reason)})
            continue
        kpi_out.append({"name": item.name, "label": item.label, "summary": result.summary})
        for drawing in graphics.for_kpi(item.name):
            figures.append({
                "name": drawing.name,
                "title": drawing.title,
                "kpi": item.name,
                "figure": drawing.render(result),
            })
    return {
        "model_type": model_type,
        "rows": len(dataset.y_true),
        "kpis": kpi_out,
        "figures": figures,
        "skipped": skipped,
    }
