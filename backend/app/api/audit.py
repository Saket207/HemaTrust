"""Blockchain Audit Trail REST API endpoints."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth import require_permission
from app.config import settings
from app.database import get_db
from app.models.audit import AuditEventStatus, BlockchainAuditEvent
from app.schemas.audit import (
    BlockchainAuditEventRead,
    BlockchainStatsResponse,
    EmergencyOverrideCreate,
    ReconciliationResponse,
)
from app.schemas.auth import UserProfile
from app.services.blockchain_service import (
    get_blockchain_stats,
    record_emergency_override,
    submit_quietly,
)
from app.services.reconciliation_service import reconcile_audit_event

router = APIRouter()


def _build_explorer_url(tx_hash: str | None, network: str) -> str | None:
    if not tx_hash:
        return None
    if "amoy" in network.lower() or "polygon" in network.lower():
        return f"https://amoy.polygonscan.com/tx/{tx_hash}"
    return f"http://127.0.0.1:8545/tx/{tx_hash}"


@router.get("/records", response_model=list[BlockchainAuditEventRead])
async def list_audit_records(
    status_filter: AuditEventStatus | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[BlockchainAuditEventRead]:
    """Retrieve paginated list of blockchain audit records."""
    stmt = select(BlockchainAuditEvent).order_by(BlockchainAuditEvent.created_at.desc())
    if status_filter:
        stmt = stmt.where(BlockchainAuditEvent.status == status_filter)
    stmt = stmt.offset(offset).limit(limit)

    result = await db.execute(stmt)
    records = list(result.scalars().all())

    response = []
    for r in records:
        data = BlockchainAuditEventRead.model_validate(r)
        data.explorer_url = _build_explorer_url(r.tx_hash, r.network)
        response.append(data)
    return response


@router.get("/{audit_id}", response_model=BlockchainAuditEventRead)
async def get_audit_record(
    audit_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> BlockchainAuditEventRead:
    """Retrieve a specific blockchain audit record by ID."""
    result = await db.execute(
        select(BlockchainAuditEvent).where(BlockchainAuditEvent.id == audit_id)
    )
    record = result.scalar_one_or_none()
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Audit record '{audit_id}' not found",
        )
    data = BlockchainAuditEventRead.model_validate(record)
    data.explorer_url = _build_explorer_url(record.tx_hash, record.network)
    return data


@router.post("/{audit_id}/reconcile", response_model=ReconciliationResponse)
async def reconcile_record(
    audit_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> ReconciliationResponse:
    """Trigger on-chain cryptographic reconciliation and tamper verification."""
    try:
        res = await reconcile_audit_event(db, audit_id)
        return ReconciliationResponse(**res)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e


@router.post(
    "/override", response_model=BlockchainAuditEventRead, status_code=status.HTTP_201_CREATED
)
async def create_emergency_override(
    data: EmergencyOverrideCreate,
    _user: UserProfile = Depends(require_permission("verification:override")),
    db: AsyncSession = Depends(get_db),
) -> BlockchainAuditEventRead:
    """Record an authorized Pathologist emergency clinical override."""
    try:
        audit_event = await record_emergency_override(
            db=db,
            verification_id=data.verification_id,
            reason=data.reason,
            actor_address=data.actor_address,
        )
        resp = BlockchainAuditEventRead.model_validate(audit_event)
        resp.explorer_url = _build_explorer_url(audit_event.tx_hash, audit_event.network)
        return resp
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e


from datetime import UTC, datetime

from app.blockchain.canonical import compute_report_hash, generate_event_id
from app.schemas.audit import (
    AnchorReceiptSubmit,
    BlockchainAuditEventRead,
    EmergencyOverrideCreate,
    ReconciliationResponse,
    RecordMismatchCreate,
    TamperSimulationResponse,
)


@router.post("/retry-pending")
async def retry_pending(
    _user: UserProfile = Depends(require_permission("audit:anchor")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Send audit anchors that are still PENDING or RETRYING (for example after the node was down)."""
    from app.services.blockchain_service import retry_pending_anchors

    counts = await retry_pending_anchors(db)
    await db.commit()
    return counts


@router.post("/{audit_id}/anchor", response_model=BlockchainAuditEventRead)
async def confirm_blockchain_anchor(
    audit_id: uuid.UUID,
    data: AnchorReceiptSubmit,
    _user: UserProfile = Depends(require_permission("audit:anchor")),
    db: AsyncSession = Depends(get_db),
) -> BlockchainAuditEventRead:
    """Update audit record with confirmed real on-chain transaction receipt from MetaMask."""
    result = await db.execute(
        select(BlockchainAuditEvent).where(BlockchainAuditEvent.id == audit_id)
    )
    event = result.scalar_one_or_none()
    if not event:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Audit record '{audit_id}' not found",
        )

    from app.services.blockchain_service import verify_anchor_receipt

    ok, block_number, detail = await verify_anchor_receipt(event, data.tx_hash)
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=f"Anchor not accepted: {detail}"
        )

    event.status = AuditEventStatus.CONFIRMED
    event.tx_hash = data.tx_hash
    event.block_number = block_number
    if data.actor_address:
        event.actor_address = data.actor_address
    if data.network:
        event.network = data.network
    if not event.contract_address:
        from app.services.blockchain_service import get_contract_metadata

        event.contract_address = (
            settings.blockchain_contract_address or get_contract_metadata().get("contractAddress")
        )
    event.confirmed_at = datetime.now(UTC)
    event.error_message = None

    await db.flush()
    await db.commit()

    resp = BlockchainAuditEventRead.model_validate(event)
    resp.explorer_url = _build_explorer_url(event.tx_hash, event.network)
    return resp


@router.post("/{audit_id}/tamper-simulate", response_model=TamperSimulationResponse)
async def simulate_offchain_tampering(
    audit_id: uuid.UUID,
    _user: UserProfile = Depends(require_permission("config:write")),
    db: AsyncSession = Depends(get_db),
) -> TamperSimulationResponse:
    """Deliberately modify off-chain payload to demonstrate cryptographic mismatch detection.

    DEVELOPMENT ONLY. Refused in any other environment.

    For Hackathon Demonstration:
    Modifies the off-chain payload in the local database without touching the immutable
    blockchain anchor, allowing judges to test on-chain tampering detection live.
    """
    result = await db.execute(
        select(BlockchainAuditEvent).where(BlockchainAuditEvent.id == audit_id)
    )
    event = result.scalar_one_or_none()
    if not event:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Audit record '{audit_id}' not found",
        )

    if not settings.is_development:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Only available in development"
        )
    original_hash = event.report_hash_hex
    payload = dict(event.canonical_payload or {})

    # Alter off-chain fields to simulate unauthorized manipulation
    if payload.get("score") is not None:
        payload["score"] = round(min(100.0, float(payload["score"]) + 15.5), 2)
    else:
        payload["score"] = 98.5
        payload["has_score"] = True

    payload["notes"] = f"ALTERED_PAYLOAD_TAMPER_TEST_{datetime.now(UTC).strftime('%H%M%S')}"

    event.canonical_payload = payload
    # Note: We do NOT change report_hash_hex or on-chain record!
    # This creates the exact divergence between stored proof and local state.
    await db.flush()
    await db.commit()

    tampered_hash = compute_report_hash(payload)

    return TamperSimulationResponse(
        audit_id=event.id,
        event_id_hex=event.event_id_hex,
        original_hash=original_hash,
        tampered_hash=tampered_hash,
        status="TAMPERED",
        message="Off-chain record payload was deliberately altered. On-chain anchor remains immutable.",
    )


@router.post("/{audit_id}/record-mismatch", response_model=BlockchainAuditEventRead)
async def record_mismatch_event(
    audit_id: uuid.UUID,
    data: RecordMismatchCreate,
    db: AsyncSession = Depends(get_db),
) -> BlockchainAuditEventRead:
    """Log an immutable RECONCILIATION_MISMATCH_DETECTED event preserving historical audit trail."""
    result = await db.execute(
        select(BlockchainAuditEvent).where(BlockchainAuditEvent.id == audit_id)
    )
    orig_event = result.scalar_one_or_none()
    if not orig_event:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Audit record '{audit_id}' not found",
        )

    mismatch_event_id = generate_event_id(f"{orig_event.id}:MISMATCH:{uuid.uuid4().hex}")
    mismatch_payload = {
        "actor_role": "AUDITOR",
        "event_type": "RECONCILIATION_MISMATCH_DETECTED",
        "has_score": False,
        "model_version": orig_event.model_version,
        "notes": f"Calculated: {data.calculated_hash} vs OnChain: {data.on_chain_hash}. {data.notes or ''}",
        "original_audit_id": str(orig_event.id),
        "pathway": "TAMPER_DETECTED",
        "sample_ref": orig_event.sample_ref_hex,
        "score": None,
        "timestamp": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    mismatch_hash = compute_report_hash(mismatch_payload)

    new_event = BlockchainAuditEvent(
        verification_id=orig_event.verification_id,
        report_id=orig_event.report_id,
        patient_id=orig_event.patient_id,
        event_id_hex=mismatch_event_id,
        sample_ref_hex=orig_event.sample_ref_hex,
        report_hash_hex=mismatch_hash,
        event_type="RECONCILIATION_MISMATCH_DETECTED",
        pathway=orig_event.pathway,
        model_version=orig_event.model_version,
        score=None,
        has_score=False,
        canonical_payload=mismatch_payload,
        status=AuditEventStatus.PENDING,
        network=orig_event.network,
        contract_address=orig_event.contract_address,
        actor_role="AUDITOR",
        notes=f"Cryptographic mismatch flagged on audit event {orig_event.event_id_hex}",
    )

    db.add(new_event)
    await db.flush()
    await submit_quietly(db, new_event)
    await db.commit()

    resp = BlockchainAuditEventRead.model_validate(new_event)
    resp.explorer_url = _build_explorer_url(new_event.tx_hash, new_event.network)
    return resp


@router.get("/stats/health", response_model=BlockchainStatsResponse)
async def get_stats(db: AsyncSession = Depends(get_db)) -> BlockchainStatsResponse:
    """Retrieve queue and blockchain health metrics."""
    stats_data = await get_blockchain_stats(db)
    return BlockchainStatsResponse(**stats_data)
