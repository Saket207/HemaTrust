"""Biological Baseline model — Biological Profile Layer (computed summary).

One active baseline per patient. Recomputed whenever a new CBC report is ingested.
Stores rolling-window statistics used by the verification engine (Phase 2+) to
determine whether a new sample is consistent with the patient's history.

Status transitions:
  NOT_ESTABLISHED → (1+ reports) → PARTIAL → (3+ reports) → ESTABLISHED

Staleness detection: if `newest_report_date` is more than `BASELINE_STALENESS_DAYS`
ago, `is_stale` is set to True, signaling that the baseline may no longer represent
the patient's current biological state.
"""

import enum
import uuid
from datetime import UTC, datetime

from sqlalchemy import JSON, Boolean, DateTime, Enum, ForeignKey, Integer, Uuid, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class BaselineStatus(str, enum.Enum):
    """Progression of baseline establishment."""

    NOT_ESTABLISHED = "NOT_ESTABLISHED"
    PARTIAL = "PARTIAL"
    ESTABLISHED = "ESTABLISHED"


class ConfidenceLevel(str, enum.Enum):
    """Confidence in the baseline's representativeness.

    LOW: Few samples or narrow time window.
    MEDIUM: Moderate samples, baseline is usable but may not capture full variation.
    HIGH: Sufficient samples across a meaningful time span.
    """

    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"


class BiologicalBaseline(TimestampMixin, Base):
    __tablename__ = "biological_baselines"

    patient_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("patients.id", ondelete="RESTRICT"),
        nullable=False,
        unique=True,
        index=True,
        comment="One active baseline per patient",
    )

    status: Mapped[BaselineStatus] = mapped_column(
        Enum(BaselineStatus, name="baseline_status"),
        nullable=False,
        default=BaselineStatus.NOT_ESTABLISHED,
    )
    confidence_level: Mapped[ConfidenceLevel | None] = mapped_column(
        Enum(ConfidenceLevel, name="confidence_level"),
        nullable=True,
        default=None,
        comment="None when NOT_ESTABLISHED",
    )
    sample_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
    )

    # Per-parameter statistics: mean, std, min, max, median, last_value, trend
    parameter_stats: Mapped[dict | None] = mapped_column(
        JSONB().with_variant(JSON(), "sqlite"),
        nullable=True,
        default=None,
        comment="Per-parameter computed statistics (see schema docs for structure)",
    )

    # Window configuration: which reports were used, exclusions, etc.
    window_config: Mapped[dict | None] = mapped_column(
        JSONB().with_variant(JSON(), "sqlite"),
        nullable=True,
        default=None,
        comment="Window type, report IDs used, exclusion reasons",
    )

    # Temporal bounds of the data window
    oldest_report_date: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    newest_report_date: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    is_stale: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        comment="True if newest report is older than staleness threshold",
    )

    last_updated: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
        server_default=func.now(),
        nullable=False,
    )

    # Relationships
    patient: Mapped["Patient"] = relationship(  # noqa: F821
        back_populates="baseline",
    )

    def __repr__(self) -> str:
        return (
            f"<BiologicalBaseline(id={self.id}, patient_id={self.patient_id}, "
            f"status={self.status.value}, samples={self.sample_count})>"
        )
