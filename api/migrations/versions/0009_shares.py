"""what owners let other people see

Revision ID: 0009
Revises: 0008
"""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None

WHEN = sa.DateTime(timezone=True)


def _of(column: str, table: str, *, can_be_empty: bool = False) -> sa.Column:
    owner = sa.ForeignKey(f"{table}.id", ondelete="CASCADE")
    return sa.Column(column, sa.Integer(), owner, nullable=can_be_empty)


def upgrade() -> None:
    op.create_table(
        "shares",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("key", sa.String(64), nullable=False),
        _of("project_id", "projects"),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("what", sa.String(60), nullable=False),
        _of("model_id", "models", can_be_empty=True),
        _of("evaluation_id", "evaluations", can_be_empty=True),
        _of("comparison_id", "saved_comparisons", can_be_empty=True),
        _of("tool_id", "project_tools", can_be_empty=True),
        sa.Column("settings", sa.JSON(), nullable=True),
        sa.Column("view", sa.JSON(), nullable=False),
        sa.Column("is_open", sa.Boolean(), nullable=False),
        sa.Column("created_by", sa.String(254), nullable=False),
        sa.Column("created_at", WHEN, nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("key"),
        sa.UniqueConstraint("project_id", "what", name="one_share_per_thing"),
    )
    op.create_table(
        "share_people",
        _of("share_id", "shares"),
        sa.Column("email", sa.String(254), nullable=False),
        sa.Column("added_at", WHEN, nullable=False),
        sa.Column("sent_at", WHEN, nullable=True),
        sa.Column("opened_at", WHEN, nullable=True),
        sa.PrimaryKeyConstraint("share_id", "email"),
    )
    op.create_index(op.f("ix_share_people_email"), "share_people", ["email"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_share_people_email"), table_name="share_people")
    op.drop_table("share_people")
    op.drop_table("shares")
