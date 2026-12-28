"""Unit tests for feature extraction pipeline."""

from ml.features.extractor import extract_verification_features


def test_feature_extraction_zero_history() -> None:
    rep = {"hemoglobin": 14.5, "rbc": 4.8, "mcv": 90.0, "collected_at": "2025-01-01T08:00:00Z"}
    feats = extract_verification_features(rep, baseline_data=None)
    assert feats.baseline_sample_count == 0
    assert feats.deltas == {}
    assert feats.overall_z_norm == 0.0


def test_feature_extraction_with_baseline() -> None:
    rep = {
        "hemoglobin": 16.0,
        "rbc": 5.2,
        "mcv": 92.0,
        "mch": 30.77,
        "rdw": 13.2,
        "wbc": 7.5,
        "platelets": 260.0,
        "collected_at": "2025-02-01T08:00:00Z",
    }
    baseline = {
        "sample_count": 5,
        "newest_report_date": "2025-01-15T08:00:00Z",
        "is_stale": False,
        "parameter_stats": {
            "hemoglobin": {"mean": 15.0, "std": 0.5},
            "rbc": {"mean": 5.0, "std": 0.2},
            "mcv": {"mean": 90.0, "std": 1.0},
            "mch": {"mean": 30.0, "std": 0.5},
            "rdw": {"mean": 13.0, "std": 0.4},
            "wbc": {"mean": 7.0, "std": 1.0},
            "platelets": {"mean": 250.0, "std": 20.0},
        },
    }

    feats = extract_verification_features(rep, baseline)
    assert feats.baseline_sample_count == 5
    assert feats.deltas["hemoglobin"] == 1.0
    assert feats.z_scores["hemoglobin"] == 2.0
    assert feats.delta_mcv == 2.0
    assert feats.days_since_last_report == 17.0

    vec = feats.to_ml_vector()
    assert len(vec) == 24
    assert vec[0] == 2.0  # Hgb Z-score


def test_transfusion_confound_residuals() -> None:
    rep = {
        "hemoglobin": 12.5,
        "rbc": 4.1,
        "recent_transfusion": True,
        "collected_at": "2025-03-01T08:00:00Z",
    }
    baseline = {
        "sample_count": 3,
        "newest_report_date": "2025-02-20T08:00:00Z",
        "parameter_stats": {
            "hemoglobin": {"mean": 10.5, "std": 0.5},
            "rbc": {"mean": 3.4, "std": 0.2},
        },
    }

    feats = extract_verification_features(rep, baseline)
    assert feats.has_transfusion is True
    # Hgb delta is +2.0 g/dL, which matches expected transfusion gain exactly => residual = 0.0
    assert abs(feats.transfusion_hgb_residual) < 0.01
