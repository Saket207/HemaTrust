import uuid
from datetime import UTC, datetime
from enum import Enum
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import JSON

from app.models.base import Base

if TYPE_CHECKING:
    from app.models.cbc_report import CBCReport
    from app.models.patient import Patient
    from app.models.verification import VerificationResult


class AuditEventStatus(str, Enum):
    PENDING = "PENDING"
    SUBMITTED = "SUBMITTED"
    CONFIRMED = "CONFIRMED"
    FAILED = "FAILED"
    RETRYING = "RETRYING"


class AuditPathwayCategory(str, Enum):
    ESTABLISHED_BASELINE_PROCEED = "ESTABLISHED_BASELINE_PROCEED"
    ESTABLISHED_BASELINE_REVIEW = "ESTABLISHED_BASELINE_REVIEW"
    ESTABLISHED_BASELINE_MISMATCH = "ESTABLISHED_BASELINE_MISMATCH"
    FIRST_SAMPLE_BASELINE_ESTABLISHING = "FIRST_SAMPLE_BASELINE_ESTABLISHING"
    CONFOUND_FLAGGED = "CONFOUND_FLAGGED"
    STALE_BASELINE_REDUCED_CONFIDENCE = "STALE_BASELINE_REDUCED_CONFIDENCE"
    EMERGENCY_OVERRIDE = "EMERGENCY_OVERRIDE"
    OUTSIDE_REPORT_ADDED = "OUTSIDE_REPORT_ADDED"
    OUTSIDE_REPORT_CONFIRMED = "OUTSIDE_REPORT_CONFIRMED"
    OUTSIDE_REPORT_REJECTED = "OUTSIDE_REPORT_REJECTED"


class BlockchainAuditEvent(Base):
    """Immutable off-chain log of blockchain-anchored verification events.

    Tracks transaction status, block confirmations, and links the off-chain
    canonical verification record with the on-chain SHA-256 cryptographic proof.
    """

    __tablename__ = "blockchain_audit_events"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    verification_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("verification_results.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    report_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("cbc_reports.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    patient_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("patients.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # On-chain identifiers (bytes32 hex format: 0x...)
    event_id_hex: Mapped[str] = mapped_column(String(66), unique=True, nullable=False, index=True)
    sample_ref_hex: Mapped[str] = mapped_column(String(66), nullable=False, index=True)
    report_hash_hex: Mapped[str] = mapped_column(String(66), nullable=False, index=True)

    # Pathway and Model Metadata
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    pathway: Mapped[AuditPathwayCategory] = mapped_column(String(64), nullable=False)
    model_version: Mapped[str] = mapped_column(String(64), nullable=False)
    score: Mapped[float | None] = mapped_column(Float, nullable=True)
    has_score: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    # Canonical Payload (Zero PII, deterministic JSON)
    canonical_payload: Mapped[dict] = mapped_column(
        JSONB().with_variant(JSON(), "sqlite"),
        nullable=False,
    )

    # Blockchain Transaction Metadata
    status: Mapped[AuditEventStatus] = mapped_column(
        String(32),
        default=AuditEventStatus.PENDING,
        nullable=False,
        index=True,
    )
    tx_hash: Mapped[str | None] = mapped_column(String(66), nullable=True, index=True)
    block_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    network: Mapped[str] = mapped_column(String(32), default="hardhat_local", nullable=False)
    contract_address: Mapped[str | None] = mapped_column(String(42), nullable=True)
    actor_address: Mapped[str | None] = mapped_column(String(42), nullable=True)
    actor_role: Mapped[str] = mapped_column(String(32), default="SYSTEM_WORKER", nullable=False)

    # Retry and Error Handling
    retry_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        nullable=False,
    )
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Relationships
    verification: Mapped["VerificationResult | None"] = relationship(
        "VerificationResult",
        lazy="selectin",
    )
    report: Mapped["CBCReport | None"] = relationship(
        "CBCReport",
        lazy="selectin",
    )
    patient: Mapped["Patient"] = relationship(
        "Patient",
        lazy="selectin",
    )

    def __repr__(self) -> str:
        return (
            f"<BlockchainAuditEvent(id={self.id}, event_id={self.event_id_hex[:10]}..., "
            f"pathway={self.pathway}, status={self.status}, tx={self.tx_hash})>"
        )
