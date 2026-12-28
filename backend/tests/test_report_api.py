"""Unit tests for CBC Report Ingestion API endpoints."""

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_ingest_report_and_auto_mch_derivation(client: AsyncClient) -> None:
    # Create patient
    pat_res = await client.post(
        "/api/v1/patients/",
        json={"mrn": "MRN-REP-01", "date_of_birth": "2000-01-01", "sex": "MALE"},
    )
    patient_id = pat_res.json()["id"]

    # Ingest report without explicit MCH (Hgb=15.0, RBC=5.0 => MCH should be 30.0)
    report_payload = {
        "patient_id": patient_id,
        "hemoglobin": 15.0,
        "rbc": 5.0,
        "mcv": 90.0,
        "rdw": 13.0,
        "wbc": 7.0,
        "platelets": 250.0,
        "collected_at": "2025-06-01T08:00:00Z",
    }
    rep_res = await client.post("/api/v1/cbc-reports/", json=report_payload)
    assert rep_res.status_code == 201
    rep_data = rep_res.json()
    assert rep_data["mch"] == 30.0
    assert rep_data["status"] == "ACTIVE"
    assert rep_data["age_at_collection_days"] is not None
    assert rep_data["age_at_collection_days"] > 9000  # ~25 years


@pytest.mark.asyncio
async def test_transfusion_validation(client: AsyncClient) -> None:
    pat_res = await client.post(
        "/api/v1/patients/",
        json={"mrn": "MRN-REP-TX", "date_of_birth": "1995-05-05", "sex": "FEMALE"},
    )
    patient_id = pat_res.json()["id"]

    # recent_transfusion=True without transfusion_date must fail validation (422)
    invalid_payload = {
        "patient_id": patient_id,
        "hemoglobin": 11.5,
        "collected_at": "2025-06-01T08:00:00Z",
        "recent_transfusion": True,
        "transfusion_date": None,
    }
    res = await client.post("/api/v1/cbc-reports/", json=invalid_payload)
    assert res.status_code == 422


@pytest.mark.asyncio
async def test_patient_reports_listing(client: AsyncClient) -> None:
    pat_res = await client.post(
        "/api/v1/patients/",
        json={"mrn": "MRN-REP-LIST", "date_of_birth": "1990-01-01", "sex": "MALE"},
    )
    patient_id = pat_res.json()["id"]

    # Ingest 3 reports
    for i in range(3):
        await client.post(
            "/api/v1/cbc-reports/",
            json={
                "patient_id": patient_id,
                "hemoglobin": 14.0 + (i * 0.2),
                "rbc": 4.8,
                "mcv": 88.0,
                "collected_at": f"2025-0{i + 1}-01T08:00:00Z",
            },
        )

    list_res = await client.get(f"/api/v1/cbc-reports/patient/{patient_id}")
    assert list_res.status_code == 200
    data = list_res.json()
    assert data["total"] == 3
    assert len(data["items"]) == 3
    # Ordered newest first
    assert "2025-03" in data["items"][0]["collected_at"]
