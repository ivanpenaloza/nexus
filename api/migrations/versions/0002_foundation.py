"""what the installation is for, and the mark on sample data

Revision ID: 0002
Revises: 0001
"""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

MARKED = ("projects", "accounts")

REFUSE_SAMPLE = """
CREATE FUNCTION nexus_refuse_sample() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF NEW.is_sample AND NOT EXISTS
     (SELECT 1 FROM installation WHERE environment IN ('local', 'dev')) THEN
    RAISE EXCEPTION 'sample data is not allowed in this installation';
  END IF;
  RETURN NEW;
END $$
"""
KEEP_INSTALLATION = """
CREATE FUNCTION nexus_keep_installation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  RAISE EXCEPTION 'the installation row never changes';
END $$
"""


def upgrade() -> None:
    op.create_table(
        "installation",
        sa.Column("id", sa.SmallInteger(), autoincrement=False, nullable=False),
        sa.Column("environment", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("id = 1", name="installation_one_row"),
        sa.CheckConstraint(
            "environment IN ('local', 'dev', 'production')", name="installation_environment"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    for table in MARKED:
        op.add_column(
            table, sa.Column("is_sample", sa.Boolean(), server_default=sa.false(), nullable=False)
        )

    if op.get_bind().dialect.name != "postgresql":
        return  # the quick tests run on SQLite; test_postgres.py covers the rules below
    op.execute(REFUSE_SAMPLE)
    for table in MARKED:
        op.execute(
            f"CREATE TRIGGER {table}_refuse_sample BEFORE INSERT OR UPDATE OF is_sample "
            f"ON {table} FOR EACH ROW EXECUTE FUNCTION nexus_refuse_sample()"
        )
    op.execute(KEEP_INSTALLATION)
    op.execute(
        "CREATE TRIGGER installation_keep BEFORE UPDATE OR DELETE ON installation "
        "FOR EACH ROW EXECUTE FUNCTION nexus_keep_installation()"
    )
    op.execute(
        "CREATE TRIGGER installation_keep_all BEFORE TRUNCATE ON installation "
        "FOR EACH STATEMENT EXECUTE FUNCTION nexus_keep_installation()"
    )


def downgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        for table in MARKED:
            op.execute(f"DROP TRIGGER {table}_refuse_sample ON {table}")
        op.execute("DROP FUNCTION nexus_refuse_sample()")
    for table in MARKED:
        op.drop_column(table, "is_sample")
    op.drop_table("installation")
    if op.get_bind().dialect.name == "postgresql":
        op.execute("DROP FUNCTION nexus_keep_installation()")
