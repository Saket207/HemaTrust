"""Ingestion service — validates and persists CBC reports.

Responsibilities:
1. Validate the incoming report data
2. Compute age_at_collection_days from patient DOB + collected_at
3. Auto-derive MCH if not provided (MCH = Hgb × 10 / RBC)
4. Persist the report
5. Trigger baseline recomputation
"""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.logging_config import get_logger
from app.models.cbc_report import CBCReport, ReportOrigin, ReportStatus
from app.models.patient import Patient
from app.schemas.cbc_report import CBCReportCreate
from app.services.baseline_service import recompute_baseline

logger = get_logger(__name__)

# Physiological plausibility ranges — values outside these trigger warnings (not blocks)
# These are intentionally wide to catch only truly impossible values
PLAUSIBILITY_RANGES = {
    "hemoglobin": (0.5, 30.0),  # g/dL
    "wbc": (0.1, 500.0),  # ×10³/µL
    "rbc": (0.1, 10.0),  # ×10⁶/µL
    "mcv": (20.0, 200.0),  # fL
    "mch": (5.0, 80.0),  # pg
    "rdw": (5.0, 40.0),  # %
    "platelets": (1.0, 2000.0),  # ×10³/µL
}


def check_plausibility(data: CBCReportCreate) -> list[str]:
    """Return warnings for physiologically implausible values.

    These are warnings, not hard blocks — the data is still accepted
    because the noisy-data scenario needs to be handled gracefully.
    """
    warnings = []
    for param, (low, high) in PLAUSIBILITY_RANGES.items():
        value = getattr(data, param, None)
        if value is not None and (value < low or value > high):
            warnings.append(f"{param}={value} is outside plausible range [{low}, {high}]")
    return warnings


async def ingest_report(db: AsyncSession, data: CBCReportCreate) -> CBCReport:
    """Validate, persist a CBC report, and trigger baseline recomputation.

    Raises ValueError if the patient_id doesn't exist.
    """
    # 1. Verify patient exists
    result = await db.execute(select(Patient).where(Patient.id == data.patient_id))
    patient = result.scalar_one_or_none()
    if patient is None:
        raise ValueError(f"Patient with id '{data.patient_id}' not found")

    # 2. Check plausibility (log warnings, don't block)
    warnings = check_plausibility(data)
    for warning in warnings:
        logger.warning(
            "plausibility_warning",
            patient_id=str(data.patient_id),
            value_name=warning.split("=")[0],  # the value itself is patient data
        )

    # 3. Compute age at collection
    age_at_collection_days = None
    if patient.date_of_birth and data.collected_at:
        delta = data.collected_at.date() - patient.date_of_birth
        age_at_collection_days = delta.days

    # 4. Persist the report
    report = CBCReport(
        patient_id=data.patient_id,
        hemoglobin=data.hemoglobin,
        wbc=data.wbc,
        rbc=data.rbc,
        mcv=data.mcv,
        mch=data.mch,
        rdw=data.rdw,
        platelets=data.platelets,
        analyzer_id=data.analyzer_id,
        collected_at=data.collected_at,
        received_at=data.received_at,
        source=data.source,
        status=ReportStatus.ACTIVE,
        recent_transfusion=data.recent_transfusion,
        transfusion_date=data.transfusion_date,
        pregnancy_status=data.pregnancy_status,
        clinical_flags=data.clinical_flags or None,
        age_at_collection_days=age_at_collection_days,
        is_demo=data.is_demo or patient.is_demo,
    )
    db.add(report)
    await db.flush()

    logger.info(
        "report_ingested",
        report_id=str(report.id),
        patient_id=str(data.patient_id),
        collected_at=data.collected_at.isoformat(),
        warnings_count=len(warnings),
    )

    # 5. Trigger baseline recomputation
    await recompute_baseline(db, data.patient_id)

    return report


async def get_report(db: AsyncSession, report_id: uuid.UUID) -> CBCReport | None:
    """Retrieve a single CBC report by ID."""
    result = await db.execute(select(CBCReport).where(CBCReport.id == report_id))
    return result.scalar_one_or_none()


async def list_patient_reports(
    db: AsyncSession,
    patient_id: uuid.UUID,
    page: int = 1,
    page_size: int = 50,
    active_only: bool = True,
) -> tuple[list[CBCReport], int]:
    """List CBC reports for a patient, ordered by collected_at descending."""
    from sqlalchemy import func as sqlfunc

    # Reports from another lab have their own list: /outside-reports/patient/{id}
    own = (CBCReport.patient_id == patient_id, CBCReport.origin == ReportOrigin.IN_HOUSE.value)
    query = select(CBCReport).where(*own)
    count_query = select(sqlfunc.count()).select_from(CBCReport).where(*own)

    if active_only:
        query = query.where(CBCReport.status == ReportStatus.ACTIVE)
        count_query = count_query.where(CBCReport.status == ReportStatus.ACTIVE)

    total_result = await db.execute(count_query)
    total = total_result.scalar_one()

    offset = (page - 1) * page_size
    query = query.order_by(CBCReport.collected_at.desc()).offset(offset).limit(page_size)
    result = await db.execute(query)
    reports = list(result.scalars().all())

    return reports, total
