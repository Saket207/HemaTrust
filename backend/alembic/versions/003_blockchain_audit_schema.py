"""Create blockchain audit events table.

Revision ID: 003
Revises: 002_verification_schema
Create Date: 2026-08-16 01:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision: str = "003"
down_revision: str | None = "002_verification_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    json_type = JSONB().with_variant(sa.JSON(), "sqlite")

    op.create_table(
        "blockchain_audit_events",
        sa.Column("id", sa.Uuid(), nullable=False, primary_key=True),
        sa.Column("verification_id", sa.Uuid(), nullable=True),
        sa.Column("report_id", sa.Uuid(), nullable=True),
        sa.Column("patient_id", sa.Uuid(), nullable=False),
        sa.Column("event_id_hex", sa.String(66), nullable=False),
        sa.Column("sample_ref_hex", sa.String(66), nullable=False),
        sa.Column("report_hash_hex", sa.String(66), nullable=False),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("pathway", sa.String(64), nullable=False),
        sa.Column("model_version", sa.String(32), nullable=False),
        sa.Column("score", sa.Float(), nullable=True),
        sa.Column("has_score", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("canonical_payload", json_type, nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="PENDING"),
        sa.Column("tx_hash", sa.String(66), nullable=True),
        sa.Column("block_number", sa.Integer(), nullable=True),
        sa.Column("network", sa.String(32), nullable=False, server_default="hardhat_local"),
        sa.Column("contract_address", sa.String(42), nullable=True),
        sa.Column("actor_address", sa.String(42), nullable=True),
        sa.Column("actor_role", sa.String(32), nullable=False, server_default="SYSTEM_WORKER"),
        sa.Column("retry_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["verification_id"], ["verification_results.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(["report_id"], ["cbc_reports.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["patient_id"], ["patients.id"], ondelete="CASCADE"),
    )

    op.create_index(
        op.f("ix_blockchain_audit_events_event_id_hex"),
        "blockchain_audit_events",
        ["event_id_hex"],
        unique=True,
    )
    op.create_index(
        op.f("ix_blockchain_audit_events_sample_ref_hex"),
        "blockchain_audit_events",
        ["sample_ref_hex"],
        unique=False,
    )
    op.create_index(
        op.f("ix_blockchain_audit_events_report_hash_hex"),
        "blockchain_audit_events",
        ["report_hash_hex"],
        unique=False,
    )
    op.create_index(
        op.f("ix_blockchain_audit_events_status"),
        "blockchain_audit_events",
        ["status"],
        unique=False,
    )
    op.create_index(
        op.f("ix_blockchain_audit_events_tx_hash"),
        "blockchain_audit_events",
        ["tx_hash"],
        unique=False,
    )
    op.create_index(
        op.f("ix_blockchain_audit_events_verification_id"),
        "blockchain_audit_events",
        ["verification_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_table("blockchain_audit_events")
