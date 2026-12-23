from nexus_kpi.registry import model_type

GEO_ROLES = {
    "latitude": "latitude of the record, in decimal degrees",
    "longitude": "longitude of the record, in decimal degrees",
    "color": "column that colours the points on the map (defaults to the target)",
    "hover": "columns shown when a point on the map is opened",
    "id": "identifier shown as the title of a point on the map",
}

model_type(
    "binary",
    label="Binary target (0/1)",
    roles={
        "prediction": "predicted probability of 1",
        "target": "observed outcome, 0 or 1",
    },
    optional_roles=GEO_ROLES,
)
