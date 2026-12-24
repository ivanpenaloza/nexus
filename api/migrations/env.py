"""Alembic reads the database address from the same settings as the API."""

from alembic import context

from nexus_api import models  # noqa: F401 - registers the tables
from nexus_api.db import Base, get_engine

target_metadata = Base.metadata

if context.is_offline_mode():
    context.configure(
        url=str(get_engine().url), target_metadata=target_metadata, literal_binds=True
    )
    with context.begin_transaction():
        context.run_migrations()
else:
    with get_engine().connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()
