"""Patient API endpoints — Identity Layer."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth import CurrentUser, log_access
from app.database import get_db
from app.schemas.patient import PatientCreate, PatientListResponse, PatientResponse
from app.services import patient_service

router = APIRouter(prefix="/patients", tags=["patients"])


@router.post("/", response_model=PatientResponse, status_code=201)
async def create_patient(
    data: PatientCreate,
    db: AsyncSession = Depends(get_db),
) -> PatientResponse:
    """Register a new patient."""
    try:
        patient = await patient_service.create_patient(db, data)
        return PatientResponse.model_validate(patient)
    except ValueError as e:
        raise HTTPException(status_code=409, detail=str(e)) from e


@router.get("/{patient_id}", response_model=PatientResponse)
async def get_patient(
    patient_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> PatientResponse:
    """Get a patient by ID."""
    patient = await patient_service.get_patient(db, patient_id)
    await log_access(db, user, "view_patient", "patient", str(patient_id), request)
    if patient is None:
        raise HTTPException(status_code=404, detail="Patient not found")
    return PatientResponse.model_validate(patient)


@router.get("/", response_model=PatientListResponse)
async def list_patients(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, description="Search by MRN"),
    *,
    request: Request,
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> PatientListResponse:
    """List patients with pagination."""
    await log_access(
        db, user, "search_patients" if search else "list_patients", "patient", "", request
    )
    patients, total = await patient_service.list_patients(db, page, page_size, search=search)
    return PatientListResponse(
        items=[PatientResponse.model_validate(p) for p in patients],
        total=total,
        page=page,
        page_size=page_size,
    )
