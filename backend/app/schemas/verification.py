"""Pydantic schemas for Verification API requests and responses."""

import uuid
from datetime import datetime
from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.models.baseline import ConfidenceLevel
from app.models.verification import RoutingDecision, VerificationOutputType


class VerificationExplanationSchema(BaseModel):
    observed_evidence: str
    model_inference: str
    clinical_guidance: str


class ParameterBreakdownItem(BaseModel):
    delta: float | None = None
    z_score: float | None = None
    percent_change: float | None = None
    baseline_mean: float | None = None
    baseline_std: float | None = None
    current_value: float | None = None


class VerificationResponse(BaseModel):
    """Full decision-support verification result schema."""

    model_config = {"from_attributes": True}

    id: uuid.UUID
    report_id: uuid.UUID
    patient_id: uuid.UUID
    baseline_id: uuid.UUID | None
    output_type: VerificationOutputType
    routing_decision: RoutingDecision
    consistency_score: float | None = Field(
        None, description="Match / consistency score 0-100% (None for first-time establishing)"
    )
    rule_score: float | None = Field(None, description="Rule-based score 0-100%")
    ml_score: float | None = Field(None, description="ML anomaly detector score 0-100%")
    confidence_level: ConfidenceLevel | None = None
    parameter_breakdown: dict[str, Any] | None = None
    explanation: dict[str, Any] | None = None
    confound_factors: dict[str, Any] | None = None
    is_reviewed: bool
    reviewer_notes: str | None = None
    reviewed_at: datetime | None = None
    created_at: datetime


class ReviewVerificationRequest(BaseModel):
    """Request schema for clinician review notes."""

    reviewer_notes: str = Field(..., min_length=2, max_length=1000)


class VerificationQueueItem(BaseModel):
    """Summarized verification result for clinical queue dashboard."""

    verification_id: uuid.UUID
    report_id: uuid.UUID
    patient_id: uuid.UUID
    patient_mrn: str
    patient_sex: str
    output_type: VerificationOutputType
    routing_decision: RoutingDecision
    consistency_score: float | None
    confidence_level: ConfidenceLevel | None
    has_score: bool
    is_first_sample: bool
    is_confound_present: bool
    is_stale: bool
    is_reviewed: bool
    is_demo: bool = False
    collected_at: datetime
    created_at: datetime
    sample_ref_hex: str
    notes_summary: str | None = None


class CaseDetailResponse(BaseModel):
    """Complete multi-dimensional case detail for the 6 distinct UI states."""

    verification: VerificationResponse
    patient: dict[str, Any]
    current_report: dict[str, Any]
    baseline: dict[str, Any] | None = None
    historical_reports: list[dict[str, Any]] = Field(default_factory=list)
    audit_event: dict[str, Any] | None = None
    history_basis: Literal["NONE", "IN_HOUSE", "OUTSIDE_ONLY", "MIXED"] = "NONE"
    outside_reports_used: int = 0
    outside_result: Literal["FITS", "DOES_NOT_FIT"] | None = None
    ui_state_category: str = Field(
        ...,
        description="ESTABLISHED_NORMAL | ESTABLISHED_MISMATCH | FIRST_TIME_ESTABLISHING | SPARSE_LOW_CONFIDENCE | CONFOUND_PRESENT | STALE_BASELINE | EXTERNAL_TRANSFER",
    )


class ClinicalReviewActionType(str, Enum):
    APPROVE = "APPROVE"
    FLAG_FOR_REVIEW = "FLAG_FOR_REVIEW"
    REJECT = "REJECT"
    OVERRIDE = "OVERRIDE"


class ReviewerActionRequest(BaseModel):
    """Reviewer action submission with mandatory clinical reason."""

    action: ClinicalReviewActionType
    reason: str = Field(
        ..., min_length=5, max_length=1000, description="Mandatory clinical justification"
    )
    actor_address: str | None = Field(None, description="Optional connected MetaMask address")
