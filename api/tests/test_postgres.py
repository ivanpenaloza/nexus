"""Rules that live in the database itself, on a real Postgres."""

import tempfile
import threading
import time
from datetime import date

import pgserver
import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from nexus_api import config, db, installation
from nexus_api.db import Base
from nexus_api.models import Pipeline, PipelineRun, PipelineVersion, Project
from nexus_api.pipelines import actions, sync


@pytest.fixture(scope="module")
def server():
    # Not in pytest's own folder: as root, Postgres runs as another user, and pytest keeps
    # closing that folder to everyone else.
    folder = tempfile.mkdtemp(prefix="nexus-postgres-")
    server = pgserver.get_server(folder, cleanup_mode="delete")
    yield server
    server.cleanup()


@pytest.fixture
def start(server, monkeypatch, request):
    """An empty migrated database, started as one environment (or never started)."""
    name = f"t{abs(hash(request.node.name))}"
    server.psql(f"CREATE DATABASE {name}")
    address = server.get_uri(name).replace("postgresql://", "postgresql+psycopg://")
    monkeypatch.setenv("NEXUS_DATABASE_URL", address)

    def clear():
        for cached in (config.get_settings, db.get_engine, db._session_factory):
            cached.cache_clear()

    def _start(environment=None):
        if environment:
            monkeypatch.setenv("NEXUS_ENVIRONMENT", environment)
        clear()
        command.upgrade(Config("alembic.ini"), "head")
        session = db.new_session()
        request.addfinalizer(session.close)
        if environment:
            installation.confirm(session)
        return session

    yield _start
    db.get_engine().dispose()
    clear()


def sample(**changes):
    return Project(
        **{"key": "demo", "name": "Demo", "created_by": "seed", "is_sample": True} | changes
    )


@pytest.mark.parametrize("environment", [None, "production"])
def test_a_sample_project_is_refused(start, environment):
    session = start(environment)
    session.add(sample())
    with pytest.raises(DBAPIError, match="sample data is not allowed"):
        session.commit()
    session.rollback()

    session.add(sample(key="real", is_sample=False))
    session.commit()
    with pytest.raises(DBAPIError, match="sample data is not allowed"):
        session.execute(text("UPDATE projects SET is_sample = true"))


@pytest.mark.parametrize("environment", ["local", "dev"])
def test_a_sample_project_is_accepted(start, environment):
    session = start(environment)
    session.add(sample())
    session.commit()


@pytest.mark.parametrize(
    "change",
    [
        "UPDATE installation SET environment = 'local'",
        "DELETE FROM installation",
        "TRUNCATE installation",
    ],
)
def test_the_installation_never_changes(start, change):
    session = start("production")
    with pytest.raises(DBAPIError, match="never changes"):
        session.execute(text(change))


def test_migrations_match_the_code_and_can_go_back(start):
    session = start("local")
    assert compare_metadata(MigrationContext.configure(session.connection()), Base.metadata) == []
    session.close()
    command.downgrade(Config("alembic.ini"), "base")


def test_two_people_asking_for_the_same_past_days_run_them_once(start, monkeypatch):
    session = start()
    pipeline = Pipeline(
        project=sample(is_sample=False), key="daily", name="Daily", created_by="ada"
    )
    pipeline.versions.append(
        PipelineVersion(number=1, definition={}, mode="manual", timezone="UTC", created_by="ada")
    )
    session.add(pipeline)
    session.commit()
    first, last = date(2026, 11, 2), date(2026, 11, 4)
    choose = actions.past_days

    def slowly(*asked):
        found = choose(*asked)
        time.sleep(0.4)  # the other one arrives now
        return found

    monkeypatch.setattr(actions, "past_days", slowly)
    refused = []

    def ask():
        with db.new_session() as own:
            try:
                actions.run_past_days(own, own.get(Pipeline, 1), first, last, "empty", "ada")
            except Exception as no:  # noqa: BLE001
                refused.append(no)

    both = [threading.Thread(target=ask) for _ in range(2)]
    for one in both:
        one.start()
    for one in both:
        one.join()
    assert len(session.scalars(select(PipelineRun.id)).all()) == 3
    assert [no.status_code for no in refused] == [409]


def test_the_loop_takes_its_lock_again_when_postgres_closed_the_connection(start):
    session = start()
    with db.get_engine().connect() as lock:
        assert sync._is_mine(lock)
        with db.get_engine().connect() as other:
            assert not sync._is_mine(other)
        mine = "SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory'"
        session.execute(text(mine))
        with pytest.raises(DBAPIError):
            sync._is_mine(lock)
    with db.get_engine().connect() as lock:
        assert sync._is_mine(lock)
