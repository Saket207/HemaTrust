"""Optional machine-learning 'second opinion' on top of the identity engine.

A gradient-boosting classifier trained on simulated swaps. It reads the same
evidence the likelihood engine produces (per-value z-scores and likelihood
ratios, history length, time gap, recorded events) and outputs a probability.

It can only RAISE a case from 'release' to 'review'. It can never release a
sample the likelihood engine or the hard rules stopped. This keeps the
explainable engine in charge.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import joblib
import numpy as np

from ml.engine.likelihood import PARAMS, IdentityEvidence

FEATURE_NAMES: list[str] = (
    [f"z_{p}" for p in PARAMS]
    + [f"lr_{p}" for p in PARAMS]
    + [
        "log10_lr",
        "n_prior",
        "log_days_gap",
        "has_transfusion",
        "has_pregnancy",
        "n_flags",
        "n_missing",
    ]
)

MODEL_FILE = (
    Path(__file__).resolve().parents[1] / "models" / "artifacts" / "second_opinion_hgb.joblib"
)


def evidence_features(
    ev: IdentityEvidence,
    has_transfusion: bool,
    has_pregnancy: bool,
    n_flags: int,
) -> np.ndarray:
    row: list[float] = []
    for p in PARAMS:
        z = ev.per_parameter.get(p, {}).get("z_score")
        row.append(float(z) if z is not None else 0.0)
    for p in PARAMS:
        lr = ev.per_parameter.get(p, {}).get("log10_lr")
        row.append(float(lr) if lr is not None else 0.0)
    row += [
        float(np.clip(ev.log10_lr, -30, 60)),
        float(ev.sample_count),
        float(np.log1p(ev.days_since_last)),
        1.0 if has_transfusion else 0.0,
        1.0 if has_pregnancy else 0.0,
        float(n_flags),
        float(len(PARAMS) - len(ev.parameters_used)),
    ]
    return np.array(row, dtype=np.float64)


class SecondOpinion:
    def __init__(self, model: Any = None, threshold: float = 0.5, version: str = "none") -> None:
        self.model = model
        self.threshold = threshold
        self.version = version

    @property
    def available(self) -> bool:
        return self.model is not None

    def probability(self, features: np.ndarray) -> float | None:
        if self.model is None:
            return None
        return float(self.model.predict_proba(features.reshape(1, -1))[0, 1])

    def save(self, path: Path = MODEL_FILE) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(
            {
                "model": self.model,
                "threshold": self.threshold,
                "version": self.version,
                "features": FEATURE_NAMES,
            },
            path,
        )

    @classmethod
    def load(cls, path: Path = MODEL_FILE) -> SecondOpinion:
        if not path.exists():
            return cls()
        try:
            payload = joblib.load(path)
            if payload.get("features") != FEATURE_NAMES:
                return cls()
            return cls(payload["model"], float(payload["threshold"]), str(payload["version"]))
        except Exception:
            return cls()
