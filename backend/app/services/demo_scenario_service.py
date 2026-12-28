"""Deterministic Demo Scenario Execution Engine.

Executes all 5 clinical demo scenarios end-to-end with live database records,
verification evaluations, and blockchain anchoring.
"""

import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.cbc_report import CBCReport
from app.models.patient import Patient, PatientSex, PatientSource
from app.services import (
    baseline_service,
    verification_service,
)

logger = logging.getLogger(__name__)


class DemoScenarioService:
    """Service orchestrating reproducible clinical demo scenarios."""

    async def run_scenario(self, db: AsyncSession, scenario_id: str) -> dict[str, Any]:
        """Execute a specific demo scenario by key (a, b, c, d, e)."""
        scenario_key = scenario_id.lower().strip()

        if scenario_key in ("a", "scenario_a", "clean_normal"):
            return await self._run_scenario_a_normal(db)
        elif scenario_key in ("b", "scenario_b", "wbit_swap"):
            return await self._run_scenario_b_wbit_swap(db)
        elif scenario_key in ("c", "scenario_c", "first_time"):
            return await self._run_scenario_c_first_time(db)
        elif scenario_key in ("d", "scenario_d", "transfusion_confound"):
            return await self._run_scenario_d_confound(db)
        elif scenario_key in ("e", "scenario_e", "reviewer_override"):
            return await self._run_scenario_e_override(db)
        else:
            raise ValueError(f"Unknown scenario ID: {scenario_id}. Choose from a, b, c, d, e.")

    async def _run_scenario_a_normal(self, db: AsyncSession) -> dict[str, Any]:
        """Scenario A: Established normal patient, clean verification (PROCEED)."""
        mrn = f"DEMO-NORM-{uuid.uuid4().hex[:6].upper()}"
        patient = Patient(
            mrn=mrn,
            date_of_birth=datetime(1982, 4, 15).date(),
            sex=PatientSex.FEMALE,
            source=PatientSource.LOCAL,
            is_demo=True,
        )
        db.add(patient)
        await db.flush()

        # Seed 4 historical normal reports
        now = datetime.now(UTC)
        for i in range(4):
            hist_report = CBCReport(
                patient_id=patient.id,
                collected_at=now - timedelta(days=(4 - i) * 30),
                hemoglobin=13.8 + (i * 0.1),
                rbc=4.5 + (i * 0.05),
                mcv=89.0 + (i * 0.2),
                mch=30.0,
                rdw=12.8,
                wbc=6.5,
                platelets=240.0,
                is_demo=True,
            )
            db.add(hist_report)
        await db.flush()

        # Build baseline
        await baseline_service.recompute_baseline(db, patient.id)

        # Ingest current normal sample
        current_report = CBCReport(
            patient_id=patient.id,
            collected_at=now,
            hemoglobin=14.0,
            rbc=4.6,
            mcv=89.2,
            mch=30.4,
            rdw=12.9,
            wbc=6.8,
            platelets=245.0,
            is_demo=True,
        )
        db.add(current_report)
        await db.flush()

        # Verify
        ver = await verification_service.verify_report(db, current_report.id)
        await db.commit()

        return {
            "scenario": "Scenario A: Normal Patient Clean Verification",
            "patient_mrn": patient.mrn,
            "verification_id": str(ver.id),
            "decision": ver.routing_decision.value,
            "consistency_score": ver.consistency_score,
            "output_type": ver.output_type.value,
            "summary": "Sample matched historical baseline within physiological noise. Automatically cleared with PROCEED decision.",
        }

    async def _run_scenario_b_wbit_swap(self, db: AsyncSession) -> dict[str, Any]:
        """Scenario B: Simulated WBIT sample swap (HARD_LOCK)."""
        mrn = f"DEMO-WBIT-{uuid.uuid4().hex[:6].upper()}"
        patient = Patient(
            mrn=mrn,
            date_of_birth=datetime(1975, 11, 22).date(),
            sex=PatientSex.MALE,
            source=PatientSource.LOCAL,
            is_demo=True,
        )
        db.add(patient)
        await db.flush()

        now = datetime.now(UTC)
        for i in range(5):
            hist_report = CBCReport(
                patient_id=patient.id,
                collected_at=now - timedelta(days=(5 - i) * 20),
                hemoglobin=15.2,
                rbc=5.1,
                mcv=86.0,
                mch=29.8,
                rdw=12.2,
                wbc=7.2,
                platelets=210.0,
                is_demo=True,
            )
            db.add(hist_report)
        await db.flush()

        await baseline_service.recompute_baseline(db, patient.id)

        # Ingest swapped sample (MCV = 101.5 fL, Delta = +15.5 fL)
        swapped_report = CBCReport(
            patient_id=patient.id,
            collected_at=now,
            hemoglobin=11.2,
            rbc=3.4,
            mcv=101.5,  # Extreme acute MCV jump!
            mch=32.9,
            rdw=17.5,
            wbc=14.1,
            platelets=410.0,
            is_demo=True,
        )
        db.add(swapped_report)
        await db.flush()

        ver = await verification_service.verify_report(db, swapped_report.id)
        await db.commit()

        return {
            "scenario": "Scenario B: Simulated WBIT Swap Anomaly",
            "patient_mrn": patient.mrn,
            "verification_id": str(ver.id),
            "decision": ver.routing_decision.value,
            "consistency_score": ver.consistency_score,
            "output_type": ver.output_type.value,
            "explanation": ver.explanation,
            "summary": "Red-cell size (MCV) jumped 15.5 fL, far outside this patient's expected range. The values fit another patient far better, so the sample was locked and its audit record written.",
        }

    async def _run_scenario_c_first_time(self, db: AsyncSession) -> dict[str, Any]:
        """Scenario C: First-time patient onboarding (BASELINE_ESTABLISHING)."""
        mrn = f"DEMO-FIRST-{uuid.uuid4().hex[:6].upper()}"
        patient = Patient(
            mrn=mrn,
            date_of_birth=datetime(1995, 8, 10).date(),
            sex=PatientSex.FEMALE,
            source=PatientSource.LOCAL,
            is_demo=True,
        )
        db.add(patient)
        await db.flush()

        now = datetime.now(UTC)
        first_report = CBCReport(
            patient_id=patient.id,
            collected_at=now,
            hemoglobin=12.8,
            rbc=4.3,
            mcv=88.5,
            mch=29.8,
            rdw=13.1,
            wbc=5.9,
            platelets=260.0,
            is_demo=True,
        )
        db.add(first_report)
        await db.flush()

        ver = await verification_service.verify_report(db, first_report.id)
        await db.commit()

        return {
            "scenario": "Scenario C: First-Time Patient Onboarding",
            "patient_mrn": patient.mrn,
            "verification_id": str(ver.id),
            "decision": ver.routing_decision.value,
            "consistency_score": ver.consistency_score,
            "output_type": ver.output_type.value,
            "summary": "First draw on file. Range plausibility verified. Baseline initialized without artificial score or false alarm.",
        }

    async def _run_scenario_d_confound(self, db: AsyncSession) -> dict[str, Any]:
        """Scenario D: Transfusion confound case (CONFOUND_PRESENT)."""
        mrn = f"DEMO-CONF-{uuid.uuid4().hex[:6].upper()}"
        patient = Patient(
            mrn=mrn,
            date_of_birth=datetime(1960, 3, 5).date(),
            sex=PatientSex.MALE,
            source=PatientSource.LOCAL,
            is_demo=True,
        )
        db.add(patient)
        await db.flush()

        now = datetime.now(UTC)
        # Anemic baseline
        for i in range(3):
            hist_report = CBCReport(
                patient_id=patient.id,
                collected_at=now - timedelta(days=(3 - i) * 14),
                hemoglobin=7.4,
                rbc=2.6,
                mcv=84.0,
                mch=28.5,
                rdw=15.2,
                wbc=6.1,
                platelets=180.0,
                is_demo=True,
            )
            db.add(hist_report)
        await db.flush()

        await baseline_service.recompute_baseline(db, patient.id)

        # Transfusion report with recent transfusion 2 days ago
        transfused_report = CBCReport(
            patient_id=patient.id,
            collected_at=now,
            hemoglobin=10.1,  # Rise of +2.7 g/dL matching transfusion!
            rbc=3.5,
            mcv=85.2,
            mch=28.8,
            rdw=16.0,
            wbc=7.2,
            platelets=195.0,
            recent_transfusion=True,
            transfusion_date=(now - timedelta(days=2)).date(),
            is_demo=True,
        )
        db.add(transfused_report)
        await db.flush()

        ver = await verification_service.verify_report(db, transfused_report.id)
        await db.commit()

        return {
            "scenario": "Scenario D: Transfusion Confound Handled",
            "patient_mrn": patient.mrn,
            "verification_id": str(ver.id),
            "decision": ver.routing_decision.value,
            "consistency_score": ver.consistency_score,
            "output_type": ver.output_type.value,
            "confound_factors": ver.confound_factors,
            "summary": "Hemoglobin rise (+2.7 g/dL) is explained by the recorded 2-unit transfusion. The ranges were widened only for the values a transfusion can change, so there was no false lock.",
        }

    async def _run_scenario_e_override(self, db: AsyncSession) -> dict[str, Any]:
        """Scenario E: Reviewer Override Flow."""
        # Run a swap scenario first to get a locked case
        swap_result = await self._run_scenario_b_wbit_swap(db)
        ver_id = uuid.UUID(swap_result["verification_id"])

        # Execute Pathologist Override
        action_res = await verification_service.execute_reviewer_action(
            db=db,
            verification_id=ver_id,
            action="OVERRIDE",
            reason="Clinical chart review verifies extreme acute hemolysis secondary to known drug reaction. Sample valid.",
            actor_name="Demo Pathologist",
            actor_address="0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        )
        await db.commit()

        return {
            "scenario": "Scenario E: Pathologist Reviewer Override",
            "patient_mrn": swap_result["patient_mrn"],
            "verification_id": str(ver_id),
            "action": "OVERRIDE",
            "new_decision": "PROCEED",
            "on_chain_event": action_res.get("audit_event_id"),
            "summary": "A pathologist released the sample with a written reason. The override was logged and sent to the on-chain audit trail (only a hash of the record goes on chain).",
        }


demo_scenario_service = DemoScenarioService()
