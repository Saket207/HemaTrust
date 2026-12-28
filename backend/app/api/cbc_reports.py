"""CBC Report API endpoints — Biological Profile Layer (ingestion)."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.schemas.cbc_report import CBCReportCreate, CBCReportListResponse, CBCReportResponse
from app.services import ingestion_service

router = APIRouter(prefix="/cbc-reports", tags=["cbc-reports"])


@router.post("/", response_model=CBCReportResponse, status_code=201)
async def ingest_report(
    data: CBCReportCreate,
    db: AsyncSession = Depends(get_db),
) -> CBCReportResponse:
    """Ingest a new CBC report.

    Automatically triggers baseline recomputation for the patient.
    """
    try:
        report = await ingestion_service.ingest_report(db, data)
        return CBCReportResponse.model_validate(report)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.post("/ingest-and-verify")
async def ingest_and_verify_report(
    data: CBCReportCreate,
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Ingest a new CBC report and run it through the full verification pipeline immediately."""
    from app.schemas.verification import VerificationResponse
    from app.services import verification_service

    try:
        report = await ingestion_service.ingest_report(db, data)
        verification = await verification_service.verify_report(db, report.id)
        await db.commit()
        return {
            "report": CBCReportResponse.model_validate(report),
            "verification": VerificationResponse.model_validate(verification),
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.get("/{report_id}", response_model=CBCReportResponse)
async def get_report(
    report_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> CBCReportResponse:
    """Get a specific CBC report by ID."""
    report = await ingestion_service.get_report(db, report_id)
    if report is None:
        raise HTTPException(status_code=404, detail="CBC report not found")
    return CBCReportResponse.model_validate(report)


@router.get("/patient/{patient_id}", response_model=CBCReportListResponse)
async def list_patient_reports(
    patient_id: uuid.UUID,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> CBCReportListResponse:
    """List all CBC reports for a patient, ordered by collection date (newest first)."""
    reports, total = await ingestion_service.list_patient_reports(db, patient_id, page, page_size)
    return CBCReportListResponse(
        items=[CBCReportResponse.model_validate(r) for r in reports],
        total=total,
        page=page,
        page_size=page_size,
    )
