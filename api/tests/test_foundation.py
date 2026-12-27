from datetime import UTC, datetime

import pytest

from nexus_api import clock, config, db, installation, storage
from nexus_api.models import Installation
from tests.test_evaluations import evaluation, upload  # noqa: F401 - upload is a fixture


def test_the_installation_is_remembered_and_shown(client):
    assert client.get("/api/health").json() == {"status": "ok", "environment": "local"}
    with db.new_session() as session:
        assert session.get(Installation, 1).environment == "local"


def test_a_database_refuses_to_serve_another_environment(client, monkeypatch):
    monkeypatch.setenv("NEXUS_ENVIRONMENT", "production")
    config.get_settings.cache_clear()
    with db.new_session() as session, pytest.raises(RuntimeError, match="belongs to 'local'"):
        installation.confirm(session)


def test_the_clock_can_be_set_only_outside_production(client, monkeypatch):
    past = datetime(2026, 11, 11, 6, tzinfo=UTC)
    with clock.pretend(past):
        assert clock.now() == past
    assert clock.now() > past
    monkeypatch.setenv("NEXUS_ENVIRONMENT", "production")
    config.get_settings.cache_clear()
    with pytest.raises(RuntimeError), clock.pretend(past):
        pass


def test_an_unset_environment_is_production(monkeypatch):
    monkeypatch.delenv("NEXUS_ENVIRONMENT", raising=False)
    assert config.Settings().environment == "production"


def test_storage_accepts_only_addresses_it_can_serve(monkeypatch):
    monkeypatch.setenv("NEXUS_STORAGE_URL", "s3://bucket/files")
    config.get_settings.cache_clear()
    with pytest.raises(ValueError, match="NEXUS_STORAGE_URL"):
        storage.folder()
    config.get_settings.cache_clear()


def test_a_viewer_gets_areas_but_no_single_records(ada, grace, upload):  # noqa: F811
    started = ada.post("/projects/retail-risk/evaluations", json=evaluation(upload)).json()
    ada.put("/projects/retail-risk/members", json={"email": "grace@bank.com", "role": "viewer"})

    def world_map(person):
        report = person.get(f"/projects/retail-risk/evaluations/{started['id']}").json()["report"]
        return next(chart for chart in report["charts"] if chart["type"] == "map")

    assert world_map(ada)["groups"]
    assert world_map(grace)["groups"] == []
    assert world_map(grace)["cells"] == world_map(ada)["cells"]


def test_nobody_can_mark_a_project_as_sample_through_the_api(ada):
    body = {"key": "mine", "name": "Mine", "is_sample": True}
    assert ada.post("/projects", json=body).json()["is_sample"] is False
