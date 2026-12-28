"""Check an audit record: was it changed after it was written?

The saved record is hashed again and compared with the hash in the smart contract. When the
contract cannot be asked, the record is compared with the hash in our own database instead,
and the answer says so (`checked_against`). That second check is weaker: somebody who can
change the database could change both.
"""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.blockchain.canonical import compute_report_hash, report_content_hash
from app.logging_config import get_logger
from app.models.audit import AuditEventStatus, BlockchainAuditEvent
from app.models.cbc_report import CBCReport
from app.services.blockchain_service import read_report_hash_on_chain

logger = get_logger(__name__)

WHY_NOT_CHAIN = {
    "not_confirmed": "This record is not confirmed on the blockchain yet",
    "disabled": "The blockchain is switched off",
    "unreachable": "The blockchain could not be reached",
    "not_found": (
        "The blockchain was asked but has no such record (a local test chain forgets everything "
        "when it stops)"
    ),
}


async def reconcile_audit_event(db: AsyncSession, audit_id: uuid.UUID) -> dict[str, Any]:
    """Hash the saved record again and compare it with the chain, or else with the database."""
    res = await db.execute(select(BlockchainAuditEvent).where(BlockchainAuditEvent.id == audit_id))
    event = res.scalar_one_or_none()
    if not event:
        raise ValueError(f"Blockchain audit event '{audit_id}' not found")

    payload = event.canonical_payload
    if "report_content_sha256" in payload:  # an old report from another lab: hash it again too
        report = await db.get(CBCReport, event.report_id) if event.report_id else None
        payload = {**payload, "report_content_sha256": report_content_hash(report)}
    recomputed_hash = compute_report_hash(payload)
    chain_hash, reason = None, "not_confirmed"
    if event.status == AuditEventStatus.CONFIRMED:
        chain_hash, reason = await read_report_hash_on_chain(event)

    checked_against = "chain" if chain_hash else "database"
    reference_hash = chain_hash or event.report_hash_hex
    matches = recomputed_hash.lower() == reference_hash.lower()

    if matches and chain_hash:
        message = (
            "The record has not changed: its fingerprint is the same as the one on the blockchain."
        )
        if chain_hash.lower() != event.report_hash_hex.lower():
            message += " But the copy of the fingerprint in the database was changed."
    elif matches:
        message = (
            f"{WHY_NOT_CHAIN[reason]}. The record was only compared with the fingerprint in our own "
            "database, and it is the same. This is a weaker check."
        )
    elif chain_hash:
        message = (
            "WARNING: this record was changed after it was written. Its fingerprint is not the "
            "same as the one on the blockchain."
        )
    else:
        message = (
            f"WARNING: this record was changed after it was written. {WHY_NOT_CHAIN[reason]}, so it "
            "was compared with the fingerprint in our own database, and it is not the same."
        )

    log = logger.info if matches else logger.error
    log(
        "audit_record_unchanged" if matches else "audit_tampering_detected",
        audit_id=str(audit_id),
        event_id=event.event_id_hex,
        checked_against=checked_against,
    )
    return {
        "audit_id": event.id,
        "event_id_hex": event.event_id_hex,
        "status": "VERIFIED" if matches else "TAMPER_DETECTED",
        "matches": matches,
        "on_chain_hash": reference_hash,
        "recomputed_hash": recomputed_hash,
        "checked_against": checked_against,
        "checked_at": datetime.now(UTC),
        "message": message,
    }
