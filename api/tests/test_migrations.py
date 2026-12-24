from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext

from nexus_api import config, db
from nexus_api import models as _tables  # noqa: F401 - registers the tables
from nexus_api.db import Base


def test_migrations_build_exactly_the_tables_the_code_expects(tmp_path, monkeypatch):
    monkeypatch.setenv("NEXUS_DATABASE_URL", f"sqlite:///{tmp_path}/migrated.db")
    for cached in (config.get_settings, db.get_engine, db._session_factory):
        cached.cache_clear()

    command.upgrade(Config("alembic.ini"), "head")

    with db.get_engine().connect() as connection:
        differences = compare_metadata(MigrationContext.configure(connection), Base.metadata)
    db.get_engine().dispose()
    assert differences == []
