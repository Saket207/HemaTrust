"""Synthetic dataset orchestrator for HemaTrust.

Runs all scenario generators, aggregates patients and reports, computes dataset
manifest statistics, and writes structured outputs to disk (JSON / CSV).
"""

import json
from pathlib import Path
from typing import Any

import numpy as np

from ml.synthetic_data.scenarios import (
    generate_anemia_cases,
    generate_cross_instrument_cases,
    generate_first_time_cases,
    generate_infection_cases,
    generate_noisy_data_cases,
    generate_normal_cases,
    generate_pediatric_growth_cases,
    generate_pregnancy_confound_cases,
    generate_sparse_history_cases,
    generate_stale_baseline_cases,
    generate_transfusion_confound_cases,
    generate_wbit_swap_cases,
)


def generate_full_dataset(seed: int = 42) -> dict[str, Any]:
    """Execute all scenario generators with a deterministic seed."""
    rng = np.random.default_rng(seed)

    all_patients: list[dict[str, Any]] = []
    all_reports: list[dict[str, Any]] = []
    scenario_counts: dict[str, dict[str, int]] = {}

    generators = [
        ("normal_stable", generate_normal_cases, {"count": 20}),
        ("medical_event_anemia", generate_anemia_cases, {"count": 3}),
        ("medical_event_infection", generate_infection_cases, {"count": 3}),
        ("wbit_swap", generate_wbit_swap_cases, {"count": 5}),
        ("noisy_analyzer_data", generate_noisy_data_cases, {"count": 3}),
        ("first_time_single_report", generate_first_time_cases, {"count": 5}),
        ("sparse_history", generate_sparse_history_cases, {"count": 5}),
        ("confound_transfusion", generate_transfusion_confound_cases, {"count": 3}),
        ("confound_pregnancy", generate_pregnancy_confound_cases, {"count": 3}),
        ("pediatric_growth", generate_pediatric_growth_cases, {"count": 3}),
        ("stale_baseline", generate_stale_baseline_cases, {"count": 3}),
        ("cross_instrument", generate_cross_instrument_cases, {"count": 3}),
    ]

    for scenario_name, gen_fn, kwargs in generators:
        pats, reps = gen_fn(rng, **kwargs)
        all_patients.extend(pats)
        all_reports.extend(reps)
        scenario_counts[scenario_name] = {
            "patients": len(pats),
            "reports": len(reps),
        }

    # Count swaps and special labels
    swap_count = sum(1 for r in all_reports if r.get("is_wbit_swap"))
    missing_count = sum(
        1 for r in all_reports if r.get("hemoglobin") is None or r.get("platelets") is None
    )

    manifest = {
        "dataset_name": "HemaTrust Synthetic Cohort v1",
        "random_seed": seed,
        "total_patients": len(all_patients),
        "total_reports": len(all_reports),
        "wbit_swap_count": swap_count,
        "missing_or_noisy_reports": missing_count,
        "scenarios": scenario_counts,
    }

    return {
        "manifest": manifest,
        "patients": all_patients,
        "reports": all_reports,
    }


def save_dataset_to_disk(dataset: dict[str, Any], output_dir: Path) -> dict[str, Path]:
    """Persist generated dataset to JSON files."""
    output_dir.mkdir(parents=True, exist_ok=True)

    patients_path = output_dir / "patients.json"
    reports_path = output_dir / "reports.json"
    manifest_path = output_dir / "manifest.json"

    with open(patients_path, "w", encoding="utf-8") as f:
        json.dump(dataset["patients"], f, indent=2)

    with open(reports_path, "w", encoding="utf-8") as f:
        json.dump(dataset["reports"], f, indent=2)

    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(dataset["manifest"], f, indent=2)

    return {
        "patients": patients_path,
        "reports": reports_path,
        "manifest": manifest_path,
    }
