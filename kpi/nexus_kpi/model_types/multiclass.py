from nexus_kpi.model_types._geo import GEO_ROLES
from nexus_kpi.registry import model_type

model_type(
    "multiclass",
    label="Multi-class (several categories)",
    roles={
        "prediction": "predicted class, as text or a code",
        "target": "observed class, written the same way as the prediction",
    },
    optional_roles=GEO_ROLES,
)
