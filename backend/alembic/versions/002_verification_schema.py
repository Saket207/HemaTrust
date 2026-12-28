"""002_verification_schema

Revision ID: 002_verification_schema
Revises: 001_initial_schema
Create Date: 2026-08-16 01:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "002_verification_schema"
down_revision: str | None = "001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

JSON_TYPE = postgresql.JSONB().with_variant(sa.JSON(), "sqlite")


def upgrade() -> None:
    # Verification Results Table
    op.create_table(
        "verification_results",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "report_id",
            sa.Uuid(),
            sa.ForeignKey("cbc_reports.id", ondelete="RESTRICT"),
            nullable=False,
            unique=True,
        ),
        sa.Column(
            "patient_id",
            sa.Uuid(),
            sa.ForeignKey("patients.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "baseline_id",
            sa.Uuid(),
            sa.ForeignKey("biological_baselines.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "output_type",
            sa.Enum(
                "BASELINE_ESTABLISHING",
                "PRELIMINARY_LOW_CONFIDENCE",
                "ESTABLISHED_BASELINE_VERIFICATION",
                "CONFOUND_ADJUSTED_VERIFICATION",
                name="verification_output_type",
            ),
            nullable=False,
        ),
        sa.Column(
            "routing_decision",
            sa.Enum(
                "PROCEED",
                "FLAG_FOR_REVIEW",
                "HARD_LOCK",
                "BASELINE_ESTABLISHED",
                name="routing_decision",
            ),
            nullable=False,
        ),
        sa.Column("consistency_score", sa.Float(), nullable=True),
        sa.Column("rule_score", sa.Float(), nullable=True),
        sa.Column("ml_score", sa.Float(), nullable=True),
        sa.Column(
            "confidence_level",
            # Made by migration 001, so it must not be created again.
            postgresql.ENUM(
                "LOW", "MEDIUM", "HIGH", name="confidence_level", create_type=False
            ).with_variant(sa.String(16), "sqlite"),
            nullable=True,
        ),
        sa.Column("parameter_breakdown", JSON_TYPE, nullable=True),
        sa.Column("explanation", JSON_TYPE, nullable=True),
        sa.Column("confound_factors", JSON_TYPE, nullable=True),
        sa.Column("is_reviewed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("reviewer_notes", sa.String(1000), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index("ix_verification_results_id", "verification_results", ["id"])
    op.create_index("ix_verification_results_report_id", "verification_results", ["report_id"])
    op.create_index("ix_verification_results_patient_id", "verification_results", ["patient_id"])


def downgrade() -> None:
    op.drop_table("verification_results")
    op.execute("DROP TYPE IF EXISTS routing_decision")
    op.execute("DROP TYPE IF EXISTS verification_output_type")
