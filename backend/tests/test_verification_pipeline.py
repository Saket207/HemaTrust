"""End-to-end integration tests for the full verification decision-support pipeline."""

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_first_time_patient_baseline_establishing(client: AsyncClient) -> None:
    # Register patient
    pat_res = await client.post(
        "/api/v1/patients/",
        json={"mrn": "MRN-PIPE-01", "date_of_birth": "1995-04-12", "sex": "FEMALE"},
    )
    pat_id = pat_res.json()["id"]

    # Ingest 1st report
    rep_res = await client.post(
        "/api/v1/cbc-reports/",
        json={
            "patient_id": pat_id,
            "hemoglobin": 13.5,
            "rbc": 4.5,
            "mcv": 89.0,
            "collected_at": "2025-01-01T08:00:00Z",
        },
    )
    rep_id = rep_res.json()["id"]

    # Run verification
    ver_res = await client.post(f"/api/v1/verification/verify/{rep_id}")
    assert ver_res.status_code == 200
    data = ver_res.json()
    assert data["output_type"] == "BASELINE_ESTABLISHING"
    assert data["routing_decision"] == "BASELINE_ESTABLISHED"
    assert data["consistency_score"] is None  # No score for first-time patient
    assert "Plausibility checks PASSED" in data["explanation"]["model_inference"]


@pytest.mark.asyncio
async def test_sparse_and_established_verification_flow(client: AsyncClient) -> None:
    pat_res = await client.post(
        "/api/v1/patients/",
        json={"mrn": "MRN-PIPE-02", "date_of_birth": "1988-06-20", "sex": "MALE"},
    )
    pat_id = pat_res.json()["id"]

    # Ingest report 1
    await client.post(
        "/api/v1/cbc-reports/",
        json={
            "patient_id": pat_id,
            "hemoglobin": 15.0,
            "rbc": 5.0,
            "mcv": 90.0,
            "rdw": 13.0,
            "wbc": 7.0,
            "platelets": 250.0,
            "collected_at": "2025-01-01T08:00:00Z",
        },
    )

    # Ingest report 2 (Sparse case)
    rep2_res = await client.post(
        "/api/v1/cbc-reports/",
        json={
            "patient_id": pat_id,
            "hemoglobin": 15.1,
            "rbc": 5.05,
            "mcv": 90.2,
            "rdw": 13.1,
            "wbc": 6.9,
            "platelets": 248.0,
            "collected_at": "2025-02-01T08:00:00Z",
        },
    )
    rep2_id = rep2_res.json()["id"]

    ver2_res = await client.post(f"/api/v1/verification/verify/{rep2_id}")
    assert ver2_res.status_code == 200
    ver2_data = ver2_res.json()
    assert ver2_data["output_type"] == "PRELIMINARY_LOW_CONFIDENCE"
    assert ver2_data["confidence_level"] == "LOW"
    assert ver2_data["consistency_score"] is not None

    # Ingest report 3 and 4 (Established baseline)
    await client.post(
        "/api/v1/cbc-reports/",
        json={
            "patient_id": pat_id,
            "hemoglobin": 14.9,
            "rbc": 4.98,
            "mcv": 89.8,
            "rdw": 13.0,
            "wbc": 7.1,
            "platelets": 252.0,
            "collected_at": "2025-03-01T08:00:00Z",
        },
    )
    rep4_res = await client.post(
        "/api/v1/cbc-reports/",
        json={
            "patient_id": pat_id,
            "hemoglobin": 15.05,
            "rbc": 5.02,
            "mcv": 90.1,
            "rdw": 13.0,
            "wbc": 7.0,
            "platelets": 250.0,
            "collected_at": "2025-04-01T08:00:00Z",
        },
    )
    rep4_id = rep4_res.json()["id"]

    ver4_res = await client.post(f"/api/v1/verification/verify/{rep4_id}")
    assert ver4_res.status_code == 200
    ver4_data = ver4_res.json()
    assert ver4_data["output_type"] == "ESTABLISHED_BASELINE_VERIFICATION"
    assert ver4_data["routing_decision"] == "PROCEED"
    assert ver4_data["consistency_score"] >= 75.0


@pytest.mark.asyncio
async def test_wbit_swap_hard_lock(client: AsyncClient) -> None:
    pat_res = await client.post(
        "/api/v1/patients/",
        json={"mrn": "MRN-PIPE-SWAP", "date_of_birth": "1992-03-10", "sex": "FEMALE"},
    )
    pat_id = pat_res.json()["id"]

    # Ingest 3 baseline reports (Female baseline: Hgb ~ 13.0, RBC ~ 4.4, MCV ~ 88.0)
    for i in range(3):
        await client.post(
            "/api/v1/cbc-reports/",
            json={
                "patient_id": pat_id,
                "hemoglobin": 13.0 + (i * 0.1),
                "rbc": 4.4,
                "mcv": 88.0,
                "collected_at": f"2025-0{i + 1}-01T08:00:00Z",
            },
        )

    # Ingest swapped blood report (Male donor profile: Hgb=17.5, RBC=5.8, MCV=97.0)
    swap_res = await client.post(
        "/api/v1/cbc-reports/",
        json={
            "patient_id": pat_id,
            "hemoglobin": 17.5,
            "rbc": 5.8,
            "mcv": 97.0,
            "collected_at": "2025-04-05T08:00:00Z",
        },
    )
    swap_id = swap_res.json()["id"]

    ver_res = await client.post(f"/api/v1/verification/verify/{swap_id}")
    assert ver_res.status_code == 200
    ver_data = ver_res.json()
    assert ver_data["routing_decision"] == "HARD_LOCK"
    assert "HARD-LOCK REPORT" in ver_data["explanation"]["clinical_guidance"]


@pytest.mark.asyncio
async def test_reviewer_notes_recording(client: AsyncClient) -> None:
    pat_res = await client.post(
        "/api/v1/patients/",
        json={"mrn": "MRN-PIPE-REV", "date_of_birth": "1980-01-01", "sex": "MALE"},
    )
    pat_id = pat_res.json()["id"]

    rep_res = await client.post(
        "/api/v1/cbc-reports/",
        json={"patient_id": pat_id, "hemoglobin": 14.5, "collected_at": "2025-01-01T08:00:00Z"},
    )
    rep_id = rep_res.json()["id"]

    ver_res = await client.post(f"/api/v1/verification/verify/{rep_id}")
    ver_id = ver_res.json()["id"]

    rev_res = await client.post(
        f"/api/v1/verification/{ver_id}/review",
        json={"reviewer_notes": "Sample verified after delta check review."},
    )
    assert rev_res.status_code == 200
    rev_data = rev_res.json()
    assert rev_data["is_reviewed"] is True
    assert "Sample verified" in rev_data["reviewer_notes"]
