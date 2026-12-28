"""Populate realistic demonstration cases through HemaTrust's live processing pipeline.

Processes 5 distinct clinical scenarios:
1. PT-1001: First-time patient (No prior samples -> FIRST_SAMPLE_BASELINE_ESTABLISHING)
2. PT-1002: Established patient with stable baseline (Normal CBC -> ESTABLISHED_BASELINE_PROCEED)
3. PT-1003: Established patient with WBIT tube mixup (Suspicious biological shift -> ESTABLISHED_BASELINE_MISMATCH)
4. PT-1004: Patient with recent blood transfusion (Clinical confounder -> CONFOUND_FLAGGED)
5. PT-1005: Patient with stale/sparse baseline (>2 years -> STALE_BASELINE_REDUCED_CONFIDENCE)

All records pass through the live ML + rule + baseline engine.
Blockchain audit events are created with status=PENDING (0 fake transactions).
"""

import asyncio
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

# Add backend root and project root to sys.path
backend_dir = Path(__file__).resolve().parents[1]
project_root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(project_root))
sys.path.insert(0, str(backend_dir))

from app.database import async_session_factory
from app.models.cbc_report import PregnancyStatus, ReportSource
from app.models.patient import PatientSex, PatientSource
from app.schemas.cbc_report import CBCReportCreate
from app.schemas.patient import PatientCreate
from app.services import ingestion_service, patient_service, verification_service


async def populate():
    print("=" * 65)
    print("HemaTrust: Populating Demonstration Workflow via Live Pipeline")
    print("=" * 65)

    now = datetime.now(UTC)

    cases = [
        # 1. First-Time Patient (Baseline Establishing)
        {
            "mrn": "PT-1001",
            "dob": datetime(1992, 5, 14).date(),
            "sex": PatientSex.FEMALE,
            "historical": [],
            "current": {
                "hemoglobin": 13.6,
                "wbc": 6.8,
                "rbc": 4.50,
                "mcv": 88.2,
                "mch": 29.5,
                "rdw": 13.1,
                "platelets": 245.0,
                "collected_at": now - timedelta(minutes=45),
                "recent_transfusion": False,
                "pregnancy_status": PregnancyStatus.NOT_PREGNANT,
            },
            "description": "First-time patient (no history -> baseline seed)",
        },
        # 2. Established Patient - Normal Result (Safe to Release)
        {
            "mrn": "PT-1002",
            "dob": datetime(1974, 8, 20).date(),
            "sex": PatientSex.MALE,
            "historical": [
                {
                    "hemoglobin": 15.2,
                    "wbc": 6.4,
                    "rbc": 4.90,
                    "mcv": 89.0,
                    "mch": 30.2,
                    "rdw": 12.7,
                    "platelets": 230.0,
                    "collected_at": now - timedelta(days=120),
                },
                {
                    "hemoglobin": 15.4,
                    "wbc": 6.7,
                    "rbc": 4.95,
                    "mcv": 88.8,
                    "mch": 30.1,
                    "rdw": 12.9,
                    "platelets": 238.0,
                    "collected_at": now - timedelta(days=60),
                },
                {
                    "hemoglobin": 15.1,
                    "wbc": 6.5,
                    "rbc": 4.88,
                    "mcv": 89.2,
                    "mch": 30.0,
                    "rdw": 12.8,
                    "platelets": 232.0,
                    "collected_at": now - timedelta(days=15),
                },
            ],
            "current": {
                "hemoglobin": 15.3,
                "wbc": 6.6,
                "rbc": 4.92,
                "mcv": 89.4,
                "mch": 30.1,
                "rdw": 12.8,
                "platelets": 235.0,
                "collected_at": now - timedelta(minutes=30),
                "recent_transfusion": False,
                "pregnancy_status": PregnancyStatus.NOT_PREGNANT,
            },
            "description": "Established patient with stable baseline (high match ~96%)",
        },
        # 3. Established Patient - Critical WBIT Tube Mixup
        {
            "mrn": "PT-1003",
            "dob": datetime(1965, 2, 11).date(),
            "sex": PatientSex.FEMALE,
            "historical": [
                {
                    "hemoglobin": 10.2,
                    "wbc": 7.8,
                    "rbc": 3.80,
                    "mcv": 74.5,
                    "mch": 23.0,
                    "rdw": 16.5,
                    "platelets": 380.0,
                    "collected_at": now - timedelta(days=150),
                },
                {
                    "hemoglobin": 10.4,
                    "wbc": 7.5,
                    "rbc": 3.85,
                    "mcv": 74.0,
                    "mch": 23.2,
                    "rdw": 16.8,
                    "platelets": 390.0,
                    "collected_at": now - timedelta(days=90),
                },
                {
                    "hemoglobin": 10.1,
                    "wbc": 8.0,
                    "rbc": 3.75,
                    "mcv": 75.0,
                    "mch": 22.8,
                    "rdw": 16.4,
                    "platelets": 375.0,
                    "collected_at": now - timedelta(days=30),
                },
            ],
            # Tube mixup from a completely different healthy male subject
            "current": {
                "hemoglobin": 16.4,
                "wbc": 7.2,
                "rbc": 5.40,
                "mcv": 94.2,
                "mch": 31.5,
                "rdw": 12.2,
                "platelets": 195.0,
                "collected_at": now - timedelta(minutes=20),
                "recent_transfusion": False,
                "pregnancy_status": PregnancyStatus.NOT_PREGNANT,
            },
            "description": "Established patient with WBIT mismatch (+19.7 fL MCV delta, low score ~18%)",
        },
        # 4. Confounding Scenario - Recent Transfusion
        {
            "mrn": "PT-1004",
            "dob": datetime(1981, 11, 3).date(),
            "sex": PatientSex.MALE,
            "historical": [
                {
                    "hemoglobin": 8.2,
                    "wbc": 5.5,
                    "rbc": 2.80,
                    "mcv": 86.0,
                    "mch": 27.5,
                    "rdw": 17.5,
                    "platelets": 175.0,
                    "collected_at": now - timedelta(days=100),
                },
                {
                    "hemoglobin": 8.4,
                    "wbc": 5.8,
                    "rbc": 2.90,
                    "mcv": 85.5,
                    "mch": 27.8,
                    "rdw": 17.2,
                    "platelets": 180.0,
                    "collected_at": now - timedelta(days=40),
                },
                {
                    "hemoglobin": 8.5,
                    "wbc": 5.6,
                    "rbc": 2.95,
                    "mcv": 86.2,
                    "mch": 27.4,
                    "rdw": 17.0,
                    "platelets": 185.0,
                    "collected_at": now - timedelta(days=10),
                },
            ],
            "current": {
                "hemoglobin": 11.2,
                "wbc": 6.2,
                "rbc": 3.80,
                "mcv": 88.0,
                "mch": 28.5,
                "rdw": 19.8,
                "platelets": 190.0,
                "collected_at": now - timedelta(minutes=15),
                "recent_transfusion": True,
                "transfusion_date": (now - timedelta(days=1)).date(),
                "pregnancy_status": PregnancyStatus.NOT_PREGNANT,
            },
            "description": "Patient with clinical confounder (Recent 2U PRBC transfusion)",
        },
        # 5. Stale / Sparse Baseline Scenario (>2 years)
        {
            "mrn": "PT-1005",
            "dob": datetime(1956, 7, 28).date(),
            "sex": PatientSex.FEMALE,
            "historical": [
                {
                    "hemoglobin": 12.8,
                    "wbc": 6.5,
                    "rbc": 4.20,
                    "mcv": 87.0,
                    "mch": 29.0,
                    "rdw": 13.5,
                    "platelets": 210.0,
                    "collected_at": now - timedelta(days=850),
                },
                {
                    "hemoglobin": 12.6,
                    "wbc": 6.8,
                    "rbc": 4.15,
                    "mcv": 87.5,
                    "mch": 28.8,
                    "rdw": 13.8,
                    "platelets": 215.0,
                    "collected_at": now - timedelta(days=800),
                },
            ],
            "current": {
                "hemoglobin": 12.2,
                "wbc": 7.0,
                "rbc": 4.10,
                "mcv": 88.5,
                "mch": 29.2,
                "rdw": 13.8,
                "platelets": 205.0,
                "collected_at": now - timedelta(minutes=10),
                "recent_transfusion": False,
                "pregnancy_status": PregnancyStatus.NOT_PREGNANT,
            },
            "description": "Patient with stale baseline (>800 days since previous sample)",
        },
    ]

    async with async_session_factory() as db:
        for idx, case in enumerate(cases, 1):
            print(f"\n[{idx}/5] Registering Patient: {case['mrn']} ({case['description']})")

            # 1. Create Patient
            patient = await patient_service.create_patient(
                db,
                PatientCreate(
                    mrn=case["mrn"],
                    date_of_birth=case["dob"],
                    sex=case["sex"],
                    source=PatientSource.LOCAL,
                    is_demo=False,
                ),
            )
            print(f"  + Patient ID: {patient.id} (MRN: {patient.mrn})")

            # 2. Ingest Historical Samples (if any) to establish real biological baseline
            for h in case["historical"]:
                await ingestion_service.ingest_report(
                    db,
                    CBCReportCreate(
                        patient_id=patient.id,
                        hemoglobin=h["hemoglobin"],
                        wbc=h["wbc"],
                        rbc=h["rbc"],
                        mcv=h["mcv"],
                        mch=h["mch"],
                        rdw=h["rdw"],
                        platelets=h["platelets"],
                        analyzer_id="SYS-XN-9000-01",
                        collected_at=h["collected_at"],
                        source=ReportSource.ANALYZER,
                        is_demo=False,
                    ),
                )
            if case["historical"]:
                print(
                    f"  + Ingested {len(case['historical'])} historical CBC samples (Baseline established)"
                )

            # 3. Ingest and Verify Current Sample through live HemaTrust pipeline
            curr = case["current"]
            report = await ingestion_service.ingest_report(
                db,
                CBCReportCreate(
                    patient_id=patient.id,
                    hemoglobin=curr["hemoglobin"],
                    wbc=curr["wbc"],
                    rbc=curr["rbc"],
                    mcv=curr["mcv"],
                    mch=curr["mch"],
                    rdw=curr["rdw"],
                    platelets=curr["platelets"],
                    analyzer_id="SYS-XN-9000-01",
                    collected_at=curr["collected_at"],
                    source=ReportSource.ANALYZER,
                    recent_transfusion=curr.get("recent_transfusion", False),
                    transfusion_date=curr.get("transfusion_date"),
                    pregnancy_status=curr.get("pregnancy_status", PregnancyStatus.NOT_PREGNANT),
                    is_demo=False,
                ),
            )

            # 4. Run Full Decision Engine & Explainability Pipeline
            verification = await verification_service.verify_report(db, report.id)
            await db.commit()

            score_str = (
                f"{verification.consistency_score:.1f}%"
                if verification.consistency_score is not None
                else "N/A"
            )
            print(f"  + Ingested Sample ID: {report.id}")
            print(f"  + Calculated Pathway: {verification.routing_decision.value}")
            print(f"  + Match/Risk Score: {score_str}")
            print(f"  + Output Type: {verification.output_type.value}")
            print("  + Queued Blockchain Audit: Ready for MetaMask (Status: PENDING)")

    print("\n" + "=" * 65)
    print("[OK] All 5 demonstration cases successfully processed through live pipeline.")
    print(
        "[OK] Blockchain status: 0 fake transactions. All 5 records ready for MetaMask anchoring."
    )
    print("=" * 65)


if __name__ == "__main__":
    asyncio.run(populate())
