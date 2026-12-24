import io

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from nexus_api import config, db
from nexus_api import models as _tables  # noqa: F401 - registers the tables
from nexus_api.db import Base


@pytest.fixture
def client(tmp_path, monkeypatch):
    """The API on an empty database and an empty storage folder."""
    monkeypatch.setenv("NEXUS_DATABASE_URL", f"sqlite:///{tmp_path}/nexus.db")
    monkeypatch.setenv("NEXUS_ENVIRONMENT", "local")
    monkeypatch.setenv("NEXUS_STORAGE_URL", f"file://{tmp_path}/data")
    monkeypatch.setenv("NEXUS_PASSWORD_ITERATIONS", "1000")
    monkeypatch.setenv("NEXUS_RUN_EVALUATIONS_INLINE", "true")
    for cached in (config.get_settings, db.get_engine, db._session_factory):
        cached.cache_clear()
    Base.metadata.create_all(db.get_engine())

    from nexus_api.main import app

    with TestClient(app) as test_client:
        yield test_client
    db.get_engine().dispose()


class Person:
    """Someone signed in, calling the API as themselves."""

    def __init__(self, client: TestClient, user: str) -> None:
        self.client, self.user = client, user
        answer = client.post(
            "/api/accounts/sign-up", json={"user": user, "password": "correct horse"}
        )
        assert answer.status_code == 201, answer.text
        self.token = answer.json()["token"]

    def request(self, method: str, path: str, **kwargs):
        headers = {"Authorization": f"Bearer {self.token}"}
        return self.client.request(method, f"/api{path}", headers=headers, **kwargs)

    def get(self, path, **kwargs):
        return self.request("GET", path, **kwargs)

    def post(self, path, **kwargs):
        return self.request("POST", path, **kwargs)

    def put(self, path, **kwargs):
        return self.request("PUT", path, **kwargs)

    def patch(self, path, **kwargs):
        return self.request("PATCH", path, **kwargs)

    def delete(self, path, **kwargs):
        return self.request("DELETE", path, **kwargs)


@pytest.fixture
def ada(client) -> Person:
    return Person(client, "ada")


@pytest.fixture
def grace(client) -> Person:
    return Person(client, "grace")


@pytest.fixture
def project(ada) -> str:
    answer = ada.post("/projects", json={"key": "retail-risk", "name": "Retail risk"})
    assert answer.status_code == 201, answer.text
    return "retail-risk"


def scored_csv(rows: int = 600) -> bytes:
    rng = np.random.default_rng(3)
    target = rng.integers(0, 2, rows)
    frame = pd.DataFrame(
        {
            "customer_id": [f"C{i:04d}" for i in range(rows)],
            "score": np.clip(0.35 + 0.3 * target + rng.normal(0, 0.2, rows), 0, 1),
            "defaulted": target,
            "lat": 19.4 + rng.normal(0, 0.05, rows),
            "lng": -99.1 + rng.normal(0, 0.05, rows),
            "region": rng.choice(["north", "south"], rows),
        }
    )
    buffer = io.StringIO()
    frame.to_csv(buffer, index=False)
    return buffer.getvalue().encode()
