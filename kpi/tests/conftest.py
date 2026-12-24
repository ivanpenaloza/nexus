import numpy as np
import pandas as pd
import pytest


@pytest.fixture
def scored() -> pd.DataFrame:
    """Scored records of a binary model, with a location, a region and an amount."""
    rng = np.random.default_rng(7)
    n = 3000
    target = rng.integers(0, 2, n)
    score = np.clip(0.35 + 0.3 * target + rng.normal(0, 0.2, n), 0, 1)
    return pd.DataFrame(
        {
            "customer_id": [f"C{i:05d}" for i in range(n)],
            "score": score,
            "defaulted": target,
            "lat": 19.4 + rng.normal(0, 0.05, n),
            "lng": -99.1 + rng.normal(0, 0.05, n),
            "region": rng.choice(["north", "south"], n),
            "credit_limit": rng.choice([20000, 50000, 80000], n),
        }
    )


@pytest.fixture
def classified() -> pd.DataFrame:
    """Scored records of a model that sorts records into three named classes."""
    rng = np.random.default_rng(11)
    n = 1500
    observed = rng.choice(["low", "medium", "high"], n, p=[0.5, 0.3, 0.2])
    wrong = rng.random(n) < 0.25
    predicted = np.where(wrong, rng.choice(["low", "medium", "high"], n), observed)
    return pd.DataFrame({"segment": observed, "predicted_segment": predicted})


@pytest.fixture
def valued() -> pd.DataFrame:
    """Scored records of a model that predicts an amount."""
    rng = np.random.default_rng(13)
    observed = rng.gamma(2.0, 500.0, 800)
    return pd.DataFrame({"spend": observed, "predicted_spend": observed + rng.normal(0, 120, 800)})


BINARY = {"prediction": "score", "target": "defaulted"}
GEO = {"latitude": "lat", "longitude": "lng", "id": "customer_id", "hover": ["region"]}
CLASSES = {"prediction": "predicted_segment", "target": "segment"}
AMOUNTS = {"prediction": "predicted_spend", "target": "spend"}
