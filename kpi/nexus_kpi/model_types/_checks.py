import pandas as pd

from nexus_kpi.registry import Scored


def numeric(data: Scored, role: str) -> None:
    series = data.series(role)
    if pd.api.types.is_bool_dtype(series) or not pd.api.types.is_numeric_dtype(series):
        raise ValueError(f"the {role} column '{data.name(role)}' must contain numbers")
