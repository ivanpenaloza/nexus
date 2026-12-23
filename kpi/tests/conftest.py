import numpy as np
import pandas as pd
import pytest


@pytest.fixture
def scored() -> pd.DataFrame:
    """Scored credit card records with a location, a region and a limit."""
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


COLUMNS = {"prediction": "score", "target": "defaulted"}
GEO = {
    "latitude": "lat",
    "longitude": "lng",
    "id": "customer_id",
    "hover": ["region", "credit_limit"],
}
