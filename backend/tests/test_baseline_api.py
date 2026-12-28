"""Unit tests for Baseline API endpoints."""

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_baseline_api_endpoints(client: AsyncClient) -> None:
    # 1. Create Patient
    pat_res = await client.post(
        "/api/v1/patients/",
        json={"mrn": "MRN-BASE-API", "date_of_birth": "1995-03-12", "sex": "FEMALE"},
    )
    patient_id = pat_res.json()["id"]

    # Baseline before reports should return 404
    no_base_res = await client.get(f"/api/v1/baselines/patient/{patient_id}")
    assert no_base_res.status_code == 404

    # Ingest 1 report
    await client.post(
        "/api/v1/cbc-reports/",
        json={
            "patient_id": patient_id,
            "hemoglobin": 13.8,
            "rbc": 4.6,
            "mcv": 89.0,
            "collected_at": "2025-01-10T08:00:00Z",
        },
    )

    # Baseline should now return PARTIAL
    base_res = await client.get(f"/api/v1/baselines/patient/{patient_id}")
    assert base_res.status_code == 200
    base_data = base_res.json()
    assert base_data["status"] == "PARTIAL"
    assert base_data["sample_count"] == 1
    assert base_data["confidence_level"] == "LOW"

    # Force recompute endpoint
    recompute_res = await client.post(f"/api/v1/baselines/patient/{patient_id}/recompute")
    assert recompute_res.status_code == 200
    assert recompute_res.json()["status"] == "PARTIAL"
