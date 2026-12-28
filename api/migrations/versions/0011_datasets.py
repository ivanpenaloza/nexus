"""the tables of the medallion with their versions, and which run started another

Revision ID: 0011
Revises: 0010
"""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None

TIME = sa.DateTime(timezone=True)
EMAIL = sa.String(254)


def _to(table: str, on_delete: str = "CASCADE"):
    return sa.ForeignKey(f"{table}.id", ondelete=on_delete)


def upgrade() -> None:
    op.create_table(
        "datasets",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("project_id", sa.Integer(), _to("projects"), nullable=False),
        sa.Column("pipeline_id", sa.Integer(), _to("pipelines", "SET NULL"), nullable=True),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("key", sa.String(63), nullable=False),
        sa.Column("folder", sa.String(63), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("rules", sa.JSON(), nullable=False),
        sa.Column("created_by", EMAIL, nullable=False),
        sa.Column("created_at", TIME, nullable=False),
        sa.UniqueConstraint("project_id", "key"),
    )
    op.create_table(
        "dataset_versions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("dataset_id", sa.Integer(), _to("datasets"), nullable=False),
        sa.Column("layer", sa.String(16), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("address", sa.String(400), nullable=False),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("rows", sa.BigInteger(), nullable=False),
        sa.Column("columns", sa.JSON(), nullable=False),
        sa.Column("sources", sa.JSON(), nullable=False),
        sa.Column("rules", sa.JSON(), nullable=True),
        sa.Column("detail", sa.JSON(), nullable=False),
        sa.Column("run_id", sa.Integer(), _to("pipeline_runs", "SET NULL"), nullable=True),
        sa.Column("created_by", EMAIL, nullable=False),
        sa.Column("created_at", TIME, nullable=False),
        sa.UniqueConstraint("dataset_id", "layer", "number"),
    )
    with op.batch_alter_table("pipeline_runs") as table:
        table.add_column(sa.Column("started_by_run_id", sa.Integer(), nullable=True))
        table.create_foreign_key(
            "pipeline_runs_started_by_run_id_fkey",
            "pipeline_runs",
            ["started_by_run_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    with op.batch_alter_table("pipeline_runs") as table:
        table.drop_constraint("pipeline_runs_started_by_run_id_fkey", type_="foreignkey")
        table.drop_column("started_by_run_id")
    op.drop_table("dataset_versions")
    op.drop_table("datasets")
