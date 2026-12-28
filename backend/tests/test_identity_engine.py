"""Unit tests for the same-person vs other-patient identity engine (ml.engine)."""

from datetime import UTC, datetime, timedelta

from ml.engine.decision import Thresholds, decide, plausibility_problems
from ml.engine.likelihood import PriorSample, build_person_model, score_identity

T0 = datetime(2025, 1, 1, 8, tzinfo=UTC)
LIMITS = Thresholds.load()  # the limits chosen on the validation split
BASE = {
    "hemoglobin": 13.0,
    "rbc": 4.40,
    "mcv": 88.0,
    "mch": 29.5,
    "rdw": 13.0,
    "wbc": 6.5,
    "platelets": 250.0,
}


def _model(n: int = 4, when_days: int = 150):
    priors = [
        PriorSample(
            T0 + timedelta(days=30 * i), {k: v * (1 + 0.006 * (-1) ** i) for k, v in BASE.items()}
        )
        for i in range(n)
    ]
    return build_person_model(priors, T0 + timedelta(days=when_days))


def test_same_person_is_not_suspicious() -> None:
    ev = score_identity(dict(BASE), _model())
    assert ev.log10_lr < 0
    assert ev.wbit_probability < 0.001


def test_clear_swap_from_another_person_is_caught() -> None:
    other = {
        "hemoglobin": 16.8,
        "rbc": 5.6,
        "mcv": 96.0,
        "mch": 30.0,
        "rdw": 12.4,
        "wbc": 8.1,
        "platelets": 210.0,
    }
    ev = score_identity(other, _model())
    assert ev.log10_lr > LIMITS.lock_log10_lr
    assert decide(ev, LIMITS).routing == "HARD_LOCK"


def test_infection_does_not_cause_a_lock() -> None:
    sick = {**BASE, "wbc": 17.0, "platelets": 170.0}
    ev = score_identity(sick, _model(), flags=["INFECTION_OR_SEPSIS"])
    assert decide(ev, LIMITS).routing == "PROCEED"


def test_recorded_transfusion_explains_hemoglobin_rise_but_not_a_swap() -> None:
    m = _model()
    transfused = {**BASE, "hemoglobin": 15.2, "rbc": 5.1}
    assert score_identity(transfused, m, has_transfusion=True).log10_lr < LIMITS.flag_log10_lr
    # A different person's red cells (MCV +9 fL) must still be caught during a transfusion.
    swap = {
        "hemoglobin": 15.0,
        "rbc": 5.0,
        "mcv": 97.0,
        "mch": 30.0,
        "rdw": 13.5,
        "wbc": 7.0,
        "platelets": 230.0,
    }
    assert score_identity(swap, m, has_transfusion=True).log10_lr > LIMITS.flag_log10_lr


def test_missing_values_are_handled() -> None:
    partial = {"hemoglobin": 13.1, "mcv": None, "wbc": 6.6}
    ev = score_identity(partial, _model())
    assert set(ev.parameters_used) == {"hemoglobin", "wbc"}
    assert ev.wbit_probability < 0.01


def test_model_uses_only_earlier_samples() -> None:
    priors = [PriorSample(T0 + timedelta(days=d), BASE) for d in (0, 30, 400)]
    m = build_person_model(priors, T0 + timedelta(days=60))
    assert m.sample_count == 2  # the sample from day 400 is in the future and ignored


def test_impossible_values_lock() -> None:
    problems = plausibility_problems({"hemoglobin": 45.0, "mcv": 88})
    assert problems
    assert decide(score_identity(dict(BASE), _model()), LIMITS, problems).routing == "HARD_LOCK"


def test_more_history_gives_sharper_expectation() -> None:
    m2, m6 = _model(n=2), _model(n=6, when_days=200)
    assert m6.sd["mcv"] < m2.sd["mcv"]
