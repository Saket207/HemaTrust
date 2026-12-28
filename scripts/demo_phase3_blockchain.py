"""Demonstration script for Phase 3: Blockchain Audit Trail & Smart Contract Integration.

Executes and demonstrates the 3 required core blockchain verification flows:
1. DEMO A: Established Baseline Normal Match -> ESTABLISHED_BASELINE_PROCEED -> On-chain Audit Event
2. DEMO B: First-Time Patient -> FIRST_SAMPLE_BASELINE_ESTABLISHING (hasScore=false, NOT a mismatch)
3. DEMO C: Confound-Flagged Case -> CONFOUND_FLAGGED (Transfusion context accounted for, not a false mismatch)
4. DEMO D: Pathologist Emergency Override -> EMERGENCY_OVERRIDE with mandatory clinical reason
"""

import asyncio
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

# Ensure backend and root are in python path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.models.audit import BlockchainAuditEvent
from app.models.base import Base
from app.models.cbc_report import CBCReport, ReportStatus
from app.models.patient import Patient, PatientSex, PatientSource
from app.services.baseline_service import recompute_baseline
from app.services.blockchain_service import (
    get_audit_for_verification,
    record_emergency_override,
)
from app.services.verification_service import verify_report

DEMO_DATABASE_URL = "sqlite+aiosqlite:///:memory:"


async def run_phase3_demonstration() -> dict[str, dict]:
    print("=" * 80)
    print(" HEMATRUST PHASE 3 — BLOCKCHAIN AUDIT TRAIL DEMONSTRATION ")
    print(" EVM Smart Contract: HemaTrustAudit (Hardhat Local / Polygon Amoy) ")
    print(" Zero Medical Data On-Chain | SHA-256 Canonical Hashing | Strict Pathways ")
    print("=" * 80)

    engine = create_async_engine(DEMO_DATABASE_URL, echo=False)
    session_factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    results: dict[str, dict] = {}

    async with session_factory() as session:
        base_time = datetime.now(UTC) - timedelta(days=120)

        # -----------------------------------------------------------------
        # DEMO A: Established Baseline Normal Match (PROCEED)
        # -----------------------------------------------------------------
        print("\n" + "=" * 80)
        print(" [DEMO A] Established Baseline / Normal Match -> ESTABLISHED_BASELINE_PROCEED")
        print("=" * 80)

        pat_a = Patient(
            mrn="MRN-DEMO-A-NORM",
            date_of_birth=datetime(1986, 7, 24).date(),
            sex=PatientSex.MALE,
            source=PatientSource.LOCAL,
        )
        session.add(pat_a)
        await session.flush()

        for i in range(3):
            rep = CBCReport(
                patient_id=pat_a.id,
                hemoglobin=15.0 + (i * 0.1),
                rbc=5.0 + (i * 0.02),
                mcv=90.0,
                mch=30.0,
                rdw=12.5,
                wbc=6.5,
                platelets=240.0,
                collected_at=base_time + timedelta(days=i * 30),
                status=ReportStatus.ACTIVE,
            )
            session.add(rep)
        await session.flush()
        await recompute_baseline(session, pat_a.id)

        rep_a = CBCReport(
            patient_id=pat_a.id,
            hemoglobin=15.1,
            rbc=5.02,
            mcv=90.1,
            mch=30.1,
            rdw=12.6,
            wbc=6.6,
            platelets=245.0,
            collected_at=datetime.now(UTC),
            status=ReportStatus.ACTIVE,
        )
        session.add(rep_a)
        await session.flush()

        ver_a = await verify_report(session, rep_a.id)
        audit_a = await get_audit_for_verification(session, ver_a.id)
        assert audit_a is not None

        results["demo_a_normal"] = _format_audit_event(audit_a)
        _print_event_summary("DEMO A: Normal Match", audit_a)

        # -----------------------------------------------------------------
        # DEMO B: First-Time Patient (Baseline Establishing, Zero History)
        # -----------------------------------------------------------------
        print("\n" + "=" * 80)
        print(" [DEMO B] First-Time Patient -> FIRST_SAMPLE_BASELINE_ESTABLISHING")
        print(" Note: NO artificial 0 score; NOT flagged as mismatch!")
        print("=" * 80)

        pat_b = Patient(
            mrn="MRN-DEMO-B-NEW",
            date_of_birth=datetime(2003, 11, 5).date(),
            sex=PatientSex.FEMALE,
            source=PatientSource.LOCAL,
        )
        session.add(pat_b)
        await session.flush()

        rep_b = CBCReport(
            patient_id=pat_b.id,
            hemoglobin=13.5,
            rbc=4.50,
            mcv=88.0,
            mch=30.0,
            rdw=13.0,
            wbc=6.2,
            platelets=235.0,
            collected_at=datetime.now(UTC),
            status=ReportStatus.ACTIVE,
        )
        session.add(rep_b)
        await session.flush()

        ver_b = await verify_report(session, rep_b.id)
        audit_b = await get_audit_for_verification(session, ver_b.id)
        assert audit_b is not None

        results["demo_b_first_time"] = _format_audit_event(audit_b)
        _print_event_summary("DEMO B: First-Time Patient", audit_b)

        # -----------------------------------------------------------------
        # DEMO C: Confound-Flagged Case (Recent PRBC Transfusion)
        # -----------------------------------------------------------------
        print("\n" + "=" * 80)
        print(" [DEMO C] Confound Present -> CONFOUND_FLAGGED")
        print(" Note: Physiological delta accounted for; NOT a false-positive mismatch!")
        print("=" * 80)

        pat_c = Patient(
            mrn="MRN-DEMO-C-TRANS",
            date_of_birth=datetime(1975, 4, 18).date(),
            sex=PatientSex.MALE,
            source=PatientSource.LOCAL,
        )
        session.add(pat_c)
        await session.flush()

        # Severe anemia baseline
        for i in range(3):
            rep = CBCReport(
                patient_id=pat_c.id,
                hemoglobin=8.0,
                rbc=2.8,
                mcv=86.0,
                mch=28.5,
                rdw=16.5,
                wbc=5.5,
                platelets=190.0,
                collected_at=base_time + timedelta(days=i * 30),
                status=ReportStatus.ACTIVE,
            )
            session.add(rep)
        await session.flush()
        await recompute_baseline(session, pat_c.id)

        # Incoming report with recent transfusion 2 days ago
        rep_c = CBCReport(
            patient_id=pat_c.id,
            hemoglobin=10.5,
            rbc=3.6,
            mcv=88.0,
            mch=29.1,
            rdw=17.0,
            wbc=6.0,
            platelets=200.0,
            recent_transfusion=True,
            transfusion_date=datetime.now(UTC) - timedelta(days=2),
            collected_at=datetime.now(UTC),
            status=ReportStatus.ACTIVE,
        )
        session.add(rep_c)
        await session.flush()

        ver_c = await verify_report(session, rep_c.id)
        audit_c = await get_audit_for_verification(session, ver_c.id)
        assert audit_c is not None

        results["demo_c_confound"] = _format_audit_event(audit_c)
        _print_event_summary("DEMO C: Confound Transfusion", audit_c)

        # -----------------------------------------------------------------
        # DEMO D: Pathologist Emergency Override
        # -----------------------------------------------------------------
        print("\n" + "=" * 80)
        print(" [DEMO D] Emergency Clinical Override -> EMERGENCY_OVERRIDE")
        print("=" * 80)

        override_audit = await record_emergency_override(
            db=session,
            verification_id=ver_c.id,
            reason="Immediate trauma surgery release authorized by Dr. Sarah Jenkins (Chief Pathologist)",
            actor_address="0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        )
        results["demo_d_override"] = _format_audit_event(override_audit)
        _print_event_summary("DEMO D: Emergency Override", override_audit)

    await engine.dispose()
    return results


def _format_audit_event(event: BlockchainAuditEvent) -> dict:
    pathway_str = event.pathway.value if hasattr(event.pathway, "value") else str(event.pathway)
    status_str = event.status.value if hasattr(event.status, "value") else str(event.status)
    return {
        "audit_id": str(event.id),
        "event_id_hex": event.event_id_hex,
        "sample_ref_hex": event.sample_ref_hex,
        "report_hash_hex": event.report_hash_hex,
        "pathway": pathway_str,
        "score": event.score,
        "has_score": event.has_score,
        "status": status_str,
        "tx_hash": event.tx_hash,
        "block_number": event.block_number,
        "network": event.network,
        "actor_role": event.actor_role,
        "notes": event.notes,
        "canonical_payload": event.canonical_payload,
    }


def _print_event_summary(title: str, event: BlockchainAuditEvent) -> None:
    pathway_str = event.pathway.value if hasattr(event.pathway, "value") else str(event.pathway)
    status_str = event.status.value if hasattr(event.status, "value") else str(event.status)
    print(f"\n--- {title} ---")
    print(f"  * Pathway Category   : {pathway_str}")
    print(
        f"  * Consistency Score  : {f'{event.score:.1f}%' if event.has_score and event.score is not None else 'UNAVAILABLE (has_score=false)'}"
    )
    print(f"  * Report Hash (SHA)  : {event.report_hash_hex}")
    print(f"  * On-Chain Event ID  : {event.event_id_hex}")
    print(f"  * Transaction Hash   : {event.tx_hash}")
    print(f"  * Block Number       : {event.block_number}")
    print(f"  * Network            : {event.network}")
    print(f"  * Actor Role         : {event.actor_role}")
    print(f"  * Status             : {status_str}")


if __name__ == "__main__":
    asyncio.run(run_phase3_demonstration())
