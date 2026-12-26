"""pipelines, their runs, the parts of the engine, and what MLflow already knows

Revision ID: 0006
Revises: 0005
"""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

TIME = sa.DateTime(timezone=True)


def _to(table: str, on_delete: str = "CASCADE"):
    return sa.ForeignKey(f"{table}.id", ondelete=on_delete)


def upgrade() -> None:
    with op.batch_alter_table("model_versions") as table:
        table.add_column(sa.Column("mlflow_stage", sa.String(16), nullable=True))
    with op.batch_alter_table("evaluations") as table:
        table.add_column(sa.Column("mlflow_run_id", sa.String(64), nullable=True))
    op.create_table(
        "pipelines",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("project_id", sa.Integer(), _to("projects"), nullable=False),
        sa.Column("model_id", sa.Integer(), _to("models", "SET NULL"), nullable=True),
        sa.Column("key", sa.String(63), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("wanted", sa.String(16), nullable=False),
        sa.Column("paused_by", sa.String(64), nullable=True),
        sa.Column("paused_at", TIME, nullable=True),
        sa.Column("on_since", TIME, nullable=False),
        sa.Column("created_by", sa.String(64), nullable=False),
        sa.Column("created_at", TIME, nullable=False),
        sa.UniqueConstraint("project_id", "key"),
    )
    op.create_table(
        "pipeline_versions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("pipeline_id", sa.Integer(), _to("pipelines"), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("definition", sa.JSON(), nullable=False),
        sa.Column("models", sa.JSON(), nullable=False),
        sa.Column("mode", sa.String(16), nullable=False),
        sa.Column("model_version", sa.Integer(), nullable=True),
        sa.Column("schedule", sa.String(60), nullable=True),
        sa.Column("timezone", sa.String(40), nullable=False),
        sa.Column("finish_by", sa.String(5), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("created_by", sa.String(64), nullable=False),
        sa.Column("created_at", TIME, nullable=False),
        sa.Column("starts_at", TIME, nullable=False),
        sa.Column("retired_at", TIME, nullable=True),
        sa.Column("ready", sa.String(16), nullable=False),
        sa.Column("ready_problem", sa.Text(), nullable=True),
        sa.Column("in_engine", sa.String(16), nullable=True),
        sa.Column("read_at", TIME, nullable=True),
        sa.UniqueConstraint("pipeline_id", "number"),
    )
    op.create_table(
        "past_jobs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("pipeline_id", sa.Integer(), _to("pipelines"), nullable=False, index=True),
        sa.Column("first", sa.Date(), nullable=False),
        sa.Column("last", sa.Date(), nullable=False),
        sa.Column("which", sa.String(16), nullable=False),
        sa.Column("days", sa.Integer(), nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("created_by", sa.String(64), nullable=False),
        sa.Column("created_at", TIME, nullable=False),
    )
    op.create_table(
        "pipeline_runs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("pipeline_id", sa.Integer(), _to("pipelines"), nullable=False),
        sa.Column("version_id", sa.Integer(), _to("pipeline_versions"), nullable=False),
        sa.Column("past_job_id", sa.Integer(), _to("past_jobs"), nullable=True),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("engine_id", sa.String(40), nullable=False),
        sa.Column("engine_run_id", sa.String(250), nullable=True),
        sa.Column("trigger", sa.String(16), nullable=False),
        sa.Column("as_of", sa.Date(), nullable=False),
        sa.Column("expected_at", TIME, nullable=False),
        sa.Column("state", sa.String(16), nullable=False, index=True),
        sa.Column("started_at", TIME, nullable=True),
        sa.Column("finished_at", TIME, nullable=True),
        sa.Column("requested_by", sa.String(64), nullable=True),
        sa.Column("stopped_by", sa.String(64), nullable=True),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column("settings", sa.JSON(), nullable=False),
        sa.Column("actions", sa.JSON(), nullable=False),
        sa.Column("is_collected", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("evaluation_id", sa.Integer(), _to("evaluations", "SET NULL"), nullable=True),
        sa.UniqueConstraint("pipeline_id", "number"),
        sa.UniqueConstraint("engine_id", "engine_run_id"),
    )
    op.create_table(
        "block_runs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("run_id", sa.Integer(), _to("pipeline_runs"), nullable=False),
        sa.Column("block", sa.String(40), nullable=False),
        sa.Column("attempt", sa.Integer(), nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("started_at", TIME, nullable=True),
        sa.Column("finished_at", TIME, nullable=True),
        sa.Column("retry_at", TIME, nullable=True),
        sa.Column("result", sa.JSON(), nullable=True),
        sa.Column("message", sa.Text(), nullable=True),
        sa.UniqueConstraint("run_id", "block", "attempt"),
    )
    op.create_table(
        "engine_parts",
        sa.Column("name", sa.String(16), primary_key=True),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("last_at", TIME, nullable=True),
        sa.Column("history", sa.JSON(), nullable=False),
        sa.Column("detail", sa.JSON(), nullable=False),
    )


def downgrade() -> None:
    for name in (
        "engine_parts",
        "block_runs",
        "pipeline_runs",
        "past_jobs",
        "pipeline_versions",
        "pipelines",
    ):
        op.drop_table(name)
    with op.batch_alter_table("evaluations") as table:
        table.drop_column("mlflow_run_id")
    with op.batch_alter_table("model_versions") as table:
        table.drop_column("mlflow_stage")
