"""CBC Report model — Biological Profile Layer (individual reports).

Each row represents a single CBC (Complete Blood Count) result. Parameters:
  - Hemoglobin (Hgb), RBC, MCV: directly measured by analyzer
  - MCH: calculated as Hgb × 10 / RBC (stored for query convenience)
  - RDW: measured (coefficient of variation of RBC volume)
  - WBC, Platelets: measured (largely independent of red cell params)

All CBC parameters are nullable to accommodate noisy/incomplete analyzer data.
Clinical context fields (transfusion, pregnancy) allow downstream verification
to distinguish expected biological shifts from WBIT errors.
"""

import enum
import uuid
from datetime import date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Uuid,
    false,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class ReportSource(str, enum.Enum):
    """How this report entered the system."""

    ANALYZER = "ANALYZER"
    MANUAL_ENTRY = "MANUAL_ENTRY"
    LIS_IMPORT = "LIS_IMPORT"
    EXTERNAL_TRANSFER = "EXTERNAL_TRANSFER"


class ReportStatus(str, enum.Enum):
    """Lifecycle status of the report.

    ACTIVE: Current, valid report — included in baseline computation.
    ENTERED_IN_ERROR: Marked as erroneous — excluded from baseline but
        preserved for audit trail.
    SUPERSEDED: Replaced by a corrected report — excluded from baseline.
    """

    ACTIVE = "ACTIVE"
    ENTERED_IN_ERROR = "ENTERED_IN_ERROR"
    SUPERSEDED = "SUPERSEDED"


class PregnancyStatus(str, enum.Enum):
    """Pregnancy status at time of blood collection.

    NOT_APPLICABLE: Male or pre-pubescent patient (prevents nonsensical
        'pregnancy confound not ruled out' warnings downstream).
    UNKNOWN: Default for females of childbearing age when status not recorded.
    """

    PREGNANT = "PREGNANT"
    NOT_PREGNANT = "NOT_PREGNANT"
    NOT_APPLICABLE = "NOT_APPLICABLE"
    UNKNOWN = "UNKNOWN"


class ReportOrigin(str, enum.Enum):
    """Who measured the blood. Only IN_HOUSE reports can ever clear a tube."""

    IN_HOUSE = "IN_HOUSE"
    OUTSIDE = "OUTSIDE"


class OutsideStatus(str, enum.Enum):
    """Did a second person check the outside report with the other lab?"""

    UNCONFIRMED = "UNCONFIRMED"
    CONFIRMED = "CONFIRMED"
    REJECTED = "REJECTED"


class CBCReport(TimestampMixin, Base):
    __tablename__ = "cbc_reports"
    __table_args__ = (Index("ix_cbc_reports_patient_collected", "patient_id", "collected_at"),)

    patient_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("patients.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    # --- CBC Parameters (all nullable for noisy/incomplete data) ---
    hemoglobin: Mapped[float | None] = mapped_column(Float, nullable=True, comment="g/dL")
    wbc: Mapped[float | None] = mapped_column(Float, nullable=True, comment="×10³/µL")
    rbc: Mapped[float | None] = mapped_column(Float, nullable=True, comment="×10⁶/µL")
    mcv: Mapped[float | None] = mapped_column(Float, nullable=True, comment="fL (femtoliters)")
    mch: Mapped[float | None] = mapped_column(
        Float, nullable=True, comment="pg — derived: Hgb×10/RBC"
    )
    rdw: Mapped[float | None] = mapped_column(
        Float, nullable=True, comment="% (coefficient of variation)"
    )
    platelets: Mapped[float | None] = mapped_column(Float, nullable=True, comment="×10³/µL")

    # --- Instrument & Timing ---
    analyzer_id: Mapped[str | None] = mapped_column(
        String(100), nullable=True, comment="Identifier of the CBC analyzer instrument"
    )
    collected_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        comment="When the blood sample was drawn",
    )
    received_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        comment="When the lab received the sample (pre-analytical quality)",
    )

    # --- Source & Status ---
    source: Mapped[ReportSource] = mapped_column(
        Enum(ReportSource, name="report_source"),
        nullable=False,
        default=ReportSource.ANALYZER,
    )
    status: Mapped[ReportStatus] = mapped_column(
        Enum(ReportStatus, name="report_status"),
        nullable=False,
        default=ReportStatus.ACTIVE,
    )

    # --- Clinical Context ---
    recent_transfusion: Mapped[bool | None] = mapped_column(Boolean, nullable=True, default=None)
    transfusion_date: Mapped[date | None] = mapped_column(Date, nullable=True, default=None)
    pregnancy_status: Mapped[PregnancyStatus] = mapped_column(
        Enum(PregnancyStatus, name="pregnancy_status"),
        nullable=False,
        default=PregnancyStatus.UNKNOWN,
    )
    # Other recorded events that change blood values (chemotherapy, bleeding ...).
    # Allowed values: ml.engine.likelihood.CLINICAL_FLAGS
    clinical_flags: Mapped[list | None] = mapped_column(
        JSONB().with_variant(JSON(), "sqlite"), nullable=True, default=None
    )
    is_demo: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default=false(),
        nullable=False,
        comment="True if report belongs to pre-generated synthetic demo dataset",
    )

    # --- Reports from another lab (see services/outside_report_service.py) ---
    origin: Mapped[str] = mapped_column(
        String(16), default=ReportOrigin.IN_HOUSE.value, server_default="IN_HOUSE", nullable=False
    )
    outside_lab_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    outside_report_no: Mapped[str | None] = mapped_column(String(80), nullable=True)
    document_sha256: Mapped[str | None] = mapped_column(
        String(64), nullable=True, comment="Hash of the file. The file itself is never stored"
    )
    outside_status: Mapped[str | None] = mapped_column(String(16), nullable=True)
    added_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), nullable=True, comment="Staff user id"
    )
    confirmed_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), nullable=True, comment="Staff user id"
    )
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    confirm_method: Mapped[str | None] = mapped_column(String(32), nullable=True)
    outside_flags: Mapped[list | None] = mapped_column(
        JSONB().with_variant(JSON(), "sqlite"), nullable=True, comment="Warnings in plain English"
    )

    # --- Derived Fields ---
    age_at_collection_days: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
        comment="Patient age in days at time of collection, derived from DOB",
    )

    # Relationships
    patient: Mapped["Patient"] = relationship(  # noqa: F821
        back_populates="cbc_reports",
    )

    def __repr__(self) -> str:
        return (
            f"<CBCReport(id={self.id}, patient_id={self.patient_id}, "
            f"collected_at={self.collected_at}, status={self.status.value})>"
        )
