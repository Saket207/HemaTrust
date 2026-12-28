"""Feature extraction pipeline for CBC longitudinal verification.

Features are computed strictly between the current test report and the patient's
pre-existing baseline (no label leakage). Features capture:
1. Normalized Z-scores against personal baseline
2. Biological cross-parameter stability (MCV, MCH, Hgb/RBC ratio)
3. Confound-aware expectation residuals (transfusion, pregnancy, pediatric)
4. Multi-parameter composite distance metrics
"""

from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import numpy as np

CBC_PARAMS = ["hemoglobin", "rbc", "mcv", "mch", "rdw", "wbc", "platelets"]

# Expected mean physiological shifts for confound modeling
EXPECTED_TRANSFUSION_HGB_GAIN = 2.0  # g/dL expected bump per 2 units PRBC
EXPECTED_TRANSFUSION_RBC_GAIN = 0.7  # x10^6/uL
EXPECTED_PREGNANCY_HGB_DROP = -1.2  # g/dL hemodilution
EXPECTED_PREGNANCY_WBC_RISE = 3.0  # x10^3/uL leukocytosis


@dataclass
class ExtractedFeatures:
    """Structured container of extracted verification features."""

    # Raw parameter deltas: current_val - baseline_mean
    deltas: dict[str, float | None] = field(default_factory=dict)
    # Z-scores: (current_val - baseline_mean) / baseline_std
    z_scores: dict[str, float | None] = field(default_factory=dict)
    # Relative percentage changes: (current_val - baseline_mean) / baseline_mean * 100
    percent_changes: dict[str, float | None] = field(default_factory=dict)

    # Cross-parameter physiological relationship metrics
    delta_mcv: float | None = None
    delta_mch: float | None = None
    mcv_rate_per_day: float | None = None
    hgb_rbc_ratio_residual: float | None = None  # Delta Hgb - (Delta RBC * 3.0)

    # Multi-parameter composite distances
    red_cell_z_norm: float = 0.0  # Euclidean norm of [Hgb, RBC, MCV, MCH, RDW] Z-scores
    overall_z_norm: float = 0.0  # Euclidean norm of all 7 Z-scores
    max_absolute_z: float = 0.0

    # Confound context and expectation residuals
    has_transfusion: bool = False
    transfusion_hgb_residual: float = 0.0
    transfusion_rbc_residual: float = 0.0
    has_pregnancy: bool = False
    pregnancy_hgb_residual: float = 0.0
    pregnancy_wbc_residual: float = 0.0
    is_pediatric: bool = False

    # Temporal context
    days_since_last_report: float = 0.0
    baseline_sample_count: int = 0
    baseline_is_stale: bool = False

    def to_ml_vector(self) -> np.ndarray:
        """Convert extracted features into a 1D float array for ML model ingestion.

        Order:
        0-6:   z_scores for [Hgb, RBC, MCV, MCH, RDW, WBC, Platelets]
        7-8:   delta_mcv, delta_mch
        9:     mcv_rate_per_day
        10:    hgb_rbc_ratio_residual
        11-13: red_cell_z_norm, overall_z_norm, max_absolute_z
        14-16: transfusion_flag, transfusion_hgb_residual, transfusion_rbc_residual
        17-19: pregnancy_flag, pregnancy_hgb_residual, pregnancy_wbc_residual
        20:    is_pediatric_flag
        21-23: days_since_last_report, baseline_sample_count, is_stale_flag
        """
        z_vals = [
            float(self.z_scores.get(p) if self.z_scores.get(p) is not None else 0.0)
            for p in CBC_PARAMS
        ]

        vec = [
            *z_vals,
            float(self.delta_mcv if self.delta_mcv is not None else 0.0),
            float(self.delta_mch if self.delta_mch is not None else 0.0),
            float(self.mcv_rate_per_day if self.mcv_rate_per_day is not None else 0.0),
            float(self.hgb_rbc_ratio_residual if self.hgb_rbc_ratio_residual is not None else 0.0),
            float(self.red_cell_z_norm),
            float(self.overall_z_norm),
            float(self.max_absolute_z),
            1.0 if self.has_transfusion else 0.0,
            float(self.transfusion_hgb_residual),
            float(self.transfusion_rbc_residual),
            1.0 if self.has_pregnancy else 0.0,
            float(self.pregnancy_hgb_residual),
            float(self.pregnancy_wbc_residual),
            1.0 if self.is_pediatric else 0.0,
            float(self.days_since_last_report),
            float(self.baseline_sample_count),
            1.0 if self.baseline_is_stale else 0.0,
        ]
        return np.array(vec, dtype=np.float32)


def _ensure_utc_datetime(val: Any) -> datetime | None:
    if val is None:
        return None
    if isinstance(val, str):
        val = datetime.fromisoformat(val.replace("Z", "+00:00"))
    if isinstance(val, datetime) and val.tzinfo is None:
        return val.replace(tzinfo=UTC)
    return val


def extract_verification_features(
    report_data: dict[str, Any],
    baseline_data: dict[str, Any] | None,
    patient_data: dict[str, Any] | None = None,
) -> ExtractedFeatures:
    """Extract leak-free verification features from report, baseline, and clinical context."""
    features = ExtractedFeatures()

    if not baseline_data or not baseline_data.get("parameter_stats"):
        # Zero-history / no prior baseline
        features.baseline_sample_count = 0
        return features

    stats: dict[str, dict] = baseline_data.get("parameter_stats", {})
    features.baseline_sample_count = baseline_data.get("sample_count", 0)
    features.baseline_is_stale = bool(baseline_data.get("is_stale", False))

    # Time delta
    rep_time = _ensure_utc_datetime(report_data.get("collected_at"))
    base_newest = _ensure_utc_datetime(baseline_data.get("newest_report_date"))
    if rep_time and base_newest:
        features.days_since_last_report = max(
            0.0, (rep_time - base_newest).total_seconds() / 86400.0
        )
    else:
        features.days_since_last_report = 0.0

    # Clinical context flags
    features.has_transfusion = bool(report_data.get("recent_transfusion", False))
    preg_status = str(report_data.get("pregnancy_status", "UNKNOWN"))
    features.has_pregnancy = preg_status == "PREGNANT"

    age_days = report_data.get("age_at_collection_days")
    if age_days is not None:
        features.is_pediatric = (age_days / 365.25) < 14.0
    elif patient_data and patient_data.get("date_of_birth") and rep_time:
        dob_str = str(patient_data["date_of_birth"])
        dob = (
            datetime.fromisoformat(dob_str).date()
            if "T" in dob_str
            else datetime.strptime(dob_str, "%Y-%m-%d").date()
        )
        features.is_pediatric = ((rep_time.date() - dob).days / 365.25) < 14.0

    # Compute deltas and Z-scores
    z_list = []
    red_cell_z_list = []

    for param in CBC_PARAMS:
        val = report_data.get(param)
        if val is None or param not in stats:
            features.deltas[param] = None
            features.z_scores[param] = None
            features.percent_changes[param] = None
            continue

        val = float(val)
        p_mean = float(stats[param]["mean"])
        p_std = float(stats[param]["std"])

        delta = val - p_mean
        z_score = delta / p_std if p_std > 0 else 0.0
        pct_change = (delta / p_mean * 100.0) if p_mean != 0 else 0.0

        features.deltas[param] = round(delta, 4)
        features.z_scores[param] = round(z_score, 4)
        features.percent_changes[param] = round(pct_change, 2)

        z_list.append(z_score)
        if param in ["hemoglobin", "rbc", "mcv", "mch", "rdw"]:
            red_cell_z_list.append(z_score)

    # Biological cross-parameter stability metrics
    if features.deltas.get("mcv") is not None:
        features.delta_mcv = features.deltas["mcv"]
        days = max(1.0, features.days_since_last_report)
        features.mcv_rate_per_day = abs(features.delta_mcv) / days

    if features.deltas.get("mch") is not None:
        features.delta_mch = features.deltas["mch"]

    # Hgb / RBC coupled ratio: Rule of 3 (Hgb ~ RBC * 3)
    if features.deltas.get("hemoglobin") is not None and features.deltas.get("rbc") is not None:
        hgb_delta = features.deltas["hemoglobin"]
        rbc_delta = features.deltas["rbc"]
        features.hgb_rbc_ratio_residual = round(hgb_delta - (rbc_delta * 3.0), 3)

    # Vector norms
    if z_list:
        features.overall_z_norm = round(float(np.linalg.norm(z_list)), 3)
        features.max_absolute_z = round(float(max(abs(z) for z in z_list)), 3)
    if red_cell_z_list:
        features.red_cell_z_norm = round(float(np.linalg.norm(red_cell_z_list)), 3)

    # Confound expectation residuals
    hgb_delta = features.deltas.get("hemoglobin")
    rbc_delta = features.deltas.get("rbc")
    wbc_delta = features.deltas.get("wbc")

    if features.has_transfusion and hgb_delta is not None:
        # Residual from expected +2.0 g/dL transfusion shift
        features.transfusion_hgb_residual = round(hgb_delta - EXPECTED_TRANSFUSION_HGB_GAIN, 3)
        if rbc_delta is not None:
            features.transfusion_rbc_residual = round(rbc_delta - EXPECTED_TRANSFUSION_RBC_GAIN, 3)

    if features.has_pregnancy:
        if hgb_delta is not None:
            features.pregnancy_hgb_residual = round(hgb_delta - EXPECTED_PREGNANCY_HGB_DROP, 3)
        if wbc_delta is not None:
            features.pregnancy_wbc_residual = round(wbc_delta - EXPECTED_PREGNANCY_WBC_RISE, 3)

    return features
