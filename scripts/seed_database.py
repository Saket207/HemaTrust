"""Script to directly seed the PostgreSQL database from generated JSON files."""

import asyncio
import json
import sys
from pathlib import Path

# Add backend and root to sys.path
backend_dir = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(backend_dir))

from app.database import async_session_factory
from app.models.cbc_report import PregnancyStatus, ReportSource
from app.models.patient import PatientSex, PatientSource
from app.schemas.cbc_report import CBCReportCreate
from app.schemas.patient import PatientCreate
from app.services import ingestion_service, patient_service


async def seed() -> None:
    data_dir = Path(__file__).resolve().parents[1] / "ml" / "generated"
    patients_file = data_dir / "patients.json"
    reports_file = data_dir / "reports.json"

    if not patients_file.exists() or not reports_file.exists():
        print(f"Error: Generated synthetic files not found in {data_dir}")
        print("Run: python -m ml.synthetic_data.cli generate")
        sys.exit(1)

    with open(patients_file, encoding="utf-8") as f:
        patients_data = json.load(f)
    with open(reports_file, encoding="utf-8") as f:
        reports_data = json.load(f)

    print(f"Loaded {len(patients_data)} patients and {len(reports_data)} reports from disk.")

    async with async_session_factory() as db:
        patient_map = {}
        for p in patients_data:
            existing = await patient_service.get_patient_by_mrn(db, p["mrn"])
            if existing:
                patient_map[p["id"]] = existing.id
                continue

            created = await patient_service.create_patient(
                db,
                PatientCreate(
                    mrn=p["mrn"],
                    date_of_birth=p["date_of_birth"],
                    sex=PatientSex(p["sex"]),
                    source=PatientSource(p.get("source", "LOCAL")),
                ),
            )
            patient_map[p["id"]] = created.id

        await db.commit()
        print(f"Seeded {len(patient_map)} patients.")

        reports_ingested = 0
        for r in reports_data:
            db_patient_id = patient_map.get(r["patient_id"])
            if not db_patient_id:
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
                ),
            )
            reports_ingested += 1

        await db.commit()
        print(f"Successfully ingested {reports_ingested} reports and updated baselines.")


if __name__ == "__main__":
    asyncio.run(seed())
