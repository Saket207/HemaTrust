"""001_initial_schema

Revision ID: 001_initial_schema
Revises: None
Create Date: 2026-08-16 00:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "001_initial_schema"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

JSON_TYPE = postgresql.JSONB().with_variant(sa.JSON(), "sqlite")


def upgrade() -> None:
    # The enum types are created together with the first table that uses them.

    # 1. Patients Table
    op.create_table(
        "patients",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("mrn", sa.String(50), nullable=False, unique=True),
        sa.Column("date_of_birth", sa.Date(), nullable=False),
        sa.Column("sex", sa.Enum("MALE", "FEMALE", "UNKNOWN", name="patient_sex"), nullable=False),
        sa.Column(
            "source",
            sa.Enum("LOCAL", "TRANSFER", "EXTERNAL", name="patient_source"),
            nullable=False,
            server_default="LOCAL",
        ),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index("ix_patients_mrn", "patients", ["mrn"])
    op.create_index("ix_patients_id", "patients", ["id"])

    # 2. CBC Reports Table
    op.create_table(
        "cbc_reports",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "patient_id",
            sa.Uuid(),
            sa.ForeignKey("patients.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("hemoglobin", sa.Float(), nullable=True),
        sa.Column("wbc", sa.Float(), nullable=True),
        sa.Column("rbc", sa.Float(), nullable=True),
        sa.Column("mcv", sa.Float(), nullable=True),
        sa.Column("mch", sa.Float(), nullable=True),
        sa.Column("rdw", sa.Float(), nullable=True),
        sa.Column("platelets", sa.Float(), nullable=True),
        sa.Column("analyzer_id", sa.String(100), nullable=True),
        sa.Column("collected_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "source",
            sa.Enum(
                "ANALYZER", "MANUAL_ENTRY", "LIS_IMPORT", "EXTERNAL_TRANSFER", name="report_source"
            ),
            nullable=False,
            server_default="ANALYZER",
        ),
        sa.Column(
            "status",
            sa.Enum("ACTIVE", "ENTERED_IN_ERROR", "SUPERSEDED", name="report_status"),
            nullable=False,
            server_default="ACTIVE",
        ),
        sa.Column("recent_transfusion", sa.Boolean(), nullable=True),
        sa.Column("transfusion_date", sa.Date(), nullable=True),
        sa.Column(
            "pregnancy_status",
            sa.Enum(
                "PREGNANT", "NOT_PREGNANT", "NOT_APPLICABLE", "UNKNOWN", name="pregnancy_status"
            ),
            nullable=False,
            server_default="UNKNOWN",
        ),
        sa.Column("age_at_collection_days", sa.Integer(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index("ix_cbc_reports_id", "cbc_reports", ["id"])
    op.create_index("ix_cbc_reports_patient_id", "cbc_reports", ["patient_id"])
    op.create_index(
        "ix_cbc_reports_patient_collected", "cbc_reports", ["patient_id", "collected_at"]
    )

    # 3. Biological Baselines Table
    op.create_table(
        "biological_baselines",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "patient_id",
            sa.Uuid(),
            sa.ForeignKey("patients.id", ondelete="RESTRICT"),
            nullable=False,
            unique=True,
        ),
        sa.Column(
            "status",
            sa.Enum("NOT_ESTABLISHED", "PARTIAL", "ESTABLISHED", name="baseline_status"),
            nullable=False,
            server_default="NOT_ESTABLISHED",
        ),
        sa.Column(
            "confidence_level",
            sa.Enum("LOW", "MEDIUM", "HIGH", name="confidence_level"),
            nullable=True,
        ),
        sa.Column("sample_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("parameter_stats", JSON_TYPE, nullable=True),
        sa.Column("window_config", JSON_TYPE, nullable=True),
        sa.Column("oldest_report_date", sa.DateTime(timezone=True), nullable=True),
        sa.Column("newest_report_date", sa.DateTime(timezone=True), nullable=True),
        sa.Column("is_stale", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column(
            "last_updated", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index("ix_biological_baselines_id", "biological_baselines", ["id"])
    op.create_index("ix_biological_baselines_patient_id", "biological_baselines", ["patient_id"])


def downgrade() -> None:
    op.drop_table("biological_baselines")
    op.drop_table("cbc_reports")
    op.drop_table("patients")

    for enum_name in [
        "confidence_level",
        "baseline_status",
        "pregnancy_status",
        "report_status",
        "report_source",
        "patient_source",
        "patient_sex",
    ]:
        op.execute(f"DROP TYPE IF EXISTS {enum_name}")
