"""Unit tests for ML anomaly detector evaluation and prediction consistency."""

import numpy as np

from ml.features.extractor import ExtractedFeatures
from ml.models.anomaly_detector import CBCAnomalyDetector
from ml.models.evaluator import evaluate_cohort


def test_detector_fit_and_predict() -> None:
    detector = CBCAnomalyDetector(model_version="test_detector", n_estimators=50, random_state=42)

    # Generate synthetic training vectors (normal distribution around 0 Z-score)
    rng = np.random.default_rng(42)
    X_train = rng.normal(0, 0.5, size=(100, 24)).astype(np.float32)
    detector.fit(X_train)
    assert detector.is_fitted is True

    # Predict on normal feature vector
    normal_feat = ExtractedFeatures(
        z_scores={
            "hemoglobin": 0.1,
            "rbc": -0.1,
            "mcv": 0.2,
            "mch": 0.0,
            "rdw": 0.1,
            "wbc": -0.2,
            "platelets": 0.1,
        },
        overall_z_norm=0.3,
    )
    res_normal = detector.predict(normal_feat)
    assert res_normal.score > res_normal.raw_anomaly_score

    # Predict on extreme outlier vector
    outlier_feat = ExtractedFeatures(
        z_scores={
            "hemoglobin": 5.0,
            "rbc": -4.0,
            "mcv": 6.0,
            "mch": 4.5,
            "rdw": 3.0,
            "wbc": 8.0,
            "platelets": -3.5,
        },
        delta_mcv=12.0,
        delta_mch=6.0,
        overall_z_norm=12.5,
    )
    res_outlier = detector.predict(outlier_feat)
    assert res_outlier.score < res_normal.score


def test_evaluate_cohort_metrics() -> None:
    detector = CBCAnomalyDetector(model_version="eval_test", n_estimators=30, random_state=42)
    rng = np.random.default_rng(123)
    X_train = rng.normal(0, 0.5, size=(60, 24)).astype(np.float32)
    detector.fit(X_train)

    samples = [
        {
            "features": ExtractedFeatures(overall_z_norm=0.2),
            "is_anomaly_label": False,
            "scenario_group": "clean",
        },
        {
            "features": ExtractedFeatures(overall_z_norm=9.0),
            "is_anomaly_label": True,
            "scenario_group": "clean",
        },
        {
            "features": ExtractedFeatures(has_transfusion=True, overall_z_norm=1.2),
            "is_anomaly_label": False,
            "scenario_group": "confound",
        },
    ]

    metrics = evaluate_cohort(detector, samples)
    assert "clean_cohort_metrics" in metrics
    assert "confound_cohort_metrics" in metrics
    assert metrics["clean_cohort_metrics"]["sample_count"] == 2
    assert metrics["confound_cohort_metrics"]["sample_count"] == 1
