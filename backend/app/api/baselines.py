"""Baseline API endpoints — Biological Profile Layer (computed summary)."""

import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.schemas.baseline import BaselineResponse
from app.services import baseline_service

router = APIRouter(prefix="/baselines", tags=["baselines"])


@router.get("/patient/{patient_id}", response_model=BaselineResponse)
async def get_baseline(
    patient_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> BaselineResponse:
    """Get the current biological baseline for a patient.

    Returns the baseline status (NOT_ESTABLISHED / PARTIAL / ESTABLISHED),
    confidence level, staleness flag, and per-parameter statistics.
    Used by the frontend to greet first-time patients correctly.
    """
    baseline = await baseline_service.get_baseline(db, patient_id)
    if baseline is None:
        raise HTTPException(
            status_code=404,
            detail="No baseline found for this patient. Ingest at least one report first.",
        )
    return BaselineResponse.model_validate(baseline)


@router.post("/patient/{patient_id}/recompute", response_model=BaselineResponse)
async def recompute_baseline(
    patient_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> BaselineResponse:
    """Force recomputation of a patient's biological baseline.

    Normally baselines are auto-recomputed on report ingestion.
    Use this endpoint after marking reports as ENTERED_IN_ERROR or
    when baseline parameters change.
    """
    baseline = await baseline_service.recompute_baseline(db, patient_id)
    return BaselineResponse.model_validate(baseline)
