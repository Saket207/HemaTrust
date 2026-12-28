"""Run the full, reproducible WBIT evaluation and write the results.

    python -m ml.evaluation.run            (from the project root, about 5 minutes)

Steps
1. Simulate three separate groups of patients: train, validation, test. No patient, and
   no donor of a swapped tube, is shared between them.
2. For every sample after a patient's first, compare it with that patient's EARLIER
   genuine samples (ml.evaluation.scoring) using four methods:
     a. classic delta check used by many labs (MCV change > 3 fL or Hgb change > 2 g/dL)
     b. the previous HemaTrust rule matrix (kept for comparison)
     c. the likelihood engine
     d. likelihood engine + machine-learning second opinion
3. Train and compare second-opinion models, and choose all limits, on the TRAIN and
   VALIDATION patients only (ml.evaluation.training).
4. Report on the TEST patients, with 95 % intervals, and convert to real-world numbers
   (WBIT in about 1 of 2,000 samples).
5. Robustness: use the same model and the same limits, unchanged, on new random seeds and
   on simulated hospitals that differ from the training one.

Outputs: ml/evaluation/results/metrics.json and REPORT.md, plus thresholds.json and the
second-opinion model in ml/models/artifacts/.
"""

from __future__ import annotations

import json
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.metrics import roc_auc_score

from ml.engine.decision import Thresholds, decide
from ml.engine.second_opinion import SecondOpinion
from ml.evaluation.cohort import World, generate_cohort
from ml.evaluation.measures import (
    REAL_PREVALENCE,
    by_group,
    calibration,
    fit_real_chance,
    real_chance,
    real_life_weights,
    summary,
)
from ml.evaluation.report import write_report
from ml.evaluation.scoring import columns, score_samples
from ml.evaluation.training import (
    FLAG_BUDGET,
    LOCK_BUDGET,
    SWAP_SHARE,
    train_and_choose,
)

RESULTS_DIR = Path(__file__).resolve().parent / "results"

# Every group of patients gets its own random seed: base seed + this number.
SEED_TRAIN, SEED_VAL, SEED_TEST, SEED_ROBUST = 1000, 2000, 9000, 9100
TRAIN_SWAP_RATE = 0.25  # many swaps, so the model sees many examples (then weighted back)
TEST_SWAP_RATE = 0.03

SHIFTED_WORLDS: dict[str, tuple[str, World]] = {
    "more_noise": ("Analyser and day-to-day noise 1.5 times larger", World(noise=1.5)),
    "more_unrecorded_events": (
        "Clinical events happen twice as often and are left out of the record twice as often",
        World(event_rate=2.0, unrecorded=2.0),
    ),
    "different_patient_mix": (
        "30 % children, 35 % male, chronic conditions twice as common",
        World(child_share=0.30, male_share=0.35, chronic=2.0),
    ),
    "more_missing_values": ("Three times as many missing values", World(missing=3.0)),
    "longer_gaps": ("Four times as long between samples", World(gap=4.0)),
    "only_same_sex_swaps": (
        "Every swap is between two patients of the same sex",
        World(same_sex_swaps=1.0),
    ),
    "donors_never_ill": (
        "The donor of a swapped tube never has a clinical event (the setting used before)",
        World(ill_donors=False),
    ),
    "everything_a_bit_worse": (
        "Noise 1.25x, events 1.5x and less often recorded, missing values 2x, gaps 2x, "
        "20 % children, chronic conditions 1.5x",
        World(
            noise=1.25,
            event_rate=1.5,
            unrecorded=1.5,
            missing=2.0,
            gap=2.0,
            child_share=0.20,
            chronic=1.5,
        ),
    ),
}


def _log(text: str) -> None:
    print(f"[{datetime.now():%H:%M:%S}] {text}", file=sys.stderr, flush=True)


def _combined_flags(rows, prob: np.ndarray, thr: Thresholds) -> np.ndarray:
    """The decision the app would take: engine first, then the second opinion."""
    return np.array(
        [
            decide(r["ev"], thr, second_opinion_prob=float(p)).routing != "PROCEED"
            for r, p in zip(rows, prob, strict=True)
        ]
    )


def _combined_score(llr: np.ndarray, prob: np.ndarray, thr: Thresholds) -> np.ndarray:
    """Ranking that matches the decision: engine alarms first, the rest by the model."""
    return prob + (llr >= thr.flag_log10_lr)


def _robustness(clf, thr: Thresholds, seed: int, n_patients: int) -> dict[str, Any]:
    """Frozen model, frozen limits, new patients. Nothing is tuned here."""

    def check(k: int, name: str, world: World) -> dict[str, Any]:
        rows = score_samples(
            generate_cohort(n_patients, TEST_SWAP_RATE, seed + SEED_ROBUST + k, world)
        )
        x, y, llr = columns(rows)
        prob = clf.predict_proba(x)[:, 1]
        pid = np.array([r["pid"] for r in rows])
        rng = np.random.default_rng(seed + k)
        full = summary(
            name,
            y,
            _combined_flags(rows, prob, thr),
            _combined_score(llr, prob, thr),
            pid,
            rng,
        )
        classic = np.array([r["classic_flag"] for r in rows])
        _log(f"robustness {name}: caught {full['sensitivity']}, wrong {full['false_alarm_rate']}")
        keep = (
            "samples",
            "swaps",
            "sensitivity",
            "sensitivity_95ci",
            "false_alarm_rate",
            "specificity_95ci",
            "auroc",
            "real_world_ppv",
        )
        return {
            **{key: full[key] for key in keep},
            "classic_check_sensitivity": round(float(classic[y == 1].mean()), 4),
            "classic_check_false_alarm_rate": round(float(classic[y == 0].mean()), 4),
        }

    seeds = [
        {"seed": seed + SEED_ROBUST + k, **check(k, f"seed {k + 1}", World())} for k in range(5)
    ]
    worlds = [
        {"name": name, "description": text, **check(10 + k, name, world)}
        for k, (name, (text, world)) in enumerate(SHIFTED_WORLDS.items())
    ]
    least = min(worlds, key=lambda w: w["sensitivity"])
    most = max(worlds, key=lambda w: w["false_alarm_rate"])
    return {
        "note": "Same model and same limits as in the main test. Nothing was tuned again.",
        "patients_per_check": n_patients,
        "new_seeds": seeds,
        "shifted_worlds": worlds,
        "worst_case": {
            "fewest_swaps_caught": {
                "name": least["name"],
                "description": least["description"],
                "sensitivity": least["sensitivity"],
                "false_alarm_rate": least["false_alarm_rate"],
            },
            "most_false_alarms": {
                "name": most["name"],
                "description": most["description"],
                "sensitivity": most["sensitivity"],
                "false_alarm_rate": most["false_alarm_rate"],
            },
        },
    }


def _calibration(rows, y: np.ndarray, prob: np.ndarray, fit: tuple[float, float]) -> dict[str, Any]:
    ones = np.ones(len(y))
    real = real_life_weights(y)
    llr = np.array([r["ev"].log10_lr for r in rows])
    edges = [0, 0.0001, 0.001, 0.01, 0.1, 0.5, 0.9, 0.99, 1]
    post = np.array([r["ev"].wbit_probability for r in rows])
    return {
        "second_opinion": {
            "note": f"The model's score is a chance for a group of samples where {SWAP_SHARE:.0%} "
            "are swaps, as in the simulation. In real life swaps are far rarer, so the real "
            "chance is much lower than the score.",
            **calibration(
                y, prob, ones, [0, 0.001, 0.01, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99, 1]
            ),
        },
        "engine": {
            "note": "The engine's chance of wrong blood in tube. Samples are weighted so that "
            f"swaps are as rare as in real life ({REAL_PREVALENCE:.2%}).",
            **calibration(y, post, real, edges),
        },
        "engine_corrected": {
            "note": "The same evidence, turned into a chance with one extra step that was fitted on "
            f"the validation patients: 1 / (1 + exp(-({fit[0]} + {fit[1]} x log10 ratio))). "
            "This is only part of the study. The app does not show it.",
            "intercept": fit[0],
            "slope": fit[1],
            **calibration(y, real_chance(llr, *fit), real, edges),
        },
    }


def main(
    n_train: int = 48000,
    n_val: int = 12000,
    n_test: int = 12000,
    n_robust: int = 6000,
    seed: int = 7,
) -> dict[str, Any]:
    t_start = datetime.now(UTC)
    # Only the arrays are kept: the full rows of 48,000 patients need gigabytes of memory.
    train = columns(score_samples(generate_cohort(n_train, TRAIN_SWAP_RATE, seed + SEED_TRAIN)))
    val = columns(score_samples(generate_cohort(n_val, TEST_SWAP_RATE, seed + SEED_VAL)))
    _log(f"samples: train={len(train[1])} validation={len(val[1])}")

    # --- model and limits: train and validation patients only ---
    clf, limits, comparison = train_and_choose(train, val, seed)
    for c in comparison:
        _log(
            f"validation: {c['model']}: {c['validation_sensitivity']:.4f}"
            f" (engine share {c['engine_share_of_budget']}){' <- chosen' if c['chosen'] else ''}"
        )
    n_all = n_train + n_val + n_test
    thr = Thresholds(
        flag_log10_lr=limits.flag,
        lock_log10_lr=limits.lock,
        second_opinion_flag=limits.model,
        prior_wbit=REAL_PREVALENCE,
        source=f"ml.evaluation.run seed={seed} n_patients={n_all} {t_start:%Y-%m-%d}",
    )

    # --- test: model and limits are frozen from here on ---
    te = score_samples(generate_cohort(n_test, TEST_SWAP_RATE, seed + SEED_TEST), old_rules=True)
    x_te, y, llr = columns(te)
    prob = clf.predict_proba(x_te)[:, 1]
    pid = np.array([r["pid"] for r in te])
    routing = np.array([decide(r["ev"], thr).routing for r in te])
    eng_flag = routing != "PROCEED"
    comb_flag = _combined_flags(te, prob, thr)
    _log(f"test samples: {len(te)}, swaps: {int(y.sum())}")

    def col(name: str) -> np.ndarray:
        return np.array([r[name] for r in te])

    rng = np.random.default_rng(seed + 2)
    methods = [
        summary(name, y, flag, score, pid, rng)
        for name, flag, score in [
            (
                "Classic delta check (MCV > 3 fL or Hgb > 2 g/dL)",
                col("classic_flag"),
                col("classic_score"),
            ),
            ("Previous HemaTrust rule matrix", col("old_flag"), col("old_score")),
            ("New likelihood engine (review or lock)", eng_flag, llr),
            ("New likelihood engine, hard-lock only", routing == "HARD_LOCK", llr),
            (
                "Likelihood engine + ML second opinion",
                comb_flag,
                _combined_score(llr, prob, thr),
            ),
        ]
    ]
    # Fair comparison: what the engine catches if it may use the whole review budget alone.
    _, y_va, llr_va = val
    alone = float(np.quantile(llr_va[y_va == 0], 1 - FLAG_BUDGET))
    engine_full = summary("Engine with the whole review budget", y, llr >= alone, llr, pid, rng)

    result = {
        "generated_at": t_start.isoformat(),
        "data": "SIMULATED stress-test cohort (not real patients)",
        "cohort": {
            "patients": n_all,
            "train_patients": n_train,
            "validation_patients": n_val,
            "test_patients": n_test,
            "seed": seed,
            "samples_scored": len(train[1]) + len(val[1]) + len(te),
            "test_samples": len(te),
            "test_swaps": int(y.sum()),
            "swap_rate_in_test_set": round(float(y.mean()), 4),
            "real_world_prevalence_used": REAL_PREVALENCE,
        },
        "alarm_budget": {"review": FLAG_BUDGET, "hard_lock": LOCK_BUDGET},
        "thresholds": thr.__dict__,
        "methods": methods,
        "engine_alone_full_budget": {"flag_log10_lr": round(alone, 3), **engine_full},
        "second_opinion_auroc": round(float(roc_auc_score(y, prob)), 4),
        "model_comparison": comparison,
        "engine_by_group": by_group(te, eng_flag),
        "combined_by_group": by_group(te, comb_flag),
        "calibration": _calibration(te, y, prob, fit_real_chance(y_va, llr_va)),
        "robustness": _robustness(clf, thr, seed, n_robust),
        "first_sample_note": (
            "A patient's very first sample cannot be checked against history. "
            "HemaTrust marks it BASELINE_ESTABLISHING and, before transfusion, "
            "asks for a second independent sample (the two-sample rule)."
        ),
    }

    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    (RESULTS_DIR / "metrics.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    thr.save()
    SecondOpinion(clf, thr.second_opinion_flag, f"hgb_seed{seed}_{t_start:%Y%m%d}").save()
    write_report(result, RESULTS_DIR / "REPORT.md")
    return result


if __name__ == "__main__":
    out = main()
    for m in out["methods"]:
        print(
            f"{m['method'][:52]:52s} sens={m['sensitivity']:.3f} fpr={m['false_alarm_rate']:.4f} "
            f"auc={m['auroc']} ppv={m['real_world_ppv']:.3f}"
        )
