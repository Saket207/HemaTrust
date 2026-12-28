"""Security and privacy rules: no anonymous access, roles enforced, lockout, dev-only tools."""

import pytest
from httpx import AsyncClient


async def _login(c: AsyncClient, username: str) -> dict:
    res = await c.post(
        "/api/v1/auth/login", json={"username": username, "password": "hematrust-demo"}
    )
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


@pytest.mark.asyncio
async def test_no_access_without_login(anon_client: AsyncClient) -> None:
    for method, url in [
        ("get", "/api/v1/verification/queue"),
        ("get", "/api/v1/patients/"),
        ("get", "/api/v1/audit/records"),
        ("post", "/api/v1/patients/"),
        ("get", "/api/v1/auth/me"),
    ]:
        res = (
            await getattr(anon_client, method)(url)
            if method == "get"
            else await anon_client.post(url, json={})
        )
        assert res.status_code == 401, url


@pytest.mark.asyncio
async def test_forged_or_tampered_token_rejected(anon_client: AsyncClient) -> None:
    headers = await _login(anon_client, "tech")
    token = headers["Authorization"].split(" ")[1]
    prefix, body, sig = token.split(".")
    forged = f"{prefix}.{body}.{sig[:-2]}AA"
    for bad in ["ht-token-admin", forged, "ht1.e30.abc"]:
        res = await anon_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {bad}"})
        assert res.status_code == 401


@pytest.mark.asyncio
async def test_wrong_password_and_lockout(anon_client: AsyncClient) -> None:
    for _ in range(5):
        res = await anon_client.post(
            "/api/v1/auth/login", json={"username": "tech", "password": "nope"}
        )
        assert res.status_code == 401
    res = await anon_client.post(
        "/api/v1/auth/login", json={"username": "tech", "password": "hematrust-demo"}
    )
    assert res.status_code == 423


@pytest.mark.asyncio
async def test_technician_cannot_override_or_change_config(anon_client: AsyncClient) -> None:
    tech = await _login(anon_client, "tech")
    res = await anon_client.put(
        "/api/v1/config/thresholds",
        json={
            "flag_log10_lr": 1,
            "lock_log10_lr": 2,
            "second_opinion_flag": 0.5,
            "prior_wbit": 0.001,
        },
        headers=tech,
    )
    assert res.status_code == 403
    res = await anon_client.post(
        "/api/v1/audit/override",
        json={"verification_id": "00000000-0000-0000-0000-000000000000", "reason": "x" * 20},
        headers=tech,
    )
    assert res.status_code in (403, 422)
    res = await anon_client.post("/api/v1/dev/reset-all", headers=tech)
    assert res.status_code == 403


@pytest.mark.asyncio
async def test_dev_tools_refused_outside_development(client: AsyncClient) -> None:
    # Tests run with ENVIRONMENT=testing, so dev-only endpoints must refuse even an admin.
    assert (await client.post("/api/v1/dev/reset-all")).status_code == 403
    assert (await client.post("/api/v1/dev/clear-demo")).status_code == 403


@pytest.mark.asyncio
async def test_anchor_requires_real_receipt(client: AsyncClient) -> None:
    pat = await client.post(
        "/api/v1/patients/",
        json={"mrn": "MRN-ANCHOR-1", "date_of_birth": "1990-01-01", "sex": "MALE"},
    )
    rep = await client.post(
        "/api/v1/cbc-reports/",
        json={
            "patient_id": pat.json()["id"],
            "hemoglobin": 14.0,
            "collected_at": "2025-01-01T08:00:00Z",
        },
    )
    await client.post(f"/api/v1/verification/verify/{rep.json()['id']}")
    rec = (await client.get("/api/v1/audit/records")).json()[0]
    res = await client.post(
        f"/api/v1/audit/{rec['id']}/anchor",
        json={"tx_hash": "0x" + "ab" * 32, "block_number": 1},
    )
    # No blockchain node in tests: a made-up transaction must never be accepted as confirmed.
    assert res.status_code == 409
    after = (await client.get(f"/api/v1/audit/{rec['id']}")).json()
    assert after["status"] != "CONFIRMED"


@pytest.mark.asyncio
async def test_access_is_logged(client: AsyncClient, db_session) -> None:
    from sqlalchemy import select

    from app.models.user import AccessLog

    rows = (await db_session.execute(select(AccessLog))).scalars().all()
    assert any(r.action == "login" and r.success for r in rows)
