"""Deterministic Canonicalization and Cryptographic Hashing for HemaTrust Audit Layer.

Implements RFC 8785 (JSON Canonicalization Scheme) principles:
1. Strict deterministic key sorting
2. Deterministic whitespace (no extra spacing)
3. ISO 8601 UTC timestamp formatting
4. Complete elimination of all PII and sensitive medical values
5. SHA-256 off-chain hashing returning standard EVM bytes32 format (0x...)
"""

import hashlib
import hmac
import json
import uuid
from datetime import UTC, datetime
from typing import Any


def generate_pseudonymous_sample_ref(
    patient_id: uuid.UUID | str, report_id: uuid.UUID | str
) -> str:
    """Pseudonymous sample reference that does not reveal who the patient is.

    With PSEUDONYM_SECRET set, this is an HMAC-SHA256 keyed by a secret only the
    hospital holds, so nobody outside can link an on-chain record to a patient
    even if they learn internal ids. Without it, the older public-salt hash is
    kept so existing development records still match.
    """
    from app.config import settings

    raw_str = f"{patient_id}:{report_id}"
    if settings.pseudonym_secret:
        digest = hmac.new(
            settings.pseudonym_secret.encode(), raw_str.encode("utf-8"), hashlib.sha256
        ).hexdigest()
        return f"0x{digest}"
    salt = "HEMATRUST_SAMPLE_REF_V1"
    digest = hashlib.sha256(f"{salt}:{raw_str}".encode()).hexdigest()
    return f"0x{digest}"


def generate_event_id(verification_id: uuid.UUID | str) -> str:
    """Generate a bytes32 hex representation of an event ID from a UUID."""
    raw_str = f"HEMATRUST_EVENT:{verification_id}"
    digest = hashlib.sha256(raw_str.encode("utf-8")).hexdigest()
    return f"0x{digest}"


def build_canonical_payload(
    sample_ref: str,
    event_type: str,
    pathway: str,
    model_version: str,
    score: float | None,
    has_score: bool,
    timestamp: datetime | str,
    actor_role: str,
    parameter_summary: dict[str, dict[str, Any]] | None = None,
    notes: str | None = None,
) -> dict[str, Any]:
    """Construct the canonical, PII-free audit verification payload.

    STRICT PRIVACY GUARANTEE:
    This payload NEVER includes patient names, MRNs, birthdates, raw CBC measurements,
    or diagnostic text. It only includes normalized relative metrics (deltas, z-scores)
    and verification pathway metadata.
    """
    if isinstance(timestamp, datetime):
        if timestamp.tzinfo is None:
            ts_utc = timestamp.replace(tzinfo=UTC)
        else:
            ts_utc = timestamp.astimezone(UTC)
        ts_str = ts_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    else:
        ts_str = str(timestamp)

    # Sanitize parameter summary to only include relative delta/z metrics, never raw medical values
    sanitized_summary: dict[str, dict[str, float | None]] = {}
    if parameter_summary:
        for param, stats in sorted(parameter_summary.items()):
            delta = stats.get("delta")
            z = stats.get("z_score")
            pct = stats.get("percent_change")
            sanitized_summary[param] = {
                "delta": round(float(delta), 4) if delta is not None else None,
                "percent_change": round(float(pct), 4) if pct is not None else None,
                "z_score": round(float(z), 4) if z is not None else None,
            }

    payload: dict[str, Any] = {
        "actor_role": actor_role,
        "event_type": event_type,
        "has_score": has_score,
        "model_version": model_version,
        "notes": notes or "",
        "parameter_summary": sanitized_summary,
        "pathway": pathway,
        "sample_ref": sample_ref,
        "score": round(float(score), 2) if has_score and score is not None else None,
        "timestamp": ts_str,
    }

    return payload


def report_content_hash(report: Any) -> str:
    """Hash of everything a person typed in for a report from another lab.

    It is stored inside the audit payload, so a later change to the report is found when the
    audit record is checked.
    """
    if report is None:
        return "report deleted"
    when = report.collected_at
    when = when.replace(tzinfo=UTC) if when.tzinfo is None else when.astimezone(UTC)
    content = {
        "patient_id": str(report.patient_id),
        "collected_at": when.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "lab": report.outside_lab_name,
        "report_no": report.outside_report_no,
        "document_sha256": report.document_sha256,
        "added_by": str(report.added_by),
        **{
            p: None if getattr(report, p) is None else round(float(getattr(report, p)), 4)
            for p in ("hemoglobin", "rbc", "mcv", "mch", "rdw", "wbc", "platelets")
        },
    }
    return compute_report_hash(content)


def canonicalize_payload(payload: dict[str, Any]) -> bytes:
    """Serialize payload into deterministic canonical JSON bytes (RFC 8785)."""
    canonical_json = json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    )
    return canonical_json.encode("utf-8")


def compute_report_hash(payload: dict[str, Any]) -> str:
    """Compute standard SHA-256 hash in 0x-prefixed 32-byte hex format (bytes32)."""
    canonical_bytes = canonicalize_payload(payload)
    digest = hashlib.sha256(canonical_bytes).hexdigest()
    return f"0x{digest}"
