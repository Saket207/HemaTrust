/** State of the demo: kept in memory and copied to sessionStorage when the browser allows it. */
import type { Thresholds, Values } from './engine';
import type {
  ConfidenceLevel,
  OutsideReport,
  RoutingDecision,
  UserRole,
  VerificationOutputType,
} from '../types';

export interface DemoPatient {
  id: string;
  mrn: string;
  date_of_birth: string;
  sex: string;
  source: string;
  is_active: boolean;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface DemoReport extends Required<Values> {
  id: string;
  patient_id: string;
  analyzer_id: string | null;
  collected_at: string;
  received_at: string | null;
  source: string;
  status: 'ACTIVE' | 'ENTERED_IN_ERROR' | 'SUPERSEDED';
  recent_transfusion: boolean | null;
  transfusion_date: string | null;
  pregnancy_status: string;
  clinical_flags: string[] | null;
  age_at_collection_days: number | null;
  is_demo: boolean;
  created_at: string;
}

export interface DemoBaseline {
  id: string;
  patient_id: string;
  status: 'NOT_ESTABLISHED' | 'PARTIAL' | 'ESTABLISHED';
  confidence_level: ConfidenceLevel | null;
  sample_count: number;
  parameter_stats: Record<string, any> | null;
  is_stale: boolean;
}

export type Breakdown = Record<
  string,
  {
    current_value: number | null;
    baseline_mean: number | null;
    baseline_std: number | null;
    expected_low: number | null;
    expected_high: number | null;
    delta: number | null;
    z_score: number | null;
    percent_change: number | null;
    log10_lr: number | null;
  }
>;

export interface DemoVerification {
  id: string;
  report_id: string;
  patient_id: string;
  baseline_id: string | null;
  output_type: VerificationOutputType;
  routing_decision: RoutingDecision;
  consistency_score: number | null;
  rule_score: number | null;
  ml_score: number | null;
  confidence_level: ConfidenceLevel | null;
  parameter_breakdown: Breakdown;
  explanation: Record<string, any>;
  confound_factors: Record<string, any>;
  is_reviewed: boolean;
  reviewer_notes: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface DemoAudit {
  id: string;
  verification_id: string;
  report_id: string;
  patient_id: string;
  event_id_hex: string;
  sample_ref_hex: string;
  report_hash_hex: string;
  event_type: string;
  pathway: string;
  model_version: string;
  score: number | null;
  has_score: boolean;
  canonical_payload: Record<string, any>;
  status: 'PENDING' | 'SUBMITTED' | 'CONFIRMED' | 'FAILED' | 'RETRYING';
  tx_hash: string | null;
  block_number: number | null;
  network: string;
  contract_address: string | null;
  actor_address: string | null;
  actor_role: string;
  retry_count: number;
  error_message: string | null;
  notes: string | null;
  created_at: string;
  submitted_at: string | null;
  confirmed_at: string | null;
}

/** One entry of the simulated chain. Same fields as an event of the real contract. */
export interface DemoChainRecord {
  tx_hash: string;
  block_number: number;
  event_id: string;
  sample_ref: string;
  report_hash: string;
  event_type: string;
  model_version: string;
  score: number;
  has_score: boolean;
  pathway: string;
  actor: string;
  actor_role: string;
  notes: string;
  timestamp: number;
}

/** An old report from another lab. Kept apart from our own samples, so it can never join the baseline. */
export interface DemoOutside extends Omit<OutsideReport, 'values'> {
  values: Required<Values>;
  added_by: string;
}

export interface DemoState {
  stamp: string;
  outside: DemoOutside[];
  patients: DemoPatient[];
  reports: DemoReport[];
  verifications: DemoVerification[];
  baselines: DemoBaseline[];
  audits: DemoAudit[];
  chain: DemoChainRecord[];
  thresholds: Thresholds;
}

export interface DemoUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  wallet_address: string;
  permissions: string[];
}

const KEY = 'hematrust.demo.state';

/** Returns null when nothing is stored, or when it was made by an older version. */
export function readStored(stamp: string): DemoState | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(KEY) || 'null') as DemoState | null;
    return parsed && parsed.stamp === stamp ? parsed : null;
  } catch {
    return null; // storage is blocked in a sandboxed page: memory only
  }
}

export function writeStored(state: DemoState): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage blocked or full: the demo keeps working from memory */
  }
}

/** Random id. Works on plain http and in a sandbox, where crypto.randomUUID may be missing. */
export function newId(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
