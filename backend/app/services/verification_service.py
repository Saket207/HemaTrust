"""Verification Service: decides whether a blood count belongs to the labelled patient.

1. Build the same-person model from the patient's EARLIER trusted samples only.
2. Compare "same person" with "another patient" (likelihood ratio, ml.engine).
3. Optional machine-learning second opinion (can only raise a case to review).
4. Impossible-value checks, routing decision, swap-partner search.
5. 3-part plain-language explanation, stored baseline refresh, audit anchor.
"""

import math
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.logging_config import get_logger
from app.models.baseline import BiologicalBaseline
from app.models.cbc_report import CBCReport, ReportOrigin, ReportStatus
from app.models.patient import Patient
from app.models.verification import (
    RoutingDecision,
    VerificationOutputType,
    VerificationResult,
)
from app.services.baseline_service import get_trusted_reports, recompute_baseline
from ml.engine.decision import Thresholds, decide, plausibility_problems
from ml.engine.explain import explain
from ml.engine.likelihood import (
    CLINICAL_FLAGS,
    PARAMS,
    PriorSample,
    build_person_model,
    same_person_loglik,
    score_identity,
)
from ml.engine.second_opinion import SecondOpinion, evidence_features

logger = get_logger(__name__)

# Singleton second-opinion model and thresholds, loaded on first use
_SECOND_OPINION: SecondOpinion | None = None
_THRESHOLDS: Thresholds | None = None

ENGINE_VERSION = "identity-lr-v3.0"

# With this many trusted tests from our own lab, reports from other labs are not used at all.
OWN_TESTS_ENOUGH = 3


def get_second_opinion() -> SecondOpinion:
    global _SECOND_OPINION
    if _SECOND_OPINION is None:
        _SECOND_OPINION = SecondOpinion.load()
        logger.info(
            "second_opinion_loaded",
            available=_SECOND_OPINION.available,
            version=_SECOND_OPINION.version,
        )
    return _SECOND_OPINION


def get_thresholds() -> Thresholds:
    global _THRESHOLDS
    if _THRESHOLDS is None:
        _THRESHOLDS = Thresholds.load()
    return _THRESHOLDS


def set_thresholds(values: dict[str, Any]) -> Thresholds:
    """Change the live decision limits and save them."""
    global _THRESHOLDS
    current = get_thresholds()
    data = {**current.__dict__, **{k: v for k, v in values.items() if k in current.__dict__}}
    _THRESHOLDS = Thresholds(**data)
    from app.config import settings

    if not settings.is_testing:  # tests must never overwrite the real limits file
        _THRESHOLDS.save()
    return _THRESHOLDS


def model_version_label() -> str:
    so = get_second_opinion()
    return f"{ENGINE_VERSION}+{so.version}" if so.available else ENGINE_VERSION


def _report_values(r: CBCReport) -> dict[str, float | None]:
    return {p: getattr(r, p) for p in PARAMS}


def _is_pediatric(patient: Patient, when: datetime) -> bool:
    if not patient.date_of_birth:
        return False
    return ((when.date() - patient.date_of_birth).days / 365.25) < 14.0


async def _person_model_for(
    db: AsyncSession, patient: Patient, before: datetime, exclude_report_id: uuid.UUID | None
):
    priors = await get_trusted_reports(
        db, patient.id, before=before, exclude_report_id=exclude_report_id
    )
    model = build_person_model(
        [PriorSample(r.collected_at, _report_values(r)) for r in priors],
        before,
        is_pediatric=_is_pediatric(patient, before),
    )
    return priors, model


FITS_OUTSIDE = "It fits the old reports from outside, but it is not fully checked."
DOES_NOT_FIT_OUTSIDE = "It does not fit the old reports from outside, so a person must check it."


async def _check_against_outside_reports(
    db: AsyncSession,
    patient: Patient,
    report: CBCReport,
    values: dict[str, Any],
    own: list[CBCReport],
    has_transfusion: bool,
    has_pregnancy: bool,
    flags: list[str],
) -> dict[str, Any]:
    """Look at reports from other labs, but only while our own history is short.

    The answer can only be used to raise a decision to review. It can never clear a tube,
    because nobody here can prove that an outside report is real.
    """
    from app.services.outside_report_service import get_outside_reports

    out: dict[str, Any] = {
        "basis": "IN_HOUSE" if own else "NONE",
        "used": 0,
        "result": None,
        "log10_lr": None,
    }
    if len(own) >= OWN_TESTS_ENOUGH:
        return out
    extra = await get_outside_reports(db, patient.id, before=report.collected_at)
    model = build_person_model(
        [PriorSample(r.collected_at, _report_values(r)) for r in [*own, *extra]],
        report.collected_at,
        is_pediatric=_is_pediatric(patient, report.collected_at),
    )
    if not extra or model is None:
        return out
    thresholds = get_thresholds()
    evidence = score_identity(
        values, model, has_transfusion, has_pregnancy, flags, prior_wbit=thresholds.prior_wbit
    )
    out["basis"] = "MIXED" if own else "OUTSIDE_ONLY"
    out["used"] = len(extra)
    out["log10_lr"] = round(evidence.log10_lr, 2)
    fits = decide(evidence, thresholds).routing == "PROCEED"
    out["result"] = "FITS" if fits else "DOES_NOT_FIT"
    return out


async def find_swap_candidate(
    db: AsyncSession,
    report: CBCReport,
    patient: Patient,
    own_loglik: float,
    window_hours: float = 36.0,
    max_candidates: int = 200,
) -> dict[str, Any] | None:
    """Look for another patient whose own history fits this sample much better.

    Candidates are patients who had blood drawn close in time (same ward round or
    batch), because that is where real tube swaps happen. Only a pseudonymous
    sample reference is returned, never the other patient's identity.
    """
    from app.blockchain.canonical import generate_pseudonymous_sample_ref

    lo = report.collected_at - timedelta(hours=window_hours)
    hi = report.collected_at + timedelta(hours=window_hours)
    res = await db.execute(
        select(CBCReport)
        .where(
            CBCReport.patient_id != patient.id,
            CBCReport.collected_at >= lo,
            CBCReport.collected_at <= hi,
            CBCReport.is_demo == report.is_demo,
            CBCReport.origin == ReportOrigin.IN_HOUSE.value,
        )
        .limit(max_candidates)
    )
    best = None
    values = _report_values(report)
    seen: set[uuid.UUID] = set()
    for other in res.scalars().all():
        if other.patient_id in seen:
            continue
        seen.add(other.patient_id)
        pat_res = await db.execute(select(Patient).where(Patient.id == other.patient_id))
        other_patient = pat_res.scalar_one_or_none()
        if other_patient is None:
            continue
        _, m = await _person_model_for(
            db, other_patient, report.collected_at, exclude_report_id=other.id
        )
        if m is None or m.sample_count < 2:
            continue
        ll, used = same_person_loglik(values, m)
        if len(used) < 3:
            continue
        gain = (ll - own_loglik) / math.log(10)
        # Fitting better than a bad match is not enough: the values must also look
        # like this other patient's own blood, not like a random person's.
        if score_identity(values, m).log10_lr >= 0:
            continue
        if gain >= 3.0 and (best is None or gain > best["log10_gain"]):
            best = {
                "sample_ref_hex": generate_pseudonymous_sample_ref(other.patient_id, other.id),
                "log10_gain": round(gain, 2),
                "times_better": "more than a billion" if gain >= 9 else f"{10**gain:,.0f}",
                "candidate_report_id": str(other.id),
            }
    return best


async def verify_report(db: AsyncSession, report_id: uuid.UUID) -> VerificationResult:
    """Run the identity check on one CBC report and store the decision."""
    rep_res = await db.execute(select(CBCReport).where(CBCReport.id == report_id))
    report = rep_res.scalar_one_or_none()
    if not report:
        raise ValueError(f"CBC report '{report_id}' not found")
    if report.origin != ReportOrigin.IN_HOUSE.value:
        raise ValueError("A report from another lab does not get a check of its own")

    pat_res = await db.execute(select(Patient).where(Patient.id == report.patient_id))
    patient = pat_res.scalar_one_or_none()
    if not patient:
        raise ValueError(f"Patient '{report.patient_id}' not found")

    base_res = await db.execute(
        select(BiologicalBaseline).where(BiologicalBaseline.patient_id == report.patient_id)
    )
    baseline = base_res.scalar_one_or_none()

    rep_dict = {
        "id": str(report.id),
        **_report_values(report),
        "collected_at": report.collected_at.isoformat() if report.collected_at else None,
        "recent_transfusion": bool(report.recent_transfusion),
        "pregnancy_status": report.pregnancy_status.value if report.pregnancy_status else "UNKNOWN",
    }
    flags = [f for f in (report.clinical_flags or []) if f in CLINICAL_FLAGS]
    has_transfusion = bool(report.recent_transfusion)
    has_pregnancy = rep_dict["pregnancy_status"] == "PREGNANT"
    pediatric = _is_pediatric(patient, report.collected_at)

    # 1. The patient's own EARLIER, trusted samples only (never this sample).
    priors, person = await _person_model_for(db, patient, report.collected_at, report.id)
    n_prior = len(priors) if person else 0
    has_confound = has_transfusion or has_pregnancy or pediatric or bool(flags)

    if n_prior == 0:
        output_type = VerificationOutputType.BASELINE_ESTABLISHING
    elif n_prior <= 2:
        output_type = VerificationOutputType.PRELIMINARY_LOW_CONFIDENCE
    elif has_confound:
        output_type = VerificationOutputType.CONFOUND_ADJUSTED_VERIFICATION
    else:
        output_type = VerificationOutputType.ESTABLISHED_BASELINE_VERIFICATION

    thresholds = get_thresholds()
    problems = plausibility_problems(rep_dict)
    evidence = None
    so_prob = None
    swap_candidate = None
    consistency_score = None
    engine_score = None
    ml_subscore = None

    if person is None:
        if problems:
            routing_decision = RoutingDecision.HARD_LOCK
            reasons = ["Impossible value: " + "; ".join(problems)]
        else:
            routing_decision = RoutingDecision.BASELINE_ESTABLISHED
            reasons = []
    else:
        evidence = score_identity(
            rep_dict,
            person,
            has_transfusion,
            has_pregnancy,
            flags,
            prior_wbit=thresholds.prior_wbit,
        )
        so = get_second_opinion()
        if so.available:
            so_prob = so.probability(
                evidence_features(evidence, has_transfusion, has_pregnancy, len(flags))
            )
        decision = decide(evidence, thresholds, problems, so_prob)
        routing_decision = RoutingDecision(decision.routing)
        reasons = decision.reasons
        engine_score = round(100.0 * (1.0 - evidence.wbit_probability), 2)
        consistency_score = engine_score
        if so_prob is not None:
            ml_subscore = round(100.0 * (1.0 - so_prob), 1)
        if routing_decision != RoutingDecision.PROCEED and not problems:
            own_ll, _ = same_person_loglik(rep_dict, person, has_transfusion, has_pregnancy, flags)
            try:
                swap_candidate = await find_swap_candidate(db, report, patient, own_ll)
            except Exception as e:  # never block a decision on the search
                logger.warning("swap_candidate_search_failed", error=str(e))

    outside = await _check_against_outside_reports(
        db, patient, report, rep_dict, priors, has_transfusion, has_pregnancy, flags
    )
    raised_by_outside = outside["result"] == "DOES_NOT_FIT" and routing_decision in (
        RoutingDecision.PROCEED,
        RoutingDecision.BASELINE_ESTABLISHED,
    )
    if raised_by_outside:
        routing_decision = RoutingDecision.FLAG_FOR_REVIEW
        reasons = [*reasons, DOES_NOT_FIT_OUTSIDE]

    explanation = explain(
        routing_decision.value,
        output_type.value,
        evidence,
        reasons,
        rep_dict,
        flags,
        swap_candidate=swap_candidate,
        second_opinion=so_prob,
    )
    if outside["result"] == "FITS":
        explanation["model_inference"] += " " + FITS_OUTSIDE
    elif raised_by_outside and evidence is None:
        explanation["model_inference"] = (
            "There is no earlier sample from our own lab. " + DOES_NOT_FIT_OUTSIDE
        )
        explanation["clinical_guidance"] = (
            "REVIEW BEFORE RELEASE. Check the name on the tube, ask the other lab about the old "
            "report, and take a new sample if anything is unclear."
        )
    explanation["evidence"] = {
        "history_basis": outside["basis"],
        "outside_reports_used": outside["used"],
        "outside_result": outside["result"],
        "outside_log10_lr": outside["log10_lr"],
        "engine_version": model_version_label(),
        "prior_samples_used": n_prior,
        "decision_reasons": reasons,
        "plausibility_problems": problems,
        "thresholds": {
            "flag_log10_lr": thresholds.flag_log10_lr,
            "lock_log10_lr": thresholds.lock_log10_lr,
            "second_opinion_flag": thresholds.second_opinion_flag,
            "prior_wbit": thresholds.prior_wbit,
        },
        "identity": evidence.to_dict() if evidence else None,
        "second_opinion_probability": round(so_prob, 4) if so_prob is not None else None,
        "swap_candidate": swap_candidate,
    }

    # Parameter breakdown: expected range comes from the same-person model
    parameter_breakdown: dict[str, Any] = {}
    for p in PARAMS:
        d = evidence.per_parameter.get(p) if evidence else None
        val = rep_dict.get(p)
        mean = d["expected"] if d else None
        sd = ((d["expected_high"] - d["expected_low"]) / 4.0) if d else None
        parameter_breakdown[p] = {
            "current_value": val,
            "baseline_mean": mean,
            "baseline_std": round(sd, 4) if sd else None,
            "expected_low": d["expected_low"] if d else None,
            "expected_high": d["expected_high"] if d else None,
            "delta": round(val - mean, 4) if (d and val is not None) else None,
            "z_score": d["z_score"] if d else None,
            "percent_change": round((val - mean) / mean * 100.0, 2)
            if (d and val is not None and mean)
            else None,
            "log10_lr": d["log10_lr"] if d else None,
        }

    confound_factors = {
        "has_transfusion": has_transfusion,
        "has_pregnancy": has_pregnancy,
        "is_pediatric": pediatric,
        "clinical_flags": flags,
        "is_stale_baseline": bool(baseline.is_stale) if baseline else False,
        "notes": evidence.components_used if evidence else [],
    }

    existing = await db.execute(
        select(VerificationResult).where(VerificationResult.report_id == report.id)
    )
    result_record = existing.scalar_one_or_none()
    if result_record is None:
        result_record = VerificationResult(report_id=report.id, patient_id=patient.id)
        db.add(result_record)
    result_record.baseline_id = baseline.id if baseline else None
    result_record.output_type = output_type
    result_record.routing_decision = routing_decision
    result_record.consistency_score = consistency_score
    result_record.rule_score = engine_score
    result_record.ml_score = ml_subscore
    result_record.confidence_level = baseline.confidence_level if baseline else None
    result_record.parameter_breakdown = parameter_breakdown
    result_record.explanation = explanation
    result_record.confound_factors = confound_factors
    await db.flush()

    # Keep the stored baseline clean: a locked / flagged sample drops out of it.
    await recompute_baseline(db, patient.id)
    if baseline is None:
        base_res = await db.execute(
            select(BiologicalBaseline).where(BiologicalBaseline.patient_id == patient.id)
        )
        new_base = base_res.scalar_one_or_none()
        if new_base is not None:
            result_record.baseline_id = new_base.id
            result_record.confidence_level = new_base.confidence_level
            await db.flush()

    # Non-blocking blockchain audit log
    try:
        from app.services.blockchain_service import (
            enqueue_verification_audit,
            submit_audit_to_blockchain,
        )

        audit_event = await enqueue_verification_audit(db, result_record, patient, report)
        await submit_audit_to_blockchain(db, audit_event)
    except Exception as e:
        logger.warning(
            "blockchain_audit_enqueue_failed", report_id=str(report.id), error=e.__class__.__name__
        )

    logger.info(
        "verification_completed",
        report_id=str(report.id),
        output_type=output_type.value,
        decision=routing_decision.value,
        log10_lr=round(evidence.log10_lr, 2) if evidence else None,
    )
    return result_record


async def get_verification_for_report(
    db: AsyncSession, report_id: uuid.UUID
) -> VerificationResult | None:
    """Retrieve existing verification result for a report."""
    result = await db.execute(
        select(VerificationResult).where(VerificationResult.report_id == report_id)
    )
    return result.scalar_one_or_none()


async def add_reviewer_note(
    db: AsyncSession, verification_id: uuid.UUID, notes: str
) -> VerificationResult:
    """Record clinical reviewer feedback."""
    result = await db.execute(
        select(VerificationResult).where(VerificationResult.id == verification_id)
    )
    record = result.scalar_one_or_none()
    if not record:
        raise ValueError("Verification record not found")

    record.reviewer_notes = notes
    record.is_reviewed = True
    record.reviewed_at = datetime.now(UTC)
    await db.flush()
    return record


async def get_verification_queue(
    db: AsyncSession,
    unreviewed_only: bool = False,
    data_source: str = "ALL",
    limit: int = 100,
) -> list[dict[str, Any]]:
    """Retrieve summarized verification records ordered by clinical severity."""
    from app.blockchain.canonical import generate_pseudonymous_sample_ref

    query = (
        select(VerificationResult, CBCReport, Patient)
        .join(CBCReport, VerificationResult.report_id == CBCReport.id)
        .join(Patient, VerificationResult.patient_id == Patient.id)
    )

    if unreviewed_only:
        query = query.where(VerificationResult.is_reviewed.is_(False))

    ds = data_source.upper().strip()
    if ds == "LIVE":
        query = query.where((Patient.is_demo.is_(False)) & (CBCReport.is_demo.is_(False)))
    elif ds == "DEMO":
        query = query.where((Patient.is_demo.is_(True)) | (CBCReport.is_demo.is_(True)))

    query = query.order_by(VerificationResult.created_at.desc()).limit(limit)
    result = await db.execute(query)
    rows = result.all()

    queue_items = []
    for ver, rep, pat in rows:
        sample_ref = generate_pseudonymous_sample_ref(pat.id, rep.id)
        is_first = ver.output_type == VerificationOutputType.BASELINE_ESTABLISHING
        confounds = ver.confound_factors or {}
        has_confound = bool(
            confounds.get("has_transfusion")
            or confounds.get("has_pregnancy")
            or confounds.get("is_pediatric")
        )

        item = {
            "verification_id": ver.id,
            "report_id": rep.id,
            "patient_id": pat.id,
            "patient_mrn": pat.mrn,
            "patient_sex": pat.sex.value if hasattr(pat.sex, "value") else str(pat.sex),
            "output_type": ver.output_type,
            "routing_decision": ver.routing_decision,
            "consistency_score": ver.consistency_score,
            "confidence_level": ver.confidence_level,
            "has_score": ver.consistency_score is not None,
            "is_first_sample": is_first,
            "is_confound_present": has_confound,
            "is_stale": bool(ver.confidence_level and getattr(ver.baseline, "is_stale", False)),
            "is_reviewed": ver.is_reviewed,
            "is_demo": bool(pat.is_demo or rep.is_demo),
            "collected_at": rep.collected_at,
            "created_at": ver.created_at,
            "sample_ref_hex": sample_ref,
            "notes_summary": ver.reviewer_notes
            or (ver.explanation.get("observed_evidence") if ver.explanation else None),
        }
        queue_items.append(item)

    # Sort severity: HARD_LOCK (0) -> FLAG_FOR_REVIEW (1) -> CONFOUND (2) -> BASELINE_ESTABLISHING (3) -> PROCEED (4)
    def severity_rank(item: dict[str, Any]) -> int:
        dec = item["routing_decision"]
        if dec == RoutingDecision.HARD_LOCK:
            return 0
        if dec == RoutingDecision.FLAG_FOR_REVIEW:
            return 1
        if item["is_confound_present"]:
            return 2
        if item["is_first_sample"]:
            return 3
        return 4

    queue_items.sort(key=severity_rank)
    return queue_items


async def get_case_detail(db: AsyncSession, verification_id: uuid.UUID) -> dict[str, Any]:
    """Retrieve full multi-dimensional context for the Case Detail screen."""
    from app.blockchain.canonical import generate_pseudonymous_sample_ref
    from app.models.audit import BlockchainAuditEvent

    ver_res = await db.execute(
        select(VerificationResult).where(VerificationResult.id == verification_id)
    )
    verification = ver_res.scalar_one_or_none()
    if not verification:
        raise ValueError("Verification record not found")

    rep_res = await db.execute(select(CBCReport).where(CBCReport.id == verification.report_id))
    report = rep_res.scalar_one_or_none()

    pat_res = await db.execute(select(Patient).where(Patient.id == verification.patient_id))
    patient = pat_res.scalar_one_or_none()

    baseline = None
    if verification.baseline_id:
        base_res = await db.execute(
            select(BiologicalBaseline).where(BiologicalBaseline.id == verification.baseline_id)
        )
        baseline = base_res.scalar_one_or_none()

    # Previous historical reports for trend visualization
    hist_res = await db.execute(
        select(CBCReport)
        .where(
            CBCReport.patient_id == patient.id,
            CBCReport.collected_at <= report.collected_at,
            CBCReport.origin == ReportOrigin.IN_HOUSE.value,
        )
        .order_by(CBCReport.collected_at.asc())
        .limit(10)
    )
    historical_reports = hist_res.scalars().all()

    # Blockchain Audit Event
    audit_res = await db.execute(
        select(BlockchainAuditEvent)
        .where(BlockchainAuditEvent.verification_id == verification_id)
        .order_by(BlockchainAuditEvent.created_at)
        .limit(1)
    )
    audit_event = audit_res.scalar_one_or_none()

    # Compute dedicated UI State Category
    confounds = verification.confound_factors or {}
    has_confound = bool(
        confounds.get("has_transfusion")
        or confounds.get("has_pregnancy")
        or confounds.get("is_pediatric")
    )

    if verification.output_type == VerificationOutputType.BASELINE_ESTABLISHING:
        if getattr(patient, "source", None) == "EXTERNAL_TRANSFER":
            ui_state = "EXTERNAL_TRANSFER"
        else:
            ui_state = "FIRST_TIME_ESTABLISHING"
    elif has_confound:
        ui_state = "CONFOUND_PRESENT"
    elif baseline and baseline.is_stale:
        ui_state = "STALE_BASELINE"
    elif verification.output_type == VerificationOutputType.PRELIMINARY_LOW_CONFIDENCE or (
        baseline and baseline.sample_count < 3
    ):
        ui_state = "SPARSE_LOW_CONFIDENCE"
    elif verification.routing_decision in (
        RoutingDecision.HARD_LOCK,
        RoutingDecision.FLAG_FOR_REVIEW,
    ):
        ui_state = "ESTABLISHED_MISMATCH"
    else:
        ui_state = "ESTABLISHED_NORMAL"

    sample_ref = generate_pseudonymous_sample_ref(patient.id, report.id)
    seen = (verification.explanation or {}).get("evidence") or {}

    return {
        "verification": verification,
        "patient": {
            "id": str(patient.id),
            "mrn": patient.mrn,
            "date_of_birth": str(patient.date_of_birth),
            "sex": patient.sex.value if hasattr(patient.sex, "value") else str(patient.sex),
            "source": patient.source.value
            if hasattr(patient.source, "value")
            else str(patient.source),
            "sample_ref": sample_ref,
        },
        "current_report": {
            "id": str(report.id),
            "hemoglobin": report.hemoglobin,
            "rbc": report.rbc,
            "mcv": report.mcv,
            "mch": report.mch,
            "rdw": report.rdw,
            "wbc": report.wbc,
            "platelets": report.platelets,
            "collected_at": report.collected_at.isoformat(),
            "recent_transfusion": report.recent_transfusion,
            "transfusion_date": report.transfusion_date.isoformat()
            if report.transfusion_date
            else None,
            "pregnancy_status": report.pregnancy_status.value
            if hasattr(report.pregnancy_status, "value")
            else str(report.pregnancy_status),
        },
        "baseline": {
            "id": str(baseline.id),
            "sample_count": baseline.sample_count,
            "status": baseline.status.value
            if hasattr(baseline.status, "value")
            else str(baseline.status),
            "confidence_level": baseline.confidence_level.value
            if hasattr(baseline.confidence_level, "value") and baseline.confidence_level
            else (str(baseline.confidence_level) if baseline.confidence_level else "LOW"),
            "is_stale": baseline.is_stale,
            "parameter_stats": baseline.parameter_stats or {},
            "means": {
                k: v.get("mean")
                for k, v in (baseline.parameter_stats or {}).items()
                if isinstance(v, dict)
            },
            "stds": {
                k: v.get("std")
                for k, v in (baseline.parameter_stats or {}).items()
                if isinstance(v, dict)
            },
        }
        if baseline
        else None,
        "historical_reports": [
            {
                "id": str(h.id),
                "hemoglobin": h.hemoglobin,
                "rbc": h.rbc,
                "mcv": h.mcv,
                "mch": h.mch,
                "rdw": h.rdw,
                "wbc": h.wbc,
                "platelets": h.platelets,
                "collected_at": h.collected_at.isoformat(),
            }
            for h in historical_reports
        ],
        "audit_event": {
            "id": str(audit_event.id),
            "event_id_hex": audit_event.event_id_hex,
            "sample_ref_hex": audit_event.sample_ref_hex,
            "report_hash_hex": audit_event.report_hash_hex,
            "pathway": audit_event.pathway.value
            if hasattr(audit_event.pathway, "value")
            else str(audit_event.pathway),
            "status": audit_event.status.value
            if hasattr(audit_event.status, "value")
            else str(audit_event.status),
            "tx_hash": audit_event.tx_hash,
            "block_number": audit_event.block_number,
            "actor_role": audit_event.actor_role,
        }
        if audit_event
        else None,
        "history_basis": seen.get("history_basis")
        or ("IN_HOUSE" if seen.get("prior_samples_used") else "NONE"),
        "outside_reports_used": seen.get("outside_reports_used", 0),
        "outside_result": seen.get("outside_result"),
        "ui_state_category": ui_state,
    }


async def execute_reviewer_action(
    db: AsyncSession,
    verification_id: uuid.UUID,
    action: str,
    reason: str,
    actor_address: str | None = None,
    actor_name: str = "Chief Pathologist",
) -> dict[str, Any]:
    """Execute and record an authorized clinical review/override action."""
    from app.services.blockchain_service import record_emergency_override

    ver_res = await db.execute(
        select(VerificationResult).where(VerificationResult.id == verification_id)
    )
    verification = ver_res.scalar_one_or_none()
    if not verification:
        raise ValueError("Verification record not found")

    previous = verification.routing_decision
    verification.is_reviewed = True
    verification.reviewed_at = datetime.now(UTC)
    verification.reviewer_notes = f"[{action}] {reason} (Sign-off: {actor_name})"

    # What each action means:
    #   APPROVE   reviewer checked: this IS the patient's blood (alarm was false) -> release
    #   OVERRIDE  release anyway for urgent care, doubt remains -> release
    #   REJECT    reviewer confirmed wrong blood / bad sample -> lock, remove from history
    #   FLAG_FOR_REVIEW  escalate to a senior reviewer
    outcome = {
        "APPROVE": "CONFIRMED_GENUINE",
        "OVERRIDE": "OVERRIDDEN",
        "REJECT": "CONFIRMED_WRONG_BLOOD",
        "FLAG_FOR_REVIEW": "ESCALATED",
    }.get(action, action)
    if action in ("OVERRIDE", "APPROVE"):
        verification.routing_decision = RoutingDecision.PROCEED
    elif action == "REJECT":
        verification.routing_decision = RoutingDecision.HARD_LOCK
        rep_res = await db.execute(select(CBCReport).where(CBCReport.id == verification.report_id))
        rep = rep_res.scalar_one_or_none()
        if rep is not None:
            rep.status = ReportStatus.ENTERED_IN_ERROR
    elif action == "FLAG_FOR_REVIEW":
        verification.routing_decision = RoutingDecision.FLAG_FOR_REVIEW
    verification.explanation = {
        **(verification.explanation or {}),
        "review_outcome": {
            "outcome": outcome,
            "decision_before_review": previous.value
            if hasattr(previous, "value")
            else str(previous),
            "reviewed_by": actor_name,
            "reviewed_at": verification.reviewed_at.isoformat(),
        },
    }

    await db.flush()
    # Approved samples join the patient's history; rejected ones leave it.
    await recompute_baseline(db, verification.patient_id)

    # Record on-chain override audit event
    audit_event = await record_emergency_override(
        db=db,
        verification_id=verification.id,
        reason=f"[{action}] {reason}",
        actor_address=actor_address,
    )

    return {
        "verification_id": str(verification.id),
        "status": "ACTION_RECORDED",
        "action": action,
        "new_decision": verification.routing_decision.value,
        "audit_event_id": str(audit_event.id),
        "tx_hash": audit_event.tx_hash,
        "block_number": audit_event.block_number,
    }
