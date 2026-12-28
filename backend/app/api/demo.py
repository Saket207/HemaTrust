"""API Endpoints for Interactive Demo Scenarios."""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.services.demo_scenario_service import demo_scenario_service


def _only_in_development() -> None:
    if not (settings.is_development or settings.is_testing):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Only available in development"
        )


router = APIRouter(
    prefix="/demo", tags=["Demo Scenarios"], dependencies=[Depends(_only_in_development)]
)

SCENARIOS_META = [
    {
        "id": "a",
        "title": "Scenario A: Clean Normal Verification",
        "category": "Clean Case",
        "description": "Patient with established baseline. Ingests consistent CBC sample -> Auto-cleared with PROCEED and high consistency score.",
        "badge_color": "#10B981",
    },
    {
        "id": "b",
        "title": "Scenario B: Simulated WBIT Sample Swap",
        "category": "Critical Anomaly",
        "description": "Patient sample swapped with another patient (MCV delta +15.5 fL) -> Triggers HARD_LOCK, 3-part clinical reasoning, and on-chain lock event.",
        "badge_color": "#EF4444",
    },
    {
        "id": "c",
        "title": "Scenario C: First-Time Patient Onboarding",
        "category": "Baseline Initializing",
        "description": "Brand new patient with zero history -> Range plausibility checks pass, seeds baseline #1 without false alarm or score artifact.",
        "badge_color": "#818CF8",
    },
    {
        "id": "d",
        "title": "Scenario D: Transfusion Confound Handled",
        "category": "Confound-Aware",
        "description": "Anemic patient receives 2 units PRBC -> Hemoglobin rise correctly attributed to transfusion, avoiding false WBIT lock.",
        "badge_color": "#38BDF8",
    },
    {
        "id": "e",
        "title": "Scenario E: Pathologist Reviewer Override",
        "category": "Human-in-the-Loop",
        "description": "Pathologist signs off on a flagged/locked sample with mandatory justification -> Anchors EMERGENCY_OVERRIDE to the blockchain.",
        "badge_color": "#C084FC",
    },
]


@router.get("/scenarios")
async def list_demo_scenarios() -> list[dict[str, Any]]:
    """List available demo scenarios with metadata."""
    return SCENARIOS_META


@router.post("/run/{scenario_id}")
async def run_scenario(scenario_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    """Execute a specific clinical demo scenario."""
    try:
        return await demo_scenario_service.run_scenario(db, scenario_id)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to execute demo scenario",
        ) from e
