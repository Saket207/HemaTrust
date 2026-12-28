"""Turn identity evidence into a routing decision (release / review / lock).

Thresholds are NOT hand-picked: `ml.evaluation.run` sets them on a validation
split so that a chosen share of genuine samples is flagged (alarm budget), and
writes them to ml/models/artifacts/thresholds.json. A lab can change them later.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ml.engine.likelihood import IdentityEvidence

THRESHOLDS_FILE = Path(__file__).resolve().parents[1] / "models" / "artifacts" / "thresholds.json"

# Values that no living human (or a working analyser) can produce.
PLAUSIBLE_LIMITS: dict[str, tuple[float, float]] = {
    "hemoglobin": (1.0, 25.0),
    "rbc": (0.3, 9.0),
    "mcv": (40.0, 150.0),
    "mch": (10.0, 50.0),
    "rdw": (8.0, 40.0),
    "wbc": (0.05, 400.0),
    "platelets": (1.0, 2500.0),
}


@dataclass
class Thresholds:
    # Evidence limits, as log10 likelihood ratio (how many times more likely the
    # values are from another patient than from this one: 3.0 means 1,000 times).
    flag_log10_lr: float = 3.0
    lock_log10_lr: float = 7.5
    # second-opinion model probability that raises a release to review
    second_opinion_flag: float = 0.90
    prior_wbit: float = 0.0005
    source: str = "default"

    @classmethod
    def load(cls, path: Path = THRESHOLDS_FILE) -> Thresholds:
        if path.exists():
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                return cls(**{k: data[k] for k in cls.__dataclass_fields__ if k in data})
            except Exception:
                pass
        return cls()

    def save(self, path: Path = THRESHOLDS_FILE) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(self.__dict__, indent=2), encoding="utf-8")


@dataclass
class Decision:
    routing: str  # PROCEED | FLAG_FOR_REVIEW | HARD_LOCK
    reasons: list[str] = field(default_factory=list)


def plausibility_problems(values: dict[str, Any]) -> list[str]:
    out = []
    for p, (lo, hi) in PLAUSIBLE_LIMITS.items():
        v = values.get(p)
        if v is None:
            continue
        try:
            f = float(v)
        except (TypeError, ValueError):
            out.append(f"{p} is not a number")
            continue
        if not (lo <= f <= hi):
            out.append(
                f"{p}={f:g} is outside what a person or a working analyser can produce ({lo:g}-{hi:g})"
            )
    return out


def decide(
    evidence: IdentityEvidence,
    thresholds: Thresholds,
    plausibility: list[str] | None = None,
    second_opinion_prob: float | None = None,
) -> Decision:
    reasons: list[str] = []
    if plausibility:
        return Decision("HARD_LOCK", ["Impossible value: " + "; ".join(plausibility)])
    p = evidence.wbit_probability
    lr = evidence.log10_lr
    times = _times(lr)
    if lr >= thresholds.lock_log10_lr:
        reasons.append(
            f"These values are about {times} times more likely to be another patient's blood "
            f"(lock limit {_times(thresholds.lock_log10_lr)}). Chance of wrong blood in tube: {p:.1%}."
        )
        return Decision("HARD_LOCK", reasons)
    if lr >= thresholds.flag_log10_lr:
        reasons.append(
            f"These values are about {times} times more likely to be another patient's blood "
            f"(review limit {_times(thresholds.flag_log10_lr)}). Chance of wrong blood in tube: {p:.1%}."
        )
        return Decision("FLAG_FOR_REVIEW", reasons)
    if second_opinion_prob is not None and second_opinion_prob >= thresholds.second_opinion_flag:
        reasons.append(f"Second-opinion model is {second_opinion_prob:.0%} suspicious")
        return Decision("FLAG_FOR_REVIEW", reasons)
    reasons.append(
        f"Values fit this patient's own history. Chance of wrong blood in tube: {p:.3%}."
    )
    return Decision("PROCEED", reasons)


def _times(log10_lr: float) -> str:
    """Readable 'N times' text for a log10 likelihood ratio."""
    if log10_lr >= 9:
        return "more than a billion"
    if log10_lr >= 6:
        return f"{10**log10_lr / 1e6:,.0f} million"
    if log10_lr >= 0:
        return f"{10**log10_lr:,.0f}"
    return f"1/{10 ** (-log10_lr):,.0f}"
