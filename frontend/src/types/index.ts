export type UserRole = 'LAB_TECHNICIAN' | 'PATHOLOGIST' | 'ADMIN';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  wallet_address?: string;
  permissions: string[];
}

export type RoutingDecision = 'PROCEED' | 'FLAG_FOR_REVIEW' | 'HARD_LOCK' | 'BASELINE_ESTABLISHED';
export type VerificationOutputType =
  | 'BASELINE_ESTABLISHING'
  | 'PRELIMINARY_LOW_CONFIDENCE'
  | 'ESTABLISHED_BASELINE_VERIFICATION'
  | 'CONFOUND_ADJUSTED_VERIFICATION';

export type ConfidenceLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export type UIStateCategory =
  | 'ESTABLISHED_NORMAL'
  | 'ESTABLISHED_MISMATCH'
  | 'FIRST_TIME_ESTABLISHING'
  | 'SPARSE_LOW_CONFIDENCE'
  | 'CONFOUND_PRESENT'
  | 'STALE_BASELINE'
  | 'EXTERNAL_TRANSFER';

export type DataSourceFilter = 'ALL' | 'LIVE' | 'DEMO';

export interface VerificationQueueItem {
  verification_id: string;
  report_id: string;
  patient_id: string;
  patient_mrn: string;
  patient_sex: string;
  output_type: VerificationOutputType;
  routing_decision: RoutingDecision;
  consistency_score: number | null;
  confidence_level: ConfidenceLevel | null;
  has_score: boolean;
  is_first_sample: boolean;
  is_confound_present: boolean;
  is_stale: boolean;
  is_reviewed: boolean;
  is_demo: boolean;
  collected_at: string;
  created_at: string;
  sample_ref_hex: string;
  notes_summary?: string;
}

export interface PatientOption {
  id: string;
  mrn: string;
  date_of_birth: string;
  sex: string;
  source: string;
  is_demo: boolean;
}

export interface NewPatientFormData {
  /** Leave out: the system gives the next free number */
  mrn?: string;
  date_of_birth: string;
  sex: 'FEMALE' | 'MALE' | 'UNKNOWN';
  source: 'LOCAL' | 'TRANSFER' | 'EXTERNAL';
}

export interface NewSampleFormData {
  patient_id: string;
  collected_at: string;
  analyzer_id?: string;
  hemoglobin: number;
  rbc: number;
  mcv: number;
  mch?: number;
  rdw: number;
  wbc: number;
  platelets: number;
  recent_transfusion?: boolean;
  transfusion_date?: string;
  pregnancy_status?: 'NOT_APPLICABLE' | 'NOT_PREGNANT' | 'PREGNANT' | 'UNKNOWN';
  clinical_flags?: string[];
}

export interface CBCReportData {
  id: string;
  hemoglobin: number;
  rbc: number;
  mcv: number;
  mch: number;
  rdw: number;
  wbc: number;
  platelets: number;
  collected_at: string;
  recent_transfusion?: boolean;
  transfusion_date?: string;
  pregnancy_status?: string;
  clinical_flags?: string[];
}

export interface BiologicalBaselineData {
  id: string;
  sample_count: number;
  status: string;
  confidence_level: ConfidenceLevel;
  is_stale: boolean;
  parameter_stats: Record<string, any>;
  means: Record<string, number | null>;
  stds: Record<string, number | null>;
}

export interface VerificationData {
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
  parameter_breakdown?: Record<string, {
    delta?: number;
    z_score?: number;
    percent_change?: number;
    baseline_mean?: number;
    current_value?: number;
    expected_low?: number;
    expected_high?: number;
    log10_lr?: number;
  }>;
  explanation?: {
    observed_evidence?: string;
    model_inference?: string;
    clinical_guidance?: string;
    evidence?: {
      engine_version?: string;
      prior_samples_used?: number;
      decision_reasons?: string[];
      plausibility_problems?: string[];
      second_opinion_probability?: number | null;
      identity?: { log10_lr?: number; wbit_probability?: number; days_since_last?: number | null } | null;
      swap_candidate?: { sample_ref_hex?: string; log10_gain?: number; times_better?: string } | null;
    };
    review_outcome?: string;
  };
  confound_factors?: Record<string, any>;
  is_reviewed: boolean;
  reviewer_notes?: string;
  reviewed_at?: string;
  created_at: string;
}

export interface BlockchainAuditEventData {
  id: string;
  event_id_hex: string;
  sample_ref_hex: string;
  report_hash_hex: string;
  pathway: string;
  status: string;
  tx_hash?: string;
  block_number?: number;
  actor_role: string;
}

export interface CaseDetailData {
  verification: VerificationData;
  patient: {
    id: string;
    mrn: string;
    date_of_birth: string;
    sex: string;
    source: string;
    sample_ref: string;
  };
  current_report: CBCReportData;
  baseline: BiologicalBaselineData | null;
  historical_reports: CBCReportData[];
  audit_event: BlockchainAuditEventData | null;
  ui_state_category: UIStateCategory;
  /** Where the history of this check came from. */
  history_basis?: 'NONE' | 'IN_HOUSE' | 'OUTSIDE_ONLY' | 'MIXED';
  outside_reports_used?: number;
  /** An outside report can raise a warning. A fit never clears a tube. */
  outside_result?: 'FITS' | 'DOES_NOT_FIT' | null;
}

export type OutsideStatus = 'UNCONFIRMED' | 'CONFIRMED' | 'REJECTED';
export type OutsideConfirmMethod = 'PHONE' | 'WEBSITE_OR_QR' | 'PAPER_ORIGINAL';

/** An old blood count from another lab. The file itself stays on the user's computer: only its hash is sent. */
export interface OutsideReport {
  id: string;
  patient_id: string;
  collected_at: string;
  outside_lab_name: string;
  outside_report_no: string;
  document_sha256: string | null;
  outside_status: OutsideStatus;
  added_by_name: string;
  confirmed_by_name: string | null;
  confirmed_at: string | null;
  confirm_method: OutsideConfirmMethod | null;
  /** Plain warnings, for example "Does not fit the other reports of this patient." */
  flags: string[];
  values: Record<string, number | null>;
  created_at: string;
}

export interface OutsideReportInput {
  patient_id: string;
  collected_at: string;
  outside_lab_name: string;
  outside_report_no: string;
  document_sha256?: string | null;
  hemoglobin?: number | null;
  rbc?: number | null;
  mcv?: number | null;
  mch?: number | null;
  rdw?: number | null;
  wbc?: number | null;
  platelets?: number | null;
}

export interface AuditRecordItem {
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
  status: string;
  tx_hash?: string;
  block_number?: number;
  network: string;
  contract_address?: string;
  actor_address?: string;
  actor_role: string;
  notes?: string;
  created_at: string;
  explorer_url?: string;
}

export interface ReconciliationResult {
  audit_id: string;
  event_id: string;
  status: 'VERIFIED' | 'TAMPER_DETECTED';
  matches: boolean;
  on_chain_hash: string;
  recomputed_hash: string;
  checked_at: string;
  message: string;
  /** "chain" only when the hash was really read from the contract. */
  checked_against?: 'chain' | 'database';
}

export interface DemoScenarioMeta {
  id: string;
  title: string;
  category: string;
  description: string;
  badge_color: string;
}

export interface DemoRunResult {
  scenario: string;
  patient_mrn: string;
  verification_id: string;
  decision: string;
  consistency_score?: number | null;
  output_type?: string;
  summary: string;
  action?: string;
  new_decision?: string;
  on_chain_event?: string;
  explanation?: Record<string, string>;
  confound_factors?: Record<string, any>;
}

export interface CohortMetric {
  cohort_name: string;
  sample_size: number;
  true_positives: number;
  false_positives: number;
  true_negatives: number;
  false_negatives: number;
  precision: number;
  recall: number;
  f1_score: number;
  auroc: number;
  false_positive_rate: number;
}

export interface ParameterDriftResult {
  parameter: string;
  baseline_mean: number;
  baseline_std: number;
  live_mean: number;
  live_std: number;
  ks_statistic: number;
  p_value: number;
  drift_detected: boolean;
  status: 'STABLE' | 'WARNING' | 'DRIFT_DETECTED';
}

export interface ModelMetricsResponse {
  evaluation_dataset: string;
  model_version: string;
  rule_engine_version: string;
  cohorts: CohortMetric[];
  limitations_note: string;
}

export interface ThresholdConfig {
  flag_log10_lr: number;
  lock_log10_lr: number;
  second_opinion_flag: number;
  prior_wbit: number;
  source?: string;
}
