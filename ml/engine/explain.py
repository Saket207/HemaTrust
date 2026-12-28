"""Plain-English, 3-part explanation for every decision.

1. What we saw        (observed_evidence)
2. What it means      (model_inference)
3. What to do next    (clinical_guidance)
"""

from __future__ import annotations

from typing import Any

from ml.engine.likelihood import IdentityEvidence

NAMES = {
    "hemoglobin": ("Hemoglobin", "g/dL"),
    "rbc": ("Red cell count", "x10^6/uL"),
    "mcv": ("Red cell size (MCV)", "fL"),
    "mch": ("Hemoglobin per cell (MCH)", "pg"),
    "rdw": ("Red cell size spread (RDW)", "%"),
    "wbc": ("White cell count", "x10^3/uL"),
    "platelets": ("Platelets", "x10^3/uL"),
}
SLOW = {"mcv", "mch", "rdw"}


def _fmt(v: float) -> str:
    return f"{v:.2f}" if abs(v) < 10 else f"{v:.1f}"


def explain(
    routing: str,
    output_type: str,
    evidence: IdentityEvidence | None,
    reasons: list[str],
    report: dict[str, Any],
    flags: list[str],
    swap_candidate: dict[str, Any] | None = None,
    second_opinion: float | None = None,
) -> dict[str, str]:
    if evidence is None:
        measured = [f"{NAMES[p][0]} {report[p]}" for p in NAMES if report.get(p) is not None]
        observed = (
            "First blood count for this patient: " + (", ".join(measured) or "no values") + "."
        )
        if routing == "HARD_LOCK":
            inference = (
                "There is no earlier sample to compare with, and at least one value is impossible: "
                + " ".join(reasons)
            )
            guidance = (
                "HARD-LOCK REPORT. Check the analyser and the tube, then collect a new sample."
            )
        else:
            inference = (
                "Plausibility checks PASSED. There is no earlier sample yet, so this result cannot be "
                "checked for wrong blood in tube. It becomes the start of the patient's personal history."
            )
            guidance = (
                "Release with normal checks. If blood will be transfused, follow the two-sample rule: "
                "take a second sample at a separate time, by a separate draw, to confirm the blood group."
            )
        return {
            "observed_evidence": observed,
            "model_inference": inference,
            "clinical_guidance": guidance,
        }

    rows = []
    strong = []
    for p, d in sorted(
        evidence.per_parameter.items(), key=lambda kv: -(kv[1].get("log10_lr") or 0.0)
    ):
        name, unit = NAMES[p]
        inside = d["expected_low"] <= d["observed"] <= d["expected_high"]
        rows.append(
            f"{name}: {_fmt(d['observed'])} {unit} (expected {_fmt(d['expected_low'])}-{_fmt(d['expected_high'])}"
            f"{', inside' if inside else ', OUTSIDE'})"
        )
        if (d.get("log10_lr") or 0) >= 1.0:
            strong.append(name)
    when = evidence.days_since_last
    observed = (
        f"Compared with {evidence.sample_count} earlier sample(s); last one {when:.0f} day(s) before. "
        + "; ".join(rows[:7])
        + "."
    )

    context = []
    if report.get("recent_transfusion"):
        context.append("recent transfusion")
    if str(report.get("pregnancy_status")) == "PREGNANT":
        context.append("pregnancy")
    context += [f.replace("_", " ").lower() for f in flags]
    ctx = (" Recorded events taken into account: " + ", ".join(context) + ".") if context else ""

    times = 10**evidence.log10_lr
    if evidence.log10_lr >= 0:
        ratio = (
            f"about {times:,.0f} times more likely to come from another patient"
            if times < 1e9
            else ("more than a billion times more likely to come from another patient")
        )
    else:
        ratio = f"about {1 / times:,.0f} times more likely to be this patient's own blood"
    inference = f"The values are {ratio}. " + " ".join(reasons) + ctx
    if strong:
        inference += " Values pointing most to another person: " + ", ".join(strong[:3]) + "."
        if any(NAMES[p][0] in strong for p in SLOW):
            inference += (
                " Red cell size values change only slowly (red cells live about 120 days), so a sudden "
                "change in them is a strong sign of a different person's blood."
            )
    if second_opinion is not None:
        inference += f" Machine-learning second opinion: {second_opinion:.0%} suspicious."
    if swap_candidate:
        inference += (
            f" This sample matches another patient's history much better "
            f"(sample reference {swap_candidate['sample_ref_hex'][:10]}..., "
            f"{swap_candidate['times_better']} times better fit). A two-way tube swap is possible."
        )
    if output_type == "PRELIMINARY_LOW_CONFIDENCE":
        inference += " Only 1-2 earlier samples exist, so the expected ranges are wider."

    if routing == "HARD_LOCK":
        guidance = (
            "HARD-LOCK REPORT. Do not release. Quarantine the tube, contact the ward, and collect a new "
            "sample with full patient identification at the bedside."
        )
        if swap_candidate:
            guidance += " Also hold the matching patient's sample from the same round."
    elif routing == "FLAG_FOR_REVIEW":
        guidance = (
            "REVIEW BEFORE RELEASE. A pathologist or senior scientist should check the patient's notes for "
            "events not yet recorded (transfusion, bleeding, chemotherapy, infection). If none explains it, "
            "treat as suspected wrong blood in tube and redraw."
        )
    else:
        guidance = "Release. The result fits this patient's own history."
    return {
        "observed_evidence": observed,
        "model_inference": inference,
        "clinical_guidance": guidance,
    }
