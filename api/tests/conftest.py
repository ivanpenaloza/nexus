import io
import json
from datetime import UTC, datetime

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from nexus_api import config, db
from nexus_api import mail as mail_port
from nexus_api import models as _tables  # noqa: F401 - registers the tables
from nexus_api.assistant import model as model_port
from nexus_api.assistant import speech as speech_port
from nexus_api.db import Base
from nexus_api.models import ModelVersion, Project, SeedProject
from nexus_api.pipelines import calendar, engine, sync
from tests.fake_assistant import FakeModel, FakeSpeech
from tests.fake_engine import FakeEngine
from tests.fake_mail import FakeMailer

TODAY = calendar.day_of(datetime.now(UTC), "America/Mexico_City")


@pytest.fixture
def client(tmp_path, monkeypatch):
    """The API on an empty database and an empty storage folder."""
    monkeypatch.setenv("NEXUS_DATABASE_URL", f"sqlite:///{tmp_path}/nexus.db")
    monkeypatch.setenv("NEXUS_ENVIRONMENT", "local")
    monkeypatch.setenv("NEXUS_STORAGE_URL", f"file://{tmp_path}/data")
    monkeypatch.setenv("NEXUS_PASSWORD_ITERATIONS", "1000")
    monkeypatch.setenv("NEXUS_RUN_EVALUATIONS_INLINE", "true")
    monkeypatch.setenv("NEXUS_EMAIL_DOMAINS", "bank.com")
    for cached in (config.get_settings, db.get_engine, db._session_factory):
        cached.cache_clear()
    Base.metadata.create_all(db.get_engine())

    from nexus_api.main import app

    with TestClient(app) as test_client:
        yield test_client
    db.get_engine().dispose()


class Person:
    """Someone signed in, calling the API as themselves."""

    def __init__(self, client: TestClient, name: str) -> None:
        self.client, self.email = client, f"{name}@bank.com"
        body = {"email": self.email, "password": "correct horse"}
        answer = client.post("/api/accounts/sign-up", json=body)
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


@pytest.fixture
def evaluated(ada, project) -> list[int]:
    """Card default with three versions. 1 and 2 were measured on the same records of July, and
    all three on the same ones of August: evaluations 1 to 5, in that order."""
    ada.post(
        f"/projects/{project}/models",
        json={"key": "card-default", "name": "Card default", "model_type": "binary"},
    )
    for _ in range(2):
        ada.post(f"/projects/{project}/models/card-default/versions", json={"notes": ""})
    files = {"july": scored_csv(), "august": three_scores()}
    uploads = {
        name: ada.post(
            f"/projects/{project}/uploads", files={"file": (f"{name}.csv", content)}
        ).json()["id"]
        for name, content in files.items()
    }
    made = []
    for month, version, column in [
        ("july", 1, "score"),
        ("july", 2, "score"),
        ("august", 1, "score_1"),
        ("august", 2, "score_2"),
        ("august", 3, "score_3"),
    ]:
        number = "07" if month == "july" else "08"
        body = {
            "name": f"{month.title()} 2026",
            "model": "card-default",
            "version": version,
            "upload_id": uploads[month],
            "columns": {"prediction": column, "target": "defaulted", "region": "state"}
            | ({"id": "customer_id"}),
            "segments": ["region"],
            "data_from": f"2026-{number}-01",
            "data_to": f"2026-{number}-31",
        }
        if month == "july":
            body["columns"].pop("region")
        answer = ada.post(f"/projects/{project}/evaluations", json=body)
        assert answer.status_code == 201, answer.text
        assert answer.json()["status"] == "succeeded", answer.json()["error"]
        made.append(answer.json()["id"])
    return made


def three_scores(rows: int = 1500) -> bytes:
    """Three versions on the same customers: the third is clearly the best one."""
    rng = np.random.default_rng(7)
    target = rng.integers(0, 2, rows)
    noise = {1: 0.9, 2: 0.45, 3: 0.2}
    frame = pd.DataFrame(
        {"customer_id": [f"C{i:06d}" for i in range(rows)], "defaulted": target}
        | {
            f"score_{n}": np.clip(0.35 + 0.3 * target + rng.normal(0, spread, rows), 0, 1)
            for n, spread in noise.items()
        }
        | {"region": rng.choice(["north", "south"], rows)}
        # Four customers in Colima, so few that they must stay hidden.
        | {"state": ["06"] * 4 + ["09"] * (rows - 4)}
    )
    buffer = io.StringIO()
    frame.to_csv(buffer, index=False)
    return buffer.getvalue().encode()


# Pipelines and the assistant, with nothing real behind them ----------------------------------


@pytest.fixture
def airflow(monkeypatch):
    """Not the real one: what Nexus sees through the port."""
    fake = FakeEngine()
    monkeypatch.setattr(engine, "_connect", lambda: fake)
    return fake


@pytest.fixture
def daily(client, airflow, ada, project) -> str:
    """A pipeline of a sample project that scores with version 1, at 09:00."""
    body = {"key": "card-default", "name": "Card default", "model_type": "binary"}
    ada.post(f"/projects/{project}/models", json=body)
    with db.new_session() as session:
        found = session.scalar(select(Project))
        session.add(SeedProject(project_id=found.id, as_of=TODAY))
        session.scalar(select(ModelVersion)).training_run = "run-of-version-1"
        session.commit()
    body = {
        "name": "Card default daily",
        "kind": "score",
        "model": "card-default",
        "version": 1,
        "schedule": "0 9 * * *",
        "finish_by": "09:30",
    }
    made = ada.post(f"/projects/{project}/pipelines", json=body)
    assert made.status_code == 201, made.text
    turn(airflow)
    return "/projects/retail-risk/pipelines/card-default-daily"


def turn(fake, times: int = 1, steps: int = 1) -> None:
    """The loop, and the engine doing one block after each turn."""
    for _ in range(times):
        with db.new_session() as session:
            sync.Turn(session, fake).run()
        for _ in range(steps):
            fake.story.step()


@pytest.fixture
def model(monkeypatch):
    """The AI, with a script."""
    fake = FakeModel()
    monkeypatch.setattr(model_port, "_connect", lambda: fake)
    return fake


@pytest.fixture
def speech(monkeypatch):
    fake = FakeSpeech()
    monkeypatch.setattr(speech_port, "_connect", lambda: fake)
    return fake


@pytest.fixture
def mail(monkeypatch):
    """The service that sends mail; here the letters stay in a list."""
    fake = FakeMailer()
    monkeypatch.setattr(mail_port, "_connect", lambda: fake)
    return fake


@pytest.fixture
def old_aws_keys(monkeypatch, tmp_path):
    """The real library of AWS, with keys whose hour has passed and that nobody renews."""
    keys = {"Version": 1, "AccessKeyId": "x", "SecretAccessKey": "x", "SessionToken": "x"}
    (tmp_path / "keys.json").write_text(json.dumps(keys | {"Expiration": "2020-01-01T00:00:00Z"}))
    (tmp_path / "config").write_text(
        f"[default]\nregion = us-west-2\ncredential_process = cat {tmp_path}/keys.json\n"
    )
    for name in ("AWS_PROFILE", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("AWS_EC2_METADATA_DISABLED", "true")
    monkeypatch.setenv("AWS_CONFIG_FILE", str(tmp_path / "config"))
    monkeypatch.setenv("AWS_SHARED_CREDENTIALS_FILE", str(tmp_path / "none"))
    monkeypatch.setattr("boto3.DEFAULT_SESSION", None)
