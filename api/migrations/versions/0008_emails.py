"""people log in with their email

Revision ID: 0008
Revises: 0007

The accounts of before had a user name and no email, so nobody could log in with them: they are
deleted. What those people made stays, with the name they had.
"""

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

WHEN = sa.DateTime(timezone=True)
NAME, EMAIL = sa.String(64), sa.String(254)
# Every column that says who did something, and whether it can be empty.
WHO = [
    ("projects", "created_by", False),
    ("models", "created_by", False),
    ("model_versions", "created_by", False),
    ("uploads", "created_by", False),
    ("evaluations", "created_by", False),
    ("project_tools", "created_by", False),
    ("saved_comparisons", "created_by", False),
    ("pipelines", "created_by", False),
    ("pipelines", "paused_by", True),
    ("pipeline_versions", "created_by", False),
    ("past_jobs", "created_by", False),
    ("pipeline_runs", "requested_by", True),
    ("pipeline_runs", "stopped_by", True),
    ("audit_log", "user_name", False),
]


def upgrade() -> None:
    op.execute("DELETE FROM accounts")
    with op.batch_alter_table("accounts") as table:
        table.drop_column("user_name")
        table.alter_column(
            "user_key",
            new_column_name="email",
            existing_type=NAME,
            type_=EMAIL,
            existing_nullable=False,
        )
    for name, column, can_be_empty in WHO:
        with op.batch_alter_table(name) as table:
            table.alter_column(
                column, existing_type=NAME, type_=EMAIL, existing_nullable=can_be_empty
            )
    with op.batch_alter_table("audit_log") as table:
        table.alter_column(
            "target", existing_type=sa.String(200), type_=EMAIL, existing_nullable=False
        )
    op.create_table(
        "email_codes",
        sa.Column("email", EMAIL, nullable=False),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("code_hash", sa.String(255), nullable=False),
        sa.Column("sent_at", WHEN, nullable=False),
        sa.Column("expires_at", WHEN, nullable=False),
        sa.Column("tries", sa.SmallInteger(), nullable=False),
        sa.PrimaryKeyConstraint("email"),
    )


def downgrade() -> None:
    """The tables of before. Nobody has an account then: the user names are not known any more."""
    op.drop_table("email_codes")
    op.execute("UPDATE audit_log SET target = substr(target, 1, 200)")
    with op.batch_alter_table("audit_log") as table:
        table.alter_column(
            "target", existing_type=EMAIL, type_=sa.String(200), existing_nullable=False
        )
    for name, column, can_be_empty in WHO:
        op.execute(f"UPDATE {name} SET {column} = substr({column}, 1, 64)")
        with op.batch_alter_table(name) as table:
            table.alter_column(
                column, existing_type=EMAIL, type_=NAME, existing_nullable=can_be_empty
            )
    op.execute("DELETE FROM accounts")
    with op.batch_alter_table("accounts") as table:
        table.alter_column(
            "email",
            new_column_name="user_key",
            existing_type=EMAIL,
            type_=NAME,
            existing_nullable=False,
        )
        table.add_column(sa.Column("user_name", NAME, nullable=False))
