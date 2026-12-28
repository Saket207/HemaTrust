"""Train the second-opinion model and choose all limits.

Only the training patients are used to fit models, and only the validation patients
are used to compare models and to choose limits. The test patients never come here.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
from sklearn.ensemble import ExtraTreesClassifier, HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

FLAG_BUDGET = 0.01  # at most 1 in 100 genuine samples sent to review, engine and model together
LOCK_BUDGET = 0.001  # at most 1 in 1,000 genuine samples hard-locked
# The part of the review budget the identity engine may use. The rest is for the model.
ENGINE_SHARES = (0.4, 0.5, 0.6)
# Safety rule: evidence of 10,000 to 1 (log10 = 4) must always reach a person, whatever the
# second opinion says. A higher review limit catches a little more in the simulation, but
# then a plain swap in a transfused patient was released.
MAX_REVIEW_LIMIT = 4.0
# The training set holds far more swaps than the test set, so the model sees many
# examples. Weights bring the share of swaps back to this value.
SWAP_SHARE = 0.03
# The app and the browser demo use a boosted-tree model. Another type must win by at
# least this much (share of swaps caught) before it is worth changing.
MIN_GAIN_OTHER_TYPE = 0.01
# A bigger tree model must beat a smaller one by at least this much.
MIN_GAIN_BIGGER = 0.003


@dataclass
class Limits:
    flag: float  # log10 likelihood ratio that sends a sample to review
    lock: float  # log10 likelihood ratio that locks a sample
    model: float  # second-opinion probability that sends a sample to review


def _boosting(trees: int, leaves: int, rate: float, seed: int) -> HistGradientBoostingClassifier:
    return HistGradientBoostingClassifier(
        max_iter=trees,
        max_leaf_nodes=leaves,
        learning_rate=rate,
        l2_regularization=5.0,
        min_samples_leaf=50,
        early_stopping=False,
        random_state=seed,
    )


def _log_odds(p: np.ndarray) -> np.ndarray:
    p = np.clip(p, 1e-7, 1 - 1e-7)
    return np.log(p / (1 - p))


def swap_weights(y: np.ndarray, share: float) -> np.ndarray:
    """Weights that make swaps count as `share` of all samples (genuine samples keep 1)."""
    pos = max(1, int((y == 1).sum()))
    neg = int((y == 0).sum())
    return np.where(y == 1, share / (1 - share) * neg / pos, 1.0)


def choose_limits(y: np.ndarray, llr: np.ndarray, prob: np.ndarray, engine_share: float) -> Limits:
    """Limits that flag FLAG_BUDGET and lock LOCK_BUDGET of the genuine samples in this split."""
    genuine = y == 0
    flag = float(np.quantile(llr[genuine], 1 - FLAG_BUDGET * engine_share))
    flag = round(min(flag, MAX_REVIEW_LIMIT), 3)
    lock = float(np.quantile(llr[genuine], 1 - LOCK_BUDGET))
    released = genuine & (llr < flag)
    left = int(FLAG_BUDGET * genuine.sum()) - int((genuine & (llr >= flag)).sum())
    ranked = np.sort(prob[released])[::-1]
    # Halfway between the last sample that may be flagged and the next one.
    model = float((ranked[left - 1] + ranked[left]) / 2) if left > 0 else 0.999
    return Limits(
        flag=flag,
        lock=round(max(lock, flag + 1.0), 3),
        model=round(min(max(model, 0.05), 0.999), 6),
    )


def caught(y: np.ndarray, llr: np.ndarray, prob: np.ndarray, lim: Limits) -> tuple[float, float]:
    """(share of swaps caught, share of genuine samples flagged)."""
    flagged = (llr >= lim.flag) | (prob >= lim.model)
    return float(flagged[y == 1].mean()), float(flagged[y == 0].mean())


def engine_part(y: np.ndarray, llr: np.ndarray, lim: Limits) -> float:
    """Part of the review budget that the engine uses by itself."""
    return round(float((llr[y == 0] >= lim.flag).mean()) / FLAG_BUDGET, 2)


def train_and_choose(
    train: tuple[np.ndarray, np.ndarray, np.ndarray],
    val: tuple[np.ndarray, np.ndarray, np.ndarray],
    seed: int,
) -> tuple[HistGradientBoostingClassifier, Limits, list[dict[str, Any]]]:
    """Fit all candidates on train, compare them on validation, return the winner."""
    x_tr, y_tr, _ = train
    x_va, y_va, llr_va = val
    w = swap_weights(y_tr, SWAP_SHARE)

    small_to_big = {
        "Boosted trees, small (300 trees, 15 leaves)": _boosting(300, 15, 0.08, seed),
        "Boosted trees, medium (600 trees, 15 leaves)": _boosting(600, 15, 0.05, seed),
        "Boosted trees, large (400 trees, 31 leaves)": _boosting(400, 31, 0.06, seed),
    }
    others = {
        "Extra trees": ExtraTreesClassifier(
            n_estimators=300, min_samples_leaf=3, max_features=8, n_jobs=6, random_state=seed
        ),
        "Logistic regression": make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000)),
    }
    probs: dict[str, np.ndarray] = {}
    for name in [*small_to_big, *others]:
        model = small_to_big[name] if name in small_to_big else others[name]
        key = "sample_weight"
        if name == "Logistic regression":
            key = "logisticregression__sample_weight"
        model.fit(x_tr, y_tr, **{key: w})
        probs[name] = model.predict_proba(x_va)[:, 1]
        others.pop(name, None)  # only its predictions are needed, the model itself is big
    mean = np.mean([_log_odds(p) for n, p in probs.items() if n != "Logistic regression"], axis=0)
    probs["Average of the tree models"] = 1 / (1 + np.exp(-mean))

    results: dict[str, dict[str, Any]] = {}
    for name, p in probs.items():
        best = None
        for share in ENGINE_SHARES:
            lim = choose_limits(y_va, llr_va, p, share)
            sens, fpr = caught(y_va, llr_va, p, lim)
            if best is None or sens > best["validation_sensitivity"]:
                best = {
                    "model": name,
                    "validation_sensitivity": sens,
                    "validation_false_alarm_rate": fpr,
                    "engine_share_of_budget": engine_part(y_va, llr_va, lim),
                    "limits": lim,
                }
        results[name] = best

    def sens_of(name: str) -> float:
        return results[name]["validation_sensitivity"]

    top = max(sens_of(n) for n in small_to_big)
    chosen = next(n for n in small_to_big if sens_of(n) >= top - MIN_GAIN_BIGGER)
    best_other = max((n for n in probs if n not in small_to_big), key=sens_of)
    if sens_of(best_other) - top >= MIN_GAIN_OTHER_TYPE:
        raise RuntimeError(
            f"{best_other} beats the boosted trees by 1 percentage point or more. "
            "The app and the browser demo must learn to run it before it can be used."
        )

    table = []
    for name, r in results.items():
        table.append(
            {
                "model": name,
                "validation_sensitivity": round(r["validation_sensitivity"], 4),
                "validation_false_alarm_rate": round(r["validation_false_alarm_rate"], 4),
                "engine_share_of_budget": r["engine_share_of_budget"],
                "chosen": name == chosen,
            }
        )
    return small_to_big[chosen], results[chosen]["limits"], table
