/**
 * The HemaTrust identity engine, running in the browser.
 *
 * A line-by-line port of ml/engine/likelihood.py, second_opinion.py, decision.py and
 * explain.py. The Python files are the original: change them first, then this file, then
 * run `node frontend/src/demo/tests/run.mjs`, which compares both on many cases.
 *
 * The question it answers: "Is this blood more likely to come from the labelled
 * patient, or from some other patient?"
 */
import modelData from './data/second-opinion.json';
import thresholdData from './data/thresholds.json';
import { fixed, floatText, general, percent, pyRound } from './pyFormat';

// ---------------------------------------------------------------- constants

export const PARAMS = ['hemoglobin', 'rbc', 'mcv', 'mch', 'rdw', 'wbc', 'platelets'] as const;
export type Param = (typeof PARAMS)[number];
export type Values = Partial<Record<Param, number | null>>;
type Spec = Partial<Record<Param, [shift: number, sdMultiplier: number]>>;

/** Within-person variation CVi (%) and analyser imprecision CVa (%). */
const CV_I: Record<Param, number> = {
  hemoglobin: 2.7, rbc: 3.2, mcv: 0.9, mch: 1.0, rdw: 2.5, wbc: 11.0, platelets: 7.5,
};
const CV_A: Record<Param, number> = {
  hemoglobin: 1.0, rbc: 1.2, mcv: 0.8, mch: 1.0, rdw: 1.5, wbc: 2.5, platelets: 3.5,
};

type Pairs = [Param, Param, number][];
/** How day-to-day changes move together inside one person. */
const WITHIN_CORR: Pairs = [
  ['hemoglobin', 'rbc', 0.85],
  ['hemoglobin', 'mch', 0.2],
  ['rbc', 'mch', -0.3],
  ['rbc', 'mcv', -0.15],
  ['mcv', 'mch', 0.5],
  ['wbc', 'platelets', 0.15],
];
/** How values move together between different hospital patients. */
const POP_CORR: Pairs = [
  ['hemoglobin', 'rbc', 0.7],
  ['hemoglobin', 'mcv', 0.2],
  ['hemoglobin', 'mch', 0.35],
  ['hemoglobin', 'rdw', -0.3],
  ['rbc', 'mcv', -0.45],
  ['rbc', 'mch', -0.5],
  ['mcv', 'mch', 0.9],
  ['mcv', 'rdw', -0.3],
  ['mch', 'rdw', -0.4],
  ['wbc', 'platelets', 0.2],
];

/** Hospital population: weight, then mean and SD per value. */
const POPULATIONS: { weight: number; stats: Record<Param, [mean: number, sd: number]> }[] = [
  {
    // adult men
    weight: 0.45,
    stats: {
      hemoglobin: [14.0, 2.2], rbc: [4.7, 0.75], mcv: [89.0, 7.0], mch: [29.6, 2.8],
      rdw: [14.0, 2.0], wbc: [7.5, 3.2], platelets: [240.0, 95.0],
    },
  },
  {
    // adult women
    weight: 0.45,
    stats: {
      hemoglobin: [12.6, 1.9], rbc: [4.3, 0.65], mcv: [88.0, 7.0], mch: [29.2, 2.8],
      rdw: [14.2, 2.1], wbc: [7.3, 3.1], platelets: [260.0, 100.0],
    },
  },
  {
    // children
    weight: 0.1,
    stats: {
      hemoglobin: [12.3, 1.6], rbc: [4.6, 0.6], mcv: [82.0, 6.0], mch: [27.5, 2.5],
      rdw: [13.8, 1.8], wbc: [8.5, 3.5], platelets: [290.0, 110.0],
    },
  },
];

/** Recorded events that change blood values: [shift on the log scale, SD multiplier]. */
export const CLINICAL_FLAGS: Record<string, Spec> = {
  CHEMOTHERAPY: {
    hemoglobin: [-0.08, 5.0], rbc: [-0.08, 5.0], wbc: [-0.4, 4.0], platelets: [-0.4, 4.0],
    mcv: [0.02, 2.5], mch: [0.02, 2.5], rdw: [0.05, 3.0],
  },
  ACUTE_BLEEDING: {
    hemoglobin: [-0.15, 5.0], rbc: [-0.15, 5.0], platelets: [0.0, 3.0], rdw: [0.02, 2.0],
    wbc: [0.1, 2.0],
  },
  SURGERY: {
    hemoglobin: [-0.1, 4.0], rbc: [-0.1, 4.0], platelets: [0.0, 3.0], wbc: [0.2, 3.0],
  },
  IRON_THERAPY: {
    mcv: [0.03, 4.0], mch: [0.04, 4.0], rdw: [0.08, 3.0], hemoglobin: [0.08, 3.0], rbc: [0.05, 3.0],
  },
  B12_FOLATE_THERAPY: {
    mcv: [-0.05, 5.0], mch: [-0.04, 4.0], rdw: [0.08, 3.0], hemoglobin: [0.1, 3.0],
    rbc: [0.12, 3.0], platelets: [0.1, 2.0],
  },
  INFECTION_OR_SEPSIS: {
    wbc: [0.4, 5.0], platelets: [-0.1, 3.5], hemoglobin: [-0.03, 2.0],
  },
  DIALYSIS_OR_IV_FLUIDS: {
    hemoglobin: [0.0, 3.0], rbc: [0.0, 3.0], platelets: [0.0, 2.0], wbc: [0.0, 2.0],
  },
};

const ACUTE_UNRECORDED: Spec = {
  hemoglobin: [0.0, 4.0], rbc: [0.0, 4.0], wbc: [0.0, 4.0], platelets: [0.0, 4.0],
  rdw: [0.0, 1.8], mcv: [0.0, 1.3], mch: [0.0, 1.3],
};
const ACUTE_WEIGHT = 0.1;
const TRANSFUSION: Spec = {
  hemoglobin: [0.1, 6.0], rbc: [0.1, 6.0], mcv: [0.0, 1.25], mch: [0.0, 1.25], rdw: [0.04, 2.0],
};
const PREGNANCY: Spec = {
  hemoglobin: [-0.09, 2.0], rbc: [-0.09, 2.0], mcv: [0.01, 1.5], wbc: [0.3, 2.0],
  platelets: [-0.08, 2.0],
};

const SHRINK_K = 5.0;
const HALF_LIFE_DAYS = 180.0;
export const DEFAULT_PRIOR_WBIT = 0.0005;
const DAY_MS = 86_400_000;
const LN10 = Math.log(10);

// ---------------------------------------------------------------- types

export interface PriorSample {
  collected_at: string | number;
  values: Values;
}

export interface PersonModel {
  mean: Partial<Record<Param, number>>;
  sd: Partial<Record<Param, number>>;
  days_since_last: number;
  sample_count: number;
}

export interface ParamEvidence {
  expected: number;
  expected_low: number;
  expected_high: number;
  observed: number;
  z_score: number;
  log10_lr: number;
}

export interface IdentityEvidence {
  log10_lr: number;
  wbit_probability: number;
  prior_wbit: number;
  per_parameter: Partial<Record<Param, ParamEvidence>>;
  parameters_used: Param[];
  components_used: string[];
  sample_count: number;
  days_since_last: number;
}

export interface EventContext {
  transfusion?: boolean;
  pregnancy?: boolean;
  flags?: string[];
}

export interface Thresholds {
  flag_log10_lr: number;
  lock_log10_lr: number;
  second_opinion_flag: number;
  prior_wbit: number;
  source: string;
}

export type Routing = 'PROCEED' | 'FLAG_FOR_REVIEW' | 'HARD_LOCK';
export interface Decision {
  routing: Routing;
  reasons: string[];
}

export const DEFAULT_THRESHOLDS: Thresholds = { ...thresholdData };

// ---------------------------------------------------------------- maths

/** Milliseconds since 1970. A time without a zone is read as UTC, like in Python. */
export function toMs(t: string | number): number {
  if (typeof t === 'number') return t;
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(t);
  return Date.parse(hasZone || !t.includes('T') ? t : t + 'Z');
}

function logOf(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const f = Number(v);
  return Number.isFinite(f) && f > 0 ? Math.log(f) : null;
}

/** Eigenvalues and eigenvectors of a symmetric matrix (Jacobi rotations). */
function eigenSymmetric(input: number[][]): { values: number[]; vectors: number[][] } {
  const n = input.length;
  const a = input.map((row) => [...row]);
  const v: number[][] = a.map((_, i) => a.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] ** 2;
    if (off < 1e-30) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (a[p][q] === 0) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const x = a[k][p];
          const y = a[k][q];
          a[k][p] = c * x - s * y;
          a[k][q] = s * x + c * y;
        }
        for (let k = 0; k < n; k++) {
          const x = a[p][k];
          const y = a[q][k];
          a[p][k] = c * x - s * y;
          a[q][k] = s * x + c * y;
        }
        for (let k = 0; k < n; k++) {
          const x = v[k][p];
          const y = v[k][q];
          v[k][p] = c * x - s * y;
          v[k][q] = s * x + c * y;
        }
      }
    }
  }
  return { values: a.map((row, i) => row[i]), vectors: v };
}

function buildCorr(names: Param[], pairs: Pairs): number[][] {
  const r = names.map((a) =>
    names.map((b) => {
      if (a === b) return 1;
      const hit = pairs.find(([x, y]) => (x === a && y === b) || (x === b && y === a));
      return hit ? hit[2] : 0;
    }),
  );
  // Keep the matrix positive definite (lift tiny or negative eigenvalues).
  const { values, vectors } = eigenSymmetric(r);
  const w = values.map((x) => Math.max(x, 0.05));
  const m = names.map((_, i) =>
    names.map((__, j) => w.reduce((sum, wk, k) => sum + vectors[i][k] * wk * vectors[j][k], 0)),
  );
  const d = m.map((row, i) => Math.sqrt(row[i]));
  return m.map((row, i) => row.map((x, j) => x / (d[i] * d[j])));
}

const corrCache = new Map<string, number[][]>();
function corrMatrix(names: Param[], kind: 'within' | 'population'): number[][] {
  const key = `${kind}:${names.join(',')}`;
  let m = corrCache.get(key);
  if (!m) {
    m = buildCorr(names, kind === 'within' ? WITHIN_CORR : POP_CORR);
    corrCache.set(key, m);
  }
  return m;
}

/** Log density of a multivariate normal, through a Cholesky factor. */
function mvnLogpdf(x: number[], mu: number[], sd: number[], corr: number[][]): number {
  const n = x.length;
  const l: number[][] = [];
  const y: number[] = [];
  let logdet = 0;
  let maha = 0;
  for (let i = 0; i < n; i++) {
    l.push(new Array<number>(n).fill(0));
    for (let j = 0; j <= i; j++) {
      let s = corr[i][j] * sd[i] * sd[j];
      for (let k = 0; k < j; k++) s -= l[i][k] * l[j][k];
      l[i][j] = i === j ? Math.sqrt(s) : s / l[j][j];
    }
    logdet += 2 * Math.log(l[i][i]);
    let rhs = x[i] - mu[i];
    for (let k = 0; k < i; k++) rhs -= l[i][k] * y[k];
    y.push(rhs / l[i][i]);
    maha += y[i] ** 2;
  }
  return -0.5 * (n * Math.log(2 * Math.PI) + logdet + maha);
}

const normLogpdf = (x: number, mu: number, sd: number): number =>
  -0.5 * Math.log(2 * Math.PI) - Math.log(sd) - 0.5 * ((x - mu) / sd) ** 2;

function logSumExp(vals: number[]): number {
  const m = Math.max(...vals);
  return m + Math.log(vals.reduce((s, v) => s + Math.exp(v - m), 0));
}

const baseSd = (p: Param): number => Math.sqrt(CV_I[p] ** 2 + CV_A[p] ** 2) / 100;

// ---------------------------------------------------------------- likelihood engine

/** What this person's blood usually looks like, from EARLIER trusted samples only. */
export function buildPersonModel(
  priors: PriorSample[],
  collectedAt: string | number,
  isPediatric = false,
): PersonModel | null {
  const when = toMs(collectedAt);
  const usable = priors
    .map((p) => ({ at: toMs(p.collected_at), values: p.values }))
    .filter((p) => p.at < when)
    .sort((a, b) => a.at - b.at);
  if (!usable.length) return null;
  const daysSinceLast = Math.max(0, (when - usable[usable.length - 1].at) / DAY_MS);

  const mean: PersonModel['mean'] = {};
  const sd: PersonModel['sd'] = {};
  for (const param of PARAMS) {
    const ys: number[] = [];
    let ws: number[] = [];
    for (const p of usable) {
      const y = logOf(p.values[param]);
      if (y === null) continue;
      ys.push(y);
      ws.push(Math.exp((-Math.log(2) * Math.max(0, (when - p.at) / DAY_MS)) / HALF_LIFE_DAYS));
    }
    const n = ys.length;
    if (!n) continue;
    const total = ws.reduce((a, b) => a + b, 0);
    ws = ws.map((w) => w / total);
    const mu = ys.reduce((s, y, i) => s + ws[i] * y, 0);
    const neff = 1 / ws.reduce((s, w) => s + w * w, 0);
    const s0 = baseSd(param);
    let s2 = s0 ** 2;
    if (n >= 2) {
      const sObs2 = (ys.reduce((s, y, i) => s + ws[i] * (y - mu) ** 2, 0) * n) / (n - 1);
      s2 = (SHRINK_K * s0 ** 2 + (n - 1) * sObs2) / (SHRINK_K + n - 1);
    }
    // Never trust a personal spread far below or above the published variation.
    s2 = Math.min(Math.max(s2, (0.7 * s0) ** 2), (3 * s0) ** 2);
    const gapYears = Math.min(daysSinceLast, 3 * 365) / 365;
    const driftRate = 0.25 * (CV_I[param] / 100) ** 2 * (isPediatric ? 4 : 1);
    let predVar = s2 * (1 + 1 / neff) + driftRate * gapYears;
    if (isPediatric) predVar *= 1.5;
    mean[param] = mu;
    sd[param] = Math.sqrt(predVar);
  }
  if (!Object.keys(mean).length) return null;
  return { mean, sd, days_since_last: daysSinceLast, sample_count: usable.length };
}

interface Component {
  name: string;
  weight: number;
  mu: number[];
  sd: number[];
}

/** Every "same person" explanation: normal variation plus the recorded events. */
function samePersonComponents(model: PersonModel, names: Param[], ctx: EventContext): Component[] {
  const baseMu = names.map((p) => model.mean[p]!);
  const baseSds = names.map((p) => model.sd[p]!);
  const comp = (name: string, weight: number, spec: Spec, pull: Values = {}): Component => ({
    name,
    weight,
    mu: names.map((p, i) => baseMu[i] + (spec[p]?.[0] ?? 0) + (pull[p] ?? 0)),
    sd: names.map((p, i) => baseSds[i] * (spec[p]?.[1] ?? 1)),
  });

  const raw: Component[] = [
    comp('normal_variation', 1, {}),
    { name: 'wider_than_usual_variation', weight: 0.2, mu: baseMu, sd: baseSds.map((s) => s * 2) },
    comp('acute_unrecorded_change', ACUTE_WEIGHT / (1 - ACUTE_WEIGHT), ACUTE_UNRECORDED),
  ];
  if (ctx.transfusion) {
    // Donor red cells pull MCV and MCH part of the way toward the donor average.
    const pull: Values = {};
    if (model.mean.mcv !== undefined) pull.mcv = 0.3 * (Math.log(90) - model.mean.mcv);
    if (model.mean.mch !== undefined) pull.mch = 0.3 * (Math.log(30) - model.mean.mch);
    raw.push(comp('recorded_transfusion', 4, TRANSFUSION, pull));
  }
  if (ctx.pregnancy) raw.push(comp('recorded_pregnancy', 3, PREGNANCY));
  for (const flag of ctx.flags ?? []) {
    const spec = CLINICAL_FLAGS[flag];
    if (spec) raw.push(comp(`recorded_${flag.toLowerCase()}`, 3, spec));
  }
  const total = raw.reduce((s, c) => s + c.weight, 0);
  return raw.map((c) => ({ ...c, weight: c.weight / total }));
}

/** Log-likelihood that these values come from the person described by `model`. */
export function samePersonLoglik(
  values: Values,
  model: PersonModel,
  ctx: EventContext = {},
): { loglik: number; names: Param[] } {
  const names = PARAMS.filter((p) => model.mean[p] !== undefined && logOf(values[p]) !== null);
  if (!names.length) return { loglik: 0, names };
  const x = names.map((p) => logOf(values[p])!);
  const corr = corrMatrix(names, 'within');
  const terms = samePersonComponents(model, names, ctx).map(
    (c) => Math.log(c.weight) + mvnLogpdf(x, c.mu, c.sd, corr),
  );
  return { loglik: logSumExp(terms), names };
}

function populationLoglik(x: number[], names: Param[]): number {
  const corr = corrMatrix(names, 'population');
  return logSumExp(
    POPULATIONS.map(({ weight, stats }) => {
      const mu = names.map((p) => Math.log(stats[p][0]));
      const sd = names.map((p) => stats[p][1] / stats[p][0]);
      return Math.log(weight) + mvnLogpdf(x, mu, sd, corr);
    }),
  );
}

const populationMarginal = (p: Param, y: number): number =>
  logSumExp(
    POPULATIONS.map(({ weight, stats }) => {
      const [m, s] = stats[p];
      return Math.log(weight) + normLogpdf(y, Math.log(m), s / m);
    }),
  );

/** Compare "same person" with "another patient". log10_lr above 0 points to another patient. */
export function scoreIdentity(
  values: Values,
  model: PersonModel,
  ctx: EventContext = {},
  priorWbit: number = DEFAULT_PRIOR_WBIT,
): IdentityEvidence {
  const context = { ...ctx, flags: (ctx.flags ?? []).filter((f) => f in CLINICAL_FLAGS) };
  const { loglik: same, names } = samePersonLoglik(values, model, context);
  const base = {
    prior_wbit: priorWbit,
    sample_count: model.sample_count,
    days_since_last: model.days_since_last,
  };
  if (!names.length) {
    return {
      ...base,
      log10_lr: 0,
      wbit_probability: priorWbit,
      per_parameter: {},
      parameters_used: [],
      components_used: [],
    };
  }
  const x = names.map((p) => logOf(values[p])!);
  const logLr = populationLoglik(x, names) - same;
  const logPostOdds = Math.log(priorWbit / (1 - priorWbit)) + logLr;
  const post = logPostOdds > 50 ? 1 : logPostOdds < -50 ? 0 : 1 / (1 + Math.exp(-logPostOdds));

  const perParameter: IdentityEvidence['per_parameter'] = {};
  names.forEach((p, i) => {
    const y = x[i];
    const mu = model.mean[p]!;
    const sd = model.sd[p]!;
    perParameter[p] = {
      expected: pyRound(Math.exp(mu), 3),
      expected_low: pyRound(Math.exp(mu - 2 * sd), 3),
      expected_high: pyRound(Math.exp(mu + 2 * sd), 3),
      observed: pyRound(Math.exp(y), 3),
      z_score: pyRound((y - mu) / sd, 2),
      log10_lr: pyRound((populationMarginal(p, y) - normLogpdf(y, mu, sd)) / LN10, 2),
    };
  });
  return {
    ...base,
    log10_lr: logLr / LN10,
    wbit_probability: post,
    per_parameter: perParameter,
    parameters_used: names,
    components_used: samePersonComponents(model, names, context).map((c) => c.name),
  };
}

/** The same shape that IdentityEvidence.to_dict() gives in Python. */
export const evidenceToDict = (ev: IdentityEvidence) => ({
  log10_likelihood_ratio: pyRound(ev.log10_lr, 3),
  wbit_probability: pyRound(ev.wbit_probability, 6),
  prior_wbit: ev.prior_wbit,
  per_parameter: ev.per_parameter,
  parameters_used: ev.parameters_used,
  components_used: ev.components_used,
  sample_count: ev.sample_count,
  days_since_last: pyRound(ev.days_since_last, 2),
});

// ---------------------------------------------------------------- second opinion

export const SECOND_OPINION_VERSION: string = modelData.version;

export function evidenceFeatures(ev: IdentityEvidence, ctx: EventContext = {}): number[] {
  return [
    ...PARAMS.map((p) => ev.per_parameter[p]?.z_score ?? 0),
    ...PARAMS.map((p) => ev.per_parameter[p]?.log10_lr ?? 0),
    Math.min(60, Math.max(-30, ev.log10_lr)),
    ev.sample_count,
    Math.log1p(ev.days_since_last),
    ctx.transfusion ? 1 : 0,
    ctx.pregnancy ? 1 : 0,
    (ctx.flags ?? []).length,
    PARAMS.length - ev.parameters_used.length,
  ];
}

/** Gradient-boosted trees: add one leaf per tree, then turn the sum into a chance. */
export function secondOpinionProbability(features: number[]): number {
  let raw = modelData.baseline;
  for (const tree of modelData.trees) {
    let i = 0;
    while (tree[i * 4] !== -1) {
      const x = features[tree[i * 4]];
      const left = Number.isNaN(x) ? tree[i * 4 + 3] === 1 : x <= tree[i * 4 + 1];
      i = left ? i + 1 : tree[i * 4 + 2];
    }
    raw += tree[i * 4 + 1];
  }
  return 1 / (1 + Math.exp(-raw));
}

// ---------------------------------------------------------------- decision

/** Values that no living human (or a working analyser) can produce. */
export const PLAUSIBLE_LIMITS: Record<Param, [low: number, high: number]> = {
  hemoglobin: [1.0, 25.0],
  rbc: [0.3, 9.0],
  mcv: [40.0, 150.0],
  mch: [10.0, 50.0],
  rdw: [8.0, 40.0],
  wbc: [0.05, 400.0],
  platelets: [1.0, 2500.0],
};

export function plausibilityProblems(values: Values): string[] {
  const out: string[] = [];
  for (const p of PARAMS) {
    const v = values[p];
    if (v === null || v === undefined) continue;
    const f = Number(v);
    const [lo, hi] = PLAUSIBLE_LIMITS[p];
    if (Number.isNaN(f)) out.push(`${p} is not a number`);
    else if (!(lo <= f && f <= hi)) {
      out.push(
        `${p}=${general(f)} is outside what a person or a working analyser can produce (${general(lo)}-${general(hi)})`,
      );
    }
  }
  return out;
}

/** Readable "N times" text for a log10 likelihood ratio. */
function timesText(log10Lr: number): string {
  if (log10Lr >= 9) return 'more than a billion';
  if (log10Lr >= 6) return `${fixed(10 ** log10Lr / 1e6, 0, true)} million`;
  if (log10Lr >= 0) return fixed(10 ** log10Lr, 0, true);
  return `1/${fixed(10 ** -log10Lr, 0, true)}`;
}

export function decide(
  ev: IdentityEvidence,
  thr: Thresholds,
  plausibility: string[] = [],
  secondOpinion: number | null = null,
): Decision {
  if (plausibility.length) {
    return { routing: 'HARD_LOCK', reasons: ['Impossible value: ' + plausibility.join('; ')] };
  }
  const lr = ev.log10_lr;
  const chance = `Chance of wrong blood in tube: ${percent(ev.wbit_probability, 1)}.`;
  const text = (kind: string, limit: number) =>
    `These values are about ${timesText(lr)} times more likely to be another patient's blood ` +
    `(${kind} limit ${timesText(limit)}). ${chance}`;
  if (lr >= thr.lock_log10_lr) {
    return { routing: 'HARD_LOCK', reasons: [text('lock', thr.lock_log10_lr)] };
  }
  if (lr >= thr.flag_log10_lr) {
    return { routing: 'FLAG_FOR_REVIEW', reasons: [text('review', thr.flag_log10_lr)] };
  }
  if (secondOpinion !== null && secondOpinion >= thr.second_opinion_flag) {
    return {
      routing: 'FLAG_FOR_REVIEW',
      reasons: [`Second-opinion model is ${percent(secondOpinion, 0)} suspicious`],
    };
  }
  return {
    routing: 'PROCEED',
    reasons: [
      `Values fit this patient's own history. Chance of wrong blood in tube: ${percent(ev.wbit_probability, 3)}.`,
    ],
  };
}

// ---------------------------------------------------------------- explanation

const NAMES: Record<Param, [name: string, unit: string]> = {
  hemoglobin: ['Hemoglobin', 'g/dL'],
  rbc: ['Red cell count', 'x10^6/uL'],
  mcv: ['Red cell size (MCV)', 'fL'],
  mch: ['Hemoglobin per cell (MCH)', 'pg'],
  rdw: ['Red cell size spread (RDW)', '%'],
  wbc: ['White cell count', 'x10^3/uL'],
  platelets: ['Platelets', 'x10^3/uL'],
};
const SLOW: Param[] = ['mcv', 'mch', 'rdw'];
const fmt = (v: number): string => (Math.abs(v) < 10 ? fixed(v, 2) : fixed(v, 1));

export interface SwapCandidate {
  sample_ref_hex: string;
  log10_gain: number;
  times_better: string;
  candidate_report_id: string;
}

export interface Explanation {
  observed_evidence: string;
  model_inference: string;
  clinical_guidance: string;
}

export function explain(input: {
  routing: string;
  outputType: string;
  evidence: IdentityEvidence | null;
  reasons: string[];
  values: Values;
  ctx: EventContext;
  swapCandidate?: SwapCandidate | null;
  secondOpinion?: number | null;
}): Explanation {
  const { routing, outputType, evidence: ev, reasons, values, ctx, swapCandidate, secondOpinion } = input;
  if (!ev) {
    const measured = PARAMS.filter((p) => values[p] !== null && values[p] !== undefined).map(
      (p) => `${NAMES[p][0]} ${floatText(values[p]!)}`,
    );
    const locked = routing === 'HARD_LOCK';
    return {
      observed_evidence: `First blood count for this patient: ${measured.join(', ') || 'no values'}.`,
      model_inference: locked
        ? `There is no earlier sample to compare with, and at least one value is impossible: ${reasons.join(' ')}`
        : 'Plausibility checks PASSED. There is no earlier sample yet, so this result cannot be ' +
          "checked for wrong blood in tube. It becomes the start of the patient's personal history.",
      clinical_guidance: locked
        ? 'HARD-LOCK REPORT. Check the analyser and the tube, then collect a new sample.'
        : 'Release with normal checks. If blood will be transfused, follow the two-sample rule: ' +
          'take a second sample at a separate time, by a separate draw, to confirm the blood group.',
    };
  }

  const strong: Param[] = [];
  const rows = (Object.entries(ev.per_parameter) as [Param, ParamEvidence][])
    .sort((a, b) => b[1].log10_lr - a[1].log10_lr)
    .map(([p, d]) => {
      const inside = d.expected_low <= d.observed && d.observed <= d.expected_high;
      if (d.log10_lr >= 1) strong.push(p);
      return (
        `${NAMES[p][0]}: ${fmt(d.observed)} ${NAMES[p][1]} ` +
        `(expected ${fmt(d.expected_low)}-${fmt(d.expected_high)}${inside ? ', inside' : ', OUTSIDE'})`
      );
    });
  const observed =
    `Compared with ${ev.sample_count} earlier sample(s); last one ${fixed(ev.days_since_last, 0)} day(s) before. ` +
    rows.join('; ') +
    '.';

  const context = [
    ...(ctx.transfusion ? ['recent transfusion'] : []),
    ...(ctx.pregnancy ? ['pregnancy'] : []),
    ...(ctx.flags ?? []).map((f) => f.replace(/_/g, ' ').toLowerCase()),
  ];
  const ctxText = context.length ? ` Recorded events taken into account: ${context.join(', ')}.` : '';

  const times = 10 ** ev.log10_lr;
  const ratio =
    ev.log10_lr < 0
      ? `about ${fixed(1 / times, 0, true)} times more likely to be this patient's own blood`
      : times < 1e9
        ? `about ${fixed(times, 0, true)} times more likely to come from another patient`
        : 'more than a billion times more likely to come from another patient';
  let inference = `The values are ${ratio}. ${reasons.join(' ')}${ctxText}`;
  if (strong.length) {
    const top = strong.slice(0, 3).map((p) => NAMES[p][0]);
    inference += ` Values pointing most to another person: ${top.join(', ')}.`;
    if (SLOW.some((p) => strong.includes(p))) {
      inference +=
        ' Red cell size values change only slowly (red cells live about 120 days), so a sudden ' +
        "change in them is a strong sign of a different person's blood.";
    }
  }
  if (secondOpinion !== null && secondOpinion !== undefined) {
    inference += ` Machine-learning second opinion: ${percent(secondOpinion, 0)} suspicious.`;
  }
  if (swapCandidate) {
    inference +=
      " This sample matches another patient's history much better " +
      `(sample reference ${swapCandidate.sample_ref_hex.slice(0, 10)}..., ` +
      `${swapCandidate.times_better} times better fit). A two-way tube swap is possible.`;
  }
  if (outputType === 'PRELIMINARY_LOW_CONFIDENCE') {
    inference += ' Only 1-2 earlier samples exist, so the expected ranges are wider.';
  }

  let guidance = "Release. The result fits this patient's own history.";
  if (routing === 'HARD_LOCK') {
    guidance =
      'HARD-LOCK REPORT. Do not release. Quarantine the tube, contact the ward, and collect a new ' +
      'sample with full patient identification at the bedside.' +
      (swapCandidate ? " Also hold the matching patient's sample from the same round." : '');
  } else if (routing === 'FLAG_FOR_REVIEW') {
    guidance =
      "REVIEW BEFORE RELEASE. A pathologist or senior scientist should check the patient's notes for " +
      'events not yet recorded (transfusion, bleeding, chemotherapy, infection). If none explains it, ' +
      'treat as suspected wrong blood in tube and redraw.';
  }
  return { observed_evidence: observed, model_inference: inference, clinical_guidance: guidance };
}

// ---------------------------------------------------------------- one call for everything

export interface CheckResult {
  routing: Routing | 'BASELINE_ESTABLISHED';
  reasons: string[];
  problems: string[];
  person: PersonModel | null;
  evidence: IdentityEvidence | null;
  second_opinion: number | null;
}

/** Full check of one sample against the patient's earlier samples. */
export function checkSample(
  values: Values,
  priors: PriorSample[],
  collectedAt: string | number,
  ctx: EventContext = {},
  isPediatric = false,
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): CheckResult {
  const flags = (ctx.flags ?? []).filter((f) => f in CLINICAL_FLAGS);
  const context = { ...ctx, flags };
  const problems = plausibilityProblems(values);
  const person = buildPersonModel(priors, collectedAt, isPediatric);
  if (!person) {
    return {
      routing: problems.length ? 'HARD_LOCK' : 'BASELINE_ESTABLISHED',
      reasons: problems.length ? ['Impossible value: ' + problems.join('; ')] : [],
      problems,
      person,
      evidence: null,
      second_opinion: null,
    };
  }
  const evidence = scoreIdentity(values, person, context, thresholds.prior_wbit);
  const second = secondOpinionProbability(evidenceFeatures(evidence, context));
  return { ...decide(evidence, thresholds, problems, second), problems, person, evidence, second_opinion: second };
}
