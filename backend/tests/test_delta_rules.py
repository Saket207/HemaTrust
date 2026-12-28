"""Unit tests for deterministic rule-based delta matrix."""

from ml.features.extractor import extract_verification_features
from ml.rules.delta_matrix import RuleSeverity, evaluate_delta_rules


def test_normal_stable_passes_rules() -> None:
    rep = {
        "hemoglobin": 15.1,
        "rbc": 5.05,
        "mcv": 90.2,
        "mch": 29.9,
        "collected_at": "2025-02-01T08:00:00Z",
    }
    baseline = {
        "sample_count": 4,
        "newest_report_date": "2025-01-10T08:00:00Z",
        "parameter_stats": {
            "hemoglobin": {"mean": 15.0, "std": 0.3},
            "rbc": {"mean": 5.0, "std": 0.15},
            "mcv": {"mean": 90.0, "std": 1.0},
            "mch": {"mean": 30.0, "std": 0.5},
        },
    }
    feats = extract_verification_features(rep, baseline)
    res = evaluate_delta_rules(rep, baseline, feats)
    assert res.passed is True
    assert res.score >= 95.0
    assert len(res.violations) == 0


def test_acute_mcv_violation_triggered() -> None:
    # MCV jumps 8.0 fL in 5 days without transfusion
    rep = {"mcv": 98.0, "hemoglobin": 15.0, "collected_at": "2025-02-05T08:00:00Z"}
    baseline = {
        "sample_count": 3,
        "newest_report_date": "2025-01-31T08:00:00Z",
        "parameter_stats": {
            "mcv": {"mean": 90.0, "std": 0.8},
            "hemoglobin": {"mean": 15.0, "std": 0.4},
        },
    }
    feats = extract_verification_features(rep, baseline)
    res = evaluate_delta_rules(rep, baseline, feats)
    assert res.passed is False
    assert any(v.rule_id == "RULE-ERY-01" for v in res.violations)
    assert any(v.severity == RuleSeverity.CRITICAL for v in res.violations)


def test_transfusion_paradoxical_drop_violation() -> None:
    # Transfusion marked, but Hgb dropped 2.5 g/dL
    rep = {
        "hemoglobin": 7.5,
        "recent_transfusion": True,
        "collected_at": "2025-02-10T08:00:00Z",
    }
    baseline = {
        "sample_count": 3,
        "newest_report_date": "2025-02-01T08:00:00Z",
        "parameter_stats": {
            "hemoglobin": {"mean": 10.0, "std": 0.5},
        },
    }
    feats = extract_verification_features(rep, baseline)
    res = evaluate_delta_rules(rep, baseline, feats)
    assert any(v.rule_id == "RULE-CONF-TX01" for v in res.violations)
