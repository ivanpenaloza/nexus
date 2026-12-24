from nexus_kpi.model_types._checks import numeric
from nexus_kpi.model_types._geo import GEO_ROLES
from nexus_kpi.registry import Scored, model_type


def _check(data: Scored) -> None:
    numeric(data, "prediction")
    numeric(data, "target")


model_type(
    "regression",
    label="Regression (a number)",
    roles={
        "prediction": "predicted value",
        "target": "observed value",
    },
    optional_roles=GEO_ROLES,
    check=_check,
)
