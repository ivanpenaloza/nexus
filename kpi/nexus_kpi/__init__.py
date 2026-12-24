"""KPIs, charts and maps for model evaluations.

- ``model_types/``: one file per model type, declaring the columns it needs.
- ``kpis/``: one file per KPI (or family of KPIs). A KPI is a function of the
  scored data that returns one number.
- ``charts/``: one file per graphic. A graphic is a function of the scored data
  that returns chart descriptions for the portal to draw.

Each KPI and graphic names the model types it applies to, so adding a model type,
a KPI or a graphic means adding one file. Nothing existing is edited. A separate
package can register the same way through the ``nexus_kpi.plugins`` entry point group.
"""

from nexus_kpi.evaluate import evaluate
from nexus_kpi.registry import Scored, catalog, graphic, kpi, model_type

__all__ = ["Scored", "catalog", "evaluate", "graphic", "kpi", "model_type"]
