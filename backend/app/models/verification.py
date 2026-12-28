"""Verification Result model — Verification Layer.

Stores the decision-support output for every evaluated CBC report.
Separates:
  1. Output Type: BASELINE_ESTABLISHING, PRELIMINARY_LOW_CONFIDENCE,
     ESTABLISHED_BASELINE_VERIFICATION, CONFOUND_ADJUSTED_VERIFICATION
  2. Scores: Composite consistency score (0-100%), rule score, ML anomaly score
  3. Routing Decision: PROCEED, FLAG_FOR_REVIEW, HARD_LOCK, BASELINE_ESTABLISHED
  4. Explainability: 3-part structured plain-language reasoning
  5. Audit Readiness: Foreign keys to report and baseline, ready for Phase 3 hashing
"""

import enum
import uuid
from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, Enum, Float, ForeignKey, String, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin
from app.models.baseline import ConfidenceLevel


class VerificationOutputType(str, enum.Enum):
    """Categorization of verification response."""

    BASELINE_ESTABLISHING = "BASELINE_ESTABLISHING"
    PRELIMINARY_LOW_CONFIDENCE = "PRELIMINARY_LOW_CONFIDENCE"
    ESTABLISHED_BASELINE_VERIFICATION = "ESTABLISHED_BASELINE_VERIFICATION"
    CONFOUND_ADJUSTED_VERIFICATION = "CONFOUND_ADJUSTED_VERIFICATION"


class RoutingDecision(str, enum.Enum):
    """System routing recommendation for clinical workflow."""

    PROCEED = "PROCEED"  # Sample biologically consistent with history
    FLAG_FOR_REVIEW = "FLAG_FOR_REVIEW"  # Borderline or confound requires clinical check
    HARD_LOCK = "HARD_LOCK"  # Severe mismatch / suspected WBIT, hard locked
    BASELINE_ESTABLISHED = "BASELINE_ESTABLISHED"  # First-time seed registered


class VerificationResult(TimestampMixin, Base):
    __tablename__ = "verification_results"

    report_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("cbc_reports.id", ondelete="RESTRICT"),
        nullable=False,
        unique=True,
        index=True,
        comment="CBC report being evaluated",
    )
    patient_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("patients.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    baseline_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("biological_baselines.id", ondelete="SET NULL"),
        nullable=True,
        comment="Baseline state used at time of verification",
    )

    output_type: Mapped[VerificationOutputType] = mapped_column(
        Enum(VerificationOutputType, name="verification_output_type"),
        nullable=False,
    )
    routing_decision: Mapped[RoutingDecision] = mapped_column(
        Enum(RoutingDecision, name="routing_decision"),
        nullable=False,
    )

    # Scores (None for BASELINE_ESTABLISHING)
    consistency_score: Mapped[float | None] = mapped_column(
        Float,
        nullable=True,
        comment="Overall consistency score 0-100% (None for first-time establishing)",
    )
    rule_score: Mapped[float | None] = mapped_column(
        Float,
        nullable=True,
        comment="Rule-based consistency subscore 0-100%",
    )
    ml_score: Mapped[float | None] = mapped_column(
        Float,
        nullable=True,
        comment="ML anomaly consistency subscore 0-100%",
    )
    confidence_level: Mapped[ConfidenceLevel | None] = mapped_column(
        Enum(ConfidenceLevel, name="confidence_level"),
        nullable=True,
    )

    # Structured details
    parameter_breakdown: Mapped[dict | None] = mapped_column(
        JSONB().with_variant(JSON(), "sqlite"),
        nullable=True,
        comment="Per-parameter deltas, Z-scores, and rule flags",
    )
    explanation: Mapped[dict | None] = mapped_column(
        JSONB().with_variant(JSON(), "sqlite"),
        nullable=True,
        comment="Structured 3-part explanation: observed_evidence, model_inference, clinical_guidance",
    )
    confound_factors: Mapped[dict | None] = mapped_column(
        JSONB().with_variant(JSON(), "sqlite"),
        nullable=True,
        comment="Active confound details and applied physiological expectation adjustments",
    )

    # Workflow & Reviewer feedback
    is_reviewed: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        nullable=False,
    )
    reviewer_notes: Mapped[str | None] = mapped_column(
        String(1000),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    # Relationships
    report: Mapped["CBCReport"] = relationship("CBCReport", lazy="selectin")  # noqa: F821
    patient: Mapped["Patient"] = relationship("Patient", lazy="selectin")  # noqa: F821
    baseline: Mapped["BiologicalBaseline | None"] = relationship(  # noqa: F821
        "BiologicalBaseline", lazy="selectin"
    )

    def __repr__(self) -> str:
        return (
            f"<VerificationResult(id={self.id}, report_id={self.report_id}, "
            f"type={self.output_type.value}, decision={self.routing_decision.value}, "
            f"score={self.consistency_score})>"
        )
