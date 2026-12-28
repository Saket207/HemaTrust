"""Model monitoring: measured accuracy, live review outcomes, and analyser drift.

* /ml/metrics  - the evaluation written by `python -m ml.evaluation.run` (never typed-in numbers)
* /ml/live     - what happened in THIS lab: decisions, and how reviewers judged the alarms
* /ml/drift    - are recent results shifting compared with earlier ones (analyser calibration)?
"""

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.cbc_report import CBCReport
from app.models.verification import RoutingDecision, VerificationOutputType, VerificationResult

router = APIRouter(prefix="/ml", tags=["ML Monitoring"])

METRICS_FILE = (
    Path(__file__).resolve().parents[3] / "ml" / "evaluation" / "results" / "metrics.json"
)
DRIFT_PARAMS = ["hemoglobin", "mcv", "mch", "rdw", "wbc", "platelets"]


@router.get("/metrics")
async def get_model_metrics() -> dict[str, Any]:
    if not METRICS_FILE.exists():
        raise HTTPException(
            status_code=404,
            detail="No evaluation found. Run: python -m ml.evaluation.run",
        )
    data = json.loads(METRICS_FILE.read_text(encoding="utf-8"))
    data["limitations_note"] = (
        "Measured on a simulated stress-test cohort, not on real patients. "
        "Not cleared by FDA, CE-IVD or CDSCO. Every alarm needs a human reviewer."
    )
    return data


@router.get("/live")
async def get_live_outcomes(
    include_demo: bool = False, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    query = select(VerificationResult, CBCReport).join(
        CBCReport, VerificationResult.report_id == CBCReport.id
    )
    if not include_demo:
        query = query.where(CBCReport.is_demo.is_(False))
    rows = (await db.execute(query)).all()
    decisions: dict[str, int] = {}
    checked = 0
    alarms = 0
    outcomes = {"CONFIRMED_WRONG_BLOOD": 0, "CONFIRMED_GENUINE": 0, "OVERRIDDEN": 0, "ESCALATED": 0}
    for ver, _rep in rows:
        before = ver.routing_decision
        review = (ver.explanation or {}).get("review_outcome")
        if review:
            before = RoutingDecision(review.get("decision_before_review", before.value))
            outcomes[review["outcome"]] = outcomes.get(review["outcome"], 0) + 1
        decisions[before.value] = decisions.get(before.value, 0) + 1
        if ver.output_type != VerificationOutputType.BASELINE_ESTABLISHING:
            checked += 1
            if before in (RoutingDecision.HARD_LOCK, RoutingDecision.FLAG_FOR_REVIEW):
                alarms += 1
    judged = outcomes["CONFIRMED_WRONG_BLOOD"] + outcomes["CONFIRMED_GENUINE"]
    return {
        "samples": len(rows),
        "checked_against_history": checked,
        "decisions_before_review": decisions,
        "alarms": alarms,
        "alarm_rate": round(alarms / checked, 4) if checked else None,
        "review_outcomes": outcomes,
        "observed_ppv": round(outcomes["CONFIRMED_WRONG_BLOOD"] / judged, 4) if judged else None,
        "note": (
            "observed_ppv = alarms a reviewer confirmed as wrong blood, divided by all alarms a reviewer "
            "judged. It becomes meaningful after many reviews."
        ),
    }


@router.get("/drift")
async def get_feature_drift(
    recent_days: int = 30, db: AsyncSession = Depends(get_db)
) -> list[dict[str, Any]]:
    """Compare the last `recent_days` of results with the 180 days before (KS test)."""
    from scipy import stats

    rows = (
        (
            await db.execute(
                select(CBCReport).where(
                    CBCReport.is_demo.is_(False), CBCReport.origin == "IN_HOUSE"
                )
            )
        )
        .scalars()
        .all()
    )
    if not rows:
        return []
    newest = max(
        r.collected_at if r.collected_at.tzinfo else r.collected_at.replace(tzinfo=UTC)
        for r in rows
    )
    cut = newest - timedelta(days=recent_days)
    start = cut - timedelta(days=180)
    out = []
    for p in DRIFT_PARAMS:
        recent, ref = [], []
        for r in rows:
            v = getattr(r, p)
            if v is None:
                continue
            t = r.collected_at if r.collected_at.tzinfo else r.collected_at.replace(tzinfo=UTC)
            if t > cut:
                recent.append(v)
            elif t > start:
                ref.append(v)
        if len(recent) < 20 or len(ref) < 20:
            out.append(
                {
                    "parameter": p.upper(),
                    "status": "NOT_ENOUGH_DATA",
                    "recent_n": len(recent),
                    "reference_n": len(ref),
                }
            )
            continue
        ks, pv = stats.ks_2samp(ref, recent)
        status = "DRIFT_DETECTED" if pv < 0.01 else ("WARNING" if pv < 0.05 else "STABLE")
        out.append(
            {
                "parameter": p.upper(),
                "reference_n": len(ref),
                "recent_n": len(recent),
                "baseline_mean": round(sum(ref) / len(ref), 2),
                "live_mean": round(sum(recent) / len(recent), 2),
                "ks_statistic": round(float(ks), 4),
                "p_value": round(float(pv), 4),
                "drift_detected": status == "DRIFT_DETECTED",
                "status": status,
            }
        )
    return out


@router.get("/generated-at")
async def metrics_generated_at() -> dict[str, Any]:
    if not METRICS_FILE.exists():
        return {"generated_at": None}
    return {"generated_at": datetime.fromtimestamp(METRICS_FILE.stat().st_mtime, UTC).isoformat()}
