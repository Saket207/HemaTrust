"""Baseline computation service.

Computes and stores the biological baseline for a patient based on their
ACTIVE CBC reports. The baseline consists of per-parameter rolling statistics
and metadata about data coverage (sample count, time span, staleness).

Algorithm:
1. Fetch all ACTIVE reports for the patient, ordered by collected_at
2. Apply rolling window (last N reports, configurable)
3. Compute per-parameter stats: mean, std, min, max, median, trend
4. Determine status: NOT_ESTABLISHED / PARTIAL / ESTABLISHED
5. Determine confidence: LOW / MEDIUM / HIGH
6. Check staleness (newest report older than threshold)
7. Upsert the baseline record
"""

import statistics
import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.logging_config import get_logger
from app.models.baseline import BaselineStatus, BiologicalBaseline, ConfidenceLevel
from app.models.cbc_report import CBCReport, ReportOrigin, ReportStatus

logger = get_logger(__name__)


async def get_trusted_reports(
    db: AsyncSession,
    patient_id: uuid.UUID,
    before: datetime | None = None,
    exclude_report_id: uuid.UUID | None = None,
) -> list[CBCReport]:
    """Reports that may be used as the patient's own history.

    A report is NOT trusted when it is not ACTIVE (entered in error, superseded),
    or when its verification ended in HARD_LOCK or FLAG_FOR_REVIEW and nobody has
    approved it yet. Reports from another lab are never part of this history.
    This stops a wrong-blood sample from poisoning the baseline.
    When `before` is given, only reports drawn strictly earlier are returned, so a
    sample is never compared with itself or with later samples.
    """
    from app.models.verification import RoutingDecision, VerificationResult

    query = (
        select(CBCReport)
        .outerjoin(VerificationResult, VerificationResult.report_id == CBCReport.id)
        .where(
            CBCReport.patient_id == patient_id,
            CBCReport.status == ReportStatus.ACTIVE,
            CBCReport.origin == ReportOrigin.IN_HOUSE.value,
            (VerificationResult.id.is_(None))
            | (
                VerificationResult.routing_decision.notin_(
                    [RoutingDecision.HARD_LOCK, RoutingDecision.FLAG_FOR_REVIEW]
                )
            ),
        )
        .order_by(CBCReport.collected_at.asc())
    )
    if before is not None:
        query = query.where(CBCReport.collected_at < before)
    if exclude_report_id is not None:
        query = query.where(CBCReport.id != exclude_report_id)
    result = await db.execute(query)
    return list(result.scalars().unique().all())


# CBC parameters to compute stats for
CBC_PARAMETERS = ["hemoglobin", "rbc", "mcv", "mch", "rdw", "wbc", "platelets"]


def _compute_trend(values: list[float]) -> str:
    """Determine if a parameter is trending up, down, or stable.

    Uses a simple linear comparison of the first half vs second half means.
    A more sophisticated approach (e.g., linear regression) can replace this
    in Phase 2 without changing the schema.
    """
    if len(values) < 4:
        return "stable"

    mid = len(values) // 2
    first_half_mean = statistics.mean(values[:mid])
    second_half_mean = statistics.mean(values[mid:])

    # Use 5% relative change as the threshold for trend detection
    if first_half_mean == 0:
        return "stable"
    relative_change = (second_half_mean - first_half_mean) / abs(first_half_mean)

    if relative_change > 0.05:
        return "increasing"
    elif relative_change < -0.05:
        return "decreasing"
    return "stable"


import math

# Half-life for exponential time-decay weighting (180 days)
HALF_LIFE_DAYS = 180.0
LAMBDA_DECAY = math.log(2) / HALF_LIFE_DAYS

# Minimum std floors to prevent zero variance on identical samples
STD_FLOORS = {
    "hemoglobin": 0.25,
    "rbc": 0.08,
    "mcv": 1.0,
    "mch": 0.4,
    "rdw": 0.3,
    "wbc": 0.5,
    "platelets": 10.0,
}


def _ensure_utc(dt: datetime | None) -> datetime | None:
    """Ensure datetime has UTC timezone."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt


def _check_staleness(newest_date: datetime | None) -> bool:
    """Check if the baseline is stale (newest report too old)."""
    newest_utc = _ensure_utc(newest_date)
    if newest_utc is None:
        return False

    now = datetime.now(UTC)
    days_since_last = (now - newest_utc).days
    return days_since_last > settings.baseline_staleness_days


def _compute_parameter_stats(
    reports: list[CBCReport],
) -> dict[str, dict]:
    """Compute per-parameter exponential time-decay weighted statistics from a list of reports.

    Recent reports have greater weight than older historical reports.
    """
    stats: dict[str, dict] = {}
    if not reports:
        return stats

    newest_time = _ensure_utc(reports[-1].collected_at)

    for param in CBC_PARAMETERS:
        # Extract pairs of (value, collected_at)
        valid_entries = [
            (getattr(r, param), _ensure_utc(r.collected_at))
            for r in reports
            if getattr(r, param) is not None
        ]

        if not valid_entries:
            continue

        values = [v[0] for v in valid_entries]
        dates = [v[1] for v in valid_entries]

        # Calculate exponential decay weights based on elapsed days from newest report
        weights = []
        for d in dates:
            days_ago = (
                max(0.0, (newest_time - d).total_seconds() / 86400.0) if newest_time and d else 0.0
            )
            weights.append(math.exp(-LAMBDA_DECAY * days_ago))

        sum_w = sum(weights)
        weighted_mean = sum(w * v for w, v in zip(weights, values, strict=False)) / sum_w

        if len(values) > 1 and sum_w > 0:
            weighted_var = (
                sum(w * ((v - weighted_mean) ** 2) for w, v in zip(weights, values, strict=False))
                / sum_w
            )
            calc_std = math.sqrt(weighted_var)
        else:
            calc_std = 0.0

        # Enforce conservative minimum std floor
        effective_std = max(calc_std, STD_FLOORS.get(param, 0.1))

        param_stats: dict = {
            "mean": round(weighted_mean, 4),
            "std": round(effective_std, 4),
            "raw_std": round(calc_std, 4),
            "min": round(min(values), 4),
            "max": round(max(values), 4),
            "median": round(statistics.median(values), 4),
            "count": len(values),
            "last_value": round(values[-1], 4),
            "trend": _compute_trend(values),
        }
        stats[param] = param_stats

    return stats


def _determine_status(sample_count: int) -> BaselineStatus:
    """Determine baseline status based on number of ACTIVE reports."""
    if sample_count < settings.baseline_partial_threshold:
        return BaselineStatus.NOT_ESTABLISHED
    elif sample_count < settings.baseline_established_threshold:
        return BaselineStatus.PARTIAL
    else:
        return BaselineStatus.ESTABLISHED


def _determine_confidence(
    sample_count: int,
    oldest_date: datetime | None,
    newest_date: datetime | None,
    is_stale: bool = False,
) -> ConfidenceLevel | None:
    """Determine confidence level based on sample count, time span, and staleness.

    Stale baselines are degraded by one confidence tier.
    """
    if sample_count == 0:
        return None

    if sample_count < settings.baseline_established_threshold:
        return ConfidenceLevel.LOW

    # Base confidence calculation
    confidence = ConfidenceLevel.MEDIUM
    oldest_utc = _ensure_utc(oldest_date)
    newest_utc = _ensure_utc(newest_date)
    if oldest_utc and newest_utc:
        span_days = (newest_utc - oldest_utc).days
        if (
            sample_count >= settings.baseline_high_confidence_min_samples
            and span_days >= settings.baseline_high_confidence_min_days
        ):
            confidence = ConfidenceLevel.HIGH

    # Degrade confidence if baseline is stale (data too old to fully represent current biology)
    if is_stale:
        if confidence == ConfidenceLevel.HIGH:
            confidence = ConfidenceLevel.MEDIUM
        elif confidence == ConfidenceLevel.MEDIUM:
            confidence = ConfidenceLevel.LOW

    return confidence


async def recompute_baseline(db: AsyncSession, patient_id: uuid.UUID) -> BiologicalBaseline:
    """Recompute and upsert the biological baseline for a patient.

    Called automatically after every report ingestion.
    """
    # 1. Fetch trusted reports (ACTIVE, and not locked / waiting for review), chronologically
    reports = await get_trusted_reports(db, patient_id)
    sample_count = len(reports)

    # 2. Compute stats (if any reports exist)
    parameter_stats = _compute_parameter_stats(reports) if reports else None
    oldest_date = reports[0].collected_at if reports else None
    newest_date = reports[-1].collected_at if reports else None

    # 3. Determine status and confidence
    status = _determine_status(sample_count)
    is_stale = _check_staleness(newest_date)
    confidence = _determine_confidence(sample_count, oldest_date, newest_date, is_stale=is_stale)

    # 4. Build window config
    window_config = {
        "window_type": "all_active",
        "report_ids": [str(r.id) for r in reports],
    }

    # 5. Upsert baseline
    existing_result = await db.execute(
        select(BiologicalBaseline).where(BiologicalBaseline.patient_id == patient_id)
    )
    baseline = existing_result.scalar_one_or_none()

    now = datetime.now(UTC)

    if baseline is None:
        baseline = BiologicalBaseline(
            patient_id=patient_id,
            status=status,
            confidence_level=confidence,
            sample_count=sample_count,
            parameter_stats=parameter_stats,
            window_config=window_config,
            oldest_report_date=oldest_date,
            newest_report_date=newest_date,
            is_stale=is_stale,
            last_updated=now,
        )
        db.add(baseline)
    else:
        baseline.status = status
        baseline.confidence_level = confidence
        baseline.sample_count = sample_count
        baseline.parameter_stats = parameter_stats
        baseline.window_config = window_config
        baseline.oldest_report_date = oldest_date
        baseline.newest_report_date = newest_date
        baseline.is_stale = is_stale
        baseline.last_updated = now

    await db.flush()

    logger.info(
        "baseline_recomputed",
        patient_id=str(patient_id),
        status=status.value,
        confidence=confidence.value if confidence else None,
        sample_count=sample_count,
        is_stale=is_stale,
    )

    return baseline


async def get_baseline(db: AsyncSession, patient_id: uuid.UUID) -> BiologicalBaseline | None:
    """Retrieve the current baseline for a patient."""
    result = await db.execute(
        select(BiologicalBaseline).where(BiologicalBaseline.patient_id == patient_id)
    )
    return result.scalar_one_or_none()
