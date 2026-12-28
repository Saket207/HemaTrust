"""Request and answer formats for blood counts from another lab ("old reports")."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class OutsideReportCreate(BaseModel):
    patient_id: uuid.UUID
    collected_at: datetime = Field(..., description="When the blood was drawn")
    outside_lab_name: str = Field(..., min_length=1, max_length=120)
    outside_report_no: str = Field(..., min_length=1, max_length=80)
    document_sha256: str | None = Field(
        None,
        pattern=r"^[0-9a-fA-F]{64}$",
        description="Hash of the file, made in the browser. The file itself is never sent",
    )
    hemoglobin: float | None = None
    rbc: float | None = None
    mcv: float | None = None
    mch: float | None = None
    rdw: float | None = None
    wbc: float | None = None
    platelets: float | None = None

    @field_validator("outside_lab_name", "outside_report_no", mode="before")
    @classmethod
    def tidy_text(cls, v: object) -> object:
        return " ".join(v.split()) if isinstance(v, str) else v

    @field_validator("document_sha256")
    @classmethod
    def lower_hash(cls, v: str | None) -> str | None:
        return v.lower() if v else None


class OutsideReportDecision(BaseModel):
    decision: Literal["CONFIRMED", "REJECTED"]
    method: Literal["PHONE", "WEBSITE_OR_QR", "PAPER_ORIGINAL"] | None = Field(
        None, description="How the other lab was asked. Needed for CONFIRMED"
    )


class OutsideReport(BaseModel):
    id: uuid.UUID
    patient_id: uuid.UUID
    collected_at: datetime
    outside_lab_name: str
    outside_report_no: str
    document_sha256: str | None
    outside_status: Literal["UNCONFIRMED", "CONFIRMED", "REJECTED"]
    added_by_name: str | None
    confirmed_by_name: str | None
    confirmed_at: datetime | None
    confirm_method: str | None
    flags: list[str]
    values: dict[str, float | None]
    created_at: datetime
