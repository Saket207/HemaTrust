"""The baseline must never contain the sample being checked, later samples, or locked samples."""

import pytest
from httpx import AsyncClient

GOOD = {"hemoglobin": 13.0, "rbc": 4.4, "mcv": 88.0, "rdw": 13.0, "wbc": 6.5, "platelets": 250.0}
SWAP = {"hemoglobin": 16.9, "rbc": 5.7, "mcv": 97.5, "rdw": 12.2, "wbc": 8.4, "platelets": 205.0}


async def _patient(client: AsyncClient, mrn: str) -> str:
    res = await client.post(
        "/api/v1/patients/", json={"mrn": mrn, "date_of_birth": "1985-02-02", "sex": "FEMALE"}
    )
    return res.json()["id"]


async def _ingest_verify(client: AsyncClient, pid: str, values: dict, when: str, **extra) -> dict:
    res = await client.post(
        "/api/v1/cbc-reports/ingest-and-verify",
        json={"patient_id": pid, "collected_at": when, **values, **extra},
    )
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.asyncio
async def test_sample_is_not_compared_with_itself(client: AsyncClient) -> None:
    pid = await _patient(client, "MRN-BI-1")
    first = await _ingest_verify(client, pid, GOOD, "2025-01-01T08:00:00Z")
    assert first["verification"]["output_type"] == "BASELINE_ESTABLISHING"
    second = await _ingest_verify(client, pid, GOOD, "2025-02-01T08:00:00Z")
    ev = second["verification"]["explanation"]["evidence"]
    assert ev["prior_samples_used"] == 1  # only the first sample, never itself


@pytest.mark.asyncio
async def test_locked_swap_does_not_poison_the_baseline(client: AsyncClient) -> None:
    pid = await _patient(client, "MRN-BI-2")
    for i, day in enumerate(["01", "02", "03"]):
        await _ingest_verify(
            client, pid, {**GOOD, "hemoglobin": 13.0 + 0.1 * i}, f"2025-{day}-01T08:00:00Z"
        )
    swap = await _ingest_verify(client, pid, SWAP, "2025-04-01T08:00:00Z")
    assert swap["verification"]["routing_decision"] == "HARD_LOCK"

    # The next genuine sample must still be released, because the swap was kept out of history.
    nxt = await _ingest_verify(client, pid, GOOD, "2025-05-01T08:00:00Z")
    assert nxt["verification"]["explanation"]["evidence"]["prior_samples_used"] == 3
    assert nxt["verification"]["routing_decision"] == "PROCEED"

    base = (await client.get(f"/api/v1/baselines/patient/{pid}")).json()
    assert base["sample_count"] == 4  # three before + the new genuine one, not the swap


@pytest.mark.asyncio
async def test_reviewer_reject_marks_report_entered_in_error(client: AsyncClient) -> None:
    pid = await _patient(client, "MRN-BI-3")
    for day in ["01", "02", "03"]:
        await _ingest_verify(client, pid, GOOD, f"2025-{day}-01T08:00:00Z")
    swap = await _ingest_verify(client, pid, SWAP, "2025-04-01T08:00:00Z")
    ver_id = swap["verification"]["id"]
    res = await client.post(
        f"/api/v1/verification/{ver_id}/action",
        json={
            "action": "REJECT",
            "reason": "Ward confirmed the tube was labelled for the wrong patient.",
        },
    )
    assert res.status_code == 200
    rep = (await client.get(f"/api/v1/cbc-reports/{swap['report']['id']}")).json()
    assert rep["status"] == "ENTERED_IN_ERROR"
    live = (await client.get("/api/v1/ml/live")).json()
    assert live["review_outcomes"]["CONFIRMED_WRONG_BLOOD"] == 1


@pytest.mark.asyncio
async def test_clinical_flags_are_validated(client: AsyncClient) -> None:
    pid = await _patient(client, "MRN-BI-4")
    bad = await client.post(
        "/api/v1/cbc-reports/",
        json={
            "patient_id": pid,
            "collected_at": "2025-01-01T08:00:00Z",
            **GOOD,
            "clinical_flags": ["MAGIC"],
        },
    )
    assert bad.status_code == 422
    ok = await client.post(
        "/api/v1/cbc-reports/",
        json={
            "patient_id": pid,
            "collected_at": "2025-01-01T08:00:00Z",
            **GOOD,
            "clinical_flags": ["chemotherapy"],
        },
    )
    assert ok.status_code == 201
    assert ok.json()["clinical_flags"] == ["CHEMOTHERAPY"]


@pytest.mark.asyncio
async def test_future_collection_time_rejected(client: AsyncClient) -> None:
    pid = await _patient(client, "MRN-BI-5")
    res = await client.post(
        "/api/v1/cbc-reports/",
        json={"patient_id": pid, "collected_at": "2099-01-01T08:00:00Z", **GOOD},
    )
    assert res.status_code == 422


@pytest.mark.asyncio
async def test_case_opens_after_several_reviews(client: AsyncClient) -> None:
    """Every review adds an audit event; the case page must still open."""
    pid = await _patient(client, "MRN-BI-9")
    for month in ("01", "02", "03"):
        await _ingest_verify(client, pid, GOOD, f"2025-{month}-01T08:00:00Z")
    bad = await _ingest_verify(client, pid, SWAP, "2025-04-01T08:00:00Z")
    vid = bad["verification"]["id"]
    for action in ("FLAG_FOR_REVIEW", "REJECT"):
        res = await client.post(
            f"/api/v1/verification/{vid}/action",
            json={"action": action, "reason": "Checked at the bench by two people."},
        )
        assert res.status_code == 200, res.text
    res = await client.get(f"/api/v1/verification/{vid}/case-detail")
    assert res.status_code == 200, res.text


@pytest.mark.asyncio
async def test_swap_partner_must_really_fit(client: AsyncClient) -> None:
    """A patient who only fits a little better is not named; the true partner is."""
    owner = await _patient(client, "MRN-SP-1")
    bystander = await _patient(client, "MRN-SP-2")
    partner = await _patient(client, "MRN-SP-3")
    other = {
        "hemoglobin": 14.4,
        "rbc": 4.9,
        "mcv": 92.0,
        "rdw": 12.9,
        "wbc": 7.4,
        "platelets": 300.0,
    }
    for month in ("01", "02", "03"):
        await _ingest_verify(client, owner, GOOD, f"2025-{month}-01T08:00:00Z")
        await _ingest_verify(client, bystander, other, f"2025-{month}-01T08:00:00Z")
        await _ingest_verify(client, partner, SWAP, f"2025-{month}-01T08:00:00Z")
    await _ingest_verify(client, bystander, other, "2025-04-01T08:30:00Z")
    res = await _ingest_verify(client, owner, SWAP, "2025-04-01T08:00:00Z")
    assert res["verification"]["explanation"]["evidence"]["swap_candidate"] is None
    await _ingest_verify(client, partner, GOOD, "2025-04-02T08:10:00Z")
    res = await _ingest_verify(client, owner, SWAP, "2025-04-02T08:20:00Z")
    assert res["verification"]["explanation"]["evidence"]["swap_candidate"] is not None
