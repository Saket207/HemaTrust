"""Unit tests for deterministic canonicalization and SHA-256 report hashing."""

import uuid
from datetime import UTC, datetime

from app.blockchain.canonical import (
    build_canonical_payload,
    canonicalize_payload,
    compute_report_hash,
    generate_pseudonymous_sample_ref,
)


def test_pseudonymous_sample_ref_generation() -> None:
    pat_id = uuid.uuid4()
    rep_id = uuid.uuid4()
    ref1 = generate_pseudonymous_sample_ref(pat_id, rep_id)
    ref2 = generate_pseudonymous_sample_ref(pat_id, rep_id)

    assert ref1.startswith("0x")
    assert len(ref1) == 66  # 0x + 64 hex chars
    assert ref1 == ref2  # Deterministic


def test_canonical_payload_strictly_excludes_pii() -> None:
    sample_ref = "0x" + "a" * 64
    ts = datetime(2025, 4, 10, 14, 30, 0, tzinfo=UTC)

    payload = build_canonical_payload(
        sample_ref=sample_ref,
        event_type="AI_VERIFICATION_COMPLETED",
        pathway="ESTABLISHED_BASELINE_PROCEED",
        model_version="hema-v2.1",
        score=94.5,
        has_score=True,
        timestamp=ts,
        actor_role="SYSTEM_WORKER",
        parameter_summary={
            "hemoglobin": {
                "current_value": 14.5,
                "delta": 0.2,
                "z_score": 0.5,
                "percent_change": 1.4,
            },
            "wbc": {"current_value": 7.0, "delta": -0.1, "z_score": -0.2, "percent_change": -1.4},
        },
    )

    # Verify no raw measurements or PII keys exist in parameter summary
    for _param, stats in payload["parameter_summary"].items():
        assert "current_value" not in stats
        assert "baseline_mean" not in stats
        assert "delta" in stats
        assert "z_score" in stats


def test_deterministic_canonicalization_and_hashing() -> None:
    sample_ref = "0x" + "b" * 64
    ts = datetime(2025, 5, 1, 10, 0, 0, tzinfo=UTC)

    payload1 = build_canonical_payload(
        sample_ref=sample_ref,
        event_type="AI_VERIFICATION_COMPLETED",
        pathway="ESTABLISHED_BASELINE_PROCEED",
        model_version="hema-v2.1",
        score=92.0,
        has_score=True,
        timestamp=ts,
        actor_role="SYSTEM_WORKER",
    )

    payload2 = build_canonical_payload(
        sample_ref=sample_ref,
        event_type="AI_VERIFICATION_COMPLETED",
        pathway="ESTABLISHED_BASELINE_PROCEED",
        model_version="hema-v2.1",
        score=92.0,
        has_score=True,
        timestamp=ts,
        actor_role="SYSTEM_WORKER",
    )

    hash1 = compute_report_hash(payload1)
    hash2 = compute_report_hash(payload2)

    assert hash1 == hash2
    assert hash1.startswith("0x")
    assert len(hash1) == 66

    # Test tampering sensitivity
    tampered_payload = dict(payload1)
    tampered_payload["score"] = 91.9  # slight edit
    tampered_hash = compute_report_hash(tampered_payload)
    assert tampered_hash != hash1


def test_first_time_patient_has_no_artificial_score() -> None:
    sample_ref = "0x" + "c" * 64
    ts = datetime(2025, 6, 1, 8, 0, 0, tzinfo=UTC)

    payload = build_canonical_payload(
        sample_ref=sample_ref,
        event_type="BASELINE_INITIALIZED",
        pathway="FIRST_SAMPLE_BASELINE_ESTABLISHING",
        model_version="hema-v2.1",
        score=None,
        has_score=False,
        timestamp=ts,
        actor_role="SYSTEM_WORKER",
    )

    assert payload["has_score"] is False
    assert payload["score"] is None
    assert payload["pathway"] == "FIRST_SAMPLE_BASELINE_ESTABLISHING"

    # Canonical bytes representation should include "score":null
    canon_bytes = canonicalize_payload(payload)
    assert b'"score":null' in canon_bytes
