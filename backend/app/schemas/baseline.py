"""Pydantic schemas for Biological Baseline API responses.

Baselines are system-computed, never user-submitted, so there is
no 'create' schema — only response schemas.
"""

import uuid
from datetime import datetime

from pydantic import BaseModel

from app.models.baseline import BaselineStatus, ConfidenceLevel


class ParameterStatsDetail(BaseModel):
    """Statistics for a single CBC parameter within the baseline."""

    mean: float
    std: float
    min: float
    max: float
    median: float
    count: int
    last_value: float
    trend: str  # "stable", "increasing", "decreasing"


class BaselineResponse(BaseModel):
    """Response schema for a patient's biological baseline."""

    model_config = {"from_attributes": True}

    id: uuid.UUID
    patient_id: uuid.UUID
    status: BaselineStatus
    confidence_level: ConfidenceLevel | None
    sample_count: int
    parameter_stats: dict | None
    window_config: dict | None
    oldest_report_date: datetime | None
    newest_report_date: datetime | None
    is_stale: bool
    last_updated: datetime
    created_at: datetime
