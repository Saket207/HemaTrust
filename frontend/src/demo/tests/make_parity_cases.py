"""Write test cases with the answers of the Python engine, for the browser engine to match.

    python make_parity_cases.py <output.json>

Called by run.mjs. The cases are made up from a fixed random seed.
"""

from __future__ import annotations

import hashlib
import json
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT))

from scipy import stats  # noqa: E402

from ml.engine.decision import THRESHOLDS_FILE, Thresholds, decide, plausibility_problems  # noqa: E402
from ml.engine.explain import explain  # noqa: E402
from ml.engine.likelihood import (  # noqa: E402
    _POPULATIONS,
    CLINICAL_FLAGS,
    CV_I,
    PARAMS,
    PriorSample,
    build_person_model,
    score_identity,
)
from ml.engine.second_opinion import SecondOpinion, evidence_features  # noqa: E402

N_CASES = 220
START = datetime(2026, 6, 1, 8, 0, tzinfo=UTC)
METRICS_FILE = ROOT / "ml" / "evaluation" / "results" / "metrics.json"
DIGITS = {"rbc": 2, "platelets": 0}


def person(rng: np.random.Generator, group: str) -> dict[str, float]:
    return {
        p: m * float(np.exp(rng.normal(0, 0.8 * s / m))) for p, (m, s) in _POPULATIONS[group].items()
    }


def draw(rng: np.random.Generator, setpoint: dict[str, float], spread: float = 1.0) -> dict:
    vals = {
        p: round(v * float(np.exp(rng.normal(0, spread * CV_I[p] / 100))), DIGITS.get(p, 1))
        for p, v in setpoint.items()
    }
    vals["mch"] = round(vals["hemoglobin"] * 10 / vals["rbc"], 2)
    return vals


def make_case(rng: np.random.Generator, i: int, thr: Thresholds, so: SecondOpinion) -> dict:
    group = ["MALE", "FEMALE", "CHILD"][int(rng.choice(3, p=[0.4, 0.4, 0.2]))]
    me, other = person(rng, group), person(rng, ["MALE", "FEMALE", "CHILD"][i % 3])
    n_prior = [0, 1, 1, 2, 2, 3, 4, 5, 7, 12][i % 10]
    priors = []
    for _ in range(n_prior):
        back = timedelta(days=float(rng.choice([2, 10, 40, 150, 500, 1500])) * float(rng.uniform(0.5, 1)))
        priors.append((START - timedelta(seconds=int(back.total_seconds())), draw(rng, me)))
    if i % 23 == 5:  # a later sample must be ignored
        priors.append((START + timedelta(days=3), draw(rng, other)))
    swap = i % 3 == 0
    values = draw(rng, other if swap else me, spread=1.0 if i % 4 else 3.0)
    transfusion, pregnancy, flags = False, False, []
    if i % 5 == 1:
        transfusion = True
        values["hemoglobin"] = round(values["hemoglobin"] * 1.2, 1)
        values["rbc"] = round(values["rbc"] * 1.2, 2)
    if i % 11 == 2 and group == "FEMALE":
        pregnancy = True
    if i % 4 == 3:
        flags = sorted(rng.choice(sorted(CLINICAL_FLAGS), size=int(rng.integers(1, 4)), replace=False))
        flags = [str(f) for f in flags]
    if i % 6 == 4:  # missing values, now and in the history
        for p in rng.choice(PARAMS, size=int(rng.integers(1, 7)), replace=False):
            values[str(p)] = None
        for _, v in priors:
            v[str(rng.choice(PARAMS))] = None
    if i % 19 == 7:
        values["hemoglobin"] = 149.0
    if i % 37 == 9:
        values = {p: None for p in PARAMS}

    pediatric = group == "CHILD"
    problems = plausibility_problems(values)
    model = build_person_model([PriorSample(t, v) for t, v in priors], START, is_pediatric=pediatric)
    report = {
        **values,
        "recent_transfusion": transfusion,
        "pregnancy_status": "PREGNANT" if pregnancy else "UNKNOWN",
    }
    ev, prob = None, None
    if model is None:
        routing = "HARD_LOCK" if problems else "BASELINE_ESTABLISHED"
        reasons = ["Impossible value: " + "; ".join(problems)] if problems else []
    else:
        ev = score_identity(values, model, transfusion, pregnancy, flags, prior_wbit=thr.prior_wbit)
        if so.available:
            prob = so.probability(evidence_features(ev, transfusion, pregnancy, len(flags)))
        d = decide(ev, thr, problems, prob)
        routing, reasons = d.routing, d.reasons
    output_type = "PRELIMINARY_LOW_CONFIDENCE" if 1 <= n_prior <= 2 else "OTHER"
    return {
        "input": {
            "values": values,
            "priors": [{"collected_at": t.isoformat(), "values": v} for t, v in priors],
            "collected_at": START.isoformat(),
            "transfusion": transfusion,
            "pregnancy": pregnancy,
            "flags": flags,
            "pediatric": pediatric,
            "output_type": output_type,
        },
        "expected": {
            "routing": routing,
            "log10_lr": ev.log10_lr if ev else None,
            "wbit_probability": ev.wbit_probability if ev else None,
            "second_opinion": prob,
            "evidence": ev.to_dict() if ev else None,
            "explanation": explain(
                routing, output_type, ev, reasons, report, flags, second_opinion=prob
            ),
        },
    }


def main() -> None:
    rng = np.random.default_rng(20261228)
    thr, so = Thresholds.load(), SecondOpinion.load()
    numbers = [0.5, 1.5, 2.5, 0.125, 0.375, 2.675, 1.005, -2.5, 12345.5, 1e-7, 0.0]
    numbers += [float(x) for x in rng.normal(0, 1, 40) * 10.0 ** rng.integers(-3, 7, 40)]
    ks = []
    for a, b in ((20, 20), (25, 60), (31, 44)):
        x = [round(float(v), 1) for v in rng.normal(13, 1.5, a)]
        y = [round(float(v), 1) for v in rng.normal(13.6, 1.5, b)]
        r = stats.ks_2samp(x, y)
        ks.append({"a": x, "b": y, "stat": float(r.statistic), "p": float(r.pvalue)})
    out = {
        "cases": [make_case(rng, i, thr, so) for i in range(N_CASES)],
        "formats": [
            {"x": x, "r2": round(x, 2), "r0": round(x, 0), "c0": f"{x:,.0f}", "p1": f"{x:.1%}", "g": f"{x:g}"}
            for x in numbers
        ],
        "ks": ks,
        "sources": {
            "model_version": so.version,
            "thresholds": json.loads(THRESHOLDS_FILE.read_text(encoding="utf-8")),
            "metrics": json.loads(METRICS_FILE.read_text(encoding="utf-8")),
        },
        "sha256_abc": "0x" + hashlib.sha256(b"abc").hexdigest(),
    }
    Path(sys.argv[1]).write_text(json.dumps(out), encoding="utf-8")


if __name__ == "__main__":
    main()
