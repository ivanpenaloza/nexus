"""Credit card model KPIs, charts and maps for Michelangelo's evaluator.

Michelangelo's evaluator loads metrics and chart builders by import path. This
package supplies them and decides which ones apply to which model type:

- ``metrics/``: one file per KPI. A KPI is a ``torchmetrics.Metric`` class, so the
  evaluator also computes it per segment and can gate a pipeline on it.
- ``charts/``: one file per graphic. A graphic is a function that turns rows into
  Michelangelo ``Chart`` messages. It never computes a KPI value shown elsewhere.
- ``model_types/``: one file per model type, declaring its input roles.

Each KPI and graphic names the model types it applies to, so adding a model type,
a KPI or a graphic means adding one file. Nothing existing is edited.
"""

from nexus_kpi.registry import evaluator_config, graphic, kpi, model_type, model_types

__all__ = ["evaluator_config", "graphic", "kpi", "model_type", "model_types"]
