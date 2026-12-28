/** Reads ml/evaluation/results/metrics.json. Every number on the Accuracy and Limits pages is worked out here from that file. */

export interface MethodResult {
  method: string;
  samples: number;
  swaps: number;
  sensitivity: number;
  specificity: number;
  false_alarm_rate: number;
  auroc?: number | null;
  real_world_ppv: number;
  false_alarms_per_10000_samples: number;
  swaps_caught_per_10000_samples: number;
  sensitivity_95ci?: [number, number];
  specificity_95ci?: [number, number];
}

export interface GroupResult {
  samples?: number;
  false_alarms?: number;
  caught?: number;
  rate?: number;
  swaps?: number;
  sensitivity?: number;
  genuine?: number;
  false_alarm_rate?: number;
}

/** The same check on new simulated patients, see "robustness" in ml/evaluation/run.py */
export interface RobustnessCheck {
  name?: string;
  description?: string;
  sensitivity: number;
  false_alarm_rate: number;
  classic_check_sensitivity: number;
  classic_check_false_alarm_rate: number;
}

export interface Robustness {
  patients_per_check: number;
  new_seeds: RobustnessCheck[];
  shifted_worlds: RobustnessCheck[];
}

/** What a percentage said compared with what was true, see "calibration" in ml/evaluation/measures.py */
export interface CalibrationTable {
  swap_share: number;
  table: { from: number; to: number; samples: number; swaps: number; predicted: number; observed: number }[];
}

export interface Calibration {
  second_opinion: CalibrationTable;
  engine?: CalibrationTable;
}

export interface Metrics {
  generated_at: string;
  cohort: {
    patients: number;
    test_samples: number;
    test_swaps: number;
    swap_rate_in_test_set: number;
    real_world_prevalence_used: number;
  };
  methods: MethodResult[];
  /** The identity engine if it could use every allowed alarm by itself */
  engine_alone_full_budget?: MethodResult;
  engine_by_group?: Record<string, GroupResult>;
  combined_by_group?: Record<string, GroupResult>;
  robustness?: Robustness;
  calibration?: Calibration;
}

export const pct = (x: number | null | undefined, digits = 1) =>
  x === null || x === undefined ? 'not measured' : `${(x * 100).toFixed(digits)}%`;

export const whole = (x: number) => Math.round(x).toLocaleString('en-GB');

/** The decision limits are stored as powers of ten. People read "5 million times" more easily. */
export const timesWords = (log10: number): string => {
  if (log10 >= 9) return 'more than a billion';
  const n = 10 ** log10;
  if (log10 >= 6) return `about ${Math.round(n / 1e6)} million`;
  const step = 10 ** Math.max(0, Math.floor(log10) - 1);
  return `about ${(Math.round(n / step) * step).toLocaleString('en-GB')}`;
};

const has = (m: MethodResult, text: string) => m.method.toLowerCase().includes(text);

/** The method that runs in the app: identity engine plus second opinion. */
export const runningMethod = (m: Metrics) =>
  m.methods.find((x) => has(x, 'second opinion')) ?? m.methods[m.methods.length - 1];

export const methodWords = (m: MethodResult): { name: string; note: string } => {
  if (has(m, 'classic')) return { name: 'Old single-value check', note: 'Alarm if red cell size (MCV) or hemoglobin jumps by a fixed amount' };
  if (has(m, 'previous')) return { name: 'Our first version', note: 'A table of fixed rules' };
  if (has(m, 'second opinion')) return { name: 'HemaTrust today', note: 'Identity engine plus second opinion' };
  if (has(m, 'hard-lock')) return { name: 'Identity engine, locks only', note: 'Counting only the strongest alarms' };
  if (has(m, 'likelihood engine')) return { name: 'Identity engine alone', note: 'All values compared together, no second opinion' };
  return { name: m.method, note: '' };
};

/** "1 in 90": rounded to an easy number, for sentences that say "about". */
export const oneIn = (rate: number): string => {
  const n = 1 / rate;
  const step = n >= 200 ? 50 : n >= 30 ? 10 : 1;
  return `1 in ${whole(Math.round(n / step) * step)}`;
};

/** What 10,000 real-life samples would look like for one method. Caught swaps are rounded down, so a missed one is never hidden. */
export const inTenThousand = (metrics: Metrics, m: MethodResult) => {
  const swaps = 10000 * metrics.cohort.real_world_prevalence_used;
  const caught = swaps * m.sensitivity;
  const falseAlarms = m.false_alarms_per_10000_samples;
  const shown = Math.floor(caught + 1e-9);
  return {
    swaps: Math.round(swaps),
    caught: shown,
    missed: Math.round(swaps) - shown,
    falseAlarms: Math.round(falseAlarms),
    alarmsPerRealSwap: Math.round((falseAlarms + caught) / caught),
  };
};
