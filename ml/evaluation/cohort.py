"""Stress-test cohort generator for WBIT evaluation.

This generator is written to be HARDER and messier than the assumptions inside
the detection engine, so the measured accuracy is not flattered:

* heavy-tailed noise (Student t, 4 degrees of freedom) instead of a bell curve
* every person has their own amount of variation (not the published average)
* two analysers with small calibration bias
* chronic conditions (iron deficiency, thalassaemia trait, macrocytosis, kidney
  anaemia, low platelets) so many patients look "abnormal" all the time
* slow drifts (developing iron deficiency, B12 treatment)
* clinical events: transfusion, infection, bleeding, chemotherapy, pregnancy,
  and a share of them are NOT recorded in the record (the real cause of false alarms)
* lab handling problems: EDTA platelet clumping, delayed transport (red cells swell)
* missing values and lab rounding
* swaps: the donor is a random other patient of the same cohort, half the time of
  the same sex. The donor's blood is drawn as it would be that day, so donors can be
  ill, transfused, pregnant or on chemotherapy as often as anyone else

`World` holds the settings of the simulated hospital. The default is used for
training, for choosing limits and for the main test. The robustness check changes it
to see what happens when the real world is not like the one the model learned from.

Nothing here is real patient data. Real validation still needs real
longitudinal lab data (for example MIMIC-IV on PhysioNet).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

import numpy as np

from ml.engine.likelihood import CV_A, CV_I, PARAMS

# Healthy-ish population set points (natural units) and between-person CV (%).
_POP = {
    "MALE": {
        "hemoglobin": 14.8,
        "rbc": 5.0,
        "mcv": 90.0,
        "rdw": 13.2,
        "wbc": 6.8,
        "platelets": 245.0,
    },
    "FEMALE": {
        "hemoglobin": 13.2,
        "rbc": 4.45,
        "mcv": 89.0,
        "rdw": 13.4,
        "wbc": 6.9,
        "platelets": 265.0,
    },
    "CHILD": {
        "hemoglobin": 12.4,
        "rbc": 4.6,
        "mcv": 82.0,
        "rdw": 13.3,
        "wbc": 8.0,
        "platelets": 285.0,
    },
}
_CVG = {"hemoglobin": 7.0, "rbc": 7.5, "mcv": 4.5, "rdw": 6.0, "wbc": 22.0, "platelets": 22.0}

# Chronic conditions: (share of patients, multiplicative effects)
_CHRONIC = [
    ("iron_deficiency", 0.07, {"mcv": 0.88, "hemoglobin": 0.85, "rdw": 1.25, "rbc": 0.95}),
    ("thalassaemia_trait", 0.03, {"mcv": 0.80, "rbc": 1.15, "hemoglobin": 0.92, "rdw": 1.10}),
    ("macrocytosis", 0.03, {"mcv": 1.10, "hemoglobin": 0.92, "rbc": 0.85, "rdw": 1.10}),
    ("kidney_anaemia", 0.05, {"hemoglobin": 0.80, "rbc": 0.82}),
    ("thrombocytopenia", 0.02, {"platelets": 0.45}),
]

_ROUND = {"hemoglobin": 1, "rbc": 2, "mcv": 1, "mch": 1, "rdw": 1, "wbc": 2, "platelets": 0}


@dataclass(frozen=True)
class World:
    """Settings of one simulated hospital. 1.0 means "as in the main test"."""

    noise: float = 1.0  # multiplies analyser and day-to-day noise
    unrecorded: float = 1.0  # multiplies the chance that an event is not written down
    event_rate: float = 1.0  # multiplies how often clinical events happen
    missing: float = 1.0  # multiplies the share of missing values
    gap: float = 1.0  # multiplies the time between samples
    chronic: float = 1.0  # multiplies the share of patients with a chronic condition
    child_share: float = 0.10
    male_share: float = 0.50
    same_sex_swaps: float = 0.50  # share of swaps between two patients of the same sex
    ill_donors: bool = True  # False: the donor of a swapped tube never has an event


@dataclass
class Visit:
    collected_at: datetime
    values: dict[str, float | None]
    recent_transfusion: bool = False
    pregnancy_status: str = "UNKNOWN"
    flags: list[str] = field(default_factory=list)
    true_events: list[str] = field(default_factory=list)  # what really happened
    is_swap: bool = False
    swap_same_sex: bool | None = None


@dataclass
class SimPatient:
    pid: str
    sex: str  # MALE / FEMALE
    is_child: bool
    chronic: str | None
    visits: list[Visit] = field(default_factory=list)


class _Person:
    """Hidden 'true biology' of one simulated person."""

    def __init__(self, rng: np.random.Generator, sex: str, is_child: bool, world: World) -> None:
        group = "CHILD" if is_child else sex
        self.sex = sex
        self.is_child = is_child
        self.on_chemo = rng.random() < 0.03 * world.event_rate
        self.pregnant_window = sex == "FEMALE" and not is_child and rng.random() < 0.06
        self.chronic = None
        mult = {p: 1.0 for p in _CVG}
        u = rng.random()
        acc = 0.0
        for name, share, eff in _CHRONIC:
            acc += share * world.chronic
            if u < acc:
                self.chronic = name
                for k, v in eff.items():
                    mult[k] *= v
                break
        z = rng.standard_normal(len(_CVG))
        # Hgb and RBC correlated between people
        z[1] = 0.7 * z[0] + math.sqrt(1 - 0.49) * z[1]
        self.setpoint = {}
        for i, p in enumerate(_CVG):
            self.setpoint[p] = _POP[group][p] * mult[p] * math.exp(z[i] * _CVG[p] / 100.0)
        # MCH follows from Hgb/RBC with its own small person effect
        self.mch_factor = math.exp(rng.normal(0, 0.03))
        # Personal variation differs between people (0.6x to 1.7x published CVi)
        self.cvi = {p: CV_I[p] * math.exp(rng.normal(0, 0.3)) for p in PARAMS}
        # Slow drift per 30 days (most people none)
        self.drift = {p: 0.0 for p in _CVG}
        if rng.random() < 0.10:
            p = rng.choice(["mcv", "hemoglobin", "platelets"])
            self.drift[p] = (
                rng.choice([-1, 1]) * {"mcv": 0.004, "hemoglobin": 0.01, "platelets": 0.03}[p]
            )

    def draw(
        self,
        rng: np.random.Generator,
        months: float,
        analyser_bias: dict[str, float],
        effects: dict[str, float],
        noise_mult: float = 1.0,
    ) -> dict[str, float]:
        out = {}
        # Hgb and RBC move together inside one person (hydration, plasma volume),
        # which is why their ratio MCH is so stable (published CVi about 1 %).
        shared = rng.standard_t(4) / math.sqrt(2.0)
        for p in _CVG:
            base = self.setpoint[p] * math.exp(self.drift[p] * months)
            noise = rng.standard_t(4) / math.sqrt(2.0)  # sd 1, heavy tails
            if p in ("hemoglobin", "rbc"):
                noise = 0.93 * shared + 0.37 * noise
            cv = noise_mult * math.sqrt(self.cvi[p] ** 2 + CV_A[p] ** 2) / 100.0
            out[p] = base * math.exp(noise * cv) * effects.get(p, 1.0) * analyser_bias.get(p, 1.0)
        mch_noise = rng.standard_t(4) / math.sqrt(2.0) * self.cvi["mch"] / 100.0 * 0.5 * noise_mult
        out["mch"] = out["hemoglobin"] / out["rbc"] * 10.0 * self.mch_factor * math.exp(mch_noise)
        return out


def _finish(
    rng: np.random.Generator, vals: dict[str, float], world: World
) -> dict[str, float | None]:
    res: dict[str, float | None] = {}
    for p in PARAMS:
        v = vals.get(p)
        miss = (0.10 if p == "rdw" else 0.04) * world.missing
        if v is None or rng.random() < miss:
            res[p] = None
        else:
            res[p] = round(float(v), _ROUND[p])
    return res


@dataclass
class _Events:
    effects: dict[str, float]  # what the events do to the blood values
    names: list[str]  # what really happened
    flags: list[str]  # what was written in the record
    transfused: bool
    pregnancy: str


def _draw_events(rng: np.random.Generator, person: _Person, v: int, world: World) -> _Events:
    """Clinical events and lab problems of one visit (v = 0 is the first visit)."""
    rate = world.event_rate

    def recorded(share: float) -> bool:
        return rng.random() < 1.0 - min(1.0, (1.0 - share) * world.unrecorded)

    effects: dict[str, float] = {}
    events: list[str] = []
    flags: list[str] = []
    transfused = False
    preg = "NOT_PREGNANT" if person.sex == "FEMALE" and not person.is_child else "NOT_APPLICABLE"

    if v > 0 and rng.random() < 0.04 * rate:  # transfusion
        units = int(rng.integers(1, 4))
        effects["hemoglobin"] = effects.get("hemoglobin", 1.0) * (1 + 0.075 * units)
        effects["rbc"] = effects.get("rbc", 1.0) * (1 + 0.075 * units)
        pull = 0.12 * units
        effects["mcv"] = (1 - pull) + pull * 90.0 / person.setpoint["mcv"]
        effects["rdw"] = 1.0 + 0.04 * units
        events.append("transfusion")
        transfused = recorded(0.90)
    if rng.random() < 0.08 * rate:  # acute illness / infection
        effects["wbc"] = effects.get("wbc", 1.0) * float(rng.uniform(1.5, 3.2))
        effects["platelets"] = effects.get("platelets", 1.0) * float(rng.uniform(0.6, 1.5))
        effects["hemoglobin"] = effects.get("hemoglobin", 1.0) * float(rng.uniform(0.92, 1.0))
        events.append("infection")
        if recorded(0.50):
            flags.append("INFECTION_OR_SEPSIS")
    if rng.random() < 0.02 * rate:  # bleeding
        drop = float(rng.uniform(0.70, 0.90))
        effects["hemoglobin"] = effects.get("hemoglobin", 1.0) * drop
        effects["rbc"] = effects.get("rbc", 1.0) * drop
        effects["platelets"] = effects.get("platelets", 1.0) * 1.2
        events.append("bleeding")
        if recorded(0.60):
            flags.append("ACUTE_BLEEDING")
    if person.on_chemo and v >= 2:
        effects["wbc"] = effects.get("wbc", 1.0) * float(rng.uniform(0.3, 0.7))
        effects["platelets"] = effects.get("platelets", 1.0) * float(rng.uniform(0.4, 0.8))
        effects["hemoglobin"] = effects.get("hemoglobin", 1.0) * float(rng.uniform(0.85, 0.95))
        effects["mcv"] = effects.get("mcv", 1.0) * (1 + 0.01 * min(v - 1, 5))
        events.append("chemotherapy")
        if recorded(0.85):
            flags.append("CHEMOTHERAPY")
    if person.pregnant_window and 2 <= v <= 6:
        effects["hemoglobin"] = effects.get("hemoglobin", 1.0) * 0.92
        effects["rbc"] = effects.get("rbc", 1.0) * 0.92
        effects["wbc"] = effects.get("wbc", 1.0) * 1.4
        events.append("pregnancy")
        preg = "PREGNANT" if recorded(0.95) else "UNKNOWN"
    if rng.random() < 0.01 * rate:  # EDTA platelet clumping
        effects["platelets"] = effects.get("platelets", 1.0) * float(rng.uniform(0.3, 0.6))
        events.append("platelet_clumping")
    if rng.random() < 0.02 * rate:  # delayed transport, red cells swell
        effects["mcv"] = effects.get("mcv", 1.0) * float(rng.uniform(1.01, 1.03))
        events.append("delayed_transport")

    return _Events(effects, events, flags, transfused, preg)


def generate_cohort(
    n_patients: int = 4000,
    swap_rate: float = 0.03,
    seed: int = 7,
    world: World | None = None,
) -> list[SimPatient]:
    """Generate the stress-test cohort. swap_rate is enriched for statistics;
    real-world prevalence is applied later with Bayes' rule."""
    world = world or World()
    rng = np.random.default_rng(seed)
    t0 = datetime(2024, 1, 1, 8, 0, tzinfo=UTC)
    analysers = [
        {p: 1.0 for p in PARAMS},
        {"hemoglobin": 1.005, "mcv": 0.995, "platelets": 1.02, "wbc": 0.99},
    ]

    people: list[_Person] = []
    patients: list[SimPatient] = []
    for i in range(n_patients):
        is_child = rng.random() < world.child_share
        sex = "MALE" if rng.random() < world.male_share else "FEMALE"
        person = _Person(rng, sex, is_child, world)
        people.append(person)
        patients.append(
            SimPatient(
                pid=f"SIM-{seed}-{i:05d}", sex=sex, is_child=is_child, chronic=person.chronic
            )
        )

    for idx, sp in enumerate(patients):
        person = people[idx]
        n_visits = int(rng.integers(2, 13))
        t = t0 + timedelta(days=float(rng.uniform(0, 200)))
        for v in range(n_visits):
            if v > 0:
                gap = (
                    float(rng.uniform(0.5, 3.0))
                    if rng.random() < 0.2
                    else float(rng.exponential(45.0)) + 1
                )
                t = t + timedelta(days=gap * world.gap)
            months = (t - t0).days / 30.0
            ev = _draw_events(rng, person, v, world)
            bias = analysers[int(rng.integers(0, 2))]
            vals = person.draw(rng, months, bias, ev.effects, world.noise)
            visit = Visit(
                collected_at=t,
                values=_finish(rng, vals, world),
                recent_transfusion=ev.transfused,
                pregnancy_status=ev.pregnancy,
                flags=ev.flags,
                true_events=ev.names,
            )

            if v > 0 and rng.random() < swap_rate:
                same_sex = rng.random() < world.same_sex_swaps
                pool = [
                    j
                    for j in rng.integers(0, n_patients, 40)
                    if j != idx and ((patients[j].sex == sp.sex) == same_sex)
                ]
                if pool:
                    j = int(pool[0])
                    donor = people[j]
                    donor_effects = (
                        _draw_events(rng, donor, int(rng.integers(0, 12)), world).effects
                        if world.ill_donors
                        else {}
                    )
                    dvals = donor.draw(rng, months, bias, donor_effects, world.noise)
                    visit.values = _finish(rng, dvals, world)
                    visit.is_swap = True
                    visit.swap_same_sex = patients[j].sex == sp.sex
                    visit.true_events = ["wbit_swap"]
            sp.visits.append(visit)
    return patients
