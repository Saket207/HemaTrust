import { api } from '../services/api';
import type { CaseDetailData, VerificationQueueItem } from '../types';
import { BLOOD_VALUES, type ValueKey } from './bloodValues';

export type TypedValues = Record<ValueKey, string>;
export const EMPTY_VALUES = Object.fromEntries(BLOOD_VALUES.map((v) => [v.key, ''])) as TypedValues;

/** Normal day-to-day change, so an example is never an exact copy of the history. */
const SMALL_CHANGE: Record<ValueKey, number> = {
  hemoglobin: 1.008, rbc: 1.006, mcv: 0.998, mch: 1.002, rdw: 1.006, wbc: 1.05, platelets: 0.97,
};

const averages = (detail: CaseDetailData): Record<ValueKey, number> | null => {
  const means = detail.baseline?.means;
  if (!means || (detail.baseline?.sample_count ?? 0) < 2) return null;
  if (BLOOD_VALUES.some((v) => typeof means[v.key] !== 'number')) return null;
  return means as Record<ValueKey, number>;
};

const toText = (values: Record<ValueKey, number>): TypedValues =>
  Object.fromEntries(
    BLOOD_VALUES.map((v) => [v.key, v.key === 'mch' ? '' : (values[v.key] * SMALL_CHANGE[v.key]).toFixed(v.digits)]),
  ) as TypedValues;

const newest = (items: VerificationQueueItem[]) => [...items].sort((a, b) => b.collected_at.localeCompare(a.collected_at));

/**
 * Example values for a made-up patient. "match" is close to the patient's own average.
 * "swap" is close to the average of a different made-up patient, as if two tubes were exchanged.
 */
export async function makeExample(kind: 'match' | 'swap', patientId: string | null): Promise<{ patientId: string; values: TypedValues }> {
  const queue = newest((await api.getQueue(false, 'ALL')).filter((i) => i.is_demo));
  const seen = new Set<string>();
  const onePerPatient = queue.filter((i) => !seen.has(i.patient_id) && seen.add(i.patient_id));
  const steady = onePerPatient.filter((i) => i.routing_decision === 'PROCEED' && !i.is_first_sample && !i.is_confound_present);

  const own = patientId ? onePerPatient.find((i) => i.patient_id === patientId) : (steady[0] ?? onePerPatient[0]);
  const ownDetail = own && (await api.getCaseDetail(own.verification_id));
  const ownValues = ownDetail && averages(ownDetail);
  if (!own || !ownValues) {
    throw new Error('This patient has too little history for an example. Choose a made-up patient with earlier results.');
  }
  if (kind === 'match') return { patientId: own.patient_id, values: toText(ownValues) };

  const others = [...steady, ...onePerPatient].filter((i, n, all) => i.patient_id !== own.patient_id && all.indexOf(i) === n).slice(0, 8);
  const donors = (await Promise.all(others.map((i) => api.getCaseDetail(i.verification_id).catch(() => null))))
    .map((d) => d && averages(d))
    .filter((v): v is Record<ValueKey, number> => !!v);
  // Red cell size values change slowest inside one person, so they show a swap best.
  const distance = (v: Record<ValueKey, number>) =>
    (['mcv', 'mch', 'rdw'] as const).reduce((sum, k) => sum + Math.abs(Math.log(v[k] / ownValues[k])), 0);
  const donor = donors.sort((a, b) => distance(b) - distance(a))[0];
  if (!donor) throw new Error('There is no second made-up patient to swap with yet. Run one of the example cases first.');
  return { patientId: own.patient_id, values: toText(donor) };
}
