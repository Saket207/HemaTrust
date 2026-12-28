"""Write REPORT.md from the numbers in metrics.json. No number is typed in by hand."""

from __future__ import annotations

from pathlib import Path
from typing import Any

GROUP_NAMES = {
    "no_event": "Genuine, nothing special happened",
    "event_recorded": "Genuine, clinical event on record",
    "event_not_recorded": "Genuine, event happened but was not recorded",
    "swap_same_sex": "Swap between two patients of the same sex",
    "swap_opposite_sex": "Swap between a man and a woman",
    "history_1_sample": "1 earlier sample",
    "history_2_samples": "2 earlier samples",
    "history_3plus_samples": "3 or more earlier samples",
    "history_3_to_5_samples": "3 to 5 earlier samples",
    "history_6plus_samples": "6 or more earlier samples",
    "children": "Children",
    "adults": "Adults",
    "event_on_record": "A clinical event is on record for the sample",
    "no_event_on_record": "No clinical event on record",
}


def _pct(x: float | None, d: int = 1) -> str:
    return "-" if x is None else f"{x * 100:.{d}f}%"


def _range(ci: list[float] | None, d: int = 1) -> str:
    return "" if not ci else f" ({_pct(ci[0], d)}-{_pct(ci[1], d)})"


def _wrong(m: dict[str, Any]) -> str:
    lo, hi = m["specificity_95ci"]
    return f"{_pct(m['false_alarm_rate'], 2)}{_range([1 - hi, 1 - lo], 2)}"


def _group_tables(groups: dict[str, dict[str, Any]]) -> list[str]:
    lines = ["| Group | Samples | Flagged | Rate (95 % range) |", "|---|---|---|---|"]
    for g, v in groups.items():
        if "samples" in v:
            k = v.get("caught", v.get("false_alarms"))
            lines.append(
                f"| {GROUP_NAMES.get(g, g)} | {v['samples']} | {k} | "
                f"{_pct(v['rate'])}{_range(v['rate_95ci'])} |"
            )
    lines += [
        "",
        "| Group | Swaps | Swaps caught (95 % range) | Genuine | Genuine wrongly flagged (95 % range) |",
        "|---|---|---|---|---|",
    ]
    for g, v in groups.items():
        if "swaps" in v:
            lines.append(
                f"| {GROUP_NAMES.get(g, g)} | {v['swaps']} | "
                f"{_pct(v['sensitivity'])}{_range(v['sensitivity_95ci'])} | {v['genuine']} | "
                f"{_pct(v['false_alarm_rate'], 2)}{_range(v['false_alarm_rate_95ci'], 2)} |"
            )
    return lines


def _calibration_table(cal: dict[str, Any], digits: int) -> list[str]:
    lines = [
        cal["note"],
        "",
        f"Brier score {cal['brier_score']:.6f} (lower is better; always saying the average gives "
        f"{cal['brier_score_if_always_the_average']:.6f}).",
        "",
        "| Predicted chance | Samples | Average predicted | Really swapped |",
        "|---|---|---|---|",
    ]
    for b in cal["table"]:
        lines.append(
            f"| {b['from'] * 100:g}% to {b['to'] * 100:g}% | {b['samples']} | "
            f"{_pct(b['predicted'], digits)} | {_pct(b['observed'], digits)} |"
        )
    return lines


def write_report(res: dict[str, Any], path: Path) -> None:
    c = res["cohort"]
    rob = res["robustness"]
    lines = [
        "# HemaTrust evaluation report",
        "",
        f"Generated {res['generated_at'][:19]} UTC by `python -m ml.evaluation.run`.",
        "",
        f"**Data:** {res['data']}. {c['patients']} simulated patients: {c['train_patients']} to train, "
        f"{c['validation_patients']} to choose the model and the limits, {c['test_patients']} for the test. "
        f"The test has {c['test_samples']} samples checked against history, {c['test_swaps']} of them swaps. "
        "No patient and no donor is in two groups.",
        "",
        "Swaps are over-represented in the test set so there are enough to count. Real-world numbers below "
        f"assume wrong blood in tube in {c['real_world_prevalence_used'] * 100:.2f}% of samples (about 1 in 2,000).",
        "",
        "## Main result (test patients)",
        "",
        "Ranges in brackets are 95 % intervals.",
        "",
        "| Method | Swaps caught | Genuine samples wrongly flagged | AUROC | Real-world PPV | False alarms per 10,000 |",
        "|---|---|---|---|---|---|",
    ]
    for m in res["methods"]:
        lines.append(
            f"| {m['method']} | {_pct(m['sensitivity'])}{_range(m['sensitivity_95ci'])} | {_wrong(m)} | "
            f"{m['auroc']} | {_pct(m['real_world_ppv'])} | {m['false_alarms_per_10000_samples']} |"
        )
    full = res["engine_alone_full_budget"]
    share = next(x["engine_share_of_budget"] for x in res["model_comparison"] if x["chosen"])
    lines += [
        "",
        f"The review budget is {res['alarm_budget']['review']:.0%} of genuine samples. In the running system the "
        f"engine uses {share:.0%} of that budget and the second opinion the rest, so the engine row alone looks "
        f"low. The engine's review limit may never be above 10,000 to 1, so strong evidence always reaches a "
        f"person. If the engine could use the whole budget by itself, it would catch {_pct(full['sensitivity'])} "
        f"with {_pct(full['false_alarm_rate'], 2)} wrongly flagged.",
        "",
        "## Which model was chosen",
        "",
        "Compared on the validation patients only, all with the same review budget.",
        "",
        "| Model | Swaps caught (validation) | Genuine wrongly flagged | Chosen |",
        "|---|---|---|---|",
    ]
    for x in res["model_comparison"]:
        lines.append(
            f"| {x['model']} | {_pct(x['validation_sensitivity'])} | "
            f"{_pct(x['validation_false_alarm_rate'], 2)} | {'yes' if x['chosen'] else ''} |"
        )
    lines += ["", "## Running system by group (engine + second opinion, test patients)", ""]
    lines += _group_tables(res["combined_by_group"])
    lines += ["", "## Engine alone by group (test patients)", ""]
    lines += _group_tables(res["engine_by_group"])

    worst = rob["worst_case"]
    few, many = worst["fewest_swaps_caught"], worst["most_false_alarms"]
    lines += [
        "",
        "## Robustness: same model, same limits, other patients",
        "",
        f"{rob['note']} Each check uses {rob['patients_per_check']} new simulated patients.",
        "",
        f"**Worst case, swaps caught:** {_pct(few['sensitivity'])} ({few['description']}).",
        "",
        f"**Worst case, false alarms:** {_pct(many['false_alarm_rate'], 2)} of genuine samples "
        f"({many['description']}). The target was {res['alarm_budget']['review']:.0%}.",
        "",
        "| Check | Swaps caught | Genuine wrongly flagged | Real-world PPV | Classic check: caught / wrongly flagged |",
        "|---|---|---|---|---|",
    ]
    for r in [
        *({"description": f"New random seed {s['seed']}", **s} for s in rob["new_seeds"]),
        *rob["shifted_worlds"],
    ]:
        lines.append(
            f"| {r['description']} | {_pct(r['sensitivity'])}{_range(r['sensitivity_95ci'])} | {_wrong(r)} | "
            f"{_pct(r['real_world_ppv'])} | {_pct(r['classic_check_sensitivity'])} / "
            f"{_pct(r['classic_check_false_alarm_rate'], 2)} |"
        )
    lines += ["", "## Calibration: can the percentages be believed?", "", "### Second opinion", ""]
    lines += _calibration_table(res["calibration"]["second_opinion"], 1)
    lines += ["", "### Identity engine", ""]
    lines += _calibration_table(res["calibration"]["engine"], 3)
    top = res["calibration"]["engine"]["table"][-1]
    lines += [
        "",
        f"Read the engine's chance as a ranking, not as a true percentage. In its highest group it says "
        f"{_pct(top['predicted'])} on average, but at real-life rarity only {_pct(top['observed'])} of those "
        "samples are swaps. The app shows this uncorrected chance today.",
        "",
        "### Identity engine with a corrected chance (study only)",
        "",
    ]
    lines += _calibration_table(res["calibration"]["engine_corrected"], 3)
    lines += [
        "",
        "## What these numbers mean",
        "",
        "* No method reaches 100 %. When two people have very similar blood, a blood count alone cannot tell them apart.",
        "* PPV is the share of alarms that are real swaps once real-world rarity is applied. A low PPV is normal for "
        "rare errors and is why every alarm goes to a human reviewer.",
        "* " + res["first_sample_note"],
        "* These results come from simulated data. They show the method works as designed; they do not replace a "
        "study on real hospital data. The robustness worlds are simulated too, by the same generator.",
    ]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
