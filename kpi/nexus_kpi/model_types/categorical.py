from nexus_kpi.model_types.binary import GEO_ROLES
from nexus_kpi.registry import model_type

model_type(
    "categorical",
    label="Categorical target (several classes)",
    roles={
        "prediction": "predicted class, as an integer code from 0 to num_classes - 1",
        "target": "observed class, as an integer code from 0 to num_classes - 1",
    },
    optional_roles=GEO_ROLES,
)
