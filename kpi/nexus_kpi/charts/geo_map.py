"""Records drawn on a map.

The chart is a Michelangelo point chart whose axes are named ``longitude`` and
``latitude``. Studio draws a point chart with those axes on a map instead of a
plain scatter plot, so no new chart type is needed.
"""

import numpy as np
import pandas as pd

from nexus_kpi.charts._proto import point_chart
from nexus_kpi.registry import graphic

LONGITUDE_AXIS = "longitude"
LATITUDE_AXIS = "latitude"
MAX_GROUPS = 8
NUMERIC_BANDS = 5


def _groups(values: pd.Series) -> pd.Series:
    """Turn the colour column into a small number of named groups."""
    if pd.api.types.is_numeric_dtype(values) and values.nunique() > MAX_GROUPS:
        # A continuous value (a score, an amount): equal-sized bands, lowest first.
        bands = pd.qcut(values, NUMERIC_BANDS, duplicates="drop")
        return bands.map(lambda band: f"{band.left:.3g} to {band.right:.3g}").astype(str)
    labels = values.astype(str)
    top = labels.value_counts().index[: MAX_GROUPS - 1]
    return labels.where(labels.isin(top), "Other")


@graphic(
    "geo_map",
    model_types=("binary", "categorical"),
    roles=("latitude", "longitude", "color", "hover", "id", "prediction", "target"),
    needs=("latitude", "longitude"),
    # The points are stored inside the report, so the map shows a sample.
    max_samples=3000,
)
def build(df, params):
    """One point per record, coloured by a column, with its details on click."""
    lat_col, lng_col = params["latitude_col"], params["longitude_col"]
    color_col = params.get("color_col") or params["target_col"]
    details = [params["target_col"], params["prediction_col"], *params.get("hover_col", [])]
    details = list(dict.fromkeys(details))  # keep order, drop repeats
    id_col = params.get("id_col")

    rows = df.dropna(subset=[lat_col, lng_col])
    rows = rows[rows[lat_col].between(-90, 90) & rows[lng_col].between(-180, 180)]
    if rows.empty:
        return []
    rows = rows.assign(_group=_groups(rows[color_col]))

    def points(group: pd.DataFrame):
        for row in group.itertuples(index=False):
            record = row._asdict()
            yield (
                record[lng_col],
                record[lat_col],
                str(record[id_col]) if id_col else "",
                {name: _text(record[name]) for name in details},
            )

    ordered = sorted(rows.groupby("_group", sort=False), key=lambda item: _sort_key(item[0]))
    return [
        point_chart(
            f"Map by {color_col}",
            LONGITUDE_AXIS,
            LATITUDE_AXIS,
            [(str(name), points(group)) for name, group in ordered],
            description=f"{len(rows):,} records, coloured by {color_col}.",
        )
    ]


def _text(value) -> str:
    if isinstance(value, float | np.floating):
        return f"{value:.4g}"
    return str(value)


def _sort_key(name: str):
    try:
        return (0, float(str(name).split(" ")[0]))
    except ValueError:
        return (1, str(name))
