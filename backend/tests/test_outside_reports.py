"""Old reports from another lab: they can raise a warning, but never clear a tube."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit import BlockchainAuditEvent
from app.models.cbc_report import CBCReport

NOW = datetime.now(UTC).replace(microsecond=0)
SAME = {"hemoglobin": 13.9, "rbc": 4.65, "mcv": 89.4, "mch": 29.9, "rdw": 12.9}
SAME |= {"wbc": 6.6, "platelets": 242.0}
OTHER = {"hemoglobin": 9.1, "rbc": 4.6, "mcv": 66.0, "mch": 19.8, "rdw": 18.5}
OTHER |= {"wbc": 9.5, "platelets": 480.0}
URL = "/api/v1/outside-reports/"


def _day(days_ago: int) -> str:
    return (NOW - timedelta(days=days_ago)).isoformat()


async def _patient(c: AsyncClient) -> str:
    res = await c.post(
        "/api/v1/patients/",
        json={"mrn": f"T-{uuid.uuid4().hex[:8]}", "date_of_birth": "1984-02-01", "sex": "FEMALE"},
    )
    assert res.status_code == 201
    return res.json()["id"]


async def _old(c: AsyncClient, pid: str, values: dict, days_ago: int = 60, **extra):
    body = {
        "patient_id": pid,
        "collected_at": _day(days_ago),
        "outside_lab_name": "City Lab",
        "outside_report_no": f"R{days_ago}",
        **values,
        **extra,
    }
    return await c.post(URL, json=body)


async def _check(c: AsyncClient, pid: str, values: dict, days_ago: int = 0) -> dict:
    """Add an in-house sample, check it, and return the case detail."""
    res = await c.post(
        "/api/v1/cbc-reports/ingest-and-verify",
        json={"patient_id": pid, "collected_at": _day(days_ago), **values},
    )
    assert res.status_code == 200, res.text
    vid = res.json()["verification"]["id"]
    return (await c.get(f"/api/v1/verification/{vid}/case-detail")).json()


async def _as(c: AsyncClient, username: str) -> dict:
    res = await c.post(
        "/api/v1/auth/login", json={"username": username, "password": "hematrust-demo"}
    )
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


@pytest.mark.asyncio
async def test_match_does_not_clear_a_first_sample(client: AsyncClient) -> None:
    pid = await _patient(client)
    added = await _old(client, pid, SAME)
    assert added.status_code == 201, added.text
    assert added.json()["outside_status"] == "UNCONFIRMED"
    assert added.json()["added_by_name"] == "Demo Lab Director"
    case = await _check(client, pid, SAME)
    ver = case["verification"]
    assert ver["routing_decision"] == "BASELINE_ESTABLISHED"
    assert ver["output_type"] == "BASELINE_ESTABLISHING"
    assert ver["consistency_score"] is None
    assert "not fully checked" in ver["explanation"]["model_inference"]
    assert (case["history_basis"], case["outside_reports_used"], case["outside_result"]) == (
        "OUTSIDE_ONLY",
        1,
        "FITS",
    )
    assert case["historical_reports"] and len(case["historical_reports"]) == 1  # only our own


@pytest.mark.asyncio
async def test_mismatch_raises_to_review_and_never_locks(client: AsyncClient) -> None:
    pid = await _patient(client)
    for d in (200, 120, 60):
        assert (await _old(client, pid, SAME, d)).status_code == 201
    case = await _check(client, pid, OTHER)
    assert case["verification"]["routing_decision"] == "FLAG_FOR_REVIEW"
    assert case["outside_result"] == "DOES_NOT_FIT"
    assert "Release" not in case["verification"]["explanation"]["clinical_guidance"]


@pytest.mark.asyncio
async def test_outside_match_does_not_help_a_sample_our_own_history_stops(
    client: AsyncClient,
) -> None:
    pid = await _patient(client)
    for d in (60, 30):
        await _check(client, pid, SAME, d)
    before = (await _check(client, pid, OTHER, 2))["verification"]["routing_decision"]
    assert before in ("FLAG_FOR_REVIEW", "HARD_LOCK")
    for d in (90, 80, 70):  # a careful fake that fits the wrong tube
        await _old(client, pid, OTHER, d)
    case = await _check(client, pid, OTHER, 1)
    assert case["verification"]["routing_decision"] == before
    assert case["history_basis"] == "MIXED"


@pytest.mark.asyncio
async def test_three_own_tests_switch_outside_reports_off(client: AsyncClient) -> None:
    pid = await _patient(client)
    for d in (90, 60, 30):
        assert (await _check(client, pid, SAME, d))["verification"]["routing_decision"] != (
            "HARD_LOCK"
        )
    await _old(client, pid, OTHER, 100)
    case = await _check(client, pid, SAME)
    assert case["verification"]["routing_decision"] == "PROCEED"
    assert case["history_basis"] == "IN_HOUSE"
    assert case["outside_reports_used"] == 0
    assert case["outside_result"] is None


@pytest.mark.asyncio
async def test_outside_reports_never_enter_the_own_history(client: AsyncClient) -> None:
    pid = await _patient(client)
    for d in (90, 60, 30, 20):
        await _old(client, pid, SAME, d)
    await _check(client, pid, SAME)
    base = (await client.get(f"/api/v1/baselines/patient/{pid}")).json()
    assert base["sample_count"] == 1
    own = (await client.get(f"/api/v1/cbc-reports/patient/{pid}")).json()
    assert own["total"] == 1
    old_id = (await client.get(f"{URL}patient/{pid}")).json()[0]["id"]
    assert (await client.post(f"/api/v1/verification/verify/{old_id}")).status_code == 404
    queue = (await client.get("/api/v1/verification/queue")).json()
    assert old_id not in [q["report_id"] for q in queue]


@pytest.mark.asyncio
async def test_second_person_confirms_and_rejected_is_ignored(client: AsyncClient) -> None:
    pid = await _patient(client)
    rid = (await _old(client, pid, SAME)).json()["id"]
    url = f"{URL}{rid}/confirm"
    for decision in ("CONFIRMED", "REJECTED"):  # the person who added it may do neither
        res = await client.post(url, json={"decision": decision, "method": "PHONE"})
        assert res.status_code == 403
        assert "another person" in res.json()["detail"]
    tech = await _as(client, "tech")
    assert (await client.post(url, json={"decision": "CONFIRMED"}, headers=tech)).status_code == 422
    done = await client.post(url, json={"decision": "REJECTED"}, headers=tech)
    assert done.status_code == 200
    assert done.json()["outside_status"] == "REJECTED"
    assert done.json()["confirmed_by_name"] == "Demo Lab Technician"
    again = await client.post(url, json={"decision": "CONFIRMED", "method": "PHONE"}, headers=tech)
    assert again.status_code == 409
    case = await _check(client, pid, OTHER)
    assert case["verification"]["routing_decision"] == "BASELINE_ESTABLISHED"
    assert case["history_basis"] == "NONE"


@pytest.mark.asyncio
async def test_refused_reports(client: AsyncClient, anon_client: AsyncClient) -> None:
    pid = await _patient(client)
    assert (await _old(client, pid, SAME, -2)).status_code == 422
    assert (await _old(client, pid, SAME, 365 * 60)).status_code == 422
    assert (await _old(client, pid, {})).status_code == 422
    assert (await _old(client, pid, {**SAME, "hemoglobin": 90.0})).status_code == 422
    assert (await _old(client, pid, SAME, document_sha256="xyz")).status_code == 422
    doc = "Ab" * 32
    assert (await _old(client, pid, SAME, document_sha256=doc)).status_code == 201
    changed = {**SAME, "hemoglobin": 14.2}
    same_number = await _old(client, pid, changed, 50, outside_report_no="r60")
    same_file = await _old(client, pid, changed, 40, document_sha256=doc.lower())
    same_blood = await _old(client, pid, SAME, 60, outside_report_no="new")
    assert [r.status_code for r in (same_number, same_file, same_blood)] == [409, 409, 409]
    anon_client.headers.pop("Authorization", None)
    assert (await anon_client.get(f"{URL}patient/{pid}")).status_code == 401


@pytest.mark.asyncio
async def test_warnings(client: AsyncClient) -> None:
    first, second = await _patient(client), await _patient(client)
    assert (await _old(client, first, SAME)).json()["flags"] == []
    flags = (await _old(client, second, SAME)).json()["flags"]
    assert flags == ["The same file or report number was also added for another patient."]
    assert first not in str(flags)
    for d in (50, 40, 30):
        await _old(client, first, SAME, d)
    odd = {**OTHER, "mcv": 60.0, "mch": 17.0}
    assert "do not fit" in " ".join((await _old(client, first, odd, 20)).json()["flags"])
    assert "2 years" in " ".join((await _old(client, first, SAME, 900)).json()["flags"])


@pytest.mark.asyncio
async def test_audit_has_no_details_and_finds_a_later_change(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    pid = await _patient(client)
    rid = uuid.UUID((await _old(client, pid, SAME)).json()["id"])
    event = (
        await db_session.execute(
            select(BlockchainAuditEvent).where(BlockchainAuditEvent.report_id == rid)
        )
    ).scalar_one()
    assert event.pathway == "OUTSIDE_REPORT_ADDED"
    assert "City Lab" not in str(event.canonical_payload)
    assert "R60" not in str(event.canonical_payload)
    url = f"/api/v1/audit/{event.id}/reconcile"
    assert (await client.post(url)).json()["status"] == "VERIFIED"
    report = await db_session.get(CBCReport, rid)
    report.hemoglobin = 10.0
    await db_session.flush()
    assert (await client.post(url)).json()["status"] == "TAMPER_DETECTED"
