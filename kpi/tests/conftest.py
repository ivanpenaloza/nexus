import numpy as np
import pandas as pd
import pytest


@pytest.fixture
def binary_table() -> pd.DataFrame:
    rng = np.random.default_rng(7)
    y_true = rng.integers(0, 2, 2000)
    y_score = np.clip(0.35 + 0.3 * y_true + rng.normal(0, 0.2, 2000), 0, 1)
    return pd.DataFrame({"y_true": y_true, "y_score": y_score})


@pytest.fixture
def categorical_table() -> pd.DataFrame:
    rng = np.random.default_rng(11)
    classes = np.array(["current", "late", "default"])
    y_true = rng.choice(classes, 1500, p=[0.7, 0.2, 0.1])
    correct = rng.random(1500) < 0.8
    y_pred = np.where(correct, y_true, rng.choice(classes, 1500))
    table = pd.DataFrame({"y_true": y_true, "y_pred": y_pred})
    for name in classes:
        table[f"proba_{name}"] = np.where(y_pred == name, 0.8, 0.1)
    return table
