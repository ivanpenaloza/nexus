"""the days an evaluation covers, and what the seed created

Revision ID: 0003
Revises: 0002
"""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("evaluations", sa.Column("data_from", sa.Date(), nullable=True))
    op.add_column("evaluations", sa.Column("data_to", sa.Date(), nullable=True))
    op.create_table(
        "seed_projects",
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("as_of", sa.Date(), nullable=False),
        sa.Column("last_audit_id", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("project_id"),
    )


def downgrade() -> None:
    op.drop_table("seed_projects")
    op.drop_column("evaluations", "data_to")
    op.drop_column("evaluations", "data_from")
