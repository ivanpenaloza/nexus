"""who shared with each person, and the name of a comparison as it was shared

Revision ID: 0010
Revises: 0009
"""

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("shares", sa.Column("name", sa.String(80), nullable=True))
    op.execute(
        "UPDATE shares SET name = (SELECT saved_comparisons.name FROM saved_comparisons "
        "WHERE saved_comparisons.id = shares.comparison_id) WHERE kind = 'comparison'"
    )
    op.add_column("share_people", sa.Column("added_by", sa.String(254), nullable=True))
    op.execute(
        "UPDATE share_people SET added_by = "
        "(SELECT shares.created_by FROM shares WHERE shares.id = share_people.share_id)"
    )
    with op.batch_alter_table("share_people") as people:
        people.alter_column("added_by", existing_type=sa.String(254), nullable=False)


def downgrade() -> None:
    op.drop_column("share_people", "added_by")
    op.drop_column("shares", "name")
