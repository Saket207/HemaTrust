"""Demonstration of Deliberate Database Tampering Detection via Blockchain Cryptographic Proof.

Flow:
1. Create a legitimate clinical verification event
2. Anchor its canonical SHA-256 hash in the audit record (simulating smart-contract proof)
3. Run initial cryptographic reconciliation -> Status: VERIFIED
4. Deliberately tamper with the off-chain database record (e.g., an unauthorized actor alters the score from 43.0 to 95.0)
5. Run cryptographic reconciliation again
6. The recomputed canonical SHA-256 hash differs from the immutable anchored hash
7. System detects tampering and triggers an immediate TAMPER_DETECTED operational security alert!
"""

import asyncio
import json
import sys
from datetime import UTC, datetime
from pathlib import Path

# Ensure backend and root are in python path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.blockchain.canonical import (
    build_canonical_payload,
    compute_report_hash,
    generate_event_id,
    generate_pseudonymous_sample_ref,
)
from app.models.audit import AuditEventStatus, AuditPathwayCategory, BlockchainAuditEvent
from app.models.base import Base
from app.models.cbc_report import CBCReport, ReportStatus
from app.models.patient import Patient, PatientSex, PatientSource
from app.models.verification import RoutingDecision, VerificationOutputType, VerificationResult
from app.services.reconciliation_service import reconcile_audit_event

DEMO_DB_URL = "sqlite+aiosqlite:///:memory:"


async def run_tamper_detection_demo() -> None:
    print("=" * 70)
    print(" HEMATRUST — DELIBERATE DATABASE TAMPERING & AUDIT RECONCILIATION DEMO ")
    print("=" * 70)

    engine = create_async_engine(DEMO_DB_URL, echo=False)
    session_factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with session_factory() as session:
        # Step 1: Create Patient & Mismatch Verification Result
        patient = Patient(
            mrn="MRN-TAMPER-TEST",
            date_of_birth=datetime(1987, 3, 10).date(),
            sex=PatientSex.FEMALE,
            source=PatientSource.LOCAL,
        )
        session.add(patient)
        await session.flush()

        report = CBCReport(
            patient_id=patient.id,
            hemoglobin=17.5,
            rbc=5.8,
            mcv=97.0,
            collected_at=datetime.now(UTC),
            status=ReportStatus.ACTIVE,
        )
        session.add(report)
        await session.flush()

        # Hard-lock critical mismatch result
        verification = VerificationResult(
            report_id=report.id,
            patient_id=patient.id,
            output_type=VerificationOutputType.ESTABLISHED_BASELINE_VERIFICATION,
            routing_decision=RoutingDecision.HARD_LOCK,
            consistency_score=33.4,
            rule_score=10.0,
            ml_score=56.8,
            explanation={
                "observed_evidence": "Acute MCV shift of +24.0 fL detected",
                "model_inference": "Rule matrix triggered critical red cell kinetic violation",
                "clinical_guidance": "HARD-LOCK REPORT: Suspected WBIT tube swap",
            },
            confound_factors={"has_transfusion": False},
        )
        session.add(verification)
        await session.flush()

        # Step 2: Construct Canonical Payload & Cryptographic SHA-256 Hash
        event_id_hex = generate_event_id(verification.id)
        sample_ref_hex = generate_pseudonymous_sample_ref(patient.id, report.id)

        canonical_payload = build_canonical_payload(
            sample_ref=sample_ref_hex,
            event_type="AI_VERIFICATION_COMPLETED",
            pathway=AuditPathwayCategory.ESTABLISHED_BASELINE_MISMATCH.value,
            model_version="hema-v2.1",
            score=33.4,
            has_score=True,
            timestamp=datetime.now(UTC),
            actor_role="SYSTEM_WORKER",
            notes="Critical Hard-Lock Mismatch",
        )

        original_sha256_hash = compute_report_hash(canonical_payload)

        print("\n[STEP 1] Generating Off-Chain Canonical Payload (Zero PII):")
        print(json.dumps(canonical_payload, indent=2))
        print(f"\n[STEP 2] Off-Chain SHA-256 Hash Generated: {original_sha256_hash}")

        # Step 3: Record Audit Event on Blockchain
        audit_record = BlockchainAuditEvent(
            verification_id=verification.id,
            report_id=report.id,
            patient_id=patient.id,
            event_id_hex=event_id_hex,
            sample_ref_hex=sample_ref_hex,
            report_hash_hex=original_sha256_hash,
            event_type="AI_VERIFICATION_COMPLETED",
            pathway=AuditPathwayCategory.ESTABLISHED_BASELINE_MISMATCH,
            model_version="hema-v2.1",
            score=33.4,
            has_score=True,
            canonical_payload=canonical_payload,
            status=AuditEventStatus.CONFIRMED,
            tx_hash="0x9f8b7c6d5e4a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c",
            block_number=1450201,
            network="polygon_amoy",
            contract_address="0x5FbDB2315678afecb367f032d93F642f64180aa3",
            confirmed_at=datetime.now(UTC),
        )
        session.add(audit_record)
        await session.commit()

        print("\n[STEP 3] Anchored to Blockchain:")
        print(f"  - Event ID: {event_id_hex}")
        print(f"  - Anchored Hash: {original_sha256_hash}")
        print(f"  - Tx Hash: {audit_record.tx_hash}")
        print(f"  - Status: {audit_record.status.value}")

        # Step 4: Run Initial Cryptographic Reconciliation
        print("\n[STEP 4] Executing Initial Cryptographic Reconciliation...")
        rec1 = await reconcile_audit_event(session, audit_record.id)
        print(f"  - Reconciliation Status: {rec1['status']}")
        print(f"  - Hash Matches: {rec1['matches']}")
        print(f"  - Result: {rec1['message']}")
        assert rec1["status"] == "VERIFIED"
        assert rec1["matches"] is True

        # Step 5: Deliberately Tamper with Database Record
        print("\n" + "!" * 70)
        print("[STEP 5] DELIBERATE TAMPERING ATTACK SIMULATION:")
        print("  Attacker directly modifies the database record to hide the WBIT mismatch:")
        print("  -> Modifying 'score' in canonical payload from 33.4 to 98.5 (falsified normal)")
        print(
            "  -> Modifying 'pathway' from ESTABLISHED_BASELINE_MISMATCH to ESTABLISHED_BASELINE_PROCEED"
        )
        print("!" * 70)

        # Alter the JSON in the database
        tampered_payload = dict(audit_record.canonical_payload)
        tampered_payload["score"] = 98.5
        tampered_payload["pathway"] = "ESTABLISHED_BASELINE_PROCEED"
        audit_record.canonical_payload = tampered_payload
        await session.commit()

        # Step 6: Run Cryptographic Reconciliation on Tampered Record
        print("\n[STEP 6] Executing Reconciliation on Tampered Record...")
        rec2 = await reconcile_audit_event(session, audit_record.id)

        print(f"  - On-Chain Anchor Hash : {rec2['on_chain_hash']}")
        print(f"  - Recomputed Hash      : {rec2['recomputed_hash']}")
        print(f"  - Hash Matches         : {rec2['matches']}")
        print(f"  - Final Security Status: >>> {rec2['status']} <<<")
        print(f"  - Security Alert Note  : {rec2['message']}")

        assert rec2["status"] == "TAMPER_DETECTED"
        assert rec2["matches"] is False
        print("\n" + "=" * 70)
        print(" TAMPERING DETECTION SUCCESSFUL: Off-chain record modification caught! ")
        print("=" * 70)

    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(run_tamper_detection_demo())
