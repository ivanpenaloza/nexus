from nexus_kpi.model_types._checks import numeric
from nexus_kpi.model_types._geo import GEO_ROLES
from nexus_kpi.registry import Scored, model_type


def _check(data: Scored) -> None:
    numeric(data, "prediction")
    if not data.series("target").isin([0, 1]).all():
        raise ValueError(f"the target column '{data.name('target')}' must contain only 0 and 1")


model_type(
    "binary",
    label="Binary (yes or no)",
    roles={
        "prediction": "predicted probability of 1, between 0 and 1",
        "target": "observed outcome, 0 or 1",
    },
    optional_roles=GEO_ROLES,
    check=_check,
)
