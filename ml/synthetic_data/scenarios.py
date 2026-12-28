"""Synthetic scenario definitions for HemaTrust testing and validation.

Generates 12 distinct labeled scenarios with biological coherence:
1. Normal stable longitudinal patients
2. Medical event: Anemia development (Hgb↓, RBC↓, MCV shift, RDW↑)
3. Medical event: Acute bacterial infection (WBC↑, Plt↑)
4. WBIT swap: Ground-truth mislabeled sample (Patient B's blood labeled as Patient A)
5. Noisy/bad analyzer data: Missing values, extreme outliers, impossible values
6. First-time patient: Exactly 1 report, zero prior history
7. Sparse history patient: Exactly 2 reports (partial baseline)
8. Transfusion confound: Post-transfusion spike in Hgb/RBC, marked with clinical context
9. Pregnancy confound: 2nd/3rd trimester physiological hemodilution + leukocytosis
10. Pediatric growth: Age-dependent physiological parameter drift over several years
11. Stale baseline: Established history followed by 2+ year gap before new report
12. Cross-instrument shift: Analyzer change causing systematic calibration offset
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

import numpy as np

from ml.synthetic_data.physiology import (
    INTRA_INDIVIDUAL_VARIANCE_RATIO,
    calculate_derived_mch,
    get_population_profile,
)


def _generate_patient_dict(
    mrn: str,
    dob: date,
    sex: str,
    source: str = "LOCAL",
    scenario_type: str = "normal",
) -> dict[str, Any]:
    """Helper to generate patient dict."""
    return {
        "id": str(uuid.uuid4()),
        "mrn": mrn,
        "date_of_birth": dob.isoformat(),
        "sex": sex,
        "source": source,
        "is_active": True,
        "scenario_type": scenario_type,
    }


def _create_report_dict(
    patient_id: str,
    collected_at: datetime,
    values: dict[str, float | None],
    analyzer_id: str = "ANALYZER-SYS-01",
    source: str = "ANALYZER",
    status: str = "ACTIVE",
    recent_transfusion: bool | None = None,
    transfusion_date: date | None = None,
    pregnancy_status: str = "NOT_APPLICABLE",
    scenario_label: str = "normal",
    is_wbit_swap: bool = False,
    swap_source_patient_id: str | None = None,
) -> dict[str, Any]:
    """Helper to construct report dict with ground-truth evaluation metadata."""
    return {
        "id": str(uuid.uuid4()),
        "patient_id": patient_id,
        "hemoglobin": values.get("hemoglobin"),
        "wbc": values.get("wbc"),
        "rbc": values.get("rbc"),
        "mcv": values.get("mcv"),
        "mch": values.get("mch"),
        "rdw": values.get("rdw"),
        "platelets": values.get("platelets"),
        "analyzer_id": analyzer_id,
        "collected_at": collected_at.isoformat(),
        "received_at": (collected_at + timedelta(minutes=45)).isoformat(),
        "source": source,
        "status": status,
        "recent_transfusion": recent_transfusion,
        "transfusion_date": transfusion_date.isoformat() if transfusion_date else None,
        "pregnancy_status": pregnancy_status,
        "scenario_label": scenario_label,
        "is_wbit_swap": is_wbit_swap,
        "swap_source_patient_id": swap_source_patient_id,
    }


def _sample_patient_center(rng: np.random.Generator, sex: str, age_years: float) -> np.ndarray:
    """Sample an individual patient's personal homeostatic setpoint."""
    pop = get_population_profile(sex, age_years)  # type: ignore
    return rng.multivariate_normal(pop.means, pop.cov)


def _sample_visit_values(
    rng: np.random.Generator,
    personal_center: np.ndarray,
    sex: str,
    age_years: float,
    drift: np.ndarray | None = None,
) -> dict[str, float]:
    """Sample a single visit's CBC parameters around personal center."""
    pop = get_population_profile(sex, age_years)  # type: ignore
    intra_cov = pop.cov * (INTRA_INDIVIDUAL_VARIANCE_RATIO**2)
    center = personal_center if drift is None else (personal_center + drift)
    sample = rng.multivariate_normal(center, intra_cov)

    # Order: [Hgb, RBC, MCV, RDW, WBC, Platelets]
    hgb = max(0.5, round(float(sample[0]), 2))
    rbc = max(0.2, round(float(sample[1]), 2))
    mcv = max(30.0, round(float(sample[2]), 1))
    rdw = max(8.0, round(float(sample[3]), 1))
    wbc = max(0.5, round(float(sample[4]), 2))
    platelets = max(10.0, round(float(sample[5]), 1))
    mch = calculate_derived_mch(hgb, rbc, rng)

    return {
        "hemoglobin": hgb,
        "rbc": rbc,
        "mcv": mcv,
        "rdw": rdw,
        "wbc": wbc,
        "platelets": platelets,
        "mch": mch,
    }


# =============================================================================
# SCENARIO GENERATORS
# =============================================================================


def generate_normal_cases(
    rng: np.random.Generator, count: int = 20
) -> tuple[list[dict], list[dict]]:
    """Scenario 1: Stable patients with realistic longitudinal variation."""
    patients, reports = [], []
    base_time = datetime(2025, 1, 10, 8, 0, tzinfo=UTC)

    for i in range(count):
        sex = "MALE" if i % 2 == 0 else "FEMALE"
        dob = date(1970 + (i % 30), (i % 12) + 1, (i % 25) + 1)
        age = (base_time.date() - dob).days / 365.25
        patient = _generate_patient_dict(
            f"MRN-NORM-{i + 1:04d}", dob, sex, scenario_type="normal_stable"
        )
        patients.append(patient)

        center = _sample_patient_center(rng, sex, age)
        num_reports = rng.integers(6, 12)
        days_between = rng.integers(20, 60)

        for rep_idx in range(num_reports):
            t = base_time + timedelta(days=int(rep_idx * days_between) + int(rng.integers(-3, 4)))
            vals = _sample_visit_values(rng, center, sex, age)
            preg_status = (
                "NOT_PREGNANT" if sex == "FEMALE" and 15 <= age <= 50 else "NOT_APPLICABLE"
            )
            reports.append(
                _create_report_dict(
                    patient["id"], t, vals, pregnancy_status=preg_status, scenario_label="normal"
                )
            )

    return patients, reports


def generate_anemia_cases(
    rng: np.random.Generator, count: int = 3
) -> tuple[list[dict], list[dict]]:
    """Scenario 2: Patient developing iron-deficiency anemia over time (Hgb↓, RBC↓, MCV↓, RDW↑)."""
    patients, reports = [], []
    base_time = datetime(2025, 1, 15, 9, 0, tzinfo=UTC)

    for i in range(count):
        sex = "FEMALE"
        dob = date(1985 + i, 4, 10)
        age = 40.0
        patient = _generate_patient_dict(
            f"MRN-ANEM-{i + 1:04d}", dob, sex, scenario_type="medical_event_anemia"
        )
        patients.append(patient)

        center = _sample_patient_center(rng, sex, age)
        # 8 reports: 3 baseline, 5 progressive anemia development
        for rep_idx in range(8):
            t = base_time + timedelta(days=rep_idx * 30)
            if rep_idx < 3:
                drift = np.zeros(6)
                label = "normal_baseline"
            else:
                prog = (rep_idx - 2) * 0.75  # progressive shift
                # [Hgb, RBC, MCV, RDW, WBC, Platelets]
                drift = np.array(
                    [-0.6 * prog, -0.2 * prog, -1.8 * prog, +0.6 * prog, 0.0, +15.0 * prog]
                )
                label = "medical_event:anemia"

            vals = _sample_visit_values(rng, center, sex, age, drift=drift)
            reports.append(
                _create_report_dict(
                    patient["id"], t, vals, pregnancy_status="NOT_PREGNANT", scenario_label=label
                )
            )

    return patients, reports


def generate_infection_cases(
    rng: np.random.Generator, count: int = 3
) -> tuple[list[dict], list[dict]]:
    """Scenario 3: Patient with acute bacterial infection (WBC spikes, Platelets shift, red cells stable)."""
    patients, reports = [], []
    base_time = datetime(2025, 2, 1, 8, 30, tzinfo=UTC)

    for i in range(count):
        sex = "MALE" if i % 2 == 0 else "FEMALE"
        dob = date(1965 + i * 5, 6, 15)
        age = 55.0
        patient = _generate_patient_dict(
            f"MRN-INF-{i + 1:04d}", dob, sex, scenario_type="medical_event_infection"
        )
        patients.append(patient)

        center = _sample_patient_center(rng, sex, age)
        for rep_idx in range(7):
            t = base_time + timedelta(days=rep_idx * 25)
            if rep_idx == 4:  # Acute infection spike at visit 4
                drift = np.array([0.0, 0.0, 0.0, 0.0, +11.5, +90.0])
                label = "medical_event:infection"
            elif rep_idx == 5:  # Resolving infection
                drift = np.array([0.0, 0.0, 0.0, 0.0, +4.0, +40.0])
                label = "medical_event:infection_resolving"
            else:
                drift = np.zeros(6)
                label = "normal_baseline"

            vals = _sample_visit_values(rng, center, sex, age, drift=drift)
            reports.append(_create_report_dict(patient["id"], t, vals, scenario_label=label))

    return patients, reports


def generate_wbit_swap_cases(
    rng: np.random.Generator, count: int = 5
) -> tuple[list[dict], list[dict]]:
    """Scenario 4: Ground truth WBIT errors — Patient A gets Patient B's mislabeled blood tube."""
    patients, reports = [], []
    base_time = datetime(2025, 1, 5, 8, 0, tzinfo=UTC)

    for i in range(count):
        # Patient A (e.g. Female with specific baseline)
        dob_a = date(1980, 5, 12)
        pat_a = _generate_patient_dict(
            f"MRN-SWAP-A{i + 1:03d}", dob_a, "FEMALE", scenario_type="wbit_target_patient"
        )
        patients.append(pat_a)
        center_a = _sample_patient_center(rng, "FEMALE", 45.0)

        # Donor Patient B (e.g. Male with distinct high-Hgb profile)
        dob_b = date(1975, 8, 20)
        pat_b = _generate_patient_dict(
            f"MRN-SWAP-B{i + 1:03d}", dob_b, "MALE", scenario_type="wbit_donor_patient"
        )
        patients.append(pat_b)
        center_b = _sample_patient_center(rng, "MALE", 50.0)

        # Generate 6 normal baseline reports for Patient A
        for rep_idx in range(6):
            t = base_time + timedelta(days=rep_idx * 30)
            vals = _sample_visit_values(rng, center_a, "FEMALE", 45.0)
            reports.append(
                _create_report_dict(
                    pat_a["id"],
                    t,
                    vals,
                    pregnancy_status="NOT_PREGNANT",
                    scenario_label="normal_baseline",
                )
            )

        # Generate 4 baseline reports for Patient B
        for rep_idx in range(4):
            t = base_time + timedelta(days=rep_idx * 35)
            vals = _sample_visit_values(rng, center_b, "MALE", 50.0)
            reports.append(
                _create_report_dict(
                    pat_b["id"],
                    t,
                    vals,
                    pregnancy_status="NOT_APPLICABLE",
                    scenario_label="normal_baseline",
                )
            )

        # The swapped sample: Blood drawn from Patient B, but entered into LIS under Patient A's ID!
        swap_time = base_time + timedelta(days=6 * 30 + 10)
        swapped_blood_vals = _sample_visit_values(rng, center_b, "MALE", 50.0)
        reports.append(
            _create_report_dict(
                patient_id=pat_a["id"],
                collected_at=swap_time,
                values=swapped_blood_vals,
                pregnancy_status="NOT_PREGNANT",
                scenario_label="wbit_swap",
                is_wbit_swap=True,
                swap_source_patient_id=pat_b["id"],
            )
        )

    return patients, reports


def generate_noisy_data_cases(
    rng: np.random.Generator, count: int = 3
) -> tuple[list[dict], list[dict]]:
    """Scenario 5: Noisy analyzer output with missing values, impossible values, and extreme outliers."""
    patients, reports = [], []
    base_time = datetime(2025, 2, 10, 10, 0, tzinfo=UTC)

    for i in range(count):
        sex = "MALE"
        dob = date(1978, 3, 15)
        pat = _generate_patient_dict(
            f"MRN-NOISE-{i + 1:04d}", dob, sex, scenario_type="noisy_analyzer_data"
        )
        patients.append(pat)
        center = _sample_patient_center(rng, sex, 47.0)

        for rep_idx in range(5):
            t = base_time + timedelta(days=rep_idx * 28)
            vals = _sample_visit_values(rng, center, sex, 47.0)

            if rep_idx == 2:
                # Missing parameters (e.g. clotted tube or analyzer channel fault)
                vals["platelets"] = None
                vals["wbc"] = None
                label = "noise:missing_values"
            elif rep_idx == 4:
                # Extreme outlier / impossible reading (e.g. electrical interference, MCV 210 fL)
                vals["mcv"] = 210.0
                vals["hemoglobin"] = -1.2  # Negative impossible value
                label = "noise:impossible_values"
            else:
                label = "normal_baseline"

            reports.append(_create_report_dict(pat["id"], t, vals, scenario_label=label))

    return patients, reports


def generate_first_time_cases(
    rng: np.random.Generator, count: int = 5
) -> tuple[list[dict], list[dict]]:
    """Scenario 6: First-time patient with exactly ONE report and zero prior history."""
    patients, reports = [], []
    base_time = datetime(2025, 3, 1, 11, 0, tzinfo=UTC)

    for i in range(count):
        sex = "FEMALE" if i % 2 == 0 else "MALE"
        dob = date(1992, (i % 12) + 1, 10)
        source = "TRANSFER" if i == 0 else "LOCAL"
        pat = _generate_patient_dict(
            f"MRN-FIRST-{i + 1:04d}",
            dob,
            sex,
            source=source,
            scenario_type="first_time_single_report",
        )
        patients.append(pat)

        center = _sample_patient_center(rng, sex, 33.0)
        vals = _sample_visit_values(rng, center, sex, 33.0)
        reports.append(_create_report_dict(pat["id"], base_time, vals, scenario_label="first_time"))

    return patients, reports


def generate_sparse_history_cases(
    rng: np.random.Generator, count: int = 5
) -> tuple[list[dict], list[dict]]:
    """Scenario 7: Sparse history patient with exactly 2 reports (PARTIAL baseline)."""
    patients, reports = [], []
    base_time = datetime(2025, 2, 15, 9, 0, tzinfo=UTC)

    for i in range(count):
        sex = "MALE" if i % 2 == 0 else "FEMALE"
        dob = date(1988, 7, 22)
        pat = _generate_patient_dict(
            f"MRN-SPARSE-{i + 1:04d}", dob, sex, scenario_type="sparse_history"
        )
        patients.append(pat)

        center = _sample_patient_center(rng, sex, 37.0)
        for rep_idx in range(2):
            t = base_time + timedelta(days=rep_idx * 45)
            vals = _sample_visit_values(rng, center, sex, 37.0)
            reports.append(_create_report_dict(pat["id"], t, vals, scenario_label="sparse_history"))

    return patients, reports


def generate_transfusion_confound_cases(
    rng: np.random.Generator, count: int = 3
) -> tuple[list[dict], list[dict]]:
    """Scenario 8: Real patient with sudden jump in Hgb/RBC due to recorded PRBC transfusion (NOT a WBIT swap)."""
    patients, reports = [], []
    base_time = datetime(2025, 1, 1, 8, 0, tzinfo=UTC)

    for i in range(count):
        sex = "FEMALE"
        dob = date(1973, 11, 4)
        pat = _generate_patient_dict(
            f"MRN-TX-{i + 1:04d}", dob, sex, scenario_type="confound_transfusion"
        )
        patients.append(pat)

        # Baseline with moderate chronic anemia: Hgb ~ 8.5
        center = _sample_patient_center(rng, sex, 52.0)
        center[0] = 8.5  # Hgb
        center[1] = 2.9  # RBC

        for rep_idx in range(7):
            t = base_time + timedelta(days=rep_idx * 20)
            if rep_idx < 4:
                # Pre-transfusion anemia baseline
                vals = _sample_visit_values(rng, center, sex, 52.0)
                reports.append(
                    _create_report_dict(pat["id"], t, vals, scenario_label="pre_transfusion_anemia")
                )
            elif rep_idx == 4:
                # Post 2 units PRBC transfusion: Hgb jumps +2.2 g/dL, RBC jumps +0.7
                transfusion_dt = t.date() - timedelta(days=1)
                drift = np.array(
                    [+2.2, +0.75, +1.5, +2.5, 0.0, 0.0]
                )  # donor blood adds dimorphic red cells (RDW rises)
                vals = _sample_visit_values(rng, center, sex, 52.0, drift=drift)
                reports.append(
                    _create_report_dict(
                        pat["id"],
                        t,
                        vals,
                        recent_transfusion=True,
                        transfusion_date=transfusion_dt,
                        scenario_label="confound:transfusion",
                    )
                )
            else:
                # Gradual decay of donor cells
                drift = np.array([+1.6, +0.55, +0.8, +1.8, 0.0, 0.0])
                vals = _sample_visit_values(rng, center, sex, 52.0, drift=drift)
                reports.append(
                    _create_report_dict(
                        pat["id"], t, vals, scenario_label="post_transfusion_followup"
                    )
                )

    return patients, reports


def generate_pregnancy_confound_cases(
    rng: np.random.Generator, count: int = 3
) -> tuple[list[dict], list[dict]]:
    """Scenario 9: Gestational physiological hemodilution (Hgb↓, WBC↑, mild Plt↓), marked PREGNANT."""
    patients, reports = [], []
    base_time = datetime(2024, 6, 1, 9, 30, tzinfo=UTC)

    for i in range(count):
        sex = "FEMALE"
        dob = date(1996, 8, 14)
        pat = _generate_patient_dict(
            f"MRN-PREG-{i + 1:04d}", dob, sex, scenario_type="confound_pregnancy"
        )
        patients.append(pat)

        center = _sample_patient_center(rng, sex, 29.0)
        # 8 visits across pre-pregnancy and 3 trimesters
        for rep_idx in range(8):
            t = base_time + timedelta(days=rep_idx * 40)
            if rep_idx < 2:
                # Pre-pregnancy baseline
                vals = _sample_visit_values(rng, center, sex, 29.0)
                reports.append(
                    _create_report_dict(
                        pat["id"],
                        t,
                        vals,
                        pregnancy_status="NOT_PREGNANT",
                        scenario_label="pre_pregnancy",
                    )
                )
            else:
                # Pregnancy progression (trimester 1 to 3): hemodilution + leukocytosis
                trimester_shift = (rep_idx - 1) * 0.35
                # Hgb -1.8, RBC -0.5, WBC +3.5, Plt -30
                drift = np.array(
                    [
                        -0.6 * trimester_shift,
                        -0.18 * trimester_shift,
                        0.0,
                        +0.3,
                        +1.2 * trimester_shift,
                        -10.0 * trimester_shift,
                    ]
                )
                vals = _sample_visit_values(rng, center, sex, 29.0, drift=drift)
                reports.append(
                    _create_report_dict(
                        pat["id"],
                        t,
                        vals,
                        pregnancy_status="PREGNANT",
                        scenario_label="confound:pregnancy",
                    )
                )

    return patients, reports


def generate_pediatric_growth_cases(
    rng: np.random.Generator, count: int = 3
) -> tuple[list[dict], list[dict]]:
    """Scenario 10: Pediatric patient whose blood indices naturally shift with growth (ages 4 to 12)."""
    patients, reports = [], []
    start_time = datetime(2018, 5, 1, 8, 0, tzinfo=UTC)

    for i in range(count):
        sex = "MALE" if i % 2 == 0 else "FEMALE"
        dob = date(2014, 3, 10)  # Age 4 at start
        pat = _generate_patient_dict(
            f"MRN-PED-{i + 1:04d}", dob, sex, scenario_type="pediatric_growth"
        )
        patients.append(pat)

        # 9 reports spanning 7 years (age 4 to 11)
        for rep_idx in range(9):
            t = start_time + timedelta(days=rep_idx * 300)
            current_age = (t.date() - dob).days / 365.25
            center = _sample_patient_center(rng, sex, current_age)
            vals = _sample_visit_values(rng, center, sex, current_age)
            reports.append(
                _create_report_dict(
                    pat["id"],
                    t,
                    vals,
                    pregnancy_status="NOT_APPLICABLE",
                    scenario_label="pediatric_growth",
                )
            )

    return patients, reports


def generate_stale_baseline_cases(
    rng: np.random.Generator, count: int = 3
) -> tuple[list[dict], list[dict]]:
    """Scenario 11: Established history followed by 2.5+ year gap before the latest report."""
    patients, reports = [], []
    base_time = datetime(2021, 1, 10, 8, 0, tzinfo=UTC)

    for i in range(count):
        sex = "MALE"
        dob = date(1968, 9, 5)
        pat = _generate_patient_dict(
            f"MRN-STALE-{i + 1:04d}", dob, sex, scenario_type="stale_baseline"
        )
        patients.append(pat)
        center = _sample_patient_center(rng, sex, 56.0)

        # 5 reports back in 2021-2022
        for rep_idx in range(5):
            t = base_time + timedelta(days=rep_idx * 45)
            vals = _sample_visit_values(rng, center, sex, 56.0)
            reports.append(
                _create_report_dict(pat["id"], t, vals, scenario_label="historical_baseline")
            )

        # 1 new report in mid-2025 (~3.5 years later)
        latest_time = datetime(2025, 7, 20, 10, 0, tzinfo=UTC)
        latest_vals = _sample_visit_values(rng, center, sex, 59.0)
        reports.append(
            _create_report_dict(
                pat["id"], latest_time, latest_vals, scenario_label="stale_baseline_visit"
            )
        )

    return patients, reports


def generate_cross_instrument_cases(
    rng: np.random.Generator, count: int = 3
) -> tuple[list[dict], list[dict]]:
    """Scenario 12: Same patient tested across two different analyzer models with slight calibration offset."""
    patients, reports = [], []
    base_time = datetime(2025, 1, 10, 8, 0, tzinfo=UTC)

    for i in range(count):
        sex = "FEMALE"
        dob = date(1982, 12, 1)
        pat = _generate_patient_dict(
            f"MRN-INST-{i + 1:04d}", dob, sex, scenario_type="cross_instrument"
        )
        patients.append(pat)
        center = _sample_patient_center(rng, sex, 43.0)

        for rep_idx in range(7):
            t = base_time + timedelta(days=rep_idx * 30)
            if rep_idx < 4:
                analyzer = "ANALYZER-SYS-01"
                drift = np.zeros(6)
            else:
                # Switched to Sysmex XN-9000 with small +0.3 Hgb and +1.5 MCV bias
                analyzer = "ANALYZER-XN-9000"
                drift = np.array([+0.30, +0.08, +1.4, +0.1, +0.2, -4.0])

            vals = _sample_visit_values(rng, center, sex, 43.0, drift=drift)
            reports.append(
                _create_report_dict(
                    pat["id"], t, vals, analyzer_id=analyzer, scenario_label="cross_instrument"
                )
            )

    return patients, reports
