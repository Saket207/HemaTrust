"""Pydantic schemas for Patient API requests and responses."""

import uuid
from datetime import date, datetime

from pydantic import BaseModel, Field

from app.models.patient import PatientSex, PatientSource


class PatientCreate(BaseModel):
    """Request schema for creating a new patient."""

    mrn: str | None = Field(
        default=None,
        min_length=1,
        max_length=50,
        description="Leave out to get the next free number. Fixed after saving.",
    )
    date_of_birth: date = Field(..., description="Patient date of birth")
    sex: PatientSex = Field(..., description="Biological sex (affects reference ranges)")
    source: PatientSource = Field(
        default=PatientSource.LOCAL,
        description="How this patient record was created",
    )
    is_demo: bool = Field(
        default=False,
        description="True if record belongs to pre-generated demo dataset",
    )


class PatientResponse(BaseModel):
    """Response schema for patient data."""

    model_config = {"from_attributes": True}

    id: uuid.UUID
    mrn: str
    date_of_birth: date
    sex: PatientSex
    source: PatientSource
    is_active: bool
    is_demo: bool
    created_at: datetime
    updated_at: datetime


class PatientListResponse(BaseModel):
    """Paginated list of patients."""

    items: list[PatientResponse]
    total: int
    page: int
    page_size: int
