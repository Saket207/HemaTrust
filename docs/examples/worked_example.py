"""The worked example used in docs/03-how-the-engine-works.md.

Run it from the project root:

    python docs/examples/worked_example.py

It uses the real engine, limits and second-opinion model in ml/. The patient is made up.
"""

import sys
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ml.engine.decision import Thresholds, decide, plausibility_problems
from ml.engine.likelihood import PriorSample, build_person_model, score_identity
from ml.engine.second_opinion import SecondOpinion, evidence_features


def values(hgb, rbc, mcv, mch, rdw, wbc, plt):
    return {
        "hemoglobin": hgb,
        "rbc": rbc,
        "mcv": mcv,
        "mch": mch,
        "rdw": rdw,
        "wbc": wbc,
        "platelets": plt,
    }


# Four earlier, trusted samples of one made-up patient.
HISTORY = [
    PriorSample(datetime(2026, 1, 10, tzinfo=UTC), values(13.4, 4.55, 88.0, 29.5, 13.1, 6.4, 250)),
    PriorSample(datetime(2026, 3, 12, tzinfo=UTC), values(13.6, 4.62, 88.4, 29.4, 13.0, 7.1, 262)),
    PriorSample(datetime(2026, 5, 20, tzinfo=UTC), values(13.3, 4.50, 87.8, 29.6, 13.2, 6.0, 241)),
    PriorSample(datetime(2026, 7, 2, tzinfo=UTC), values(13.5, 4.58, 88.2, 29.5, 13.1, 6.7, 255)),
]
WHEN = datetime(2026, 8, 1, tzinfo=UTC)

TUBES = {
    "Tube 1: the patient's own blood": values(13.2, 4.49, 88.6, 29.4, 13.2, 7.9, 238),
    "Tube 2: another person's blood": values(13.1, 4.15, 95.5, 31.6, 13.9, 6.9, 214),
}


def main() -> None:
    person = build_person_model(HISTORY, WHEN)
    limits = Thresholds.load()
    second = SecondOpinion.load()
    print(f"Review limit: {limits.flag_log10_lr}   Lock limit: {limits.lock_log10_lr}   (log10)")
    print(f"Second-opinion limit: {limits.second_opinion_flag}")
    for name, tube in TUBES.items():
        ev = score_identity(tube, person, prior_wbit=limits.prior_wbit)
        chance = None
        if second.available:
            chance = second.probability(evidence_features(ev, False, False, 0))
        result = decide(ev, limits, plausibility_problems(tube), chance)
        print(f"\n{name}")
        print(f"  {'value':<11}{'observed':>9}{'expected range':>18}{'z':>7}{'log10 LR':>10}")
        for p, d in ev.per_parameter.items():
            span = f"{d['expected_low']:.1f} to {d['expected_high']:.1f}"
            print(f"  {p:<11}{d['observed']:>9g}{span:>18}{d['z_score']:>7}{d['log10_lr']:>10}")
        print(f"  all values together, log10 LR: {ev.log10_lr:.2f}")
        print(f"  chance of wrong blood:         {ev.wbit_probability:.4%}")
        if chance is not None:
            print(f"  second opinion:                {chance:.4%}")
        print(f"  decision:                      {result.routing}")


if __name__ == "__main__":
    main()
