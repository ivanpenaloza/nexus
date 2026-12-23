from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

import pandas as pd

from nexus_kpi.registry import Registry
from nexus_kpi.types import Dataset


@dataclass(frozen=True)
class ModelType:
    name: str
    label: str
    columns: dict[str, str]  # column name -> what it must contain
    prepare: Callable[[pd.DataFrame], Dataset]


MODEL_TYPES: Registry[ModelType] = Registry("model type")


def model_type(name: str, *, label: str, columns: dict[str, str]):
    """Register a function that turns a table into a validated Dataset."""

    def register(prepare: Callable[[pd.DataFrame], Dataset]):
        MODEL_TYPES.add(name, ModelType(name, label, columns, prepare))
        return prepare

    return register
