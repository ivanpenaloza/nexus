"""Modular KPIs and performance graphics for credit card models.

Three registries, each filled by decorators:

- model types (`nexus_kpi.model_types`): how to read a scored dataset.
- KPIs (`nexus_kpi.kpis`): pure calculations; each names the model types it applies to.
- graphics (`nexus_kpi.graphics`): renderers; each names the KPI it draws.

Adding a model type, a KPI or a graphic means adding one module. Nothing existing is edited.
"""

from nexus_kpi.engine import evaluate
from nexus_kpi.graphics import graphic
from nexus_kpi.kpis import kpi
from nexus_kpi.model_types import model_type
from nexus_kpi.types import Dataset, KpiResult, Skip

__all__ = ["Dataset", "KpiResult", "Skip", "evaluate", "graphic", "kpi", "model_type"]
