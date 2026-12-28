"""The chain check, automatic sending of reviewer actions, quiet logs and production rules."""

import subprocess
import sys
import uuid
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.config import settings
from app.database import add_missing_columns
from app.models.audit import AuditEventStatus, BlockchainAuditEvent
from app.models.base import Base
from app.models.cbc_report import CBCReport
from app.services import blockchain_service, patient_service, reconciliation_service

ROOT = Path(__file__).resolve().parents[2]


async def _confirmed_event(client: AsyncClient, db: AsyncSession) -> BlockchainAuditEvent:
    assert (await client.post("/api/v1/demo/run/a")).status_code == 200
    event = (await db.execute(select(BlockchainAuditEvent))).scalars().first()
    event.status = AuditEventStatus.CONFIRMED
    await db.flush()
    return event


@pytest.fixture
def chain(monkeypatch: pytest.MonkeyPatch) -> dict:
    """A small stand-in for the node. `answer` is what the contract returns."""
    state: dict = {"answer": None, "calls": []}

    async def fake_rpc(_client, method: str, params: list):
        state["calls"].append((method, params))
        if method == "eth_chainId":
            return hex(settings.blockchain_chain_id)
        if isinstance(state["answer"], Exception):
            raise state["answer"]
        return state["answer"]

    monkeypatch.setattr(blockchain_service, "_rpc", fake_rpc)
    monkeypatch.setattr(settings, "blockchain_enabled", True)
    return state


def _stored(hash_hex: str) -> str:
    return "0x" + "0" * 64 + hash_hex[2:]


@pytest.mark.asyncio
async def test_reconcile_reads_the_contract(
    client: AsyncClient, db_session: AsyncSession, chain: dict
) -> None:
    settings.blockchain_enabled = False
    event = await _confirmed_event(client, db_session)
    settings.blockchain_enabled = True
    url = f"/api/v1/audit/{event.id}/reconcile"
    real = event.report_hash_hex

    chain["answer"] = _stored(real)
    res = (await client.post(url)).json()
    assert (res["status"], res["checked_against"], res["on_chain_hash"]) == (
        "VERIFIED",
        "chain",
        real,
    )
    call = chain["calls"][-1]
    assert call[0] == "eth_call"
    assert event.event_id_hex[2:] in call[1][0]["data"]

    # Somebody changes the record AND the hash next to it. Only the chain can show that.
    event.canonical_payload = {**event.canonical_payload, "score": 1.0}
    event.report_hash_hex = reconciliation_service.compute_report_hash(event.canonical_payload)
    await db_session.flush()
    res = (await client.post(url)).json()
    assert (res["status"], res["checked_against"]) == ("TAMPER_DETECTED", "chain")


@pytest.mark.asyncio
async def test_reconcile_is_honest_when_the_chain_cannot_answer(
    client: AsyncClient, db_session: AsyncSession, chain: dict
) -> None:
    settings.blockchain_enabled = False
    event = await _confirmed_event(client, db_session)
    settings.blockchain_enabled = True
    url = f"/api/v1/audit/{event.id}/reconcile"
    for answer, words in [
        (ConnectionError("down"), "could not be reached"),
        (RuntimeError("eth_call: Verification event not found"), "has no such record"),
        ("0x", "has no such record"),
    ]:
        chain["answer"] = answer
        res = (await client.post(url)).json()
        assert res["checked_against"] == "database"
        assert words in res["message"]
        assert "weaker" in res["message"]
    event.status = AuditEventStatus.PENDING
    await db_session.flush()
    assert "not confirmed" in (await client.post(url)).json()["message"]


def test_contract_address_from_the_database_is_not_trusted() -> None:
    event = BlockchainAuditEvent(contract_address="0x" + "9" * 40)
    assert blockchain_service.trusted_contract_address(event) != event.contract_address


@pytest.mark.asyncio
async def test_reviewer_action_is_sent_and_survives_a_dead_chain(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    ver_id = (await client.post("/api/v1/demo/run/b")).json()["verification_id"]
    sent = []

    async def broken(_db, event):
        sent.append(event.event_type)
        raise RuntimeError("chain is down")

    monkeypatch.setattr(blockchain_service, "submit_audit_to_blockchain", broken)
    res = await client.post(
        f"/api/v1/verification/{ver_id}/action",
        json={"action": "APPROVE", "reason": "Patient had surgery"},
    )
    assert res.status_code == 200
    assert res.json()["new_decision"] == "PROCEED"
    assert sent == ["EMERGENCY_OVERRIDE"]


@pytest.mark.asyncio
async def test_reviewer_action_has_no_free_text_on_chain(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    ver_id = (await client.post("/api/v1/demo/run/b")).json()["verification_id"]
    await client.post(
        f"/api/v1/verification/{ver_id}/action",
        json={"action": "OVERRIDE", "reason": "VERYSECRETREASON"},
    )
    event = (
        await db_session.execute(
            select(BlockchainAuditEvent).where(
                BlockchainAuditEvent.event_type == "EMERGENCY_OVERRIDE"
            )
        )
    ).scalar_one()
    data = blockchain_service._encode_record_verification(event)
    assert b"VERYSECRETREASON".hex() not in data


@pytest.mark.asyncio
async def test_logs_hold_no_patient_number_and_no_reason(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    lines: list[str] = []

    class Recorder:
        def __getattr__(self, _name):
            return lambda *a, **k: lines.append(f"{a} {k}")

    for module in (patient_service, blockchain_service):
        monkeypatch.setattr(module, "logger", Recorder())
    await client.post(
        "/api/v1/patients/",
        json={"mrn": "SECRET-MRN-1", "date_of_birth": "1990-01-01", "sex": "MALE"},
    )
    ver_id = (await client.post("/api/v1/demo/run/b")).json()["verification_id"]
    await client.post(
        f"/api/v1/verification/{ver_id}/action",
        json={"action": "OVERRIDE", "reason": "VERYSECRETREASON"},
    )
    assert any("patient_created" in line for line in lines)
    assert any("emergency_override_recorded" in line for line in lines)
    assert "SECRET" not in "".join(lines)


@pytest.mark.asyncio
async def test_example_cases_are_refused_in_production(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "auth_secret", settings.auth_secret or "test-only-secret")
    login = {"username": "admin", "password": "hematrust-demo"}
    token = (await client.post("/api/v1/auth/login", json=login)).json()["access_token"]
    client.headers["Authorization"] = f"Bearer {token}"
    monkeypatch.setattr(settings, "environment", "production")
    assert (await client.get("/api/v1/demo/scenarios")).status_code == 403
    assert (await client.post("/api/v1/demo/run/a")).status_code == 403


@pytest.mark.asyncio
async def test_example_reports_are_all_marked_as_demo(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    for case in "abcde":
        assert (await client.post(f"/api/v1/demo/run/{case}")).status_code == 200
    reports = (await db_session.execute(select(CBCReport))).scalars().all()
    assert reports
    assert all(r.is_demo for r in reports)


@pytest.mark.asyncio
async def test_older_database_gets_the_new_columns(tmp_path: Path) -> None:
    engine = create_async_engine(f"sqlite+aiosqlite:///{(tmp_path / 'old.db').as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        for column in ("origin", "outside_flags", "is_demo"):
            await conn.execute(text(f"ALTER TABLE cbc_reports DROP COLUMN {column}"))
        added = await conn.run_sync(add_missing_columns, Base.metadata)
        assert sorted(added) == [
            "cbc_reports.is_demo",
            "cbc_reports.origin",
            "cbc_reports.outside_flags",
        ]
        assert await conn.run_sync(add_missing_columns, Base.metadata) == []
    await engine.dispose()


def test_create_staff_refuses_a_password_on_the_command_line_and_short_ones() -> None:
    script = ROOT / "scripts" / "create_staff.py"
    base = [sys.executable, str(script), "--username", "a", "--name", "A", "--role", "ADMIN"]
    res = subprocess.run(
        [*base, "--password", "x" * 20], capture_output=True, text=True, check=False
    )
    assert res.returncode != 0
    code = (
        "import getpass, runpy, sys; getpass.getpass = lambda *_: 'short';"
        f"m = runpy.run_path({str(script)!r}); m['read_password']()"
    )
    res = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=False)
    assert "at least 12" in res.stderr


def test_event_ids_are_unique_bytes32() -> None:
    assert blockchain_service.is_bytes32("0x" + uuid.uuid4().hex * 2)
    assert not blockchain_service.is_bytes32("0xmismatch_1")
