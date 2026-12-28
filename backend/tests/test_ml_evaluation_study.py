"""Tests for the evaluation study (ml.evaluation) and the files it writes."""

import json
from pathlib import Path

import numpy as np

from ml.engine.decision import Thresholds, decide
from ml.engine.likelihood import PARAMS, IdentityEvidence
from ml.engine.second_opinion import FEATURE_NAMES, SecondOpinion
from ml.evaluation.cohort import World, generate_cohort
from ml.evaluation.measures import bootstrap_ci, calibration
from ml.evaluation.scoring import columns, score_samples
from ml.evaluation.training import FLAG_BUDGET, caught, choose_limits, swap_weights

RESULTS = Path(__file__).resolve().parents[2] / "ml" / "evaluation" / "results"


def _metrics() -> dict:
    return json.loads((RESULTS / "metrics.json").read_text(encoding="utf-8"))


def test_same_seed_gives_same_patients_and_other_seed_gives_others() -> None:
    a, b, c = (generate_cohort(40, seed=s) for s in (1, 1, 2))
    assert [v.values for p in a for v in p.visits] == [v.values for p in b for v in p.visits]
    assert not {p.pid for p in a} & {p.pid for p in c}


def test_world_settings_change_the_simulation() -> None:
    def missing_share(world: World) -> float:
        vals = [
            v.values[p]
            for sp in generate_cohort(150, seed=3, world=world)
            for v in sp.visits
            for p in PARAMS
        ]
        return sum(x is None for x in vals) / len(vals)

    assert missing_share(World(missing=3.0)) > 2 * missing_share(World())


def test_swapped_samples_never_join_the_history() -> None:
    patients = generate_cohort(120, swap_rate=0.5, seed=4)
    rows = score_samples(patients)
    seen: dict[str, int] = {}
    for r in rows:
        assert r["n_prior"] == seen.get(r["pid"], 1)
        if r["y"] == 0:
            seen[r["pid"]] = r["n_prior"] + 1
    x, y, llr = columns(rows)
    assert x.shape == (len(rows), len(FEATURE_NAMES))
    assert llr[y == 1].mean() > llr[y == 0].mean()


def test_limits_keep_the_review_budget() -> None:
    rng = np.random.default_rng(0)
    y = (rng.random(20000) < 0.03).astype(int)
    llr = rng.normal(-3, 2, len(y)) + 6 * y
    prob = 1 / (1 + np.exp(-(rng.normal(-4, 1, len(y)) + 5 * y)))
    for share in (0.2, 0.6):
        sens, false_alarms = caught(y, llr, prob, choose_limits(y, llr, prob, share))
        assert false_alarms <= FLAG_BUDGET
        assert false_alarms > 0.9 * FLAG_BUDGET
        assert sens > 0.5


def test_swap_weights_give_the_wanted_share() -> None:
    y = np.array([1] * 25 + [0] * 75)
    w = swap_weights(y, 0.03)
    assert abs(w[y == 1].sum() / w.sum() - 0.03) < 1e-9


def test_calibration_of_a_perfectly_honest_score() -> None:
    rng = np.random.default_rng(1)
    prob = rng.random(50000)
    y = (rng.random(len(prob)) < prob).astype(int)
    res = calibration(y, prob, np.ones(len(y)), [0, 0.25, 0.5, 0.75, 1])
    assert res["expected_calibration_error"] < 0.02
    assert all(abs(b["predicted"] - b["observed"]) < 0.03 for b in res["table"])


def test_interval_is_wider_when_samples_belong_to_few_patients() -> None:
    rng = np.random.default_rng(2)
    y = np.tile([1, 0], 500)
    flag = np.repeat(rng.random(100) < 0.5, 10)

    def width(pid: np.ndarray) -> float:
        lo, hi = bootstrap_ci(y, flag, pid, np.random.default_rng(3))["sensitivity_95ci"]
        return hi - lo

    assert width(np.repeat(np.arange(100), 10)) > 1.5 * width(np.arange(1000))


def test_second_opinion_can_only_raise_a_case() -> None:
    t = Thresholds.load()
    locked = IdentityEvidence(t.lock_log10_lr + 1, 0.9, t.prior_wbit)
    fine = IdentityEvidence(-3.0, 0.0, t.prior_wbit)
    assert decide(locked, t, second_opinion_prob=0.0).routing == "HARD_LOCK"
    assert decide(fine, t, second_opinion_prob=0.0).routing == "PROCEED"
    assert decide(fine, t, second_opinion_prob=0.999).routing == "FLAG_FOR_REVIEW"


def test_model_limits_and_published_numbers_come_from_the_same_run() -> None:
    m = _metrics()
    model = SecondOpinion.load()
    assert model.available
    assert model.threshold == m["thresholds"]["second_opinion_flag"]
    # Small enough to be sent to the browser as JSON (about 30 bytes per tree node).
    nodes = sum(len(tree[0].nodes) for tree in model.model._predictors)
    assert nodes * 30 < 1_200_000


def test_metrics_keep_the_names_the_website_reads() -> None:
    m = _metrics()
    assert [x["method"] for x in m["methods"]] == [
        "Classic delta check (MCV > 3 fL or Hgb > 2 g/dL)",
        "Previous HemaTrust rule matrix",
        "New likelihood engine (review or lock)",
        "New likelihood engine, hard-lock only",
        "Likelihood engine + ML second opinion",
    ]
    for key in ("cohort", "alarm_budget", "engine_by_group", "combined_by_group"):
        assert m[key]
    assert len(m["robustness"]["shifted_worlds"]) >= 5
    assert m["calibration"]["second_opinion"]["table"]
    for x in m["methods"]:
        lo, hi = x["sensitivity_95ci"]
        assert lo <= x["sensitivity"] <= hi < 1.0
    report = (RESULTS / "REPORT.md").read_text(encoding="utf-8")
    assert f"{m['methods'][-1]['sensitivity'] * 100:.1f}%" in report


def test_published_model_works_on_new_patients() -> None:
    """A small new cohort: the running system must do clearly better than the old check."""
    rows = score_samples(generate_cohort(400, swap_rate=0.2, seed=424242))
    x, y, _ = columns(rows)
    t, model = Thresholds.load(), SecondOpinion.load()
    prob = model.model.predict_proba(x)[:, 1]
    flagged = np.array(
        [
            decide(r["ev"], t, second_opinion_prob=float(p)).routing != "PROCEED"
            for r, p in zip(rows, prob, strict=True)
        ]
    )
    classic = np.array([r["classic_flag"] for r in rows])
    assert flagged[y == 1].mean() > classic[y == 1].mean()
    assert flagged[y == 0].mean() < 0.03 < classic[y == 0].mean()


def test_strong_evidence_always_reaches_a_person() -> None:
    """10,000 to 1 for another patient must be reviewed, even if the model sees no problem."""
    published = _metrics()["thresholds"]
    assert published["flag_log10_lr"] <= 4.0
    t = Thresholds(**published)
    strong = IdentityEvidence(4.0, 0.8, t.prior_wbit)
    assert decide(strong, t, second_opinion_prob=0.0).routing != "PROCEED"
