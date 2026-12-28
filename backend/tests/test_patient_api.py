"""Unit tests for Patient API endpoints."""

import pytest
from httpx import AsyncClient

from app.models.patient import Patient


@pytest.mark.asyncio
async def test_create_and_get_patient(client: AsyncClient) -> None:
    # 1. Create Patient
    payload = {
        "mrn": "MRN-1001",
        "date_of_birth": "1990-05-15",
        "sex": "FEMALE",
        "source": "LOCAL",
    }
    response = await client.post("/api/v1/patients/", json=payload)
    assert response.status_code == 201
    data = response.json()
    assert data["mrn"] == "MRN-1001"
    assert data["sex"] == "FEMALE"
    assert data["source"] == "LOCAL"
    assert data["is_active"] is True
    patient_id = data["id"]

    # 2. Get Patient by ID
    get_res = await client.get(f"/api/v1/patients/{patient_id}")
    assert get_res.status_code == 200
    assert get_res.json()["id"] == patient_id


@pytest.mark.asyncio
async def test_duplicate_mrn_rejected(client: AsyncClient) -> None:
    payload = {
        "mrn": "MRN-DUP-01",
        "date_of_birth": "1985-02-10",
        "sex": "MALE",
        "source": "LOCAL",
    }
    res1 = await client.post("/api/v1/patients/", json=payload)
    assert res1.status_code == 201

    # Duplicate should 409
    res2 = await client.post("/api/v1/patients/", json=payload)
    assert res2.status_code == 409
    assert "already exists" in res2.json()["detail"]


@pytest.mark.asyncio
async def test_list_patients_paginated(client: AsyncClient) -> None:
    for i in range(5):
        await client.post(
            "/api/v1/patients/",
            json={
                "mrn": f"MRN-LIST-{i}",
                "date_of_birth": "1992-01-01",
                "sex": "MALE",
            },
        )

    res = await client.get("/api/v1/patients/?page=1&page_size=3")
    assert res.status_code == 200
    data = res.json()
    assert data["total"] == 5
    assert len(data["items"]) == 3
    assert data["page"] == 1


@pytest.mark.asyncio
async def test_patient_number_is_given_once_and_in_order(client: AsyncClient) -> None:
    payload = {"date_of_birth": "1990-05-15", "sex": "FEMALE", "source": "LOCAL"}
    given = []
    for _ in range(3):
        response = await client.post("/api/v1/patients/", json=payload)
        assert response.status_code == 201
        given.append(response.json()["mrn"])
    first = int(given[0].removeprefix("HT-"))
    assert given == [f"HT-{first + i:06d}" for i in range(3)]


@pytest.mark.asyncio
async def test_a_number_typed_by_hand_is_never_given_again(client: AsyncClient) -> None:
    base = {"date_of_birth": "1990-05-15", "sex": "MALE", "source": "LOCAL"}
    typed = await client.post("/api/v1/patients/", json={**base, "mrn": "HT-000500"})
    assert typed.status_code == 201
    assert (await client.post("/api/v1/patients/", json=base)).json()["mrn"] == "HT-000501"
    again = await client.post("/api/v1/patients/", json={**base, "mrn": "HT-000500"})
    assert again.status_code == 409


def test_patient_number_cannot_be_changed() -> None:
    patient = Patient(mrn="HT-000001")
    patient.mrn = "HT-000001"
    with pytest.raises(ValueError, match="cannot be changed"):
        patient.mrn = "HT-000002"
