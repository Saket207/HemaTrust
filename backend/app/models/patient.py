"""Patient model — Identity Layer.

This is the top-level identity record. It contains ONLY identity information,
never biological data or verification results. The MRN is facility-specific;
the UUID `id` is used as the pseudonymous reference in all downstream layers
(biological profile, verification, blockchain audit).
"""

import enum
from datetime import UTC, datetime

from sqlalchemy import Boolean, Date, DateTime, Enum, String, false, func
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.models.base import Base, TimestampMixin


class PatientSex(str, enum.Enum):
    """Biological sex — affects reference ranges for CBC parameters."""

    MALE = "MALE"
    FEMALE = "FEMALE"
    UNKNOWN = "UNKNOWN"


class PatientSource(str, enum.Enum):
    """How this patient record was created.

    LOCAL: Registered at this facility (will build local history).
    TRANSFER: Transferred from another facility (may have no local history).
    EXTERNAL: Results received from an external lab.
    """

    LOCAL = "LOCAL"
    TRANSFER = "TRANSFER"
    EXTERNAL = "EXTERNAL"


class Patient(TimestampMixin, Base):
    __tablename__ = "patients"

    mrn: Mapped[str] = mapped_column(
        String(50),
        unique=True,
        nullable=False,
        index=True,
        comment="Facility-specific Medical Record Number",
    )
    date_of_birth: Mapped[datetime] = mapped_column(
        Date,
        nullable=False,
    )
    sex: Mapped[PatientSex] = mapped_column(
        Enum(PatientSex, name="patient_sex"),
        nullable=False,
    )
    source: Mapped[PatientSource] = mapped_column(
        Enum(PatientSource, name="patient_source"),
        nullable=False,
        default=PatientSource.LOCAL,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        nullable=False,
        comment="Soft delete flag — clinical records are never hard-deleted",
    )
    is_demo: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default=false(),
        nullable=False,
        comment="True if record belongs to pre-generated synthetic demo dataset",
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
        server_default=func.now(),
        nullable=False,
    )

    # Relationships
    cbc_reports: Mapped[list["CBCReport"]] = relationship(  # noqa: F821
        back_populates="patient",
        lazy="selectin",
        order_by="CBCReport.collected_at.desc()",
    )
    baseline: Mapped["BiologicalBaseline | None"] = relationship(  # noqa: F821
        back_populates="patient",
        lazy="selectin",
        uselist=False,
    )

    @validates("mrn")
    def _mrn_is_fixed(self, _key: str, value: str) -> str:
        """A patient keeps one number for life. Changing it would move blood results to another name."""
        if self.mrn is not None and value != self.mrn:
            raise ValueError("The patient number cannot be changed")
        return value

    def __repr__(self) -> str:
        return f"<Patient(id={self.id}, mrn={self.mrn}, sex={self.sex.value})>"
