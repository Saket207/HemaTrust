"""Patient service — CRUD operations for the Identity Layer."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.logging_config import get_logger
from app.models.patient import Patient
from app.schemas.patient import PatientCreate

logger = get_logger(__name__)


NUMBER_PREFIX = "HT-"


async def next_patient_number(db: AsyncSession) -> str:
    """The next number in the row HT-000001, HT-000002, ... Patients are never deleted, so no number comes twice."""
    result = await db.execute(select(Patient.mrn).where(Patient.mrn.like(f"{NUMBER_PREFIX}%")))
    used = [int(m[len(NUMBER_PREFIX) :]) for m in result.scalars() if m[len(NUMBER_PREFIX) :].isdecimal()]
    return f"{NUMBER_PREFIX}{max(used, default=0) + 1:06d}"


async def create_patient(db: AsyncSession, data: PatientCreate) -> Patient:
    """Create a new patient record. Without an MRN, the patient gets the next free number.

    Raises ValueError if MRN already exists.
    """
    if data.mrn is None:
        # Two people can save at the same moment. The unique rule in the database stops the second one,
        # and it then takes the next number.
        for _ in range(5):
            try:
                async with db.begin_nested():
                    return await _add(db, data, await next_patient_number(db))
            except IntegrityError:
                continue
        raise ValueError("No free patient number was found. Please try again")

    existing = await db.execute(select(Patient).where(Patient.mrn == data.mrn))
    if existing.scalar_one_or_none() is not None:
        raise ValueError(f"Patient with MRN '{data.mrn}' already exists")
    return await _add(db, data, data.mrn)


async def _add(db: AsyncSession, data: PatientCreate, mrn: str) -> Patient:
    patient = Patient(
        mrn=mrn,
        date_of_birth=data.date_of_birth,
        sex=data.sex,
        source=data.source,
        is_demo=data.is_demo,
    )
    db.add(patient)
    await db.flush()  # Populate id and defaults

    logger.info(
        "patient_created",
        patient_id=str(patient.id),
        source=patient.source.value,
    )
    return patient


async def get_patient(db: AsyncSession, patient_id: uuid.UUID) -> Patient | None:
    """Retrieve a patient by ID."""
    result = await db.execute(select(Patient).where(Patient.id == patient_id))
    return result.scalar_one_or_none()


async def get_patient_by_mrn(db: AsyncSession, mrn: str) -> Patient | None:
    """Retrieve a patient by MRN."""
    result = await db.execute(select(Patient).where(Patient.mrn == mrn))
    return result.scalar_one_or_none()


async def list_patients(
    db: AsyncSession,
    page: int = 1,
    page_size: int = 20,
    active_only: bool = True,
    search: str | None = None,
) -> tuple[list[Patient], int]:
    """List patients with pagination.

    Returns (patients, total_count).
    """
    query = select(Patient)
    count_query = select(func.count()).select_from(Patient)

    if active_only:
        query = query.where(Patient.is_active.is_(True))
        count_query = count_query.where(Patient.is_active.is_(True))

    if search:
        search_pattern = f"%{search.strip()}%"
        query = query.where(Patient.mrn.ilike(search_pattern))
        count_query = count_query.where(Patient.mrn.ilike(search_pattern))

    # Get total count
    total_result = await db.execute(count_query)
    total = total_result.scalar_one()

    # Get page
    offset = (page - 1) * page_size
    query = query.order_by(Patient.created_at.desc()).offset(offset).limit(page_size)
    result = await db.execute(query)
    patients = list(result.scalars().all())

    return patients, total
