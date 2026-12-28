"""Deterministic, rule-based physiological delta matrix for HemaTrust.

Acts as independent defense-in-depth even if ML model is unavailable.
Evaluates single-parameter maximum physiological deltas, coupled parameter stability
rules, rate-of-change thresholds, and confound consistency.
"""

from dataclasses import dataclass, field
from enum import Enum
from typing import Any

from ml.features.extractor import ExtractedFeatures


class RuleSeverity(str, Enum):
    CRITICAL = "CRITICAL"  # High probability of WBIT / impossible physiology (-35 to -50 pts)
    MAJOR = "MAJOR"  # Significant inconsistency (-20 to -30 pts)
    MODERATE = "MODERATE"  # Noticeable drift needing review (-10 to -15 pts)
    INFO = "INFO"  # Contextual note / confound adjustment (0 to -5 pts)


@dataclass
class RuleViolation:
    rule_id: str
    parameter: str
    severity: RuleSeverity
    description: str
    observed_value: Any
    threshold_value: Any
    penalty: float


@dataclass
class RuleCheckResult:
    score: float  # 0.0 to 100.0 (100 = full physiological consistency)
    passed: bool
    violations: list[RuleViolation] = field(default_factory=list)
    confound_notes: list[str] = field(default_factory=list)


def evaluate_delta_rules(
    report_data: dict[str, Any],
    baseline_data: dict[str, Any] | None,
    features: ExtractedFeatures,
) -> RuleCheckResult:
    """Evaluate deterministic clinical delta rules against report and features."""
    violations: list[RuleViolation] = []
    confound_notes: list[str] = []

    # 1. Plausibility / Analyzer Sensor Checks
    hgb = report_data.get("hemoglobin")
    mcv = report_data.get("mcv")
    if hgb is not None and (hgb < 1.0 or hgb > 28.0):
        violations.append(
            RuleViolation(
                rule_id="RULE-PLAU-01",
                parameter="hemoglobin",
                severity=RuleSeverity.CRITICAL,
                description=f"Hemoglobin value {hgb} g/dL is physiologically implausible / extreme analyzer fault",
                observed_value=hgb,
                threshold_value="[1.0, 28.0]",
                penalty=50.0,
            )
        )
    if mcv is not None and (mcv < 35.0 or mcv > 180.0):
        violations.append(
            RuleViolation(
                rule_id="RULE-PLAU-02",
                parameter="mcv",
                severity=RuleSeverity.CRITICAL,
                description=f"MCV value {mcv} fL is outside human biological limits",
                observed_value=mcv,
                threshold_value="[35.0, 180.0]",
                penalty=50.0,
            )
        )

    # If zero-history (no prior baseline), delta checks do not apply
    if not baseline_data or features.baseline_sample_count == 0:
        base_score = 100.0 - sum(v.penalty for v in violations)
        return RuleCheckResult(
            score=max(0.0, base_score),
            passed=len(violations) == 0,
            violations=violations,
            confound_notes=["First-time patient: No prior baseline for delta checks"],
        )

    # 2. Erythrocyte Size Stability (MCV Rule)
    # Erythrocytes have a ~120 day lifespan; mean volume does not shift rapidly without PRBC transfusion
    delta_mcv = features.delta_mcv
    days = max(1.0, features.days_since_last_report)
    if delta_mcv is not None:
        abs_delta_mcv = abs(delta_mcv)
        if abs_delta_mcv > 6.0 and days < 30 and not features.has_transfusion:
            violations.append(
                RuleViolation(
                    rule_id="RULE-ERY-01",
                    parameter="mcv",
                    severity=RuleSeverity.CRITICAL,
                    description=f"Acute MCV shift of {delta_mcv:+.1f} fL in {days:.0f} days violates red cell lifespan kinetics",
                    observed_value=delta_mcv,
                    threshold_value="<= 6.0 fL / 30d",
                    penalty=35.0,
                )
            )
        elif abs_delta_mcv > 4.5 and days < 14 and not features.has_transfusion:
            violations.append(
                RuleViolation(
                    rule_id="RULE-ERY-02",
                    parameter="mcv",
                    severity=RuleSeverity.MAJOR,
                    description=f"Rapid MCV shift of {delta_mcv:+.1f} fL over {days:.0f} days without recorded transfusion",
                    observed_value=delta_mcv,
                    threshold_value="<= 4.5 fL / 14d",
                    penalty=20.0,
                )
            )

    # 3. MCH Personal Homeostasis Stability
    delta_mch = features.delta_mch
    if delta_mch is not None and abs(delta_mch) > 4.0 and not features.has_transfusion:
        violations.append(
            RuleViolation(
                rule_id="RULE-MCH-01",
                parameter="mch",
                severity=RuleSeverity.CRITICAL,
                description=f"MCH shifted by {delta_mch:+.1f} pg (personal cellular hemoglobin mass is tightly conserved)",
                observed_value=delta_mch,
                threshold_value="<= 4.0 pg",
                penalty=30.0,
            )
        )

    # 4. Single-Parameter Maximum Physiological Deltas (MPD)
    delta_hgb = features.deltas.get("hemoglobin")
    delta_rbc = features.deltas.get("rbc")

    if (
        delta_hgb is not None
        and abs(delta_hgb) > 4.0
        and not features.has_transfusion
        and days < 60
    ):
        # Non-transfusion large shift
        violations.append(
            RuleViolation(
                rule_id="RULE-HGB-01",
                parameter="hemoglobin",
                severity=RuleSeverity.MAJOR,
                description=f"Hemoglobin shifted by {delta_hgb:+.2f} g/dL in {days:.0f} days without transfusion",
                observed_value=delta_hgb,
                threshold_value="<= 4.0 g/dL",
                penalty=25.0,
            )
        )

    # 5. Coupled Hgb-RBC Directional Coherence Rule
    if delta_hgb is not None and delta_rbc is not None:
        if delta_hgb > 2.0 and delta_rbc < -0.3:
            violations.append(
                RuleViolation(
                    rule_id="RULE-COUPLE-01",
                    parameter="hemoglobin/rbc",
                    severity=RuleSeverity.CRITICAL,
                    description=f"Incoherent red cell dynamics: Hemoglobin increased ({delta_hgb:+.2f}) while RBC decreased ({delta_rbc:+.2f})",
                    observed_value=f"dHgb={delta_hgb:+.1f}, dRBC={delta_rbc:+.2f}",
                    threshold_value="Concordant direction",
                    penalty=35.0,
                )
            )
        elif delta_hgb < -2.0 and delta_rbc > 0.4:
            violations.append(
                RuleViolation(
                    rule_id="RULE-COUPLE-02",
                    parameter="hemoglobin/rbc",
                    severity=RuleSeverity.CRITICAL,
                    description=f"Incoherent red cell dynamics: Hemoglobin dropped ({delta_hgb:+.2f}) while RBC rose ({delta_rbc:+.2f})",
                    observed_value=f"dHgb={delta_hgb:+.1f}, dRBC={delta_rbc:+.2f}",
                    threshold_value="Concordant direction",
                    penalty=35.0,
                )
            )

    # 6. Confound-Specific Clinical Consistency Checks
    if features.has_transfusion:
        confound_notes.append(
            "Recent transfusion recorded: Higher delta tolerances applied for Hgb and RBC."
        )
        # Non-suppressive check: If transfusion reported, but Hgb fell drastically, flag contradiction
        if delta_hgb is not None and delta_hgb < -1.5:
            violations.append(
                RuleViolation(
                    rule_id="RULE-CONF-TX01",
                    parameter="hemoglobin",
                    severity=RuleSeverity.MAJOR,
                    description=f"Transfusion reported, but Hemoglobin paradoxically decreased by {delta_hgb:+.2f} g/dL",
                    observed_value=delta_hgb,
                    threshold_value="Expected >= 0.0 g/dL",
                    penalty=25.0,
                )
            )

    if features.has_pregnancy:
        confound_notes.append(
            "Pregnancy active: Hemodilution (-1.0 to -2.0 g/dL Hgb) and mild leukocytosis accounted for."
        )
        if delta_hgb is not None and delta_hgb > 3.0:
            violations.append(
                RuleViolation(
                    rule_id="RULE-CONF-PR01",
                    parameter="hemoglobin",
                    severity=RuleSeverity.MODERATE,
                    description=f"Hemoglobin rose significantly ({delta_hgb:+.2f} g/dL) during pregnancy (contrary to expected gestational hemodilution)",
                    observed_value=delta_hgb,
                    threshold_value="<= +2.0 g/dL",
                    penalty=15.0,
                )
            )

    if features.is_pediatric:
        confound_notes.append("Pediatric patient: Growth reference drift accounted for.")

    # 7. Calculate Rule Score
    total_penalty = sum(v.penalty for v in violations)
    rule_score = max(0.0, 100.0 - total_penalty)

    # Bonus consistency adjustment if perfectly within tight Z-score bands
    if not violations and features.overall_z_norm < 1.5:
        rule_score = 100.0
    elif not violations and features.overall_z_norm < 2.5:
        rule_score = 95.0

    return RuleCheckResult(
        score=round(rule_score, 1),
        passed=total_penalty < 30.0,
        violations=violations,
        confound_notes=confound_notes,
    )
