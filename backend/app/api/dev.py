"""Development-only endpoints. Only available when ENVIRONMENT=development."""

import contextlib
import json
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.logging_config import get_logger
from app.models.cbc_report import PregnancyStatus, ReportSource
from app.models.patient import PatientSex, PatientSource
from app.schemas.cbc_report import CBCReportCreate
from app.schemas.patient import PatientCreate
from app.services import ingestion_service, patient_service

logger = get_logger(__name__)

router = APIRouter(prefix="/dev", tags=["dev"])


@router.post("/seed")
async def seed_database(
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Load synthetic data into the database.

    Only available in development environment.
    Reads from ml/generated/patients.json and ml/generated/reports.json.
    """
    if not settings.is_development:
        raise HTTPException(status_code=403, detail="Only available in development")

    # Look for generated data in common locations
    possible_paths = [
        Path("/ml/generated"),  # Docker mount
        Path("../ml/generated"),  # Local relative
        Path(__file__).resolve().parents[3] / "ml" / "generated",  # Project root
    ]

    data_dir = None
    for p in possible_paths:
        if p.exists() and (p / "patients.json").exists():
            data_dir = p
            break

    if data_dir is None:
        raise HTTPException(
            status_code=404,
            detail="Synthetic data not found. Run the generator first: "
            "python -m ml.synthetic_data.cli generate",
        )

    # Load data
    with open(data_dir / "patients.json") as f:
        patients_data = json.load(f)
    with open(data_dir / "reports.json") as f:
        reports_data = json.load(f)

    # Seed patients
    patient_id_map: dict[str, str] = {}  # synthetic_id -> db_id
    patients_created = 0
    patients_skipped = 0

    for p in patients_data:
        existing = await patient_service.get_patient_by_mrn(db, p["mrn"])
        if existing:
            patient_id_map[p["id"]] = str(existing.id)
            patients_skipped += 1
            continue

        patient = await patient_service.create_patient(
            db,
            PatientCreate(
                mrn=p["mrn"],
                date_of_birth=p["date_of_birth"],
                sex=PatientSex(p["sex"]),
                source=PatientSource(p.get("source", "LOCAL")),
                is_demo=True,
            ),
        )
        patient_id_map[p["id"]] = str(patient.id)
        patients_created += 1

    # Seed reports
    reports_created = 0
    for r in reports_data:
        db_patient_id = patient_id_map.get(r["patient_id"])
        if db_patient_id is None:
            logger.warning(
                "seed_skip_report", reason="patient not found", patient_id=r["patient_id"]
            )
            continue

        await ingestion_service.ingest_report(
            db,
            CBCReportCreate(
                patient_id=db_patient_id,
                hemoglobin=r.get("hemoglobin"),
                wbc=r.get("wbc"),
                rbc=r.get("rbc"),
                mcv=r.get("mcv"),
                mch=r.get("mch"),
                rdw=r.get("rdw"),
                platelets=r.get("platelets"),
                analyzer_id=r.get("analyzer_id"),
                collected_at=r["collected_at"],
                received_at=r.get("received_at"),
                source=ReportSource(r.get("source", "ANALYZER")),
                recent_transfusion=r.get("recent_transfusion"),
                transfusion_date=r.get("transfusion_date"),
                pregnancy_status=PregnancyStatus(r.get("pregnancy_status", "UNKNOWN")),
                is_demo=True,
            ),
        )
        reports_created += 1

    logger.info(
        "database_seeded",
        patients_created=patients_created,
        patients_skipped=patients_skipped,
        reports_created=reports_created,
    )

    return {
        "patients_created": patients_created,
        "patients_skipped": patients_skipped,
        "reports_created": reports_created,
    }


@router.post("/clear-demo")
async def clear_demo_data(
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Clear synthetic demo data while preserving live user-entered patients.

    Only available in development environment.
    """
    if not settings.is_development:
        raise HTTPException(status_code=403, detail="Only available in development")
    from sqlalchemy import delete, select

    from app.models.audit import BlockchainAuditEvent as AuditEvent
    from app.models.baseline import BiologicalBaseline
    from app.models.cbc_report import CBCReport
    from app.models.patient import Patient
    from app.models.verification import VerificationResult

    # 1. Delete audit events for demo verifications
    demo_ver_subq = (
        select(VerificationResult.id)
        .join(Patient, VerificationResult.patient_id == Patient.id)
        .where(Patient.is_demo.is_(True))
    )
    await db.execute(delete(AuditEvent).where(AuditEvent.verification_id.in_(demo_ver_subq)))

    # 2. Delete verification results for demo patients
    await db.execute(
        delete(VerificationResult).where(
            VerificationResult.patient_id.in_(select(Patient.id).where(Patient.is_demo.is_(True)))
        )
    )

    # 3. Delete baselines for demo patients
    await db.execute(
        delete(BiologicalBaseline).where(
            BiologicalBaseline.patient_id.in_(select(Patient.id).where(Patient.is_demo.is_(True)))
        )
    )

    # 4. Delete demo CBC reports
    await db.execute(
        delete(CBCReport).where(
            (CBCReport.is_demo.is_(True))
            | (CBCReport.patient_id.in_(select(Patient.id).where(Patient.is_demo.is_(True))))
        )
    )

    # 5. Delete demo patients
    del_pat = await db.execute(delete(Patient).where(Patient.is_demo.is_(True)))

    logger.info("demo_data_cleared", rows_affected=del_pat.rowcount)
    return {"status": "cleared", "demo_patients_deleted": del_pat.rowcount}


@router.post("/reset-all")
async def reset_all_data(
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Wipe all patients, samples, verifications, baselines, and audit events.

    Resets the application to a pristine empty state.
    """
    if not settings.is_development:
        raise HTTPException(status_code=403, detail="Only available in development")

    from sqlalchemy import text

    tables = [
        "blockchain_audit_events",
        "verification_results",
        "biological_baselines",
        "cbc_reports",
        "patients",
    ]

    deleted_summary = {}
    for tbl in tables:
        res = await db.execute(text(f"DELETE FROM {tbl};"))
        deleted_summary[tbl] = res.rowcount

    with contextlib.suppress(Exception):
        await db.execute(text("DELETE FROM sqlite_sequence;"))

    logger.info("database_fully_reset", deleted_summary=deleted_summary)
    return {"status": "fully_reset", "summary": deleted_summary}
