"""Integration tests for Phase 6: Live Patient & Sample Entry and Queue Data Source Filtering."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_live_patient_and_sample_lifecycle(client: AsyncClient):
    """Test full live patient lifecycle from registration through 4 samples to WBIT lock."""
    # 1. Register a Live Patient
    mrn = f"LIVE-PAT-{uuid.uuid4().hex[:6].upper()}"
    patient_res = await client.post(
        "/api/v1/patients/",
        json={
            "mrn": mrn,
            "date_of_birth": "1988-04-12",
            "sex": "FEMALE",
            "source": "LOCAL",
            "is_demo": False,
        },
    )
    assert patient_res.status_code == 201
    patient_data = patient_res.json()
    patient_id = patient_data["id"]
    assert patient_data["mrn"] == mrn
    assert patient_data["is_demo"] is False

    # 2. Ingest Sample #1 (First draw — Baseline Establishing)
    now = datetime.now(UTC)
    s1_res = await client.post(
        "/api/v1/cbc-reports/ingest-and-verify",
        json={
            "patient_id": patient_id,
            "collected_at": (now - timedelta(days=60)).isoformat(),
            "analyzer_id": "Sysmex-XN-9000-01",
            "hemoglobin": 13.5,
            "rbc": 4.4,
            "mcv": 88.0,
            "mch": 30.68,
            "rdw": 12.5,
            "wbc": 6.5,
            "platelets": 240.0,
            "is_demo": False,
        },
    )
    assert s1_res.status_code == 200
    s1_data = s1_res.json()
    assert s1_data["verification"]["output_type"] == "BASELINE_ESTABLISHING"
    assert s1_data["verification"]["routing_decision"] in ["BASELINE_ESTABLISHED", "PROCEED"]
    assert (
        s1_data["verification"]["consistency_score"] is None
    )  # Zero artificial score on cold start

    # 3. Ingest Sample #2 and Sample #3 (Build Established Baseline)
    s2_res = await client.post(
        "/api/v1/cbc-reports/ingest-and-verify",
        json={
            "patient_id": patient_id,
            "collected_at": (now - timedelta(days=30)).isoformat(),
            "analyzer_id": "Sysmex-XN-9000-01",
            "hemoglobin": 13.6,
            "rbc": 4.45,
            "mcv": 88.2,
            "rdw": 12.6,
            "wbc": 6.7,
            "platelets": 245.0,
            "is_demo": False,
        },
    )
    assert s2_res.status_code == 200

    s3_res = await client.post(
        "/api/v1/cbc-reports/ingest-and-verify",
        json={
            "patient_id": patient_id,
            "collected_at": (now - timedelta(days=10)).isoformat(),
            "analyzer_id": "Sysmex-XN-9000-01",
            "hemoglobin": 13.4,
            "rbc": 4.38,
            "mcv": 88.1,
            "rdw": 12.5,
            "wbc": 6.4,
            "platelets": 238.0,
            "is_demo": False,
        },
    )
    assert s3_res.status_code == 200
    s3_data = s3_res.json()
    assert s3_data["verification"]["routing_decision"] == "PROCEED"
    assert s3_data["verification"]["consistency_score"] > 80.0

    # 4. Ingest Sample #4 (Simulated Mislabeled Tube Swap: MCV jumps to 103.5 fL)
    s4_res = await client.post(
        "/api/v1/cbc-reports/ingest-and-verify",
        json={
            "patient_id": patient_id,
            "collected_at": now.isoformat(),
            "analyzer_id": "Sysmex-XN-9000-01",
            "hemoglobin": 10.5,
            "rbc": 3.2,
            "mcv": 103.5,  # Delta MCV = +15.4 fL!
            "rdw": 17.2,
            "wbc": 13.5,
            "platelets": 410.0,
            "is_demo": False,
        },
    )
    assert s4_res.status_code == 200
    s4_data = s4_res.json()
    assert s4_data["verification"]["routing_decision"] == "HARD_LOCK"
    assert s4_data["verification"]["output_type"] == "ESTABLISHED_BASELINE_VERIFICATION"

    # 5. Check Verification Queue with data_source=LIVE
    live_queue_res = await client.get("/api/v1/verification/queue?data_source=LIVE")
    assert live_queue_res.status_code == 200
    live_queue = live_queue_res.json()
    # Ensure our live patient items are in the live queue
    live_mrns = [item["patient_mrn"] for item in live_queue]
    assert mrn in live_mrns

    # 6. Check Verification Queue with data_source=DEMO
    demo_queue_res = await client.get("/api/v1/verification/queue?data_source=DEMO")
    assert demo_queue_res.status_code == 200
    demo_queue = demo_queue_res.json()
    demo_mrns = [item["patient_mrn"] for item in demo_queue]
    assert mrn not in demo_mrns  # Live patient should NOT appear in Demo queue!
