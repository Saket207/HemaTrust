"""Accuracy measures: rates, 95 % intervals, results by group, calibration."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

from ml.engine.likelihood import DEFAULT_PRIOR_WBIT

REAL_PREVALENCE = DEFAULT_PRIOR_WBIT


def _rate(k: int, n: int) -> float | None:
    return round(k / n, 4) if n else None


def _wilson(k: int, n: int) -> list[float] | None:
    """95 % interval for a share. Works for small groups too."""
    if not n:
        return None
    z = 1.96
    p = k / n
    mid = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return [round(max(0.0, mid - half), 4), round(min(1.0, mid + half), 4)]


def bootstrap_ci(
    y: np.ndarray, flag: np.ndarray, pid: np.ndarray, rng: np.random.Generator, reps: int = 1000
) -> dict[str, list[float]]:
    """95 % intervals. Whole patients are drawn again, because samples of one patient are alike."""
    _, who = np.unique(pid, return_inverse=True)
    n = int(who.max()) + 1
    counts = np.stack(
        [
            np.bincount(who, weights=(y == c) & keep, minlength=n)
            for c in (1, 0)
            for keep in (flag.astype(bool), np.ones(len(y), dtype=bool))
        ]
    )
    sums = np.array([counts @ np.bincount(rng.integers(0, n, n), minlength=n) for _ in range(reps)])
    ok = (sums[:, 1] > 0) & (sums[:, 3] > 0)
    sens = sums[ok, 0] / sums[ok, 1]
    spec = 1 - sums[ok, 2] / sums[ok, 3]

    def ends(x: np.ndarray) -> list[float]:
        return [round(float(np.percentile(x, q)), 4) for q in (2.5, 97.5)]

    return {"sensitivity_95ci": ends(sens), "specificity_95ci": ends(spec)}


def summary(
    name: str,
    y: np.ndarray,
    flag: np.ndarray,
    score: np.ndarray,
    pid: np.ndarray,
    rng: np.random.Generator,
) -> dict[str, Any]:
    """All numbers of one method. Real-world numbers use the real rate of swaps (Bayes' rule)."""
    pos, neg = y == 1, y == 0
    sens, fpr = float(flag[pos].mean()), float(flag[neg].mean())
    prev = REAL_PREVALENCE
    alarms = sens * prev + fpr * (1 - prev)
    return {
        "method": name,
        "samples": len(y),
        "swaps": int(pos.sum()),
        "sensitivity": round(sens, 4),
        "specificity": round(1 - fpr, 4),
        "false_alarm_rate": round(fpr, 4),
        "auroc": round(float(roc_auc_score(y, score)), 4),
        "real_world_ppv": round(sens * prev / alarms, 4) if alarms > 0 else 0.0,
        "false_alarms_per_10000_samples": round(fpr * 10000 * (1 - prev), 1),
        "swaps_caught_per_10000_samples": round(sens * 10000 * prev, 2),
        **bootstrap_ci(y, flag, pid, rng),
    }


def by_group(rows: list[dict[str, Any]], flags: np.ndarray) -> dict[str, dict[str, Any]]:
    """Results by clinical events, kind of swap, amount of history, and children."""
    res: dict[str, dict[str, Any]] = {}
    y = np.array([r["y"] for r in rows])
    group = np.array([r["group"] for r in rows])
    n_prior = np.array([r["n_prior"] for r in rows])
    child = np.array([r["child"] for r in rows])
    recorded = np.array([r["recorded"] for r in rows])
    for g in sorted(set(group.tolist())):
        idx = group == g
        n, k = int(idx.sum()), int(flags[idx].sum())
        label = "caught" if g.startswith("swap") else "false_alarms"
        res[g] = {"samples": n, label: k, "rate": _rate(k, n), "rate_95ci": _wilson(k, n)}
    for name, cond in [
        ("history_1_sample", n_prior == 1),
        ("history_2_samples", n_prior == 2),
        ("history_3plus_samples", n_prior >= 3),
        ("history_3_to_5_samples", (n_prior >= 3) & (n_prior <= 5)),
        ("history_6plus_samples", n_prior >= 6),
        ("children", child),
        ("adults", ~child),
        ("event_on_record", recorded),
        ("no_event_on_record", ~recorded),
    ]:
        pos, neg = cond & (y == 1), cond & (y == 0)
        n_pos, n_neg = int(pos.sum()), int(neg.sum())
        k_pos, k_neg = int(flags[pos].sum()), int(flags[neg].sum())
        res[name] = {
            "swaps": n_pos,
            "caught": k_pos,
            "sensitivity": _rate(k_pos, n_pos),
            "sensitivity_95ci": _wilson(k_pos, n_pos),
            "genuine": n_neg,
            "false_alarms": k_neg,
            "false_alarm_rate": _rate(k_neg, n_neg),
            "false_alarm_rate_95ci": _wilson(k_neg, n_neg),
        }
    return res


def real_life_weights(y: np.ndarray) -> np.ndarray:
    """Weights that make swaps as rare as in real life."""
    share = float(y.mean())
    return np.where(y == 1, REAL_PREVALENCE / share, (1 - REAL_PREVALENCE) / (1 - share))


def fit_real_chance(y: np.ndarray, llr: np.ndarray) -> tuple[float, float]:
    """(a, b) so that 1 / (1 + exp(-(a + b * log10_lr))) is a believable real-life chance.

    Fitted on validation patients. Only part of the study: the app does not use it.
    """
    fit = LogisticRegression(C=1e6, max_iter=1000)
    fit.fit(np.clip(llr, -10, 15).reshape(-1, 1), y, sample_weight=real_life_weights(y) * 1000)
    return round(float(fit.intercept_[0]), 4), round(float(fit.coef_[0, 0]), 4)


def real_chance(llr: np.ndarray, a: float, b: float) -> np.ndarray:
    return 1 / (1 + np.exp(-(a + b * np.clip(llr, -10, 15))))


def calibration(y: np.ndarray, prob: np.ndarray, weight: np.ndarray, edges: list[float]) -> dict:
    """Does "30 % chance" really mean 30 in 100? Compares predicted and real shares."""
    base = float(np.average(y, weights=weight))
    brier = float(np.average((prob - y) ** 2, weights=weight))
    brier_base = float(np.average((base - y) ** 2, weights=weight))
    table, gap = [], 0.0
    which = np.clip(np.digitize(prob, edges[1:-1]), 0, len(edges) - 2)
    for b in range(len(edges) - 1):
        idx = which == b
        if not idx.any():
            continue
        said = float(np.average(prob[idx], weights=weight[idx]))
        real = float(np.average(y[idx], weights=weight[idx]))
        gap += abs(said - real) * float(weight[idx].sum())
        table.append(
            {
                "from": edges[b],
                "to": edges[b + 1],
                "samples": int(idx.sum()),
                "swaps": int(y[idx].sum()),
                "predicted": round(said, 6),
                "observed": round(real, 6),
            }
        )
    return {
        "swap_share": round(base, 6),
        "brier_score": round(brier, 6),
        "brier_score_if_always_the_average": round(brier_base, 6),
        "brier_skill": round(1 - brier / brier_base, 4),
        "expected_calibration_error": round(gap / float(weight.sum()), 6),
        "table": table,
    }
