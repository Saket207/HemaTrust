"""Score every simulated sample against the patient's own EARLIER genuine samples.

One row per checked sample. A row holds the evidence from the identity engine, the
features for the second-opinion model, and the answers of the two older methods that
are kept for comparison (classic delta check, previous rule matrix).
"""

from __future__ import annotations

import os
from typing import Any

import numpy as np
from joblib import Parallel, delayed

from ml.engine.likelihood import PARAMS, PriorSample, build_person_model, score_identity
from ml.engine.second_opinion import evidence_features
from ml.evaluation.cohort import SimPatient, Visit
from ml.features.extractor import extract_verification_features
from ml.rules.delta_matrix import RuleSeverity, evaluate_delta_rules


def _old_rules(visit: Visit, priors: list[Visit]) -> tuple[bool, float]:
    """Previous HemaTrust rule matrix, fed with a correct prior-only baseline."""
    stats = {}
    for p in PARAMS:
        vals = [float(v.values[p]) for v in priors if v.values.get(p) is not None]
        if vals:
            stats[p] = {
                "mean": float(np.mean(vals)),
                "std": max(0.15, float(np.std(vals)) if len(vals) > 1 else 0.5),
            }
    base = {
        "sample_count": len(priors),
        "parameter_stats": stats,
        "newest_report_date": priors[-1].collected_at.isoformat(),
        "is_stale": False,
    }
    rep = dict(visit.values)
    rep["collected_at"] = visit.collected_at.isoformat()
    rep["recent_transfusion"] = visit.recent_transfusion
    rep["pregnancy_status"] = visit.pregnancy_status
    feats = extract_verification_features(rep, base)
    res = evaluate_delta_rules(rep, base, feats)
    flagged = (not res.passed) or any(v.severity == RuleSeverity.CRITICAL for v in res.violations)
    return flagged, 100.0 - res.score


def _classic(visit: Visit, priors: list[Visit]) -> tuple[bool, float]:
    """The delta check used by many labs: only MCV and Hgb, only the last sample."""
    last = priors[-1].values
    score = 0.0
    if visit.values.get("mcv") is not None and last.get("mcv") is not None:
        score = max(score, abs(visit.values["mcv"] - last["mcv"]) / 3.0)
    if visit.values.get("hemoglobin") is not None and last.get("hemoglobin") is not None:
        score = max(score, abs(visit.values["hemoglobin"] - last["hemoglobin"]) / 2.0)
    return score > 1.0, score


def _recorded(visit: Visit) -> bool:
    """Is any clinical event written in the record of this sample?"""
    return visit.recent_transfusion or visit.pregnancy_status == "PREGNANT" or bool(visit.flags)


def _group(visit: Visit) -> str:
    if visit.is_swap:
        return "swap_same_sex" if visit.swap_same_sex else "swap_opposite_sex"
    if not visit.true_events:
        return "no_event"
    return "event_recorded" if _recorded(visit) else "event_not_recorded"


def _score_patients(patients: list[SimPatient], old_rules: bool) -> list[dict[str, Any]]:
    rows = []
    for sp in patients:
        trusted: list[Visit] = []
        for visit in sp.visits:
            if trusted:
                pregnant = visit.pregnancy_status == "PREGNANT"
                model = build_person_model(
                    [PriorSample(v.collected_at, v.values) for v in trusted],
                    visit.collected_at,
                    is_pediatric=sp.is_child,
                )
                ev = score_identity(
                    visit.values,
                    model,
                    has_transfusion=visit.recent_transfusion,
                    has_pregnancy=pregnant,
                    flags=visit.flags,
                )
                row = {
                    "pid": sp.pid,
                    "y": 1 if visit.is_swap else 0,
                    "group": _group(visit),
                    "child": sp.is_child,
                    "recorded": _recorded(visit),
                    "n_prior": len(trusted),
                    "ev": ev,
                    "feat": evidence_features(
                        ev, visit.recent_transfusion, pregnant, len(visit.flags)
                    ),
                }
                row["classic_flag"], row["classic_score"] = _classic(visit, trusted)
                if old_rules:
                    row["old_flag"], row["old_score"] = _old_rules(visit, trusted)
                rows.append(row)
            if not visit.is_swap:
                trusted.append(visit)
    return rows


def score_samples(patients: list[SimPatient], old_rules: bool = False) -> list[dict[str, Any]]:
    """Score all samples. The result does not depend on the number of processes."""
    jobs = max(1, min(5, (os.cpu_count() or 2) - 2))
    chunks = [patients[i : i + 250] for i in range(0, len(patients), 250)]
    if jobs == 1 or len(patients) <= 1000:
        return _score_patients(patients, old_rules)
    parts = Parallel(n_jobs=jobs)(delayed(_score_patients)(c, old_rules) for c in chunks)
    return [row for part in parts for row in part]


def columns(rows: list[dict[str, Any]]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(features, is_swap, log10 likelihood ratio) as arrays."""
    return (
        np.array([r["feat"] for r in rows]),
        np.array([r["y"] for r in rows]),
        np.array([r["ev"].log10_lr for r in rows]),
    )
