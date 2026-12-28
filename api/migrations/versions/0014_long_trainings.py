"""long trainings, and how far each training saved its progress

Revision ID: 0014
Revises: 0013
"""

import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "trainings", sa.Column("is_long", sa.Boolean(), nullable=False, server_default=sa.false())
    )
    op.add_column("trainings", sa.Column("saved_at", sa.DateTime(timezone=True)))
    op.add_column(
        "trainings", sa.Column("resumed", sa.Integer(), nullable=False, server_default="0")
    )


def downgrade() -> None:
    op.drop_column("trainings", "resumed")
    op.drop_column("trainings", "saved_at")
    op.drop_column("trainings", "is_long")
