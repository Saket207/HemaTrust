"""Blockchain Service — Asynchronous, Non-Blocking EVM Audit Trail Integration.

Core Responsibilities:
1. Deterministic canonical payload formatting and SHA-256 hash generation
2. Non-blocking asynchronous queueing of audit events (Clinical decisions are NEVER delayed)
3. EVM JSON-RPC transaction formatting and submission (Hardhat Local / Polygon Amoy)
4. Nonce tracking, gas estimation, exponential backoff retries, and offline fault-tolerance
5. On-chain query and verification retrieval
"""

import json
import re
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.blockchain.canonical import (
    build_canonical_payload,
    compute_report_hash,
    generate_event_id,
    generate_pseudonymous_sample_ref,
    report_content_hash,
)
from app.config import settings
from app.logging_config import get_logger
from app.models.audit import (
    AuditEventStatus,
    AuditPathwayCategory,
    BlockchainAuditEvent,
)
from app.models.cbc_report import CBCReport
from app.models.patient import Patient
from app.models.verification import (
    RoutingDecision,
    VerificationOutputType,
    VerificationResult,
)

logger = get_logger(__name__)

# Cache for contract ABI and deployed address
_CONTRACT_METADATA: dict[str, Any] | None = None


def get_contract_metadata() -> dict[str, Any]:
    """Load contract ABI and deployed address from deployment artifacts."""
    global _CONTRACT_METADATA
    if _CONTRACT_METADATA is None:
        possible_paths = [
            Path("app/blockchain/abi/HemaTrustAudit.json"),
            Path(__file__).resolve().parent.parent / "blockchain" / "abi" / "HemaTrustAudit.json",
            Path(__file__).resolve().parents[3] / "blockchain" / "deployments" / "localhost.json",
            Path(__file__).resolve().parents[3] / "blockchain" / "deployments" / "hardhat.json",
        ]
        for p in possible_paths:
            if p.exists():
                try:
                    with open(p, encoding="utf-8") as f:
                        _CONTRACT_METADATA = json.load(f)
                        logger.info("contract_metadata_loaded", path=str(p))
                        break
                except Exception as e:
                    logger.warning("contract_metadata_load_error", path=str(p), error=str(e))

        if _CONTRACT_METADATA is None:
            _CONTRACT_METADATA = {
                "contractAddress": settings.blockchain_contract_address
                or "0x5FbDB2315678afecb367f032d93F642f64180aa3",
                "network": settings.blockchain_network_name,
                "abi": [],
            }
    return _CONTRACT_METADATA


def map_verification_to_pathway(
    output_type: VerificationOutputType,
    routing_decision: RoutingDecision,
    confound_factors: dict[str, Any] | None,
) -> AuditPathwayCategory:
    """Map HemaTrust AI decision attributes to specific on-chain audit pathway category."""
    if output_type == VerificationOutputType.BASELINE_ESTABLISHING:
        return AuditPathwayCategory.FIRST_SAMPLE_BASELINE_ESTABLISHING

    if confound_factors and (
        confound_factors.get("has_transfusion")
        or confound_factors.get("has_pregnancy")
        or confound_factors.get("is_pediatric")
    ):
        return AuditPathwayCategory.CONFOUND_FLAGGED

    if confound_factors and confound_factors.get("is_stale_baseline"):
        return AuditPathwayCategory.STALE_BASELINE_REDUCED_CONFIDENCE

    if routing_decision == RoutingDecision.HARD_LOCK:
        return AuditPathwayCategory.ESTABLISHED_BASELINE_MISMATCH
    elif routing_decision == RoutingDecision.FLAG_FOR_REVIEW:
        return AuditPathwayCategory.ESTABLISHED_BASELINE_REVIEW
    else:
        return AuditPathwayCategory.ESTABLISHED_BASELINE_PROCEED


def _model_version() -> str:
    try:
        from app.services.verification_service import model_version_label

        return model_version_label()[:60]
    except Exception:
        return "identity-lr-v3.0"


async def enqueue_verification_audit(
    db: AsyncSession,
    verification: VerificationResult,
    patient: Patient,
    report: CBCReport | None,
) -> BlockchainAuditEvent:
    """Queue an immutable off-chain audit record for background blockchain anchoring.

    NON-BLOCKING: This function completes in milliseconds to allow immediate clinical release.
    """
    # A re-run verification gets a new event id, so the chain keeps every version.
    prior_count = (
        await db.execute(
            select(func.count())
            .select_from(BlockchainAuditEvent)
            .where(BlockchainAuditEvent.verification_id == verification.id)
        )
    ).scalar_one()
    event_id_hex = generate_event_id(
        verification.id if not prior_count else f"{verification.id}:{prior_count}"
    )
    sample_ref_hex = generate_pseudonymous_sample_ref(
        patient_id=str(patient.id),
        report_id=str(report.id) if report else str(verification.report_id),
    )

    pathway = map_verification_to_pathway(
        output_type=verification.output_type,
        routing_decision=verification.routing_decision,
        confound_factors=verification.confound_factors,
    )

    has_score = (
        verification.output_type != VerificationOutputType.BASELINE_ESTABLISHING
        and verification.consistency_score is not None
    )
    score_val = verification.consistency_score if has_score else None

    # Construct canonical payload (zero PII)
    canonical_payload = build_canonical_payload(
        sample_ref=sample_ref_hex,
        event_type="AI_VERIFICATION_COMPLETED",
        pathway=pathway.value,
        model_version=_model_version(),
        score=score_val,
        has_score=has_score,
        timestamp=getattr(verification, "created_at", None) or datetime.now(UTC),
        actor_role="SYSTEM_WORKER",
        parameter_summary=verification.parameter_breakdown,
        notes=f"Decision: {verification.routing_decision.value}",
    )

    report_hash_hex = compute_report_hash(canonical_payload)
    metadata = get_contract_metadata()

    audit_event = BlockchainAuditEvent(
        verification_id=verification.id,
        report_id=report.id if report else verification.report_id,
        patient_id=patient.id,
        event_id_hex=event_id_hex,
        sample_ref_hex=sample_ref_hex,
        report_hash_hex=report_hash_hex,
        event_type="AI_VERIFICATION_COMPLETED",
        pathway=pathway,
        model_version=_model_version(),
        score=score_val,
        has_score=has_score,
        canonical_payload=canonical_payload,
        status=AuditEventStatus.PENDING,
        network=settings.blockchain_network_name,
        contract_address=metadata.get("contractAddress"),
        actor_role="SYSTEM_WORKER",
    )

    db.add(audit_event)
    await db.flush()

    logger.info(
        "blockchain_audit_queued",
        audit_id=str(audit_event.id),
        event_id=event_id_hex,
        pathway=pathway.value,
        report_hash=report_hash_hex,
    )

    return audit_event


async def _rpc(client: httpx.AsyncClient, method: str, params: list) -> Any:
    r = await client.post(
        settings.blockchain_rpc_url,
        json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params},
    )
    body = r.json()
    if "error" in body:
        raise RuntimeError(f"{method}: {body['error'].get('message', body['error'])}")
    return body.get("result")


def _encode_record_verification(event: BlockchainAuditEvent) -> str:
    from eth_abi import encode
    from eth_utils import keccak

    sig = (
        "recordVerification(bytes32,bytes32,bytes32,string,string,uint16,bool,string,string,string)"
    )
    score = round(float(event.score) * 10) if (event.has_score and event.score is not None) else 0
    args = encode(
        [
            "bytes32",
            "bytes32",
            "bytes32",
            "string",
            "string",
            "uint16",
            "bool",
            "string",
            "string",
            "string",
        ],
        [
            bytes.fromhex(event.event_id_hex[2:]),
            bytes.fromhex(event.sample_ref_hex[2:]),
            bytes.fromhex(event.report_hash_hex[2:]),
            event.event_type,
            event.model_version,
            max(0, min(1000, score)),
            bool(event.has_score),
            event.pathway.value if hasattr(event.pathway, "value") else str(event.pathway),
            event.actor_role or "SYSTEM_WORKER",
            "",  # no free text on chain: details live off-chain behind the hash
        ],
    )
    return "0x" + keccak(text=sig)[:4].hex() + args.hex()


def trusted_contract_address(event: BlockchainAuditEvent) -> str | None:
    """The contract to ask about an event.

    The address saved on the event is only used when it is one of our configured contracts.
    Otherwise somebody who can change the database could point us at a contract of their own.
    """
    known = [
        a
        for a in (
            settings.blockchain_contract_address,
            get_contract_metadata().get("contractAddress"),
        )
        if a
    ]
    saved = (event.contract_address or "").lower()
    for address in known:
        if address.lower() == saved:
            return address
    return known[0] if known else None


def is_bytes32(value: str | None) -> bool:
    return bool(re.fullmatch(r"0x[0-9a-fA-F]{64}", value or ""))


async def read_report_hash_on_chain(event: BlockchainAuditEvent) -> tuple[str | None, str]:
    """Read the report hash the contract stores for this event.

    Returns (hash, reason). The hash is None when nothing could be read; the reason is then
    "disabled", "unreachable" or "not_found". It is "read" when the hash came from the chain.
    """
    from eth_abi import decode, encode
    from eth_utils import keccak

    if not settings.blockchain_enabled:
        return None, "disabled"
    contract = trusted_contract_address(event)
    if not is_bytes32(event.event_id_hex) or not contract:
        return None, "not_found"
    call = keccak(text="verifyReportHash(bytes32,bytes32)")[:4] + encode(
        ["bytes32", "bytes32"], [bytes.fromhex(event.event_id_hex[2:]), bytes(32)]
    )
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            chain_id = int(await _rpc(client, "eth_chainId", []), 16)
            if chain_id != settings.blockchain_chain_id:
                return None, "unreachable"
            try:
                answer = await _rpc(
                    client, "eth_call", [{"to": contract, "data": "0x" + call.hex()}, "latest"]
                )
            except RuntimeError as e:  # the node answered, and the contract refused
                return None, "not_found" if "not found" in str(e).lower() else "unreachable"
    except Exception as e:
        logger.warning("blockchain_read_failed", error=e.__class__.__name__)
        return None, "unreachable"
    raw = bytes.fromhex((answer or "0x")[2:])
    if len(raw) < 64:  # no contract at this address
        return None, "not_found"
    _, stored = decode(["bool", "bytes32"], raw)
    return "0x" + stored.hex(), "read"


async def submit_quietly(db: AsyncSession, event: BlockchainAuditEvent) -> BlockchainAuditEvent:
    """Send an audit event now. Whatever happens to the chain, the staff's work goes on."""
    try:
        await submit_audit_to_blockchain(db, event)
    except Exception as e:
        logger.warning(
            "blockchain_submit_failed", audit_id=str(event.id), error=e.__class__.__name__
        )
    return event


async def submit_audit_to_blockchain(
    db: AsyncSession,
    audit_event: BlockchainAuditEvent,
) -> BlockchainAuditEvent:
    """Sign and send the audit anchor from the backend's own system account.

    Never fakes a hash: the status becomes CONFIRMED only with a real receipt.
    If the node is down the event goes to RETRYING and can be retried later; the
    clinical decision is never delayed or blocked by the chain.
    """
    if not settings.blockchain_enabled:
        audit_event.status = AuditEventStatus.PENDING
        await db.flush()
        return audit_event
    if not is_bytes32(audit_event.event_id_hex):
        audit_event.status = AuditEventStatus.FAILED
        audit_event.error_message = "Event id is not a bytes32 value"
        await db.flush()
        return audit_event

    contract = (
        audit_event.contract_address
        or settings.blockchain_contract_address
        or get_contract_metadata().get("contractAddress")
    )
    if audit_event.tx_hash:  # sent before, but the receipt was not seen in time
        ok, block, _ = await verify_anchor_receipt(audit_event, audit_event.tx_hash)
        if ok:
            audit_event.status = AuditEventStatus.CONFIRMED
            audit_event.block_number = block
            audit_event.confirmed_at = datetime.now(UTC)
            audit_event.error_message = None
            await db.flush()
            return audit_event
    try:
        from eth_account import Account

        account = Account.from_key(settings.blockchain_private_key)
        data = _encode_record_verification(audit_event)
        async with httpx.AsyncClient(timeout=4.0) as client:
            chain_id = int(await _rpc(client, "eth_chainId", []), 16)
            if chain_id != settings.blockchain_chain_id:
                raise RuntimeError(
                    f"Connected to chain {chain_id}, expected {settings.blockchain_chain_id}"
                )
            nonce = int(
                await _rpc(client, "eth_getTransactionCount", [account.address, "pending"]), 16
            )
            gas_price = int(await _rpc(client, "eth_gasPrice", []), 16)
            tx = {"from": account.address, "to": contract, "data": data}
            gas = int(await _rpc(client, "eth_estimateGas", [tx]), 16)
            signed = account.sign_transaction(
                {
                    "to": contract,
                    "data": data,
                    "value": 0,
                    "nonce": nonce,
                    "gas": int(gas * 1.2),
                    "gasPrice": gas_price,
                    "chainId": chain_id,
                }
            )
            raw = getattr(signed, "raw_transaction", None) or signed.rawTransaction
            tx_hash = await _rpc(
                client, "eth_sendRawTransaction", ["0x" + raw.hex().removeprefix("0x")]
            )
            audit_event.tx_hash = tx_hash
            audit_event.status = AuditEventStatus.SUBMITTED
            audit_event.submitted_at = datetime.now(UTC)
            audit_event.actor_address = account.address
            audit_event.contract_address = contract
            receipt = None
            for _ in range(10):
                receipt = await _rpc(client, "eth_getTransactionReceipt", [tx_hash])
                if receipt:
                    break
                import asyncio

                await asyncio.sleep(0.5)
        if receipt and receipt.get("status") == "0x1":
            ok, block, detail = await verify_anchor_receipt(audit_event, tx_hash)
            if ok:
                audit_event.status = AuditEventStatus.CONFIRMED
                audit_event.block_number = block
                audit_event.confirmed_at = datetime.now(UTC)
                audit_event.error_message = None
            else:
                audit_event.status = AuditEventStatus.FAILED
                audit_event.error_message = detail
        elif receipt:
            audit_event.status = AuditEventStatus.FAILED
            audit_event.error_message = "Transaction reverted on chain"
    except Exception as e:
        audit_event.retry_count = (audit_event.retry_count or 0) + 1
        audit_event.status = (
            AuditEventStatus.RETRYING
            if audit_event.retry_count < settings.blockchain_max_retries
            else AuditEventStatus.FAILED
        )
        audit_event.error_message = f"{e.__class__.__name__}: {str(e)[:300]}"
        logger.warning(
            "blockchain_submit_failed",
            audit_id=str(audit_event.id),
            error=audit_event.error_message,
        )
    await db.flush()
    return audit_event


async def retry_pending_anchors(db: AsyncSession, limit: int = 50) -> dict[str, int]:
    """Try again for every event that is not confirmed yet (e.g. after the node was down)."""
    res = await db.execute(
        select(BlockchainAuditEvent)
        .where(
            BlockchainAuditEvent.status.in_(
                [
                    AuditEventStatus.PENDING,
                    AuditEventStatus.SUBMITTED,
                    AuditEventStatus.RETRYING,
                ]
            )
        )
        .order_by(BlockchainAuditEvent.created_at.asc())
        .limit(limit)
    )
    counts = {"tried": 0, "confirmed": 0}
    for ev in res.scalars().all():
        counts["tried"] += 1
        await submit_audit_to_blockchain(db, ev)
        if ev.status == AuditEventStatus.CONFIRMED:
            counts["confirmed"] += 1
    return counts


async def get_audit_for_verification(
    db: AsyncSession,
    verification_id: uuid.UUID,
) -> BlockchainAuditEvent | None:
    """Retrieve existing blockchain audit event for a verification record."""
    result = await db.execute(
        select(BlockchainAuditEvent)
        .where(BlockchainAuditEvent.verification_id == verification_id)
        .order_by(BlockchainAuditEvent.created_at)
        .limit(1)
    )
    return result.scalar_one_or_none()


async def record_emergency_override(
    db: AsyncSession,
    verification_id: uuid.UUID,
    reason: str,
    actor_address: str | None = None,
) -> BlockchainAuditEvent:
    """Record a reviewer action and send its fingerprint to the chain.

    The written reason stays in the database. Only the hash of the record goes on chain.
    """
    ver_res = await db.execute(
        select(VerificationResult).where(VerificationResult.id == verification_id)
    )
    verification = ver_res.scalar_one_or_none()
    if not verification:
        raise ValueError(f"Verification record '{verification_id}' not found")

    override_id_hex = generate_event_id(f"{verification_id}_OVERRIDE_{uuid.uuid4().hex[:8]}")
    sample_ref_hex = generate_pseudonymous_sample_ref(
        patient_id=str(verification.patient_id),
        report_id=str(verification.report_id),
    )

    canonical_payload = build_canonical_payload(
        sample_ref=sample_ref_hex,
        event_type="EMERGENCY_OVERRIDE",
        pathway=AuditPathwayCategory.EMERGENCY_OVERRIDE.value,
        model_version="CLINICAL_OVERRIDE",
        score=None,
        has_score=False,
        timestamp=datetime.now(UTC),
        actor_role="PATHOLOGIST",
        notes=reason,
    )

    report_hash_hex = compute_report_hash(canonical_payload)
    metadata = get_contract_metadata()

    audit_event = BlockchainAuditEvent(
        verification_id=verification.id,
        report_id=verification.report_id,
        patient_id=verification.patient_id,
        event_id_hex=override_id_hex,
        sample_ref_hex=sample_ref_hex,
        report_hash_hex=report_hash_hex,
        event_type="EMERGENCY_OVERRIDE",
        pathway=AuditPathwayCategory.EMERGENCY_OVERRIDE,
        model_version="CLINICAL_OVERRIDE",
        score=None,
        has_score=False,
        canonical_payload=canonical_payload,
        status=AuditEventStatus.PENDING,
        tx_hash=None,
        block_number=None,
        network=settings.blockchain_network_name,
        contract_address=metadata.get("contractAddress"),
        actor_address=actor_address,
        actor_role="PATHOLOGIST",
        notes=reason,
    )

    db.add(audit_event)
    await db.flush()

    logger.info(
        "emergency_override_recorded",
        override_event_id=override_id_hex,
        verification_id=str(verification_id),
    )

    return await submit_quietly(db, audit_event)


async def record_outside_report_event(
    db: AsyncSession, report: CBCReport, category: AuditPathwayCategory
) -> BlockchainAuditEvent:
    """Record that an old report from another lab was added, confirmed or rejected.

    On chain: hashes and the category. Never the lab name, the report number or a blood value.
    """
    sample_ref_hex = generate_pseudonymous_sample_ref(report.patient_id, report.id)
    payload = build_canonical_payload(
        sample_ref=sample_ref_hex,
        event_type=category.value,
        pathway=category.value,
        model_version="OUTSIDE_REPORT",
        score=None,
        has_score=False,
        timestamp=datetime.now(UTC),
        actor_role="LAB_STAFF",
    )
    payload["report_content_sha256"] = report_content_hash(report)
    event = BlockchainAuditEvent(
        report_id=report.id,
        patient_id=report.patient_id,
        event_id_hex=generate_event_id(f"{report.id}:{category.value}"),
        sample_ref_hex=sample_ref_hex,
        report_hash_hex=compute_report_hash(payload),
        event_type=category.value,
        pathway=category,
        model_version="OUTSIDE_REPORT",
        has_score=False,
        canonical_payload=payload,
        status=AuditEventStatus.PENDING,
        network=settings.blockchain_network_name,
        contract_address=get_contract_metadata().get("contractAddress"),
        actor_role="LAB_STAFF",
    )
    db.add(event)
    await db.flush()
    return await submit_quietly(db, event)


async def get_blockchain_stats(db: AsyncSession) -> dict[str, Any]:
    """Retrieve queue metrics and blockchain connectivity status."""
    total = await db.scalar(select(func.count(BlockchainAuditEvent.id))) or 0
    pending = (
        await db.scalar(
            select(func.count(BlockchainAuditEvent.id)).where(
                BlockchainAuditEvent.status == AuditEventStatus.PENDING
            )
        )
        or 0
    )
    confirmed = (
        await db.scalar(
            select(func.count(BlockchainAuditEvent.id)).where(
                BlockchainAuditEvent.status == AuditEventStatus.CONFIRMED
            )
        )
        or 0
    )
    failed = (
        await db.scalar(
            select(func.count(BlockchainAuditEvent.id)).where(
                BlockchainAuditEvent.status == AuditEventStatus.FAILED
            )
        )
        or 0
    )

    # Probe RPC connection
    is_connected = False
    try:
        async with httpx.AsyncClient(timeout=1.0) as client:
            res = await client.post(
                settings.blockchain_rpc_url,
                json={"jsonrpc": "2.0", "method": "net_version", "params": [], "id": 1},
            )
            is_connected = res.status_code == 200
    except Exception:
        is_connected = False

    metadata = get_contract_metadata()

    return {
        "total_audit_records": total,
        "pending_count": pending,
        "confirmed_count": confirmed,
        "failed_count": failed,
        "network": settings.blockchain_network_name,
        "contract_address": metadata.get("contractAddress"),
        "is_connected": is_connected,
    }


async def verify_anchor_receipt(
    event: BlockchainAuditEvent,
    tx_hash: str,
    rpc_url: str | None = None,
) -> tuple[bool, int | None, str]:
    """Check on the real chain that `tx_hash` anchors THIS audit event.

    The receipt must exist, have succeeded, be sent to the HemaTrust contract,
    and contain a log whose first indexed topic is this event's id and whose first
    data word is this event's report hash. Returns (ok, block_number, detail).
    """
    if not is_bytes32(tx_hash):
        return False, None, "Transaction hash has the wrong format"
    url = rpc_url or settings.blockchain_rpc_url
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            r = await client.post(
                url,
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "eth_getTransactionReceipt",
                    "params": [tx_hash],
                },
            )
            receipt = r.json().get("result")
    except Exception as e:  # network down: cannot confirm
        return False, None, f"Blockchain node not reachable: {e.__class__.__name__}"
    if not receipt:
        return False, None, "Transaction not found on chain"
    if receipt.get("status") != "0x1":
        return False, None, "Transaction failed on chain"
    expected_contract = (
        event.contract_address
        or settings.blockchain_contract_address
        or get_contract_metadata().get("contractAddress")
        or ""
    ).lower()
    if not expected_contract:
        return False, None, "HemaTrust contract address is not configured"
    if (receipt.get("to") or "").lower() != expected_contract:
        return False, None, "Transaction was not sent to the HemaTrust audit contract"
    want_id = (event.event_id_hex or "").lower()
    want_hash = (event.report_hash_hex or "").lower().removeprefix("0x")
    for log in receipt.get("logs", []):
        topics = [t.lower() for t in log.get("topics", [])]
        data = (log.get("data") or "").lower().removeprefix("0x")
        if len(topics) >= 2 and topics[1] == want_id and data[:64] == want_hash:
            return (
                True,
                int(receipt.get("blockNumber", "0x0"), 16),
                "Receipt matches this audit record",
            )
    return False, None, "Receipt does not contain this record's id and hash"
