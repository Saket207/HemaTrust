"""Integration tests for blockchain audit trail REST endpoints and reconciliation."""

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_audit_api_workflow_and_reconciliation(client: AsyncClient) -> None:
    # 1. Register Patient
    pat_res = await client.post(
        "/api/v1/patients/",
        json={"mrn": "MRN-AUDIT-API-01", "date_of_birth": "1992-05-15", "sex": "FEMALE"},
    )
    assert pat_res.status_code == 201
    pat_id = pat_res.json()["id"]

    # 2. Ingest CBC Report (First time)
    rep_res = await client.post(
        "/api/v1/cbc-reports/",
        json={
            "patient_id": pat_id,
            "hemoglobin": 13.8,
            "rbc": 4.6,
            "mcv": 89.0,
            "rdw": 12.8,
            "wbc": 6.8,
            "platelets": 230.0,
            "collected_at": "2025-01-01T08:00:00Z",
        },
    )
    assert rep_res.status_code == 201
    rep_id = rep_res.json()["id"]

    # 3. Verify Report (Triggers automatic blockchain queueing)
    ver_res = await client.post(f"/api/v1/verification/verify/{rep_id}")
    assert ver_res.status_code == 200
    ver_id = ver_res.json()["id"]

    # 4. List Audit Records
    audit_list_res = await client.get("/api/v1/audit/records")
    assert audit_list_res.status_code == 200
    records = audit_list_res.json()
    assert len(records) >= 1

    first_rec = next(r for r in records if r["verification_id"] == ver_id)
    assert first_rec["pathway"] == "FIRST_SAMPLE_BASELINE_ESTABLISHING"
    assert first_rec["has_score"] is False
    assert first_rec["score"] is None
    audit_id = first_rec["id"]

    # 5. Fetch specific audit record
    single_res = await client.get(f"/api/v1/audit/{audit_id}")
    assert single_res.status_code == 200
    assert single_res.json()["id"] == audit_id
    assert single_res.json()["report_hash_hex"].startswith("0x")

    # 6. Reconcile Audit Record (Cryptographic integrity check)
    rec_res = await client.post(f"/api/v1/audit/{audit_id}/reconcile")
    assert rec_res.status_code == 200
    rec_data = rec_res.json()
    assert rec_data["status"] == "VERIFIED"
    assert rec_data["matches"] is True
    assert rec_data["on_chain_hash"] == rec_data["recomputed_hash"]

    # 7. Create Emergency Override
    override_res = await client.post(
        "/api/v1/audit/override",
        json={
            "verification_id": ver_id,
            "reason": "Emergency surgery clearance authorized by Chief Pathologist",
            "actor_address": "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        },
    )
    assert override_res.status_code == 201
    override_data = override_res.json()
    assert override_data["pathway"] == "EMERGENCY_OVERRIDE"
    assert "Emergency surgery clearance" in override_data["notes"]

    # 8. Check Blockchain Health Stats
    stats_res = await client.get("/api/v1/audit/stats/health")
    assert stats_res.status_code == 200
    stats = stats_res.json()
    assert stats["total_audit_records"] >= 2
