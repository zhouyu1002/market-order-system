"""Add revocable bearer sessions and persistent login throttling."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect


revision = "0002_auth_sessions_login_limits"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = inspect(op.get_bind())
    existing_tables = set(inspector.get_table_names())

    if "auth_sessions" not in existing_tables:
        op.create_table(
            "auth_sessions",
            sa.Column("token_hash", sa.CHAR(64), primary_key=True),
            sa.Column(
                "user_id",
                sa.BigInteger(),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("revoked_at", sa.DateTime(timezone=True)),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("now()"),
            ),
        )
    if "auth_login_attempts" not in existing_tables:
        op.create_table(
            "auth_login_attempts",
            sa.Column("phone_hash", sa.CHAR(64), primary_key=True),
            sa.Column("failed_count", sa.Integer(), nullable=False),
            sa.Column("window_started_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("locked_until", sa.DateTime(timezone=True)),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("now()"),
            ),
            sa.CheckConstraint("failed_count > 0", name="ck_auth_login_attempts_failed_count"),
        )

    if "idx_auth_sessions_user" not in set(
        index["name"] for index in inspect(op.get_bind()).get_indexes("auth_sessions")
    ):
        op.create_index("idx_auth_sessions_user", "auth_sessions", ["user_id"])


def downgrade() -> None:
    op.drop_table("auth_login_attempts")
    op.drop_index("idx_auth_sessions_user", table_name="auth_sessions")
    op.drop_table("auth_sessions")

