"""Old reports from another lab. They can raise a warning, but never clear a tube."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth import CurrentUser, log_access
from app.database import get_db
from app.schemas.outside_report import OutsideReport, OutsideReportCreate, OutsideReportDecision
from app.services import outside_report_service as service

router = APIRouter(prefix="/outside-reports", tags=["outside-reports"])


@router.post("/", response_model=OutsideReport, status_code=201)
async def add_outside_report(
    data: OutsideReportCreate,
    request: Request,
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> OutsideReport:
    """Save an old report as UNCONFIRMED."""
    try:
        report = await service.add_outside_report(db, data, uuid.UUID(user.id))
    except service.OutsideReportError as e:
        raise HTTPException(status_code=e.status_code, detail=e.message) from e
    await log_access(db, user, "add_outside_report", "cbc_report", str(report.id), request)
    return (await service.to_answers(db, [report]))[0]


@router.get("/patient/{patient_id}", response_model=list[OutsideReport])
async def list_outside_reports(
    patient_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[OutsideReport]:
    """All old reports of a patient, newest first."""
    try:
        reports = await service.list_outside_reports(db, patient_id)
    except service.OutsideReportError as e:
        raise HTTPException(status_code=e.status_code, detail=e.message) from e
    await log_access(db, user, "view_outside_reports", "patient", str(patient_id), request)
    return await service.to_answers(db, reports)


@router.post("/{report_id}/confirm", response_model=OutsideReport)
async def confirm_outside_report(
    report_id: uuid.UUID,
    data: OutsideReportDecision,
    request: Request,
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> OutsideReport:
    """Confirm or reject. It must be another person than the one who added the report."""
    try:
        report = await service.decide_outside_report(db, report_id, data, uuid.UUID(user.id))
    except service.OutsideReportError as e:
        raise HTTPException(status_code=e.status_code, detail=e.message) from e
    action = f"{data.decision.lower()}_outside_report"
    await log_access(db, user, action, "cbc_report", str(report.id), request)
    return (await service.to_answers(db, [report]))[0]
