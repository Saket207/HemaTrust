/**
 * The demo "server". It answers every request of services/api.ts inside the browser, with
 * the same paths, answers, permissions and error codes as backend/app/api/*.py.
 * Nothing leaves this page.
 */
import metrics from './data/metrics.json';
import { ApiError, Clinic, STATE_STAMP, emptyState, sampleRef } from './clinic';
import { CLINICAL_FLAGS, PARAMS, toMs, type Values } from './engine';
import { ks2samp } from './ksTest';
import { pyRound } from './pyFormat';
import { SCENARIOS, runScenario } from './scenarios';
import { seedPatients } from './seed';
import {
  readStored,
  writeStored,
  type DemoAudit,
  type DemoChainRecord,
  type DemoOutside,
  type DemoUser,
  type DemoVerification,
} from './store';
import type { UserRole } from '../types';

const DAY = 86_400_000;

// ---------------------------------------------------------------- demo users

const ROLE_WORDS: Record<UserRole, string> = {
  LAB_TECHNICIAN: 'a lab technician',
  PATHOLOGIST: 'a pathologist',
  ADMIN: 'the lab director',
};

/** Says in plain words who can do it. */
const denied = (permission: string) => {
  const who = (Object.keys(ROLE_WORDS) as UserRole[]).filter((r) => PERMISSIONS[r].includes(permission)).map((r) => ROLE_WORDS[r]);
  return `Only ${who.join(' or ')} can do this. Sign in with that role to go on.`;
};

const PERMISSIONS: Record<UserRole, string[]> = {
  LAB_TECHNICIAN: [
    'reports:read', 'reports:create', 'verification:view', 'patients:read', 'patients:create', 'audit:read',
  ],
  PATHOLOGIST: [
    'reports:read', 'reports:create', 'verification:view', 'verification:review', 'verification:override',
    'audit:read', 'audit:reconcile', 'audit:anchor', 'patients:read', 'patients:create',
  ],
  ADMIN: [
    'reports:read', 'reports:create', 'verification:view', 'verification:review', 'verification:override',
    'audit:read', 'audit:reconcile', 'audit:anchor', 'config:read', 'config:write', 'patients:read',
    'patients:create', 'demo:run',
  ],
};
/** Sign-in name, shown name, and the public test address the backend gives this demo account. */
const ACCOUNTS: Record<UserRole, [username: string, name: string, wallet: string]> = {
  LAB_TECHNICIAN: ['tech', 'Demo Lab Technician', '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC'],
  PATHOLOGIST: ['pathologist', 'Demo Pathologist', '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'],
  ADMIN: ['admin', 'Demo Lab Director', '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'],
};
const TOKEN_PREFIX = 'demo.';

function profile(role: UserRole): DemoUser {
  const [username, name, wallet] = ACCOUNTS[role];
  return {
    id: `demo-${username}`,
    name,
    email: `${username}@demo.invalid`,
    role,
    wallet_address: wallet,
    permissions: PERMISSIONS[role],
  };
}
const session = (role: UserRole) => ({
  access_token: TOKEN_PREFIX + role,
  token_type: 'bearer',
  user: profile(role),
});

// ---------------------------------------------------------------- state

let clinic: Clinic | null = null;

function freshClinic(): Clinic {
  const c = new Clinic(emptyState());
  seedPatients(c);
  return c;
}
function getClinic(): Clinic {
  if (!clinic) {
    const stored = readStored(STATE_STAMP);
    clinic = stored ? new Clinic(stored) : freshClinic();
    writeStored(clinic.state);
  }
  return clinic;
}
/** Put the demo back to its starting patients. */
export function resetDemo(): void {
  clinic = freshClinic();
  writeStored(clinic.state);
}

// ---------------------------------------------------------------- simulated chain, for web3Service

export const demoChain = {
  record(r: Omit<DemoChainRecord, 'tx_hash' | 'block_number' | 'timestamp'>): DemoChainRecord {
    const c = getClinic();
    const entry = c.chainRecord(r);
    writeStored(c.state);
    return entry;
  },
  find: (eventId: string): DemoChainRecord | undefined => getClinic().chainFind(eventId),
  findTransaction: (txHash: string): DemoChainRecord | undefined =>
    getClinic().state.chain.find((c) => c.tx_hash === txHash),
};

// ---------------------------------------------------------------- answers

const invalid = (field: string, msg: string) =>
  new ApiError(422, [{ type: 'value_error', loc: ['body', field], msg }]);

function auditView(a: DemoAudit) {
  const { canonical_payload: _hidden, ...rest } = a;
  return { ...rest, explorer_url: null }; // no block explorer: the chain is simulated
}

const isFirst = (v: DemoVerification) => v.output_type === 'BASELINE_ESTABLISHING';
const hasRecordedEvent = (v: DemoVerification) =>
  !!(v.confound_factors.has_transfusion || v.confound_factors.has_pregnancy || v.confound_factors.is_pediatric);

function queue(c: Clinic, unreviewedOnly: boolean, source: string, limit: number) {
  const { state } = c;
  const items = [...state.verifications]
    .reverse()
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((v) => {
      const patient = state.patients.find((p) => p.id === v.patient_id)!;
      const report = state.reports.find((r) => r.id === v.report_id)!;
      return {
        verification_id: v.id,
        report_id: v.report_id,
        patient_id: v.patient_id,
        patient_mrn: patient.mrn,
        patient_sex: patient.sex,
        output_type: v.output_type,
        routing_decision: v.routing_decision,
        consistency_score: v.consistency_score,
        confidence_level: v.confidence_level,
        has_score: v.consistency_score !== null,
        is_first_sample: isFirst(v),
        is_confound_present: hasRecordedEvent(v),
        is_stale: !!v.confidence_level && !!state.baselines.find((b) => b.id === v.baseline_id)?.is_stale,
        is_reviewed: v.is_reviewed,
        is_demo: patient.is_demo || report.is_demo,
        collected_at: report.collected_at,
        created_at: v.created_at,
        sample_ref_hex: sampleRef(v.patient_id, v.report_id),
        notes_summary: v.reviewer_notes || v.explanation.observed_evidence || null,
      };
    })
    .filter((i) => (!unreviewedOnly || !i.is_reviewed) && (source === 'ALL' || i.is_demo === (source === 'DEMO')))
    .slice(0, limit);
  const rank = (i: (typeof items)[number]) =>
    i.routing_decision === 'HARD_LOCK'
      ? 0
      : i.routing_decision === 'FLAG_FOR_REVIEW'
        ? 1
        : i.is_confound_present
          ? 2
          : i.is_first_sample
            ? 3
            : 4;
  return items.sort((a, b) => rank(a) - rank(b));
}

function caseDetail(c: Clinic, id: string) {
  const { state } = c;
  const v = c.verification(id);
  const patient = state.patients.find((p) => p.id === v.patient_id)!;
  const report = state.reports.find((r) => r.id === v.report_id)!;
  const base = state.baselines.find((b) => b.id === v.baseline_id) ?? null;
  const audit = state.audits.find((a) => a.verification_id === id) ?? null;
  const values = (r: typeof report) => ({
    id: r.id,
    ...Object.fromEntries(PARAMS.map((p) => [p, r[p]])),
    collected_at: r.collected_at,
  });
  const stat = (key: 'mean' | 'std') =>
    Object.fromEntries(Object.entries(base?.parameter_stats ?? {}).map(([p, s]) => [p, s[key]]));
  const uiState = isFirst(v)
    ? 'FIRST_TIME_ESTABLISHING'
    : hasRecordedEvent(v)
      ? 'CONFOUND_PRESENT'
      : base?.is_stale
        ? 'STALE_BASELINE'
        : v.output_type === 'PRELIMINARY_LOW_CONFIDENCE' || (base && base.sample_count < 3)
          ? 'SPARSE_LOW_CONFIDENCE'
          : v.routing_decision === 'HARD_LOCK' || v.routing_decision === 'FLAG_FOR_REVIEW'
            ? 'ESTABLISHED_MISMATCH'
            : 'ESTABLISHED_NORMAL';
  return {
    verification: v,
    patient: {
      id: patient.id,
      mrn: patient.mrn,
      date_of_birth: patient.date_of_birth,
      sex: patient.sex,
      source: patient.source,
      sample_ref: sampleRef(patient.id, report.id),
    },
    current_report: {
      ...values(report),
      recent_transfusion: report.recent_transfusion,
      transfusion_date: report.transfusion_date,
      pregnancy_status: report.pregnancy_status,
      clinical_flags: report.clinical_flags,
    },
    baseline: base && {
      id: base.id,
      sample_count: base.sample_count,
      status: base.status,
      confidence_level: base.confidence_level ?? 'LOW',
      is_stale: base.is_stale,
      parameter_stats: base.parameter_stats ?? {},
      means: stat('mean'),
      stds: stat('std'),
    },
    historical_reports: state.reports
      .filter((r) => r.patient_id === patient.id && toMs(r.collected_at) <= toMs(report.collected_at))
      .sort((a, b) => toMs(a.collected_at) - toMs(b.collected_at))
      .slice(0, 10)
      .map(values),
    audit_event: audit && {
      id: audit.id,
      event_id_hex: audit.event_id_hex,
      sample_ref_hex: audit.sample_ref_hex,
      report_hash_hex: audit.report_hash_hex,
      pathway: audit.pathway,
      status: audit.status,
      tx_hash: audit.tx_hash,
      block_number: audit.block_number,
      actor_role: audit.actor_role,
    },
    ui_state_category: uiState,
    ...v.explanation.outside,
  };
}

/** What happened in the demo lab. Unlike the real server this counts the made-up patients too. */
function liveOutcomes(c: Clinic) {
  const decisions: Record<string, number> = {};
  const outcomes = { CONFIRMED_WRONG_BLOOD: 0, CONFIRMED_GENUINE: 0, OVERRIDDEN: 0, ESCALATED: 0 };
  let checked = 0;
  let alarms = 0;
  for (const v of c.state.verifications) {
    const review = v.explanation.review_outcome;
    const before: string = review?.decision_before_review ?? v.routing_decision;
    if (review) outcomes[review.outcome as keyof typeof outcomes]++;
    decisions[before] = (decisions[before] ?? 0) + 1;
    if (isFirst(v)) continue;
    checked++;
    if (before === 'HARD_LOCK' || before === 'FLAG_FOR_REVIEW') alarms++;
  }
  const judged = outcomes.CONFIRMED_WRONG_BLOOD + outcomes.CONFIRMED_GENUINE;
  return {
    samples: c.state.verifications.length,
    checked_against_history: checked,
    decisions_before_review: decisions,
    alarms,
    alarm_rate: checked ? pyRound(alarms / checked, 4) : null,
    review_outcomes: outcomes,
    observed_ppv: judged ? pyRound(outcomes.CONFIRMED_WRONG_BLOOD / judged, 4) : null,
    note:
      'Demo: these are made-up patients, chosen to show every kind of decision, so the alarm rate is much ' +
      'higher than in a real lab.',
  };
}

/** Like the real server, this leaves out the made-up patients: they differ too much to show drift. */
function drift(c: Clinic, recentDays = 30) {
  const rows = c.state.reports.filter((r) => !r.is_demo);
  if (!rows.length) return [];
  const cut = Math.max(...rows.map((r) => toMs(r.collected_at))) - recentDays * DAY;
  const start = cut - 180 * DAY;
  return (['hemoglobin', 'mcv', 'mch', 'rdw', 'wbc', 'platelets'] as const).map((p) => {
    const known = rows.filter((r) => r[p] !== null);
    const recent = known.filter((r) => toMs(r.collected_at) > cut).map((r) => r[p]!);
    const ref = known
      .filter((r) => toMs(r.collected_at) <= cut && toMs(r.collected_at) > start)
      .map((r) => r[p]!);
    const parameter = p.toUpperCase();
    if (recent.length < 20 || ref.length < 20) {
      return { parameter, status: 'NOT_ENOUGH_DATA', recent_n: recent.length, reference_n: ref.length };
    }
    const { statistic, pvalue } = ks2samp(ref, recent);
    const status = pvalue < 0.01 ? 'DRIFT_DETECTED' : pvalue < 0.05 ? 'WARNING' : 'STABLE';
    const mean = (xs: number[]) => pyRound(xs.reduce((a, b) => a + b, 0) / xs.length, 2);
    return {
      parameter,
      reference_n: ref.length,
      recent_n: recent.length,
      baseline_mean: mean(ref),
      live_mean: mean(recent),
      ks_statistic: pyRound(statistic, 4),
      p_value: pyRound(pvalue, 4),
      drift_detected: status === 'DRIFT_DETECTED',
      status,
    };
  });
}

// ---------------------------------------------------------------- checks on what was typed in

function newPatient(c: Clinic, b: any) {
  // Without a number the clinic gives the next free one.
  if (b.mrn != null && (typeof b.mrn !== 'string' || !b.mrn || b.mrn.length > 50)) throw invalid('mrn', 'MRN must have 1 to 50 characters');
  if (Number.isNaN(Date.parse(b.date_of_birth))) throw invalid('date_of_birth', 'Input should be a valid date');
  if (!['MALE', 'FEMALE', 'UNKNOWN'].includes(b.sex)) throw invalid('sex', 'Unknown sex');
  if (b.source && !['LOCAL', 'TRANSFER', 'EXTERNAL'].includes(b.source)) throw invalid('source', 'Unknown source');
  return c.addPatient(b);
}

function newSample(c: Clinic, b: any) {
  const values: Values = {};
  for (const p of PARAMS) {
    if (b[p] === null || b[p] === undefined) continue;
    const v = typeof b[p] === 'string' && !b[p].trim() ? NaN : Number(b[p]);
    if (!Number.isFinite(v)) throw invalid(p, 'Input should be a valid number');
    values[p] = v;
  }
  const at = typeof b.collected_at === 'string' ? toMs(b.collected_at) : NaN;
  if (Number.isNaN(at)) throw invalid('collected_at', 'Input should be a valid date and time');
  if (at > Date.now() + 3_600_000) throw invalid('collected_at', 'Value error, collected_at is in the future');
  if (b.recent_transfusion === true && !b.transfusion_date) {
    throw invalid('transfusion_date', 'Value error, transfusion_date is required when recent_transfusion is True');
  }
  const flags = [...new Set<string>((b.clinical_flags ?? []).map((f: string) => f.trim().toUpperCase()))]
    .filter(Boolean)
    .sort();
  const unknown = flags.filter((f) => !(f in CLINICAL_FLAGS));
  if (unknown.length) throw invalid('clinical_flags', `Value error, Unknown clinical flag(s): ${unknown.join(', ')}`);
  const report = c.ingest(b.patient_id, new Date(at).toISOString(), values, {
    analyzer_id: b.analyzer_id ?? null,
    recent_transfusion: b.recent_transfusion ?? null,
    transfusion_date: b.transfusion_date ? String(b.transfusion_date).slice(0, 10) : null,
    pregnancy_status: b.pregnancy_status ?? 'UNKNOWN',
    clinical_flags: flags.length ? flags : null,
  });
  return { report, verification: c.verify(report.id) };
}

function outsideReport(c: Clinic, b: any, user: DemoUser) {
  const text = (key: string, name: string) => {
    const v = typeof b[key] === 'string' ? b[key].trim() : '';
    if (!v || v.length > 120) throw invalid(key, `${name} must have 1 to 120 characters`);
    return v;
  };
  const values: Values = {};
  for (const p of PARAMS) {
    if (b[p] === null || b[p] === undefined || b[p] === '') continue;
    const v = Number(b[p]);
    if (!Number.isFinite(v)) throw invalid(p, 'Input should be a valid number');
    values[p] = v;
  }
  if (!Object.keys(values).length) throw invalid('values', 'Type at least one blood value');
  const at = typeof b.collected_at === 'string' ? toMs(b.collected_at) : NaN;
  if (Number.isNaN(at)) throw invalid('collected_at', 'Input should be a valid date');
  if (at > Date.now()) throw invalid('collected_at', 'This date is in the future');
  const sha256 = b.document_sha256 ? String(b.document_sha256).toLowerCase() : null;
  if (sha256 && !/^[0-9a-f]{64}$/.test(sha256)) throw invalid('document_sha256', 'The file fingerprint has the wrong format');
  const input = {
    patient_id: b.patient_id,
    collected_at: new Date(at).toISOString(),
    lab: text('outside_lab_name', 'The lab name'),
    reportNo: text('outside_report_no', 'The report number'),
    sha256,
  };
  return outsideView(c.addOutside(input, values, user));
}

function confirmOutside(c: Clinic, id: string, b: any, user: DemoUser) {
  if (!['CONFIRMED', 'REJECTED'].includes(b.decision)) throw invalid('decision', 'Choose confirmed or rejected');
  if (b.decision === 'CONFIRMED' && !['PHONE', 'WEBSITE_OR_QR', 'PAPER_ORIGINAL'].includes(b.method)) {
    throw invalid('method', 'Choose how you checked the report');
  }
  return outsideView(c.confirmOutside(id, b.decision, b.method ?? null, user));
}

const outsideView = ({ added_by: _hidden, ...rest }: DemoOutside) => rest;

function setThresholds(c: Clinic, b: any, user: DemoUser) {
  const read = (key: string, low: number, high: number, open = false): number => {
    const v = b[key];
    const ok = typeof v === 'number' && Number.isFinite(v) && (open ? v > low && v < high : v >= low && v <= high);
    if (!ok) throw invalid(key, `Input should be a number between ${low} and ${high}`);
    return v;
  };
  const flag = read('flag_log10_lr', 0, 20);
  c.state.thresholds = {
    flag_log10_lr: flag,
    lock_log10_lr: Math.max(flag, read('lock_log10_lr', 0, 40)),
    second_opinion_flag: read('second_opinion_flag', 0, 1),
    prior_wbit: read('prior_wbit', 0, 0.1, true),
    source: `changed by ${user.name} on ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
  };
  return c.state.thresholds;
}

// ---------------------------------------------------------------- routes

interface Call {
  clinic: Clinic;
  user: DemoUser;
  body: any;
  query: URLSearchParams;
  /** Parts of the path caught by the route pattern. */
  id: string;
}
type Route = [method: string, path: RegExp, permission: string | null, answer: (c: Call) => unknown, status?: number];

const ROUTES: Route[] = [
  ['GET', /^\/auth\/me$/, null, ({ user }) => user],

  ['GET', /^\/patients\/$/, 'patients:read', ({ clinic: c, query }) => {
    const page = Math.max(1, Number(query.get('page')) || 1);
    const size = Math.min(100, Math.max(1, Number(query.get('page_size')) || 20));
    const search = (query.get('search') ?? '').trim().toLowerCase();
    const found = c.state.patients
      .filter((p) => p.is_active && p.mrn.toLowerCase().includes(search))
      .reverse()
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return { items: found.slice((page - 1) * size, page * size), total: found.length, page, page_size: size };
  }],
  ['POST', /^\/patients\/$/, 'patients:create', ({ clinic: c, body }) => newPatient(c, body), 201],

  ['POST', /^\/cbc-reports\/ingest-and-verify$/, 'reports:create', ({ clinic: c, body }) => newSample(c, body)],

  ['POST', /^\/outside-reports\/$/, 'reports:create', ({ clinic: c, body, user }) => outsideReport(c, body, user), 201],
  ['GET', /^\/outside-reports\/patient\/([^/]+)$/, 'patients:read', ({ clinic: c, id }) =>
    c.state.outside
      .filter((o) => o.patient_id === id)
      .sort((a, b) => toMs(b.collected_at) - toMs(a.collected_at))
      .map(outsideView)],
  ['POST', /^\/outside-reports\/([^/]+)\/confirm$/, 'reports:create', ({ clinic: c, id, body, user }) =>
    confirmOutside(c, id, body, user)],

  ['GET', /^\/verification\/queue$/, 'verification:view', ({ clinic: c, query }) =>
    queue(
      c,
      query.get('unreviewed_only') === 'true',
      (query.get('data_source') ?? 'ALL').toUpperCase(),
      Number(query.get('limit')) || 100,
    )],
  ['GET', /^\/verification\/([^/]+)\/case-detail$/, 'verification:view', ({ clinic: c, id }) => caseDetail(c, id)],
  ['POST', /^\/verification\/([^/]+)\/action$/, 'verification:review', ({ clinic: c, id, body, user }) => {
    const reason = String(body.reason ?? '');
    if (reason.length < 5 || reason.length > 1000) throw invalid('reason', 'The reason must have 5 to 1000 characters');
    return c.review(id, body.action, reason, user.name, body.actor_address || user.wallet_address);
  }],

  ['GET', /^\/audit\/records$/, 'audit:read', ({ clinic: c, query }) =>
    [...c.state.audits]
      .reverse()
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, Number(query.get('limit')) || 50)
      .map(auditView)],
  ['POST', /^\/audit\/retry-pending$/, 'audit:anchor', ({ clinic: c }) => c.retryPending()],
  ['POST', /^\/audit\/([^/]+)\/reconcile$/, 'audit:reconcile', ({ clinic: c, id }) => c.reconcile(id)],
  ['POST', /^\/audit\/([^/]+)\/anchor$/, 'audit:anchor', ({ clinic: c, id, body }) =>
    auditView(c.anchor(id, body.tx_hash, body.actor_address))],
  ['POST', /^\/audit\/([^/]+)\/tamper-simulate$/, 'config:write', ({ clinic: c, id }) => c.tamper(id)],
  ['POST', /^\/audit\/([^/]+)\/record-mismatch$/, 'audit:reconcile', ({ clinic: c, id, body }) =>
    auditView(c.recordMismatch(id, body.on_chain_hash, body.calculated_hash, body.notes))],

  ['GET', /^\/config\/thresholds$/, 'config:read', ({ clinic: c }) => c.state.thresholds],
  ['PUT', /^\/config\/thresholds$/, 'config:write', ({ clinic: c, body, user }) => setThresholds(c, body, user)],

  ['GET', /^\/demo\/scenarios$/, 'verification:view', () => SCENARIOS],
  ['POST', /^\/demo\/run\/([^/]+)$/, 'demo:run', ({ clinic: c, id }) => runScenario(c, id)],
  ['POST', /^\/dev\/clear-demo$/, 'config:write', ({ clinic: c }) => ({
    status: 'cleared',
    demo_patients_deleted: c.clearDemo(),
  })],

  ['GET', /^\/ml\/metrics$/, 'verification:view', () => ({
    ...metrics,
    limitations_note:
      'Measured on a simulated stress-test cohort, not on real patients. Not cleared by FDA, CE-IVD or CDSCO. ' +
      'Every alarm needs a human reviewer.',
  })],
  ['GET', /^\/ml\/live$/, 'verification:view', ({ clinic: c }) => liveOutcomes(c)],
  ['GET', /^\/ml\/drift$/, 'verification:view', ({ clinic: c, query }) =>
    drift(c, Number(query.get('recent_days')) || 30)],
];

function answer(method: string, url: URL, init?: RequestInit): { status: number; body: unknown } {
  if (url.pathname === '/health') {
    return { status: 200, body: { status: 'healthy', version: '0.1.0', environment: 'demo' } };
  }
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};

  if (method === 'POST' && path === '/auth/login') {
    const role = (Object.keys(ACCOUNTS) as UserRole[]).find(
      (r) => ACCOUNTS[r][0] === String(body.username ?? '').trim().toLowerCase(),
    );
    if (!role) throw new ApiError(401, 'Demo sign-in names are: tech, pathologist, admin. Any password works.');
    return { status: 200, body: session(role) };
  }
  if (method === 'POST' && path === '/auth/demo') {
    if (!(body.role in ACCOUNTS)) throw invalid('role', 'Unknown role');
    if (!getClinic().state.patients.length) resetDemo(); // the made-up patients were cleared: bring them back
    return { status: 200, body: session(body.role) };
  }

  const token = new Headers(init?.headers).get('Authorization')?.replace(/^Bearer /, '') ?? '';
  const role = token.startsWith(TOKEN_PREFIX) ? (token.slice(TOKEN_PREFIX.length) as UserRole) : null;
  if (!role || !(role in ACCOUNTS)) throw new ApiError(401, 'Login required');
  const user = profile(role);

  for (const [verb, pattern, permission, handler, status = 200] of ROUTES) {
    const hit = verb === method ? pattern.exec(path) : null;
    if (!hit) continue;
    if (permission && !user.permissions.includes(permission)) {
      throw new ApiError(403, denied(permission));
    }
    const c = getClinic();
    const result = handler({ clinic: c, user, body, query: url.searchParams, id: decodeURIComponent(hit[1] ?? '') });
    if (method !== 'GET') writeStored(c.state);
    return { status, body: result };
  }
  throw new ApiError(404, 'Not Found');
}

/** Same use as window.fetch, but answered here. */
export async function handleDemoRequest(input: string, init?: RequestInit): Promise<Response> {
  let out: { status: number; body: unknown };
  try {
    out = answer((init?.method ?? 'GET').toUpperCase(), new URL(input, 'http://demo.invalid'), init);
  } catch (e) {
    if (!(e instanceof ApiError)) console.error('Demo server error:', e);
    out =
      e instanceof ApiError
        ? { status: e.status, body: { detail: e.detail } }
        : { status: 500, body: { detail: 'The demo could not answer this request' } };
  }
  return new Response(JSON.stringify(out.body), {
    status: out.status,
    headers: { 'Content-Type': 'application/json' },
  });
}
