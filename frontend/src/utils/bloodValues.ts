import type { CBCReportData, VerificationData } from '../types';

export type ValueKey = 'hemoglobin' | 'rbc' | 'mcv' | 'mch' | 'rdw' | 'wbc' | 'platelets';

export interface BloodValue {
  key: ValueKey;
  /** Plain name, shown first */
  name: string;
  /** What the lab machine prints */
  code: string;
  unit: string;
  /** Usual range in healthy adults, for guidance while typing */
  usual: [number, number];
  /** Outside this, no living person or working analyser: the same limits as ml/engine/decision.py */
  possible: [number, number];
  digits: number;
  step: string;
  infoId: string;
}

export const BLOOD_VALUES: BloodValue[] = [
  { key: 'hemoglobin', name: 'Hemoglobin', code: 'Hgb', unit: 'g/dL', usual: [12, 17.5], possible: [1, 25], digits: 1, step: '0.1', infoId: 'hgb' },
  { key: 'rbc', name: 'Red cell count', code: 'RBC', unit: 'M/µL', usual: [4, 5.9], possible: [0.3, 9], digits: 2, step: '0.01', infoId: 'rbc' },
  { key: 'mcv', name: 'Red cell size', code: 'MCV', unit: 'fL', usual: [80, 100], possible: [40, 150], digits: 1, step: '0.1', infoId: 'mcv' },
  { key: 'mch', name: 'Hemoglobin per cell', code: 'MCH', unit: 'pg', usual: [27, 33], possible: [10, 50], digits: 1, step: '0.1', infoId: 'mch' },
  { key: 'rdw', name: 'Red cell size spread', code: 'RDW', unit: '%', usual: [11.5, 15], possible: [8, 40], digits: 1, step: '0.1', infoId: 'rdw' },
  { key: 'wbc', name: 'White cell count', code: 'WBC', unit: 'K/µL', usual: [4, 11], possible: [0.05, 400], digits: 1, step: '0.1', infoId: 'wbc' },
  { key: 'platelets', name: 'Platelets', code: 'PLT', unit: 'K/µL', usual: [150, 450], possible: [1, 2500], digits: 0, step: '1', infoId: 'plt' },
];

/** Checks one typed number. Returns a plain sentence when something is wrong. */
export const checkTyped = (meta: BloodValue, text: string, needed: boolean): string | undefined => {
  if (!text.trim()) return needed ? 'Type this value.' : undefined;
  const n = Number(text);
  if (Number.isNaN(n)) return 'Only numbers, please.';
  const [low, high] = meta.possible;
  if (n < low || n > high) return `Not possible. It must be ${low} to ${high}. Is it a typing mistake?`;
  return undefined;
};

export const formatValue = (value: number | null | undefined, digits: number) =>
  value === null || value === undefined || Number.isNaN(value) ? 'not measured' : value.toFixed(digits);

export interface CheckedValue extends BloodValue {
  today: number | null;
  low: number | null;
  high: number | null;
  position: 'inside' | 'above' | 'below' | 'unknown';
  /** How strongly this value points to another person (log10). */
  weight: number;
  history: { at: string; value: number }[];
}

/** Joins today's result, the expected range from the engine and the earlier results, value by value. */
export function checkValues(
  verification: Pick<VerificationData, 'parameter_breakdown'>,
  report: CBCReportData,
  history: CBCReportData[] = [],
): CheckedValue[] {
  const earlier = history
    .filter((h) => h.id !== report.id)
    .sort((a, b) => a.collected_at.localeCompare(b.collected_at));
  return BLOOD_VALUES.map((meta) => {
    const found = verification.parameter_breakdown?.[meta.key];
    const today = report[meta.key] ?? null;
    const low = found?.expected_low ?? null;
    const high = found?.expected_high ?? null;
    const position =
      today === null || low === null || high === null ? 'unknown' : today > high ? 'above' : today < low ? 'below' : 'inside';
    return {
      ...meta,
      today,
      low,
      high,
      position,
      weight: found?.log10_lr ?? 0,
      history: earlier
        .filter((h) => h[meta.key] !== null && h[meta.key] !== undefined)
        .map((h) => ({ at: h.collected_at, value: h[meta.key] })),
    };
  });
}

/** The likelihood ratio is stored as a power of ten. The API and the demo use slightly different names for it. */
export function readLog10(verification: Pick<VerificationData, 'explanation'>): number | null {
  const identity = verification.explanation?.evidence?.identity as
    | { log10_lr?: number; log10_likelihood_ratio?: number }
    | null
    | undefined;
  return identity?.log10_likelihood_ratio ?? identity?.log10_lr ?? null;
}

export const roundTimes = (n: number) => {
  if (n >= 1e9) return 'more than a billion';
  if (n >= 1e6) return `${Math.round(n / 1e6).toLocaleString('en-US')} million`;
  const size = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
  return (Math.round(n / size) * size).toLocaleString('en-US');
};

/** "about 10,000 times more likely to be from another patient" */
export function likelihoodWords(log10: number): string {
  if (Math.abs(log10) < 0.3) return 'about as likely to be from this patient as from another one';
  const times = roundTimes(10 ** Math.abs(log10));
  const about = times.startsWith('more') ? times : `about ${times}`;
  return log10 > 0
    ? `${about} times more likely to be from another patient`
    : `${about} times more likely to be from this patient`;
}

/** The engine is never completely sure, so the score never reads as a flat 0% or 100%. */
export const formatFit = (score: number) => (score > 99.9 ? 'over 99.9%' : score < 0.1 ? 'under 0.1%' : `${score.toFixed(1)}%`);

export const formatSuspicion = (p: number) => (p > 0.99 ? 'more than 99%' : p < 0.01 ? 'less than 1%' : `${Math.round(p * 100)}%`);

/** The server means UTC, also when a database drops the time zone. A plain date must not move to another day. */
const parseDate = (iso: string) => {
  if (!iso.includes('T')) return new Date(`${iso}T00:00:00`);
  return new Date(/(Z|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`);
};

export const formatDate = (iso: string) =>
  parseDate(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const formatDateTime = (iso: string) =>
  parseDate(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const sexWord = (sex: string) =>
  sex.toUpperCase() === 'UNKNOWN' ? 'Sex not recorded' : sex.charAt(0).toUpperCase() + sex.slice(1).toLowerCase();

/** The API sends errors as JSON text. Turn them into one readable sentence. */
export function readableError(err: unknown, fallback: string): string {
  const text = err instanceof Error ? err.message : '';
  if (!text) return fallback;
  if (/failed to fetch|networkerror/i.test(text)) return 'The server did not answer. Check that it is running, then try again.';
  try {
    const detail = JSON.parse(text).detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg).replace(/^Value error, /, '');
    return fallback;
  } catch {
    return text.length < 200 && !text.startsWith('<') ? text : fallback;
  }
}
