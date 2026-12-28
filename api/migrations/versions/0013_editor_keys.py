"""the keys that VS Code uses to read and save the files of one model

Revision ID: 0013
Revises: 0012
"""

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "editor_keys",
        sa.Column("digest", sa.String(64), primary_key=True),
        sa.Column(
            "session_digest",
            sa.String(64),
            sa.ForeignKey("account_sessions.token_digest", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column(
            "model_id",
            sa.Integer(),
            sa.ForeignKey("models.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
    )


def downgrade() -> None:
    op.drop_table("editor_keys")
