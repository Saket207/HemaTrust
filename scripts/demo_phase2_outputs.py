"""Demonstration script for Phase 2 Verification Outputs.

Executes and logs the exact structured output for the 5 key clinical scenarios:
1. Clean match (Established baseline verification -> PROCEED)
2. Genuine medical event (Acute infection spike -> FLAG_FOR_REVIEW / PROCEED without WBIT false-positive)
3. True WBIT swap (Opposing blood profile -> HARD_LOCK)
4. First-time patient (Zero historical reports -> BASELINE_ESTABLISHING)
5. Transfusion-confound case (Recent transfusion -> CONFOUND_ADJUSTED_VERIFICATION)
"""

import asyncio
import json
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

# Ensure backend and root are in python path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.models.base import Base
from app.models.cbc_report import CBCReport, ReportStatus
from app.models.patient import Patient, PatientSex, PatientSource
from app.models.verification import VerificationResult
from app.services.baseline_service import recompute_baseline
from app.services.verification_service import verify_report

# In-memory SQLite for self-contained demonstration
DEMO_DATABASE_URL = "sqlite+aiosqlite:///:memory:"


async def run_phase2_demonstration() -> dict[str, dict]:
    engine = create_async_engine(DEMO_DATABASE_URL, echo=False)
    session_factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    outputs: dict[str, dict] = {}

    async with session_factory() as session:
        # -------------------------------------------------------------
        # SCENARIO A: Clean Match (Established Baseline -> PROCEED)
        # -------------------------------------------------------------
        pat_a = Patient(
            mrn="MRN-DEMO-CLEAN",
            date_of_birth=datetime(1985, 5, 20).date(),
            sex=PatientSex.MALE,
            source=PatientSource.LOCAL,
        )
        session.add(pat_a)
        await session.flush()

        base_time = datetime.now(UTC) - timedelta(days=120)
        # Ingest 3 baseline reports
        for i in range(3):
            rep = CBCReport(
                patient_id=pat_a.id,
                hemoglobin=15.2 + (i * 0.1),
                rbc=5.10 + (i * 0.02),
                mcv=89.5,
                mch=29.8,
                rdw=12.8,
                wbc=6.5,
                platelets=240.0,
                collected_at=base_time + timedelta(days=i * 30),
                status=ReportStatus.ACTIVE,
            )
            session.add(rep)
        await session.flush()
        await recompute_baseline(session, pat_a.id)

        # Ingest report: Clean match
        rep_clean = CBCReport(
            patient_id=pat_a.id,
            hemoglobin=15.3,
            rbc=5.12,
            mcv=89.6,
            mch=29.9,
            rdw=12.9,
            wbc=6.6,
            platelets=245.0,
            collected_at=datetime.now(UTC),
            status=ReportStatus.ACTIVE,
        )
        session.add(rep_clean)
        await session.flush()

        ver_a = await verify_report(session, rep_clean.id)
        outputs["clean_match"] = _format_ver_result(ver_a)

        # -------------------------------------------------------------
        # SCENARIO B: Genuine Medical Event (Acute Infection / Leukocytosis)
        # -------------------------------------------------------------
        pat_b = Patient(
            mrn="MRN-DEMO-INFECTION",
            date_of_birth=datetime(1990, 8, 14).date(),
            sex=PatientSex.FEMALE,
            source=PatientSource.LOCAL,
        )
        session.add(pat_b)
        await session.flush()

        for i in range(3):
            rep = CBCReport(
                patient_id=pat_b.id,
                hemoglobin=13.2,
                rbc=4.40,
                mcv=88.0,
                mch=30.0,
                rdw=13.0,
                wbc=6.0,
                platelets=220.0,
                collected_at=base_time + timedelta(days=i * 30),
                status=ReportStatus.ACTIVE,
            )
            session.add(rep)
        await session.flush()
        await recompute_baseline(session, pat_b.id)

        # Incoming report: WBC spiked to 18.5 (acute bacterial infection), but MCV/MCH perfectly stable
        rep_med = CBCReport(
            patient_id=pat_b.id,
            hemoglobin=13.0,
            rbc=4.35,
            mcv=88.2,
            mch=29.9,
            rdw=13.2,
            wbc=18.5,  # Acute reactive spike
            platelets=250.0,
            collected_at=datetime.now(UTC),
            status=ReportStatus.ACTIVE,
        )
        session.add(rep_med)
        await session.flush()

        ver_b = await verify_report(session, rep_med.id)
        outputs["genuine_medical_event"] = _format_ver_result(ver_b)

        # -------------------------------------------------------------
        # SCENARIO C: True WBIT Swap (Hard-Locked Mismatch)
        # -------------------------------------------------------------
        pat_c = Patient(
            mrn="MRN-DEMO-SWAP",
            date_of_birth=datetime(1993, 11, 2).date(),
            sex=PatientSex.FEMALE,
            source=PatientSource.LOCAL,
        )
        session.add(pat_c)
        await session.flush()

        # Baseline: Microcytic female (Hgb=10.5, MCV=72.0)
        for i in range(3):
            rep = CBCReport(
                patient_id=pat_c.id,
                hemoglobin=10.5,
                rbc=3.80,
                mcv=72.0,
                mch=24.0,
                rdw=15.5,
                wbc=5.5,
                platelets=210.0,
                collected_at=base_time + timedelta(days=i * 30),
                status=ReportStatus.ACTIVE,
            )
            session.add(rep)
        await session.flush()
        await recompute_baseline(session, pat_c.id)

        # Incoming report: Swapped sample from tall male (Hgb=17.2, MCV=96.0)
        rep_swap = CBCReport(
            patient_id=pat_c.id,
            hemoglobin=17.2,
            rbc=5.60,
            mcv=96.0,  # Delta MCV = +24.0 fL!
            mch=32.0,
            rdw=12.2,
            wbc=8.0,
            platelets=280.0,
            collected_at=datetime.now(UTC),
            status=ReportStatus.ACTIVE,
        )
        session.add(rep_swap)
        await session.flush()

        ver_c = await verify_report(session, rep_swap.id)
        outputs["true_wbit_swap"] = _format_ver_result(ver_c)

        # -------------------------------------------------------------
        # SCENARIO D: First-Time Patient (Baseline Establishing)
        # -------------------------------------------------------------
        pat_d = Patient(
            mrn="MRN-DEMO-FIRSTTIME",
            date_of_birth=datetime(2001, 3, 15).date(),
            sex=PatientSex.MALE,
            source=PatientSource.LOCAL,
        )
        session.add(pat_d)
        await session.flush()

        # Ingest 1st report ever
        rep_first = CBCReport(
            patient_id=pat_d.id,
            hemoglobin=14.5,
            rbc=4.85,
            mcv=91.0,
            mch=29.9,
            rdw=12.5,
            wbc=7.2,
            platelets=230.0,
            collected_at=datetime.now(UTC),
            status=ReportStatus.ACTIVE,
        )
        session.add(rep_first)
        await session.flush()

        ver_d = await verify_report(session, rep_first.id)
        outputs["first_time_patient"] = _format_ver_result(ver_d)

        # -------------------------------------------------------------
        # SCENARIO E: Transfusion Confound Case
        # -------------------------------------------------------------
        pat_e = Patient(
            mrn="MRN-DEMO-TRANSFUSION",
            date_of_birth=datetime(1978, 12, 1).date(),
            sex=PatientSex.FEMALE,
            source=PatientSource.LOCAL,
        )
        session.add(pat_e)
        await session.flush()

        # Severe chronic anemia baseline: Hgb=7.5, RBC=2.60
        for i in range(3):
            rep = CBCReport(
                patient_id=pat_e.id,
                hemoglobin=7.5,
                rbc=2.60,
                mcv=86.0,
                mch=28.8,
                rdw=16.0,
                wbc=5.2,
                platelets=180.0,
                collected_at=base_time + timedelta(days=i * 30),
                status=ReportStatus.ACTIVE,
            )
            session.add(rep)
        await session.flush()
        await recompute_baseline(session, pat_e.id)

        # Incoming report: 2 units PRBC transfused 2 days ago -> Hgb jumps to 10.2, RBC to 3.50
        rep_trans = CBCReport(
            patient_id=pat_e.id,
            hemoglobin=10.2,
            rbc=3.50,
            mcv=88.5,
            mch=29.1,
            rdw=17.2,
            wbc=6.1,
            platelets=195.0,
            recent_transfusion=True,
            transfusion_date=datetime.now(UTC) - timedelta(days=2),
            collected_at=datetime.now(UTC),
            status=ReportStatus.ACTIVE,
        )
        session.add(rep_trans)
        await session.flush()

        ver_e = await verify_report(session, rep_trans.id)
        outputs["transfusion_confound"] = _format_ver_result(ver_e)

    await engine.dispose()
    return outputs


def _format_ver_result(ver: VerificationResult) -> dict:
    return {
        "verification_id": str(ver.id),
        "report_id": str(ver.report_id),
        "patient_id": str(ver.patient_id),
        "output_type": ver.output_type.value,
        "routing_decision": ver.routing_decision.value,
        "consistency_score": ver.consistency_score,
        "rule_score": ver.rule_score,
        "ml_score": ver.ml_score,
        "confidence_level": ver.confidence_level.value if ver.confidence_level else None,
        "explanation": ver.explanation,
        "confound_factors": ver.confound_factors,
    }


if __name__ == "__main__":
    results = asyncio.run(run_phase2_demonstration())
    print(json.dumps(results, indent=2))
