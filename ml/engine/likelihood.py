"""Same-person vs different-person likelihood engine for WBIT detection.

The question HemaTrust must answer for every new blood count is:

    "Is this blood more likely to come from the labelled patient,
     or from some other patient?"

We answer it with two probability models and compare them:

1. Same-person model. Built only from the patient's EARLIER samples. Each blood
   value is expected to stay close to the person's own set point. How close is
   taken from published within-person biological variation (CVi) plus analyser
   imprecision (CVa), blended with the variation actually seen in this patient.
   Known clinical events (transfusion, pregnancy, chemotherapy, bleeding ...)
   widen or shift the expectation instead of switching the check off.

2. Different-person model. What a random hospital patient's blood looks like
   (a mixture of adult male, adult female and child populations).

The likelihood ratio LR = P(values | other person) / P(values | same person)
is combined with the real-world rate of WBIT errors (about 1 in 2,000 to
1 in 2,500 samples, Q-Probes 2009) to give a probability that the tube holds
someone else's blood.

All values are modelled on the log scale, because biological variation is
multiplicative (a percentage), and WBC/platelet counts are skewed.

Missing values are handled by using only the parameters that were measured.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import numpy as np

PARAMS: list[str] = ["hemoglobin", "rbc", "mcv", "mch", "rdw", "wbc", "platelets"]

# Within-person biological variation CVi (%) and typical analyser imprecision CVa (%).
# Approximate values that follow the EFLM meta-analysis pattern (red cell indices
# below 3 %, WBC and platelets 5-15 %; Coskun et al., CCLM 2020;58:25-32).
# A lab should replace them with its own verified values (see config endpoint).
CV_I: dict[str, float] = {
    "hemoglobin": 2.7,
    "rbc": 3.2,
    "mcv": 0.9,
    "mch": 1.0,
    "rdw": 2.5,
    "wbc": 11.0,
    "platelets": 7.5,
}
CV_A: dict[str, float] = {
    "hemoglobin": 1.0,
    "rbc": 1.2,
    "mcv": 0.8,
    "mch": 1.0,
    "rdw": 1.5,
    "wbc": 2.5,
    "platelets": 3.5,
}

# Correlation of day-to-day changes inside one person (log scale).
# Hydration moves Hgb and RBC together; MCH is Hgb / RBC.
_WITHIN_CORR_PAIRS: dict[tuple[str, str], float] = {
    ("hemoglobin", "rbc"): 0.85,
    ("hemoglobin", "mch"): 0.20,
    ("rbc", "mch"): -0.30,
    ("rbc", "mcv"): -0.15,
    ("mcv", "mch"): 0.50,
    ("wbc", "platelets"): 0.15,
}

# Between-person correlation in a hospital population (log scale).
_POP_CORR_PAIRS: dict[tuple[str, str], float] = {
    ("hemoglobin", "rbc"): 0.70,
    ("hemoglobin", "mcv"): 0.20,
    ("hemoglobin", "mch"): 0.35,
    ("hemoglobin", "rdw"): -0.30,
    ("rbc", "mcv"): -0.45,
    ("rbc", "mch"): -0.50,
    ("mcv", "mch"): 0.90,
    ("mcv", "rdw"): -0.30,
    ("mch", "rdw"): -0.40,
    ("wbc", "platelets"): 0.20,
}

# Hospital population (any patient whose blood could end up in the wrong tube).
# Mean and SD in natural units; wider than healthy reference ranges on purpose.
_POPULATIONS: dict[str, dict[str, tuple[float, float]]] = {
    "MALE": {
        "hemoglobin": (14.0, 2.2),
        "rbc": (4.70, 0.75),
        "mcv": (89.0, 7.0),
        "mch": (29.6, 2.8),
        "rdw": (14.0, 2.0),
        "wbc": (7.5, 3.2),
        "platelets": (240.0, 95.0),
    },
    "FEMALE": {
        "hemoglobin": (12.6, 1.9),
        "rbc": (4.30, 0.65),
        "mcv": (88.0, 7.0),
        "mch": (29.2, 2.8),
        "rdw": (14.2, 2.1),
        "wbc": (7.3, 3.1),
        "platelets": (260.0, 100.0),
    },
    "CHILD": {
        "hemoglobin": (12.3, 1.6),
        "rbc": (4.60, 0.60),
        "mcv": (82.0, 6.0),
        "mch": (27.5, 2.5),
        "rdw": (13.8, 1.8),
        "wbc": (8.5, 3.5),
        "platelets": (290.0, 110.0),
    },
}
_POP_WEIGHTS: dict[str, float] = {"MALE": 0.45, "FEMALE": 0.45, "CHILD": 0.10}

# Clinical events that legitimately change blood values. Each one adds a
# "same person, but changed by this event" component: (log mean shift, SD multiplier).
CLINICAL_FLAGS: dict[str, dict[str, tuple[float, float]]] = {
    "CHEMOTHERAPY": {
        "hemoglobin": (-0.08, 5.0),
        "rbc": (-0.08, 5.0),
        "wbc": (-0.40, 4.0),
        "platelets": (-0.40, 4.0),
        "mcv": (0.02, 2.5),
        "mch": (0.02, 2.5),
        "rdw": (0.05, 3.0),
    },
    "ACUTE_BLEEDING": {
        "hemoglobin": (-0.15, 5.0),
        "rbc": (-0.15, 5.0),
        "platelets": (0.0, 3.0),
        "rdw": (0.02, 2.0),
        "wbc": (0.10, 2.0),
    },
    "SURGERY": {
        "hemoglobin": (-0.10, 4.0),
        "rbc": (-0.10, 4.0),
        "platelets": (0.0, 3.0),
        "wbc": (0.20, 3.0),
    },
    "IRON_THERAPY": {
        "mcv": (0.03, 4.0),
        "mch": (0.04, 4.0),
        "rdw": (0.08, 3.0),
        "hemoglobin": (0.08, 3.0),
        "rbc": (0.05, 3.0),
    },
    "B12_FOLATE_THERAPY": {
        "mcv": (-0.05, 5.0),
        "mch": (-0.04, 4.0),
        "rdw": (0.08, 3.0),
        "hemoglobin": (0.10, 3.0),
        "rbc": (0.12, 3.0),
        "platelets": (0.10, 2.0),
    },
    "INFECTION_OR_SEPSIS": {
        "wbc": (0.40, 5.0),
        "platelets": (-0.10, 3.5),
        "hemoglobin": (-0.03, 2.0),
    },
    "DIALYSIS_OR_IV_FLUIDS": {
        "hemoglobin": (0.0, 3.0),
        "rbc": (0.0, 3.0),
        "platelets": (0.0, 2.0),
        "wbc": (0.0, 2.0),
    },
}

# Generic "patient got sick / dehydrated / drew from a drip arm" component that
# is always allowed with a small weight. It widens the fast-moving values a lot
# and the slow red-cell size indices (MCV, MCH, RDW) only a little, because
# red cells live about 120 days and their average size cannot change quickly.
_ACUTE_UNRECORDED: dict[str, tuple[float, float]] = {
    "hemoglobin": (0.0, 4.0),
    "rbc": (0.0, 4.0),
    "wbc": (0.0, 4.0),
    "platelets": (0.0, 4.0),
    "rdw": (0.0, 1.8),
    "mcv": (0.0, 1.3),
    "mch": (0.0, 1.3),
}
_ACUTE_WEIGHT = 0.10

_TRANSFUSION: dict[str, tuple[float, float]] = {
    "hemoglobin": (0.10, 6.0),
    "rbc": (0.10, 6.0),
    # Donor cells pull MCV/MCH only part of the way toward the donor average
    # (handled below); they cannot make a big jump in either direction.
    "mcv": (0.0, 1.25),
    "mch": (0.0, 1.25),
    "rdw": (0.04, 2.0),
}
_PREGNANCY: dict[str, tuple[float, float]] = {
    "hemoglobin": (-0.09, 2.0),
    "rbc": (-0.09, 2.0),
    "mcv": (0.01, 1.5),
    "wbc": (0.30, 2.0),
    "platelets": (-0.08, 2.0),
}

# Personal variation shrinkage: how many "virtual samples" the published CVi counts as.
_SHRINK_K = 5.0
# Exponential time-decay of older samples (half-life in days).
_HALF_LIFE_DAYS = 180.0
# Default share of samples that are wrong-blood-in-tube (about 1 in 2,000).
DEFAULT_PRIOR_WBIT = 0.0005


@dataclass
class PriorSample:
    """One earlier blood count of the patient (already trusted)."""

    collected_at: datetime
    values: dict[str, float | None]


@dataclass
class PersonModel:
    """Same-person expectation built from prior samples."""

    mean: dict[str, float]  # log scale
    sd: dict[str, float]  # log scale, predictive (includes set-point uncertainty)
    n_eff: dict[str, float]
    newest_prior: datetime | None
    days_since_last: float
    sample_count: int


@dataclass
class IdentityEvidence:
    """Result of the identity check for one sample."""

    log10_lr: float  # > 0 means "looks like another person"
    wbit_probability: float  # posterior probability of wrong blood in tube
    prior_wbit: float
    per_parameter: dict[str, dict[str, float | None]] = field(default_factory=dict)
    parameters_used: list[str] = field(default_factory=list)
    components_used: list[str] = field(default_factory=list)
    sample_count: int = 0
    days_since_last: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "log10_likelihood_ratio": round(self.log10_lr, 3),
            "wbit_probability": round(self.wbit_probability, 6),
            "prior_wbit": self.prior_wbit,
            "per_parameter": self.per_parameter,
            "parameters_used": self.parameters_used,
            "components_used": self.components_used,
            "sample_count": self.sample_count,
            "days_since_last": round(self.days_since_last, 2),
        }


def _utc(dt: datetime | str | None) -> datetime | None:
    if dt is None:
        return None
    if isinstance(dt, str):
        dt = datetime.fromisoformat(dt.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt


def _log(v: Any) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(f) or f <= 0:
        return None
    return math.log(f)


def _corr_matrix(names: list[str], pairs: dict[tuple[str, str], float]) -> np.ndarray:
    k = len(names)
    r = np.eye(k)
    for i in range(k):
        for j in range(i + 1, k):
            c = pairs.get((names[i], names[j]), pairs.get((names[j], names[i]), 0.0))
            r[i, j] = r[j, i] = c
    # Keep the matrix positive definite (clip tiny / negative eigenvalues).
    w, v = np.linalg.eigh(r)
    w = np.clip(w, 0.05, None)
    r = v @ np.diag(w) @ v.T
    d = np.sqrt(np.diag(r))
    return r / np.outer(d, d)


def _mvn_logpdf(x: np.ndarray, mu: np.ndarray, sd: np.ndarray, corr: np.ndarray) -> float:
    cov = corr * np.outer(sd, sd)
    sign, logdet = np.linalg.slogdet(cov)
    if sign <= 0:
        cov = cov + np.eye(len(sd)) * 1e-9
        sign, logdet = np.linalg.slogdet(cov)
    diff = x - mu
    maha = float(diff @ np.linalg.solve(cov, diff))
    return -0.5 * (len(x) * math.log(2 * math.pi) + logdet + maha)


def _norm_logpdf(x: float, mu: float, sd: float) -> float:
    return -0.5 * math.log(2 * math.pi) - math.log(sd) - 0.5 * ((x - mu) / sd) ** 2


def _logsumexp(vals: list[float]) -> float:
    m = max(vals)
    return m + math.log(sum(math.exp(v - m) for v in vals))


def _base_sd(param: str) -> float:
    return math.sqrt(CV_I[param] ** 2 + CV_A[param] ** 2) / 100.0


def build_person_model(
    priors: list[PriorSample],
    collected_at: datetime | str | None,
    is_pediatric: bool = False,
) -> PersonModel | None:
    """Build the same-person expectation from EARLIER trusted samples only."""
    when = _utc(collected_at) or datetime.now(UTC)
    usable = [p for p in priors if _utc(p.collected_at) and _utc(p.collected_at) < when]
    if not usable:
        return None
    usable.sort(key=lambda p: _utc(p.collected_at))
    newest = _utc(usable[-1].collected_at)
    days_since_last = max(0.0, (when - newest).total_seconds() / 86400.0)

    mean: dict[str, float] = {}
    sd: dict[str, float] = {}
    n_eff: dict[str, float] = {}
    for param in PARAMS:
        pts = []
        for p in usable:
            y = _log(p.values.get(param))
            if y is None:
                continue
            age_days = max(0.0, (when - _utc(p.collected_at)).total_seconds() / 86400.0)
            pts.append((y, math.exp(-math.log(2) * age_days / _HALF_LIFE_DAYS)))
        if not pts:
            continue
        ys = np.array([a for a, _ in pts])
        ws = np.array([b for _, b in pts])
        ws = ws / ws.sum()
        mu = float(np.sum(ws * ys))
        n = len(ys)
        neff = float(1.0 / np.sum(ws**2))
        s0 = _base_sd(param)
        if n >= 2:
            s_obs2 = float(np.sum(ws * (ys - mu) ** 2) * n / (n - 1))
            s2 = (_SHRINK_K * s0**2 + (n - 1) * s_obs2) / (_SHRINK_K + n - 1)
        else:
            s2 = s0**2
        # Never trust a personal spread far below or above the published variation.
        s2 = min(max(s2, (0.7 * s0) ** 2), (3.0 * s0) ** 2)
        # Set point slowly moves with time (ageing, chronic disease); children grow.
        gap_years = min(days_since_last, 3 * 365.0) / 365.0
        drift_rate = 0.25 * (CV_I[param] / 100.0) ** 2 * (4.0 if is_pediatric else 1.0)
        pred_var = s2 * (1.0 + 1.0 / neff) + drift_rate * gap_years
        if is_pediatric:
            pred_var *= 1.5
        mean[param] = mu
        sd[param] = math.sqrt(pred_var)
        n_eff[param] = neff
    if not mean:
        return None
    return PersonModel(
        mean=mean,
        sd=sd,
        n_eff=n_eff,
        newest_prior=newest,
        days_since_last=days_since_last,
        sample_count=len(usable),
    )


def _same_person_components(
    model: PersonModel,
    names: list[str],
    has_transfusion: bool,
    has_pregnancy: bool,
    flags: list[str],
) -> list[tuple[str, float, np.ndarray, np.ndarray]]:
    """Return (name, weight, mean, sd) for every same-person explanation."""
    base_mu = np.array([model.mean[p] for p in names])
    base_sd = np.array([model.sd[p] for p in names])

    def comp(spec: dict[str, tuple[float, float]], extra_mu: dict[str, float] | None = None):
        mu = base_mu.copy()
        sd = base_sd.copy()
        for i, p in enumerate(names):
            if p in spec:
                shift, mult = spec[p]
                mu[i] += shift
                sd[i] *= mult
            if extra_mu and p in extra_mu:
                mu[i] += extra_mu[p]
        return mu, sd

    raw: list[tuple[str, float, np.ndarray, np.ndarray]] = []
    raw.append(("normal_variation", 1.0, base_mu, base_sd))
    # Heavy tails: real labs see "unusual but genuine" results more often than a
    # bell curve predicts, so a wider copy of normal variation is always allowed.
    raw.append(("wider_than_usual_variation", 0.20, base_mu, base_sd * 2.0))
    mu, s = comp(_ACUTE_UNRECORDED)
    raw.append(("acute_unrecorded_change", _ACUTE_WEIGHT / (1 - _ACUTE_WEIGHT), mu, s))

    if has_transfusion:
        # Donor red cells pull MCV/MCH part of the way toward the donor average.
        pull = {}
        if "mcv" in model.mean:
            pull["mcv"] = 0.3 * (math.log(90.0) - model.mean["mcv"])
        if "mch" in model.mean:
            pull["mch"] = 0.3 * (math.log(30.0) - model.mean["mch"])
        mu, s = comp(_TRANSFUSION, pull)
        raw.append(("recorded_transfusion", 4.0, mu, s))
    if has_pregnancy:
        mu, s = comp(_PREGNANCY)
        raw.append(("recorded_pregnancy", 3.0, mu, s))
    for flag in flags:
        spec = CLINICAL_FLAGS.get(flag)
        if spec:
            mu, s = comp(spec)
            raw.append((f"recorded_{flag.lower()}", 3.0, mu, s))

    total = sum(w for _, w, _, _ in raw)
    return [(n, w / total, m, s) for n, w, m, s in raw]


def same_person_loglik(
    values: dict[str, Any],
    model: PersonModel,
    has_transfusion: bool = False,
    has_pregnancy: bool = False,
    flags: list[str] | None = None,
) -> tuple[float, list[str]]:
    """Log-likelihood that these values come from the person described by `model`."""
    flags = flags or []
    names = [p for p in PARAMS if p in model.mean and _log(values.get(p)) is not None]
    if not names:
        return 0.0, []
    x = np.array([_log(values[p]) for p in names])
    corr = _corr_matrix(names, _WITHIN_CORR_PAIRS)
    comps = _same_person_components(model, names, has_transfusion, has_pregnancy, flags)
    terms = [math.log(w) + _mvn_logpdf(x, mu, sd, corr) for _, w, mu, sd in comps]
    return _logsumexp(terms), names


def _population_loglik(x: np.ndarray, names: list[str]) -> float:
    corr = _corr_matrix(names, _POP_CORR_PAIRS)
    terms = []
    for group, weight in _POP_WEIGHTS.items():
        pop = _POPULATIONS[group]
        mu = np.array([math.log(pop[p][0]) for p in names])
        sd = np.array([pop[p][1] / pop[p][0] for p in names])
        terms.append(math.log(weight) + _mvn_logpdf(x, mu, sd, corr))
    return _logsumexp(terms)


def _population_marginal(param: str, y: float) -> float:
    terms = []
    for group, weight in _POP_WEIGHTS.items():
        m, s = _POPULATIONS[group][param]
        terms.append(math.log(weight) + _norm_logpdf(y, math.log(m), s / m))
    return _logsumexp(terms)


def score_identity(
    values: dict[str, Any],
    model: PersonModel,
    has_transfusion: bool = False,
    has_pregnancy: bool = False,
    flags: list[str] | None = None,
    prior_wbit: float = DEFAULT_PRIOR_WBIT,
) -> IdentityEvidence:
    """Compare 'same person' with 'another patient' and return the evidence."""
    flags = [f for f in (flags or []) if f in CLINICAL_FLAGS]
    ll_same, names = same_person_loglik(values, model, has_transfusion, has_pregnancy, flags)
    if not names:
        return IdentityEvidence(
            log10_lr=0.0,
            wbit_probability=prior_wbit,
            prior_wbit=prior_wbit,
            sample_count=model.sample_count,
            days_since_last=model.days_since_last,
        )
    x = np.array([_log(values[p]) for p in names])
    ll_other = _population_loglik(x, names)
    log_lr = ll_other - ll_same
    log10_lr = log_lr / math.log(10)

    prior_odds = prior_wbit / (1 - prior_wbit)
    log_post_odds = math.log(prior_odds) + log_lr
    if log_post_odds > 50:
        post = 1.0
    elif log_post_odds < -50:
        post = 0.0
    else:
        post = 1.0 / (1.0 + math.exp(-log_post_odds))

    per_param: dict[str, dict[str, float | None]] = {}
    for p, y in zip(names, x, strict=True):
        mu, sd = model.mean[p], model.sd[p]
        z = (y - mu) / sd
        # How strongly this single value, on its own, points to another person.
        marg = (_population_marginal(p, y) - _norm_logpdf(y, mu, sd)) / math.log(10)
        per_param[p] = {
            "expected": round(math.exp(mu), 3),
            "expected_low": round(math.exp(mu - 2 * sd), 3),
            "expected_high": round(math.exp(mu + 2 * sd), 3),
            "observed": round(math.exp(y), 3),
            "z_score": round(z, 2),
            "log10_lr": round(marg, 2),
        }

    comps = _same_person_components(model, names, has_transfusion, has_pregnancy, flags)
    return IdentityEvidence(
        log10_lr=log10_lr,
        wbit_probability=post,
        prior_wbit=prior_wbit,
        per_parameter=per_param,
        parameters_used=names,
        components_used=[n for n, _, _, _ in comps],
        sample_count=model.sample_count,
        days_since_last=model.days_since_last,
    )
