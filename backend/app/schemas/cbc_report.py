"""Pydantic schemas for CBC Report API requests and responses."""

import uuid
from datetime import UTC, date, datetime, timedelta

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.cbc_report import PregnancyStatus, ReportSource, ReportStatus


class CBCReportCreate(BaseModel):
    """Request schema for ingesting a new CBC report.

    All CBC parameters are optional to accommodate incomplete analyzer data.
    Validation ensures physiological plausibility where values are provided.
    """

    patient_id: uuid.UUID = Field(..., description="Patient this report belongs to")

    # CBC parameters (optional — noisy data may have missing values)
    hemoglobin: float | None = Field(None, description="Hemoglobin in g/dL")
    wbc: float | None = Field(None, description="White Blood Cells in ×10³/µL")
    rbc: float | None = Field(None, description="Red Blood Cells in ×10⁶/µL")
    mcv: float | None = Field(None, description="Mean Corpuscular Volume in fL")
    mch: float | None = Field(
        None, description="Mean Corpuscular Hemoglobin in pg (auto-derived if omitted)"
    )
    rdw: float | None = Field(None, description="Red cell Distribution Width in %")
    platelets: float | None = Field(None, description="Platelets in ×10³/µL")

    # Instrument & timing
    analyzer_id: str | None = Field(None, max_length=100)
    collected_at: datetime = Field(..., description="When the blood was drawn (UTC)")
    received_at: datetime | None = Field(None, description="When the lab received the sample")
    source: ReportSource = Field(default=ReportSource.ANALYZER)

    # Clinical context
    recent_transfusion: bool | None = Field(None)
    transfusion_date: date | None = Field(None)
    pregnancy_status: PregnancyStatus = Field(default=PregnancyStatus.UNKNOWN)
    clinical_flags: list[str] = Field(
        default_factory=list,
        description=(
            "Recorded events that change blood values: CHEMOTHERAPY, ACUTE_BLEEDING, SURGERY, "
            "IRON_THERAPY, B12_FOLATE_THERAPY, INFECTION_OR_SEPSIS, DIALYSIS_OR_IV_FLUIDS"
        ),
    )
    is_demo: bool = Field(
        default=False,
        description="True if report belongs to pre-generated demo dataset",
    )

    @field_validator("clinical_flags")
    @classmethod
    def validate_flags(cls, v: list[str]) -> list[str]:
        from ml.engine.likelihood import CLINICAL_FLAGS

        cleaned = sorted({f.strip().upper() for f in v if f and f.strip()})
        bad = [f for f in cleaned if f not in CLINICAL_FLAGS]
        if bad:
            raise ValueError(f"Unknown clinical flag(s): {bad}. Allowed: {sorted(CLINICAL_FLAGS)}")
        return cleaned

    @model_validator(mode="after")
    def validate_times(self) -> "CBCReportCreate":
        """Blood cannot be drawn in the future, or received before it was drawn."""
        collected = (
            self.collected_at if self.collected_at.tzinfo else self.collected_at.replace(tzinfo=UTC)
        )
        if collected > datetime.now(UTC) + timedelta(hours=1):
            raise ValueError("collected_at is in the future")
        if self.received_at is not None:
            received = (
                self.received_at
                if self.received_at.tzinfo
                else self.received_at.replace(tzinfo=UTC)
            )
            if received < collected:
                raise ValueError("received_at is before collected_at")
        return self

    @model_validator(mode="after")
    def validate_clinical_context(self) -> "CBCReportCreate":
        """Ensure transfusion_date is set when recent_transfusion is True."""
        if self.recent_transfusion is True and self.transfusion_date is None:
            raise ValueError("transfusion_date is required when recent_transfusion is True")
        return self

    @model_validator(mode="after")
    def derive_mch_if_possible(self) -> "CBCReportCreate":
        """Auto-derive MCH from Hemoglobin and RBC if not explicitly provided."""
        if (
            self.mch is None
            and self.hemoglobin is not None
            and self.rbc is not None
            and self.rbc > 0
        ):
            self.mch = round(self.hemoglobin * 10 / self.rbc, 2)
        return self


class CBCReportResponse(BaseModel):
    """Response schema for a CBC report."""

    model_config = {"from_attributes": True}

    id: uuid.UUID
    patient_id: uuid.UUID
    hemoglobin: float | None
    wbc: float | None
    rbc: float | None
    mcv: float | None
    mch: float | None
    rdw: float | None
    platelets: float | None
    analyzer_id: str | None
    collected_at: datetime
    received_at: datetime | None
    source: ReportSource
    status: ReportStatus
    recent_transfusion: bool | None
    transfusion_date: date | None
    pregnancy_status: PregnancyStatus
    clinical_flags: list[str] | None = None
    age_at_collection_days: int | None
    is_demo: bool
    created_at: datetime


class CBCReportListResponse(BaseModel):
    """Paginated list of CBC reports."""

    items: list[CBCReportResponse]
    total: int
    page: int
    page_size: int
