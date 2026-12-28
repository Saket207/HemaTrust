"""Physiological reference models and multivariate distributions for CBC generation.

Provides:
- Demographic reference ranges and covariance matrices (Adult Male, Adult Female, Pediatric)
- Individual personal centers vs intra-individual variance (~1/3 of population variance)
- Derived parameter calculations (e.g. MCH = Hgb * 10 / RBC)
- Physiological bounds and correlation structures
"""

from dataclasses import dataclass
from typing import Literal

import numpy as np


@dataclass
class PopulationParameters:
    """Mean and standard deviations for population-level blood parameters."""

    means: np.ndarray  # [Hgb, RBC, MCV, RDW, WBC, Platelets]
    cov: np.ndarray  # 6x6 covariance matrix
    param_names: tuple[str, ...] = ("hemoglobin", "rbc", "mcv", "rdw", "wbc", "platelets")


def _build_cov_matrix(means: np.ndarray, stds: np.ndarray, corr_matrix: np.ndarray) -> np.ndarray:
    """Construct covariance matrix from standard deviations and correlation matrix: Cov = D * R * D."""
    diag_stds = np.diag(stds)
    return diag_stds @ corr_matrix @ diag_stds


# Correlation matrix for standard adult blood count:
# Order: [Hgb, RBC, MCV, RDW, WBC, Platelets]
# - Hgb <-> RBC: +0.75 (strong positive)
# - Hgb <-> MCV: +0.30 (larger cells hold slightly more total hgb)
# - RBC <-> MCV: -0.35 (compensatory cell size vs count)
# - MCV <-> RDW: +0.20 (anisocytosis often accompanies size variation)
# - WBC and Platelets are mostly independent of red cell indices in healthy baseline
BASE_CORRELATION_MATRIX = np.array(
    [
        # Hgb   RBC    MCV    RDW    WBC    PLT
        [1.00, 0.75, 0.30, -0.10, 0.05, 0.05],  # Hgb
        [0.75, 1.00, -0.35, -0.05, 0.00, 0.00],  # RBC
        [0.30, -0.35, 1.00, 0.20, 0.00, 0.00],  # MCV
        [-0.10, -0.05, 0.20, 1.00, 0.05, 0.05],  # RDW
        [0.05, 0.00, 0.00, 0.05, 1.00, 0.25],  # WBC
        [0.05, 0.00, 0.00, 0.05, 0.25, 1.00],  # Platelets
    ]
)

# Adult Male: Hgb ~ 15.2 g/dL, RBC ~ 5.1 x10^6/uL, MCV ~ 90 fL, RDW ~ 13.0%, WBC ~ 7.0 x10^3/uL, Plt ~ 250 x10^3/uL
ADULT_MALE_MEANS = np.array([15.2, 5.10, 90.0, 13.0, 7.0, 250.0])
ADULT_MALE_STDS = np.array([0.90, 0.35, 4.5, 0.65, 1.8, 50.0])

# Adult Female: Hgb ~ 13.5 g/dL, RBC ~ 4.50 x10^6/uL, MCV ~ 89 fL, RDW ~ 13.2%, WBC ~ 6.8 x10^3/uL, Plt ~ 265 x10^3/uL
ADULT_FEMALE_MEANS = np.array([13.5, 4.50, 89.0, 13.2, 6.8, 265.0])
ADULT_FEMALE_STDS = np.array([0.85, 0.30, 4.2, 0.70, 1.7, 55.0])

# Pediatric (approx 6-12 yrs): Hgb ~ 12.8 g/dL, RBC ~ 4.60 x10^6/uL, MCV ~ 84 fL, RDW ~ 13.0%, WBC ~ 8.0 x10^3/uL, Plt ~ 280 x10^3/uL
PEDIATRIC_MEANS = np.array([12.8, 4.60, 84.0, 13.0, 8.0, 280.0])
PEDIATRIC_STDS = np.array([0.80, 0.30, 3.8, 0.60, 2.2, 60.0])

# Intra-individual variance is substantially narrower than inter-individual variance (~30-35% CV)
INTRA_INDIVIDUAL_VARIANCE_RATIO = 0.30

# Analytical measurement error standard deviations for simulated analyzers
ANALYZER_NOISE_STDS = {
    "hemoglobin": 0.15,  # g/dL
    "rbc": 0.05,  # x10^6/uL
    "mcv": 0.6,  # fL
    "rdw": 0.2,  # %
    "wbc": 0.3,  # x10^3/uL
    "platelets": 8.0,  # x10^3/uL
    "mch_noise": 0.20,  # pg analytical variation
}


def get_population_profile(
    sex: Literal["MALE", "FEMALE", "UNKNOWN"], age_years: float
) -> PopulationParameters:
    """Return population means and covariance based on age and sex."""
    if age_years < 14:
        means = PEDIATRIC_MEANS.copy()
        stds = PEDIATRIC_STDS.copy()
        # Scale pediatric MCV with age: MCV rises from ~78 fL at age 2 to ~88 fL at age 14
        means[2] = 78.0 + (age_years / 14.0) * 10.0
        # Hgb also climbs with age
        means[0] = 11.5 + (age_years / 14.0) * 2.0
    elif sex == "MALE":
        means = ADULT_MALE_MEANS.copy()
        stds = ADULT_MALE_STDS.copy()
    else:
        # Female or Unknown default to Female reference bounds
        means = ADULT_FEMALE_MEANS.copy()
        stds = ADULT_FEMALE_STDS.copy()

    cov = _build_cov_matrix(means, stds, BASE_CORRELATION_MATRIX)
    return PopulationParameters(means=means, cov=cov)


def calculate_derived_mch(
    hemoglobin: float | None, rbc: float | None, rng: np.random.Generator
) -> float | None:
    """Calculate Mean Corpuscular Hemoglobin (MCH = Hgb * 10 / RBC) with small analytical noise.

    Formula: MCH (pg) = (Hemoglobin [g/dL] * 10) / RBC [x10^6/uL]
    """
    if hemoglobin is None or rbc is None or rbc <= 0:
        return None
    ideal_mch = (hemoglobin * 10.0) / rbc
    noise = rng.normal(0, ANALYZER_NOISE_STDS["mch_noise"])
    return round(float(ideal_mch + noise), 2)
