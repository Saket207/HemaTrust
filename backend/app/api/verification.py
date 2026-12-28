"""Verification API endpoints — Decision-Support Layer."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth import CurrentUser, log_access, require_permission, require_role
from app.database import get_db
from app.schemas.auth import UserProfile, UserRole
from app.schemas.verification import (
    CaseDetailResponse,
    ReviewerActionRequest,
    ReviewVerificationRequest,
    VerificationQueueItem,
    VerificationResponse,
)
from app.services import verification_service

router = APIRouter(prefix="/verification", tags=["verification"])


@router.get("/queue", response_model=list[VerificationQueueItem])
async def get_verification_queue(
    unreviewed_only: bool = False,
    data_source: str = "ALL",
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
) -> list[VerificationQueueItem]:
    """Retrieve summarized verification records ordered by clinical risk severity."""
    items = await verification_service.get_verification_queue(
        db=db, unreviewed_only=unreviewed_only, data_source=data_source, limit=limit
    )
    return [VerificationQueueItem.model_validate(item) for item in items]


@router.get("/{verification_id}/case-detail", response_model=CaseDetailResponse)
async def get_case_detail(
    verification_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> CaseDetailResponse:
    """Retrieve complete multi-dimensional patient and sample context for Case Detail screen."""
    try:
        detail = await verification_service.get_case_detail(db, verification_id)
        await log_access(db, user, "view_case", "verification", str(verification_id), request)
        return CaseDetailResponse.model_validate(detail)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e


@router.post("/{verification_id}/action")
async def execute_reviewer_action(
    verification_id: uuid.UUID,
    data: ReviewerActionRequest,
    request: Request,
    current_user: UserProfile = Depends(require_role([UserRole.PATHOLOGIST, UserRole.ADMIN])),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Execute and record an authorized clinical review/override action."""
    try:
        res = await verification_service.execute_reviewer_action(
            db=db,
            verification_id=verification_id,
            action=data.action.value,
            reason=data.reason,
            actor_address=data.actor_address or current_user.wallet_address,
            actor_name=current_user.name,
        )
        await log_access(
            db,
            current_user,
            f"review_{data.action.value.lower()}",
            "verification",
            str(verification_id),
            request,
        )
        return res
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e


@router.post("/verify/{report_id}", response_model=VerificationResponse)
async def verify_report(
    report_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> VerificationResponse:
    """Run decision-support verification on a CBC report.

    Evaluates physiological delta matrix, ML anomaly detector, active confounds,
    and returns a structured 3-part plain-language explanation with routing decision.
    """
    try:
        result = await verification_service.verify_report(db, report_id)
        return VerificationResponse.model_validate(result)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e


@router.get("/report/{report_id}", response_model=VerificationResponse)
async def get_verification_for_report(
    report_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> VerificationResponse:
    """Retrieve existing verification result for a report."""
    result = await verification_service.get_verification_for_report(db, report_id)
    if result is None:
        raise HTTPException(
            status_code=404,
            detail="No verification result found for this report. Call /verify/{report_id} first.",
        )
    return VerificationResponse.model_validate(result)


@router.post("/{verification_id}/review", response_model=VerificationResponse)
async def add_reviewer_note(
    verification_id: uuid.UUID,
    data: ReviewVerificationRequest,
    _user: UserProfile = Depends(require_permission("verification:review")),
    db: AsyncSession = Depends(get_db),
) -> VerificationResponse:
    """Record clinical reviewer notes and mark verification as reviewed."""
    try:
        record = await verification_service.add_reviewer_note(
            db, verification_id, data.reviewer_notes
        )
        return VerificationResponse.model_validate(record)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
