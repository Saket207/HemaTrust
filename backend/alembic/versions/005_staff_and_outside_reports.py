"""Staff accounts, access log, demo marks and reports from other labs.

Revision ID: 005
Revises: 004
Create Date: 2026-12-28 20:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "005"
down_revision: str | None = "004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OUTSIDE_COLUMNS = [
    ("outside_lab_name", sa.String(120)),
    ("outside_report_no", sa.String(80)),
    ("document_sha256", sa.String(64)),
    ("outside_status", sa.String(16)),
    ("added_by", sa.Uuid()),
    ("confirmed_by", sa.Uuid()),
    ("confirmed_at", sa.DateTime(timezone=True)),
    ("confirm_method", sa.String(32)),
    ("outside_flags", JSONB().with_variant(sa.JSON(), "sqlite")),
]


def _id_and_time() -> list[sa.Column]:
    return [
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    ]


def upgrade() -> None:
    op.create_table(
        "staff_users",
        *_id_and_time(),
        sa.Column("username", sa.String(80), nullable=False),
        sa.Column("display_name", sa.String(120), nullable=False),
        sa.Column("email", sa.String(200), nullable=False),
        sa.Column(
            "role",
            sa.Enum("LAB_TECHNICIAN", "PATHOLOGIST", "ADMIN", name="staff_role"),
            nullable=False,
        ),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("wallet_address", sa.String(42), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("failed_logins", sa.Integer(), nullable=False),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_staff_users_id", "staff_users", ["id"])
    op.create_index("ix_staff_users_username", "staff_users", ["username"], unique=True)

    op.create_table(
        "access_log",
        *_id_and_time(),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("username", sa.String(80), nullable=False),
        sa.Column("role", sa.String(40), nullable=False),
        sa.Column("action", sa.String(80), nullable=False),
        sa.Column("target_type", sa.String(40), nullable=False),
        sa.Column("target_id", sa.String(80), nullable=False),
        sa.Column("ip_address", sa.String(64), nullable=False),
        sa.Column("success", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_access_log_id", "access_log", ["id"])
    op.create_index("ix_access_log_user_id", "access_log", ["user_id"])
    op.create_index("ix_access_log_action", "access_log", ["action"])

    for table in ("patients", "cbc_reports"):
        op.add_column(
            table, sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false())
        )
    op.add_column(
        "cbc_reports",
        sa.Column("origin", sa.String(16), nullable=False, server_default="IN_HOUSE"),
    )
    for name, kind in OUTSIDE_COLUMNS:
        op.add_column("cbc_reports", sa.Column(name, kind, nullable=True))

    with op.batch_alter_table("blockchain_audit_events") as batch:
        batch.alter_column(
            "model_version",
            existing_type=sa.String(32),
            type_=sa.String(64),
            existing_nullable=False,
        )
    for column in ("patient_id", "report_id"):
        op.create_index(f"ix_blockchain_audit_events_{column}", "blockchain_audit_events", [column])


def downgrade() -> None:
    for column in ("report_id", "patient_id"):
        op.drop_index(f"ix_blockchain_audit_events_{column}", "blockchain_audit_events")
    # model_version stays at 64 characters: a longer text would no longer fit in 32.
    for name, _ in reversed(OUTSIDE_COLUMNS):
        op.drop_column("cbc_reports", name)
    op.drop_column("cbc_reports", "origin")
    op.drop_column("cbc_reports", "is_demo")
    op.drop_column("patients", "is_demo")
    op.drop_table("access_log")
    op.drop_table("staff_users")
    op.execute("DROP TYPE IF EXISTS staff_role")
