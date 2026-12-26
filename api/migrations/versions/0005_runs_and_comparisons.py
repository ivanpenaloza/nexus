"""which training run made each version, and the comparisons people save

Revision ID: 0005
Revises: 0004
"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("model_versions") as table:
        table.add_column(sa.Column("training_run", sa.String(64), nullable=True))
        table.create_unique_constraint("one_version_per_training_run", ["model_id", "training_run"])
    op.create_table(
        "saved_comparisons",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("settings", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_saved_comparisons_project_id", "saved_comparisons", ["project_id"])


def downgrade() -> None:
    op.drop_table("saved_comparisons")
    with op.batch_alter_table("model_versions") as table:
        table.drop_constraint("one_version_per_training_run", type_="unique")
        table.drop_column("training_run")
