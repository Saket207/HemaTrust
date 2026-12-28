/**
 * Sixteen made-up patients for the demo. They have code names (trees and flowers), not
 * people's names. Only the blood values are written here; every decision on screen is
 * worked out by the identity engine when the demo starts.
 */
import { pyRound } from './pyFormat';
import type { Clinic } from './clinic';
import type { Values } from './engine';
import type { DemoReport } from './store';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Usual values: [Hgb, RBC, MCV, RDW, WBC, PLT]. MCH is worked out from Hgb and RBC. */
type Usual = [number, number, number, number, number, number];

interface SeedPatient {
  mrn: string;
  born: string;
  sex: 'MALE' | 'FEMALE';
  usual: Usual;
  /** Days ago of each earlier sample. */
  history: number[];
  /** Hours ago of today's sample. */
  hoursAgo: number;
  /** Today's values, when they are not simply the usual ones. */
  today?: Usual;
  /** Today's tube really holds this other patient's blood. */
  bloodOf?: string;
  events?: Partial<DemoReport>;
  source?: string;
  /** Old report from another lab: days ago, and whose blood it shows. */
  outside?: { daysAgo: number; usual: Usual };
  /** Reviewer decision already on file. */
  review?: [action: string, reason: string];
}

const SEED: SeedPatient[] = [
  // First sample: nothing to compare with yet.
  { mrn: 'DEMO-01-MAPLE', born: '1997-02-11', sex: 'FEMALE', usual: [12.9, 4.35, 88, 13.2, 6.1, 264], history: [], hoursAgo: 2 },
  // Stable adults with a good history.
  { mrn: 'DEMO-02-CEDAR', born: '1968-07-30', sex: 'MALE', usual: [14.9, 4.9, 90, 13.0, 6.4, 232], history: [240, 170, 105, 60, 21], hoursAgo: 5 },
  { mrn: 'DEMO-03-WILLOW', born: '1985-05-19', sex: 'FEMALE', usual: [13.2, 4.3, 91, 12.9, 5.8, 271], history: [330, 280, 220, 160, 110, 55, 18], hoursAgo: 9 },
  // Low hemoglobin, two units of donor blood two days ago, transfusion recorded.
  {
    mrn: 'DEMO-04-BIRCH', born: '1960-09-03', sex: 'MALE', usual: [7.7, 2.7, 86, 15.6, 6.8, 196], history: [35, 20, 14, 9], hoursAgo: 4,
    today: [9.8, 3.4, 86.8, 16.1, 7.1, 189], events: { recent_transfusion: true },
  },
  // A six-year-old child.
  { mrn: 'DEMO-05-FERN', born: '2020-03-14', sex: 'FEMALE', usual: [12.4, 4.6, 80, 13.1, 8.6, 318], history: [300, 190, 95, 30], hoursAgo: 11 },
  // Long-term iron-deficiency anaemia: unusual values, but always the same for this patient.
  { mrn: 'DEMO-06-OLIVE', born: '1979-12-01', sex: 'FEMALE', usual: [10.2, 4.5, 71, 17.8, 6.2, 345], history: [260, 200, 130, 75, 28], hoursAgo: 14 },
  // Two patients bled in the same ward round, and their tubes were swapped.
  { mrn: 'DEMO-07-ROWAN', born: '1963-04-22', sex: 'MALE', usual: [14.6, 4.4, 98, 13.4, 8.8, 188], history: [210, 140, 80, 33], hoursAgo: 3, bloodOf: 'DEMO-08-HAZEL' },
  { mrn: 'DEMO-08-HAZEL', born: '1992-10-08', sex: 'FEMALE', usual: [12.3, 4.7, 80, 14.6, 5.6, 322], history: [180, 120, 64, 25], hoursAgo: 2.8, bloodOf: 'DEMO-07-ROWAN' },
  // Drawn on another day. Hemoglobin typed in g/L instead of g/dL: an impossible value.
  { mrn: 'DEMO-09-ASPEN', born: '1974-01-27', sex: 'MALE', usual: [15.0, 5.0, 88, 12.7, 7.0, 248], history: [200, 90, 40], hoursAgo: 138, today: [149, 4.97, 88.4, 12.8, 7.3, 241] },
  // Pregnancy, recorded: hemoglobin falls a little, white cells rise.
  { mrn: 'DEMO-10-LOTUS', born: '1997-08-16', sex: 'FEMALE', usual: [13.1, 4.35, 89, 13.0, 6.3, 255], history: [250, 150, 70], hoursAgo: 16, today: [11.9, 3.93, 89.9, 13.3, 9.0, 232], events: { pregnancy_status: 'PREGNANT' } },
  // Chemotherapy, recorded: white cells and platelets fall.
  { mrn: 'DEMO-11-ELM', born: '1956-06-05', sex: 'MALE', usual: [13.6, 4.45, 90, 13.9, 6.9, 245], history: [150, 85, 45, 22], hoursAgo: 19, today: [11.6, 3.77, 91, 14.7, 2.6, 128], events: { clinical_flags: ['CHEMOTHERAPY'] } },
  // Only one earlier sample: the check works, with wider limits.
  { mrn: 'DEMO-12-JUNIPER', born: '2000-11-23', sex: 'FEMALE', usual: [12.7, 4.2, 90, 13.0, 7.2, 290], history: [48], hoursAgo: 21 },
  // Hemoglobin and platelets changed a lot and nobody recorded why.
  { mrn: 'DEMO-13-PALM', born: '1977-03-09', sex: 'MALE', usual: [14.4, 4.75, 89, 13.1, 6.6, 226], history: [190, 125, 66, 31], hoursAgo: 60, today: [8.6, 2.84, 90.4, 14.4, 12.9, 372], source: 'TRANSFER' },
  // An earlier lock. A reviewer already confirmed that it was the wrong blood.
  {
    mrn: 'DEMO-14-LINDEN', born: '1989-05-02', sex: 'FEMALE', usual: [13.4, 4.45, 88, 12.6, 5.4, 301], history: [220, 145, 88, 37], hoursAgo: 98, today: [15.8, 4.75, 97.5, 14.2, 9.7, 164],
    review: ['REJECT', 'Ward confirmed that two tubes were labelled together. New sample requested.'],
  },
  // First sample here, with an old report from another lab that fits. It still counts as "First sample".
  {
    mrn: 'DEMO-15-IVY', born: '1990-06-21', sex: 'FEMALE', usual: [12.6, 4.3, 87, 13.3, 6.4, 276], history: [], hoursAgo: 1.5, source: 'TRANSFER',
    outside: { daysAgo: 120, usual: [12.5, 4.28, 87.2, 13.2, 6.6, 281] },
  },
  // First sample here, but the old report shows very different blood: tube or report may be wrong.
  {
    mrn: 'DEMO-16-CYPRESS', born: '1971-02-17', sex: 'MALE', usual: [14.8, 4.7, 95, 13.0, 7.1, 205], history: [], hoursAgo: 1, source: 'TRANSFER',
    outside: { daysAgo: 95, usual: [11.1, 4.9, 72, 18.1, 8.9, 388] },
  },
];

/** Repeatable random numbers, so every visitor sees the same patients. */
function randomSource(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Small day-to-day changes (percent), a little under the published variation. */
const SPREAD = [1.8, 2.0, 0.7, 1.6, 7, 5];

export function seedPatients(clinic: Clinic): void {
  const realClock = clinic.clock;
  const start = realClock();
  const random = randomSource(20261228);
  const bell = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const draw = (usual: Usual): Values => {
    const [hemoglobin, rbc, mcv, rdw, wbc, platelets] = usual.map((v, i) =>
      pyRound(v * Math.exp((bell() * SPREAD[i]) / 100), [1, 2, 1, 1, 1, 0][i]),
    );
    return { hemoglobin, rbc, mcv, rdw, wbc, platelets };
  };
  const asValues = ([hemoglobin, rbc, mcv, rdw, wbc, platelets]: Usual): Values => ({
    hemoglobin, rbc, mcv, rdw, wbc, platelets,
  });
  const iso = (ms: number) => new Date(ms).toISOString();

  // 1. Patients, their history, and today's tubes.
  const today = SEED.map((s) => {
    const collected = start - s.hoursAgo * HOUR;
    clinic.clock = () => start - Math.max(1, ...s.history) * DAY;
    const patient = clinic.addPatient({ mrn: s.mrn, date_of_birth: s.born, sex: s.sex, source: s.source, is_demo: true });
    for (const days of s.history) {
      clinic.clock = () => start - days * DAY + HOUR;
      clinic.addReport(patient.id, iso(start - days * DAY), draw(s.usual), { analyzer_id: 'DEMO-ANALYZER-1' });
    }
    if (s.outside) {
      clinic.clock = () => collected - 0.5 * HOUR;
      clinic.addOutside(
        { patient_id: patient.id, collected_at: iso(start - s.outside.daysAgo * DAY), lab: 'Riverside Lab (made up)', reportNo: `RL-${s.mrn.slice(5, 7)}-204`, sha256: null },
        asValues(s.outside.usual),
        { id: 'demo-tech', name: 'Demo Lab Technician' },
      );
    }
    const source = s.bloodOf ? SEED.find((o) => o.mrn === s.bloodOf)! : s;
    const events: Partial<DemoReport> = { analyzer_id: 'DEMO-ANALYZER-1', ...s.events };
    if (events.recent_transfusion) events.transfusion_date = iso(collected - 2 * DAY).slice(0, 10);
    clinic.clock = () => collected + 0.5 * HOUR;
    const report = clinic.ingest(patient.id, iso(collected), source.today ? asValues(source.today) : draw(source.usual), events);
    return { seed: s, report, collected };
  });

  // 2. Check today's tubes in the order they were drawn, then add the review on file.
  for (const { seed, report, collected } of today.sort((a, b) => a.collected - b.collected)) {
    clinic.clock = () => collected + 0.75 * HOUR;
    const verification = clinic.verify(report.id);
    if (seed.review) {
      clinic.clock = () => collected + 1.5 * HOUR;
      clinic.review(verification.id, seed.review[0], seed.review[1], 'Demo Pathologist', DEMO_REVIEWER, false); // the chain was down: shows a waiting record
    }
  }
  clinic.clock = realClock;
}

/** Public test address, the same one the backend gives its demo pathologist. */
export const DEMO_REVIEWER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
