/** The five demo scenarios, with the same values as backend/app/services/demo_scenario_service.py. */
import { ApiError, type Clinic } from './clinic';
import { DEMO_REVIEWER } from './seed';
import { newId } from './store';
import type { DemoRunResult, DemoScenarioMeta } from '../types';
import type { Values } from './engine';

const DAY = 86_400_000;

export const SCENARIOS: DemoScenarioMeta[] = [
  {
    id: 'a',
    title: 'Scenario A: Clean Normal Verification',
    category: 'Clean Case',
    description:
      'Patient with established baseline. Ingests consistent CBC sample -> Auto-cleared with PROCEED and high consistency score.',
    badge_color: '#10B981',
  },
  {
    id: 'b',
    title: 'Scenario B: Simulated WBIT Sample Swap',
    category: 'Critical Anomaly',
    description:
      'Patient sample swapped with another patient (MCV delta +15.5 fL) -> Triggers HARD_LOCK, 3-part clinical reasoning, and on-chain lock event.',
    badge_color: '#EF4444',
  },
  {
    id: 'c',
    title: 'Scenario C: First-Time Patient Onboarding',
    category: 'Baseline Initializing',
    description:
      'Brand new patient with zero history -> Range plausibility checks pass, seeds baseline #1 without false alarm or score artifact.',
    badge_color: '#818CF8',
  },
  {
    id: 'd',
    title: 'Scenario D: Transfusion Confound Handled',
    category: 'Confound-Aware',
    description:
      'Anemic patient receives 2 units PRBC -> Hemoglobin rise correctly attributed to transfusion, avoiding false WBIT lock.',
    badge_color: '#38BDF8',
  },
  {
    id: 'e',
    title: 'Scenario E: Pathologist Reviewer Override',
    category: 'Human-in-the-Loop',
    description:
      'Pathologist signs off on a flagged/locked sample with mandatory justification -> Anchors EMERGENCY_OVERRIDE to the blockchain.',
    badge_color: '#C084FC',
  },
];

type Row = [hgb: number, rbc: number, mcv: number, mch: number, rdw: number, wbc: number, plt: number];
const toValues = ([hemoglobin, rbc, mcv, mch, rdw, wbc, platelets]: Row): Values => ({
  hemoglobin, rbc, mcv, mch, rdw, wbc, platelets,
});

/** New patient, their history (days apart, oldest first), then one new sample that is checked. */
function run(
  clinic: Clinic,
  prefix: string,
  born: string,
  sex: string,
  gapDays: number,
  history: Row[],
  sample: Row,
  transfused = false,
) {
  const now = clinic.clock();
  const patient = clinic.addPatient({
    mrn: `DEMO-${prefix}-${newId().slice(0, 6).toUpperCase()}`,
    date_of_birth: born,
    sex,
    is_demo: true,
  });
  history.forEach((row, i) =>
    clinic.addReport(patient.id, new Date(now - (history.length - i) * gapDays * DAY).toISOString(), toValues(row)),
  );
  if (history.length) clinic.recomputeBaseline(patient.id);
  const report = clinic.addReport(
    patient.id,
    new Date(now).toISOString(),
    toValues(sample),
    transfused
      ? { recent_transfusion: true, transfusion_date: new Date(now - 2 * DAY).toISOString().slice(0, 10) }
      : {},
  );
  const v = clinic.verify(report.id);
  return {
    verification: v,
    result: {
      patient_mrn: patient.mrn,
      verification_id: v.id,
      decision: v.routing_decision,
      consistency_score: v.consistency_score,
      output_type: v.output_type,
    },
  };
}

const swap = (clinic: Clinic) =>
  run(
    clinic, 'WBIT', '1975-11-22', 'MALE', 20,
    Array.from({ length: 5 }, (): Row => [15.2, 5.1, 86.0, 29.8, 12.2, 7.2, 210]),
    [11.2, 3.4, 101.5, 32.9, 17.5, 14.1, 410],
  );

export function runScenario(clinic: Clinic, id: string): Omit<DemoRunResult, 'decision'> & { decision?: string } {
  switch (id.toLowerCase().trim()) {
    case 'a': {
      const history = [0, 1, 2, 3].map((i): Row => [13.8 + i * 0.1, 4.5 + i * 0.05, 89 + i * 0.2, 30, 12.8, 6.5, 240]);
      return {
        scenario: 'Scenario A: Normal Patient Clean Verification',
        ...run(clinic, 'NORM', '1982-04-15', 'FEMALE', 30, history, [14.0, 4.6, 89.2, 30.4, 12.9, 6.8, 245]).result,
        summary:
          'Sample matched historical baseline within physiological noise. Automatically cleared with PROCEED decision.',
      };
    }
    case 'b': {
      const { result, verification } = swap(clinic);
      return {
        scenario: 'Scenario B: Simulated WBIT Swap Anomaly',
        ...result,
        explanation: verification.explanation,
        summary:
          "Red-cell size (MCV) jumped 15.5 fL, far outside this patient's expected range. The values fit another patient far better, so the sample was locked and its audit record written.",
      };
    }
    case 'c':
      return {
        scenario: 'Scenario C: First-Time Patient Onboarding',
        ...run(clinic, 'FIRST', '1995-08-10', 'FEMALE', 0, [], [12.8, 4.3, 88.5, 29.8, 13.1, 5.9, 260]).result,
        summary:
          'First draw on file. Range plausibility verified. Baseline initialized without artificial score or false alarm.',
      };
    case 'd': {
      const { result, verification } = run(
        clinic, 'CONF', '1960-03-05', 'MALE', 14,
        Array.from({ length: 3 }, (): Row => [7.4, 2.6, 84.0, 28.5, 15.2, 6.1, 180]),
        [10.1, 3.5, 85.2, 28.8, 16.0, 7.2, 195],
        true,
      );
      return {
        scenario: 'Scenario D: Transfusion Confound Handled',
        ...result,
        confound_factors: verification.confound_factors,
        summary:
          'Hemoglobin rise (+2.7 g/dL) is explained by the recorded 2-unit transfusion. The ranges were widened only for the values a transfusion can change, so there was no false lock.',
      };
    }
    case 'e': {
      const { result } = swap(clinic);
      const done = clinic.review(
        result.verification_id,
        'OVERRIDE',
        'Clinical chart review verifies extreme acute hemolysis secondary to known drug reaction. Sample valid.',
        'Demo Pathologist',
        DEMO_REVIEWER,
      );
      return {
        scenario: 'Scenario E: Pathologist Reviewer Override',
        patient_mrn: result.patient_mrn,
        verification_id: result.verification_id,
        action: 'OVERRIDE',
        new_decision: done.new_decision,
        on_chain_event: done.audit_event_id,
        summary:
          'A pathologist released the sample with a written reason. The override was logged and queued for the on-chain audit trail (only a hash of the reason goes on chain).',
      };
    }
    default:
      throw new ApiError(400, `Unknown scenario ID: ${id}. Choose from a, b, c, d, e.`);
  }
}
