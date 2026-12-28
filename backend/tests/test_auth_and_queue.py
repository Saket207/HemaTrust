"""Integration tests for RBAC, Verification Queue, Case Detail, and Reviewer Action."""

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_auth_login_with_password(anon_client: AsyncClient) -> None:
    tech = await anon_client.post(
        "/api/v1/auth/login", json={"username": "tech", "password": "hematrust-demo"}
    )
    assert tech.status_code == 200
    data = tech.json()
    assert data["user"]["role"] == "LAB_TECHNICIAN"
    assert "reports:create" in data["user"]["permissions"]
    assert "verification:override" not in data["user"]["permissions"]

    path = await anon_client.post(
        "/api/v1/auth/login",
        json={
            "username": "pathologist",
            "password": "hematrust-demo",
            "wallet_address": "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        },
    )
    assert path.status_code == 200
    assert path.json()["user"]["wallet_address"] == "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
    assert "verification:override" in path.json()["user"]["permissions"]


@pytest.mark.asyncio
async def test_verification_queue_and_case_detail_flow(client: AsyncClient) -> None:
    # 1. Register Patient
    pat_res = await client.post(
        "/api/v1/patients/",
        json={"mrn": "MRN-QUEUE-01", "date_of_birth": "1994-08-20", "sex": "MALE"},
    )
    assert pat_res.status_code == 201
    pat_id = pat_res.json()["id"]

    # 2. Report 1 (First time baseline establishing)
    rep1_res = await client.post(
        "/api/v1/cbc-reports/",
        json={
            "patient_id": pat_id,
            "hemoglobin": 14.5,
            "rbc": 4.8,
            "mcv": 90.0,
            "rdw": 12.5,
            "wbc": 6.5,
            "platelets": 240.0,
            "collected_at": "2025-01-01T08:00:00Z",
        },
    )
    rep1_id = rep1_res.json()["id"]
    ver1_res = await client.post(f"/api/v1/verification/verify/{rep1_id}")
    assert ver1_res.status_code == 200
    ver1_id = ver1_res.json()["id"]

    # 3. Check Queue
    queue_res = await client.get("/api/v1/verification/queue")
    assert queue_res.status_code == 200
    queue = queue_res.json()
    assert len(queue) >= 1

    item1 = next(item for item in queue if item["verification_id"] == ver1_id)
    assert item1["is_first_sample"] is True
    assert item1["has_score"] is False

    # 4. Fetch Case Detail
    detail_res = await client.get(f"/api/v1/verification/{ver1_id}/case-detail")
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["ui_state_category"] == "FIRST_TIME_ESTABLISHING"
    assert detail["patient"]["mrn"] == "MRN-QUEUE-01"

    # 5. Execute Reviewer Action as Lab Tech -> should fail with 403
    tech_tok = (
        await client.post(
            "/api/v1/auth/login", json={"username": "tech", "password": "hematrust-demo"}
        )
    ).json()["access_token"]
    path_tok = (
        await client.post(
            "/api/v1/auth/login", json={"username": "pathologist", "password": "hematrust-demo"}
        )
    ).json()["access_token"]
    tech_action_res = await client.post(
        f"/api/v1/verification/{ver1_id}/action",
        headers={"Authorization": f"Bearer {tech_tok}"},
        json={
            "action": "OVERRIDE",
            "reason": "Unauthorized override attempt",
        },
    )
    assert tech_action_res.status_code == 403

    # 6. Execute Reviewer Action as Pathologist -> should succeed
    path_action_res = await client.post(
        f"/api/v1/verification/{ver1_id}/action",
        headers={"Authorization": f"Bearer {path_tok}"},
        json={
            "action": "APPROVE",
            "reason": "First-time sample clinically inspected and approved for baseline seeding.",
            "actor_address": "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        },
    )
    assert path_action_res.status_code == 200
    action_data = path_action_res.json()
    assert action_data["status"] == "ACTION_RECORDED"
    assert action_data["action"] == "APPROVE"


@pytest.mark.asyncio
async def test_admin_threshold_config_rbac(client: AsyncClient) -> None:
    path_tok = (
        await client.post(
            "/api/v1/auth/login", json={"username": "pathologist", "password": "hematrust-demo"}
        )
    ).json()["access_token"]
    current = (await client.get("/api/v1/config/thresholds")).json()
    assert current["flag_log10_lr"] > 0

    new = {**current, "flag_log10_lr": 3.25}
    fail_res = await client.put(
        "/api/v1/config/thresholds", headers={"Authorization": f"Bearer {path_tok}"}, json=new
    )
    assert fail_res.status_code == 403

    success_res = await client.put("/api/v1/config/thresholds", json=new)  # client is admin
    assert success_res.status_code == 200
    assert success_res.json()["flag_log10_lr"] == 3.25
    # put the original values back for the other tests
    await client.put("/api/v1/config/thresholds", json=current)
