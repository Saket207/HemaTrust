"""The five built-in demo scenarios must give the clinically correct outcome."""

import pytest
from httpx import AsyncClient

EXPECTED = {
    "a": {"PROCEED"},
    "b": {"HARD_LOCK"},
    "c": {"BASELINE_ESTABLISHED"},
    "d": {"PROCEED", "FLAG_FOR_REVIEW"},  # transfusion explains the rise: never a hard lock
}


@pytest.mark.asyncio
@pytest.mark.parametrize("scenario", ["a", "b", "c", "d"])
async def test_demo_scenario_outcomes(client: AsyncClient, scenario: str) -> None:
    res = await client.post(f"/api/v1/demo/run/{scenario}")
    assert res.status_code == 200, res.text
    assert res.json()["decision"] in EXPECTED[scenario]


@pytest.mark.asyncio
async def test_demo_override_releases_locked_case(client: AsyncClient) -> None:
    res = await client.post("/api/v1/demo/run/e")
    assert res.status_code == 200, res.text
    assert res.json()["new_decision"] == "PROCEED"
