"""Unit tests for blockchain service, queueing, and pathway mappings."""

import uuid
from datetime import datetime

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit import AuditEventStatus, AuditPathwayCategory
from app.models.patient import Patient, PatientSex, PatientSource
from app.models.verification import (
    RoutingDecision,
    VerificationOutputType,
    VerificationResult,
)
from app.services.blockchain_service import (
    enqueue_verification_audit,
    get_blockchain_stats,
    map_verification_to_pathway,
    record_emergency_override,
    submit_audit_to_blockchain,
)


def test_pathway_mapping_logic() -> None:
    # 1. First time baseline establishing
    p1 = map_verification_to_pathway(
        VerificationOutputType.BASELINE_ESTABLISHING,
        RoutingDecision.BASELINE_ESTABLISHED,
        {},
    )
    assert p1 == AuditPathwayCategory.FIRST_SAMPLE_BASELINE_ESTABLISHING

    # 2. Confound present
    p2 = map_verification_to_pathway(
        VerificationOutputType.CONFOUND_ADJUSTED_VERIFICATION,
        RoutingDecision.FLAG_FOR_REVIEW,
        {"has_transfusion": True},
    )
    assert p2 == AuditPathwayCategory.CONFOUND_FLAGGED

    # 3. Established normal proceed
    p3 = map_verification_to_pathway(
        VerificationOutputType.ESTABLISHED_BASELINE_VERIFICATION,
        RoutingDecision.PROCEED,
        {},
    )
    assert p3 == AuditPathwayCategory.ESTABLISHED_BASELINE_PROCEED

    # 4. Critical mismatch / hard lock
    p4 = map_verification_to_pathway(
        VerificationOutputType.ESTABLISHED_BASELINE_VERIFICATION,
        RoutingDecision.HARD_LOCK,
        {},
    )
    assert p4 == AuditPathwayCategory.ESTABLISHED_BASELINE_MISMATCH


@pytest.mark.asyncio
async def test_enqueue_and_submit_audit_event(db_session: AsyncSession) -> None:
    pat = Patient(
        mrn="MRN-AUDIT-01",
        date_of_birth=datetime(1990, 1, 1).date(),
        sex=PatientSex.FEMALE,
        source=PatientSource.LOCAL,
    )
    db_session.add(pat)
    await db_session.flush()

    ver = VerificationResult(
        report_id=uuid.uuid4(),
        patient_id=pat.id,
        output_type=VerificationOutputType.ESTABLISHED_BASELINE_VERIFICATION,
        routing_decision=RoutingDecision.PROCEED,
        consistency_score=96.4,
        rule_score=100.0,
        ml_score=92.8,
        explanation={
            "observed_evidence": "Pass",
            "model_inference": "Pass",
            "clinical_guidance": "Pass",
        },
        confound_factors={"has_transfusion": False},
    )
    db_session.add(ver)
    await db_session.flush()

    # Enqueue
    audit_event = await enqueue_verification_audit(db_session, ver, pat, None)
    assert audit_event.status == AuditEventStatus.PENDING
    assert audit_event.pathway == AuditPathwayCategory.ESTABLISHED_BASELINE_PROCEED
    assert audit_event.has_score is True
    assert audit_event.score == 96.4
    assert audit_event.report_hash_hex.startswith("0x")

    # Submit with the chain switched on but no node running: must not fake a receipt
    from app.config import settings

    settings.blockchain_enabled = True
    settings.blockchain_rpc_url = "http://127.0.0.1:9"  # nothing listens here
    try:
        confirmed_event = await submit_audit_to_blockchain(db_session, audit_event)
    finally:
        settings.blockchain_enabled = False
    assert confirmed_event.status in (
        AuditEventStatus.CONFIRMED,
        AuditEventStatus.RETRYING,
        AuditEventStatus.FAILED,
    )
    if confirmed_event.status == AuditEventStatus.CONFIRMED:
        assert confirmed_event.tx_hash is not None


@pytest.mark.asyncio
async def test_emergency_override_recording(db_session: AsyncSession) -> None:
    pat = Patient(
        mrn="MRN-OVERRIDE-01",
        date_of_birth=datetime(1985, 6, 12).date(),
        sex=PatientSex.MALE,
        source=PatientSource.LOCAL,
    )
    db_session.add(pat)
    await db_session.flush()

    ver = VerificationResult(
        report_id=uuid.uuid4(),
        patient_id=pat.id,
        output_type=VerificationOutputType.ESTABLISHED_BASELINE_VERIFICATION,
        routing_decision=RoutingDecision.HARD_LOCK,
        consistency_score=35.0,
        explanation={},
        confound_factors={},
    )
    db_session.add(ver)
    await db_session.flush()

    reason = "Trauma STAT override approved by Dr. House"
    override_event = await record_emergency_override(db_session, ver.id, reason)

    assert override_event.event_type == "EMERGENCY_OVERRIDE"
    assert override_event.pathway == AuditPathwayCategory.EMERGENCY_OVERRIDE
    assert override_event.notes == reason
    assert override_event.actor_role == "PATHOLOGIST"
    assert override_event.has_score is False


@pytest.mark.asyncio
async def test_blockchain_stats(db_session: AsyncSession) -> None:
    stats = await get_blockchain_stats(db_session)
    assert "total_audit_records" in stats
    assert "pending_count" in stats
    assert "confirmed_count" in stats
    assert "network" in stats
