"""Unit tests for the synthetic data generator."""

import numpy as np

from ml.synthetic_data.generator import generate_full_dataset
from ml.synthetic_data.physiology import calculate_derived_mch


def test_generator_produces_all_12_scenarios() -> None:
    dataset = generate_full_dataset(seed=42)
    manifest = dataset["manifest"]
    scenarios = manifest["scenarios"]

    expected_scenarios = [
        "normal_stable",
        "medical_event_anemia",
        "medical_event_infection",
        "wbit_swap",
        "noisy_analyzer_data",
        "first_time_single_report",
        "sparse_history",
        "confound_transfusion",
        "confound_pregnancy",
        "pediatric_growth",
        "stale_baseline",
        "cross_instrument",
    ]

    for sc in expected_scenarios:
        assert sc in scenarios, f"Missing scenario: {sc}"
        assert scenarios[sc]["patients"] > 0
        assert scenarios[sc]["reports"] > 0

    assert manifest["total_patients"] >= 50
    assert manifest["total_reports"] >= 300
    assert manifest["wbit_swap_count"] >= 5


def test_derived_mch_calculation() -> None:
    rng = np.random.default_rng(123)
    # Hgb = 15.0, RBC = 5.0 => MCH ~ 30.0 pg
    mch = calculate_derived_mch(15.0, 5.0, rng)
    assert mch is not None
    assert 29.0 <= mch <= 31.0


def test_reports_contain_required_fields() -> None:
    dataset = generate_full_dataset(seed=42)
    reports = dataset["reports"]

    for r in reports[:20]:
        assert "patient_id" in r
        assert "collected_at" in r
        assert "scenario_label" in r
        assert "is_wbit_swap" in r
