"""making models: the files of the editor, their trainings, the scores and who asks for production

Revision ID: 0012
Revises: 0011
"""

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None

TIME = sa.DateTime(timezone=True)
EMAIL = sa.String(254)


def _id():
    return sa.Column("id", sa.Integer(), primary_key=True)


def _to(name: str, table: str, on_delete: str = "CASCADE", **more):
    key = sa.ForeignKey(f"{table}.id", ondelete=on_delete)
    return sa.Column(name, sa.Integer(), key, nullable=on_delete == "SET NULL", **more)


def _made():
    return (
        sa.Column("created_by", EMAIL, nullable=False),
        sa.Column("created_at", TIME, nullable=False),
    )


def upgrade() -> None:
    op.create_table(
        "waiting_training_sets",
        _to("dataset_id", "datasets", primary_key=True),
        _to("model_id", "models"),
        sa.Column("settings", sa.JSON(), nullable=False),
        *_made(),
    )
    op.create_table(
        "workspaces",
        _id(),
        _to("model_id", "models", unique=True),
        sa.Column("folders", sa.JSON(), nullable=False),
        sa.Column("changes", sa.Integer(), nullable=False),
        *_made(),
    )
    op.create_table(
        "workspace_files",
        _id(),
        _to("workspace_id", "workspaces"),
        sa.Column("path", sa.String(160), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("changed_by", EMAIL, nullable=False),
        sa.Column("changed_at", TIME, nullable=False),
        sa.UniqueConstraint("workspace_id", "path"),
    )
    op.create_table(
        "workspace_copies",
        _id(),
        _to("workspace_id", "workspaces", index=True),
        sa.Column("code", sa.String(32), nullable=False, unique=True),
        sa.Column("folders", sa.JSON(), nullable=False),
        sa.Column("files", sa.JSON(), nullable=False),
        *_made(),
    )
    op.create_table(
        "trainings",
        _id(),
        _to("model_id", "models"),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(32), nullable=False, unique=True),
        sa.Column("state", sa.String(16), nullable=False, index=True),
        sa.Column("recipe", sa.JSON(), nullable=False),
        sa.Column("files", sa.JSON(), nullable=False),
        sa.Column("folders", sa.JSON(), nullable=False),
        sa.Column("archive", sa.String(400), nullable=False),
        _to("training_set_id", "dataset_versions", "SET NULL"),
        sa.Column("learned_from", sa.JSON(), nullable=False),
        sa.Column("checks", sa.JSON(), nullable=False),
        sa.Column("points", sa.JSON(), nullable=False),
        sa.Column("results", sa.JSON(), nullable=False),
        sa.Column("log", sa.Text(), nullable=False),
        sa.Column("problem", sa.Text()),
        sa.Column("model_file", sa.String(400)),
        sa.Column("run_id", sa.String(64)),
        _to("version_id", "model_versions", "SET NULL"),
        sa.Column("is_registered", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("making", sa.JSON()),
        *_made(),
        sa.Column("started_at", TIME),
        sa.Column("finished_at", TIME),
        sa.UniqueConstraint("model_id", "number"),
    )
    op.create_table(
        "scorings",
        _id(),
        _to("version_id", "model_versions", index=True),
        sa.Column("code", sa.String(32), nullable=False, unique=True),
        sa.Column("state", sa.String(16), nullable=False, index=True),
        _to("features_id", "dataset_versions", "SET NULL"),
        sa.Column("day", sa.Date()),
        sa.Column("rows", sa.BigInteger()),
        sa.Column("average", sa.Float()),
        sa.Column("tries", sa.Integer(), nullable=False),
        sa.Column("address", sa.String(400)),
        sa.Column("problem", sa.Text()),
        *_made(),
        sa.Column("finished_at", TIME),
    )
    op.create_table(
        "production_requests",
        _id(),
        _to("version_id", "model_versions", index=True),
        sa.Column("asked_by", EMAIL, nullable=False),
        sa.Column("owner", EMAIL, nullable=False),
        sa.Column("created_at", TIME, nullable=False),
    )


def downgrade() -> None:
    for table in (
        "production_requests",
        "scorings",
        "trainings",
        "workspace_copies",
        "workspace_files",
        "workspaces",
        "waiting_training_sets",
    ):
        op.drop_table(table)
