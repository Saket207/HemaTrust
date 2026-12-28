import { checkSample, type PriorSample, type Values } from '../demo/engine';

/** Two made-up patients for the story. Every verdict on the page is computed by the real engine from these values. */
const v = (hemoglobin: number, rbc: number, mcv: number, mch: number, rdw: number, wbc: number, platelets: number): Values => ({
  hemoglobin, rbc, mcv, mch, rdw, wbc, platelets,
});

export const TODAY = '2026-12-14T08:20:00Z';
export const ASHA_HISTORY: PriorSample[] = [
  { collected_at: '2026-02-09T08:00:00Z', values: v(12.4, 4.36, 85.6, 28.4, 13.3, 6.1, 255) },
  { collected_at: '2026-04-20T08:00:00Z', values: v(12.7, 4.45, 86.1, 28.5, 13.1, 6.9, 271) },
  { collected_at: '2026-06-29T08:00:00Z', values: v(12.5, 4.39, 85.9, 28.5, 13.2, 5.8, 248) },
  { collected_at: '2026-08-31T08:00:00Z', values: v(12.8, 4.47, 86.4, 28.6, 13.0, 6.6, 266) },
  { collected_at: '2026-11-02T08:00:00Z', values: v(12.6, 4.41, 86.0, 28.6, 13.1, 6.3, 259) },
];

export const SAMPLES = {
  own: { button: "Asha's own blood", values: v(12.5, 4.38, 86.2, 28.5, 13.2, 6.7, 263) },
  swapped: { button: "Meera's blood, Asha's label", values: v(14.1, 4.31, 97.4, 32.7, 12.2, 7.9, 214) },
} as const;
export type SampleKey = keyof typeof SAMPLES;

export const check = (values: Values) => checkSample(values, ASHA_HISTORY, TODAY);

/** 1234567 -> "1,200,000". A long exact number would pretend to be more precise than it is. */
export const times = (log10: number): string => {
  if (log10 >= 9) return 'more than a billion';
  const n = 10 ** log10;
  const step = 10 ** Math.max(0, Math.floor(log10) - 1);
  return (Math.round(n / step) * step).toLocaleString('en-US');
};
