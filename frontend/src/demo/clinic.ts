/**
 * The clinical side of the demo: samples, checks, reviews and the audit trail.
 * Follows backend/app/services/*.py step by step, with an in-memory state in place of the database.
 */
import {
  CLINICAL_FLAGS,
  DEFAULT_THRESHOLDS,
  PARAMS,
  SECOND_OPINION_VERSION,
  buildPersonModel,
  checkSample,
  evidenceToDict,
  explain,
  plausibilityProblems,
  samePersonLoglik,
  scoreIdentity,
  toMs,
  type EventContext,
  type SwapCandidate,
  type Values,
} from './engine';
import { DEMO_CHAIN_NAME, DEMO_CONTRACT_ADDRESS, DEMO_SYSTEM_ADDRESS } from './isDemo';
import { fixed, pyRound } from './pyFormat';
import {
  newId,
  type Breakdown,
  type DemoAudit,
  type DemoBaseline,
  type DemoChainRecord,
  type DemoOutside,
  type DemoPatient,
  type DemoReport,
  type DemoState,
  type DemoVerification,
} from './store';
import type { OutsideConfirmMethod } from '../types';
import { canonicalizeJson, computeSha256 } from '../utils/canonicalHash';

const DAY = 86_400_000;
export const ENGINE_VERSION = 'identity-lr-v3.0';
/** From this many of our own samples on, outside reports are not used any more. */
export const OWN_SAMPLES_ENOUGH = 3;
export const MODEL_VERSION = `${ENGINE_VERSION}+${SECOND_OPINION_VERSION}`;

/** A clear "no" with the same status code the real API would give. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: unknown,
  ) {
    super(typeof detail === 'string' ? detail : JSON.stringify(detail));
  }
}

export class Clinic {
  /** The demo can write its starting cases "in the past" by moving this clock. */
  clock: () => number = () => Date.now();

  constructor(readonly state: DemoState) {}

  private nowIso(): string {
    return new Date(this.clock()).toISOString();
  }

  // -------------------------------------------------------------- patients and samples

  /** HT-000001, HT-000002, ... Patients are never deleted, so no number comes twice. */
  private nextPatientNumber(): string {
    const used = this.state.patients.map((p) => Number(/^HT-(\d+)$/.exec(p.mrn)?.[1] ?? 0));
    return `HT-${String(Math.max(0, ...used) + 1).padStart(6, '0')}`;
  }

  addPatient(data: {
    mrn?: string | null;
    date_of_birth: string;
    sex: string;
    source?: string;
    is_demo?: boolean;
  }): DemoPatient {
    const mrn = data.mrn ?? this.nextPatientNumber();
    if (this.state.patients.some((p) => p.mrn === mrn)) {
      throw new ApiError(409, `Patient with MRN '${mrn}' already exists`);
    }
    const now = this.nowIso();
    const patient: DemoPatient = {
      id: newId(),
      mrn,
      date_of_birth: data.date_of_birth.slice(0, 10),
      sex: data.sex,
      source: data.source ?? 'LOCAL',
      is_active: true,
      is_demo: data.is_demo ?? false,
      created_at: now,
      updated_at: now,
    };
    this.state.patients.push(patient);
    return patient;
  }

  patient(id: string): DemoPatient {
    const p = this.state.patients.find((x) => x.id === id);
    if (!p) throw new ApiError(400, `Patient with id '${id}' not found`);
    return p;
  }

  addReport(patientId: string, collectedAt: string, values: Values, extra: Partial<DemoReport> = {}): DemoReport {
    const patient = this.patient(patientId);
    const v = Object.fromEntries(PARAMS.map((p) => [p, values[p] ?? null])) as Required<Values>;
    if (v.mch === null && v.hemoglobin !== null && v.rbc !== null && v.rbc > 0) {
      v.mch = pyRound((v.hemoglobin * 10) / v.rbc, 2);
    }
    const report: DemoReport = {
      ...v,
      id: newId(),
      patient_id: patientId,
      analyzer_id: null,
      collected_at: new Date(toMs(collectedAt)).toISOString(),
      received_at: null,
      source: 'ANALYZER',
      status: 'ACTIVE',
      recent_transfusion: null,
      transfusion_date: null,
      pregnancy_status: 'UNKNOWN',
      clinical_flags: null,
      created_at: this.nowIso(),
      ...extra,
      age_at_collection_days: Math.floor(
        (Date.parse(collectedAt.slice(0, 10)) - Date.parse(patient.date_of_birth)) / DAY,
      ),
      is_demo: !!extra.is_demo || patient.is_demo,
    };
    this.state.reports.push(report);
    return report;
  }

  /**
   * Samples that may be used as the patient's own history: not entered in error, and
   * not locked or waiting for review. A wrong-blood sample never becomes "normal".
   */
  private trusted(patientId: string, before = Infinity, excludeId = ''): DemoReport[] {
    const doubtful = new Set(
      this.state.verifications
        .filter((v) => v.routing_decision === 'HARD_LOCK' || v.routing_decision === 'FLAG_FOR_REVIEW')
        .map((v) => v.report_id),
    );
    return this.state.reports
      .filter(
        (r) =>
          r.patient_id === patientId &&
          r.status === 'ACTIVE' &&
          !doubtful.has(r.id) &&
          r.id !== excludeId &&
          toMs(r.collected_at) < before,
      )
      .sort((a, b) => toMs(a.collected_at) - toMs(b.collected_at));
  }

  // -------------------------------------------------------------- stored baseline

  recomputeBaseline(patientId: string): DemoBaseline {
    const reports = this.trusted(patientId);
    const n = reports.length;
    const times = reports.map((r) => toMs(r.collected_at));
    const newest = times[n - 1];
    const isStale = n > 0 && Math.floor((this.clock() - newest) / DAY) > 730;
    let confidence: DemoBaseline['confidence_level'] = n === 0 ? null : n < 3 ? 'LOW' : 'MEDIUM';
    if (n >= 6 && Math.floor((newest - times[0]) / DAY) >= 90) confidence = 'HIGH';
    if (isStale && n >= 3) confidence = confidence === 'HIGH' ? 'MEDIUM' : 'LOW';

    let base = this.state.baselines.find((b) => b.patient_id === patientId);
    if (!base) {
      base = { id: newId(), patient_id: patientId } as DemoBaseline;
      this.state.baselines.push(base);
    }
    return Object.assign(base, {
      status: n < 1 ? 'NOT_ESTABLISHED' : n < 3 ? 'PARTIAL' : 'ESTABLISHED',
      confidence_level: confidence,
      sample_count: n,
      parameter_stats: n ? parameterStats(reports) : null,
      is_stale: isStale,
    } satisfies Partial<DemoBaseline>);
  }

  // -------------------------------------------------------------- old reports from another lab

  /** Add a report another lab made. It waits as UNCONFIRMED until a second person checks it. */
  addOutside(
    b: { patient_id: string; collected_at: string; lab: string; reportNo: string; sha256: string | null },
    typed: Values,
    user: { id: string; name: string },
  ): DemoOutside {
    const patient = this.patient(b.patient_id);
    const values = Object.fromEntries(PARAMS.map((p) => [p, typed[p] ?? null])) as Required<Values>;
    if (values.mch === null && values.hemoglobin !== null && values.rbc) {
      values.mch = pyRound((values.hemoglobin * 10) / values.rbc, 2);
    }
    const at = toMs(b.collected_at);
    const problems = plausibilityProblems(values);
    if (problems.length) throw new ApiError(422, `Not possible for a living person: ${problems.join('; ')}`);
    if (at < Date.parse(patient.date_of_birth)) throw new ApiError(422, 'This date is before the patient was born.');

    const same = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase();
    const copy = (o: DemoOutside) =>
      (same(o.outside_lab_name, b.lab) && same(o.outside_report_no, b.reportNo)) ||
      (!!b.sha256 && o.document_sha256 === b.sha256);
    const sameValues = (o: DemoOutside) =>
      toMs(o.collected_at) === at && PARAMS.every((p) => o.values[p] === values[p]);
    const mine = this.state.outside.filter((o) => o.patient_id === patient.id);
    if (mine.some((o) => copy(o) || sameValues(o))) throw new ApiError(409, 'This report was already added for this patient.');

    const flags: string[] = [];
    if (this.state.outside.some((o) => o.patient_id !== patient.id && copy(o))) {
      flags.push('The same report or file was already used for another patient.');
    }
    if (!this.fitsOthers(patient, at, values)) flags.push('It does not fit the other reports of this patient.');
    if (this.clock() - at > 730 * DAY) flags.push('It is more than 2 years old.');

    const report: DemoOutside = {
      id: newId(),
      patient_id: patient.id,
      collected_at: new Date(at).toISOString(),
      outside_lab_name: b.lab.trim(),
      outside_report_no: b.reportNo.trim(),
      document_sha256: b.sha256,
      outside_status: 'UNCONFIRMED',
      added_by: user.id,
      added_by_name: user.name,
      confirmed_by_name: null,
      confirmed_at: null,
      confirm_method: null,
      flags,
      values,
      created_at: this.nowIso(),
    };
    this.state.outside.push(report);
    this.auditOutside(report, 'OUTSIDE_REPORT_ADDED');
    return report;
  }

  /** Compare with the nearest reports before and after it. */
  private fitsOthers(patient: DemoPatient, at: number, values: Required<Values>): boolean {
    const known = [
      ...this.priors(this.trusted(patient.id)),
      ...this.usableOutside(patient.id).map((o) => ({ collected_at: o.collected_at, values: o.values as Values })),
    ].sort((a, b) => toMs(a.collected_at) - toMs(b.collected_at));
    const fits = (v: Values, priors: typeof known, when: string) =>
      checkSample(v, priors, when, {}, this.isChild(patient, when), this.state.thresholds).routing === 'PROCEED';
    const when = new Date(at).toISOString();
    const before = known.filter((k) => toMs(k.collected_at) < at);
    const after = known.find((k) => toMs(k.collected_at) > at);
    return (
      (!before.length || fits(values, before, when)) &&
      (!after || fits(after.values, [{ collected_at: when, values }], after.collected_at))
    );
  }

  private usableOutside = (patientId: string, before = Infinity): DemoOutside[] =>
    this.state.outside
      .filter((o) => o.patient_id === patientId && o.outside_status !== 'REJECTED' && toMs(o.collected_at) < before)
      .sort((a, b) => toMs(a.collected_at) - toMs(b.collected_at));

  confirmOutside(
    id: string,
    decision: 'CONFIRMED' | 'REJECTED',
    method: OutsideConfirmMethod | null,
    user: { id: string; name: string },
  ): DemoOutside {
    const o = this.state.outside.find((x) => x.id === id);
    if (!o) throw new ApiError(404, 'Outside report not found');
    if (o.outside_status !== 'UNCONFIRMED') throw new ApiError(409, 'This report was already checked.');
    if (o.added_by === user.id) {
      throw new ApiError(403, 'You added this report, so another person must check it.');
    }
    Object.assign(o, {
      outside_status: decision,
      confirmed_by_name: user.name,
      confirmed_at: this.nowIso(),
      confirm_method: decision === 'CONFIRMED' ? method : null,
    } satisfies Partial<DemoOutside>);
    this.auditOutside(o, decision === 'CONFIRMED' ? 'OUTSIDE_REPORT_CONFIRMED' : 'OUTSIDE_REPORT_REJECTED');
    return o;
  }

  /** Only fingerprints go on the chain: no lab name, no report number, nothing about the patient. */
  private auditOutside(o: DemoOutside, eventType: string): void {
    const { id, patient_id, added_by: _by, added_by_name: _name, ...content } = o;
    const audit = this.addAudit({
      verification: { id: '', report_id: id, patient_id },
      eventId: computeSha256(`HEMATRUST_EVENT:${id}:${eventType}`),
      eventType,
      pathway: eventType,
      modelVersion: 'OUTSIDE_REPORT',
      score: null,
      actorRole: 'SYSTEM_WORKER',
      actorAddress: DEMO_SYSTEM_ADDRESS,
      payloadNotes: `Report fingerprint: ${hashPayload(content as unknown as Record<string, unknown>)}`,
      payloadExtra: { document_sha256: o.document_sha256 },
    });
    this.confirm(audit, this.writeToChain(audit, DEMO_SYSTEM_ADDRESS));
  }

  // -------------------------------------------------------------- the identity check

  private values = (r: DemoReport): Values => Object.fromEntries(PARAMS.map((p) => [p, r[p]]));
  private isChild = (p: DemoPatient, at: string): boolean =>
    (Date.parse(at.slice(0, 10)) - Date.parse(p.date_of_birth)) / DAY / 365.25 < 14;
  private priors = (reports: DemoReport[]) =>
    reports.map((r) => ({ collected_at: r.collected_at, values: this.values(r) }));

  /** Another patient, bled within 36 hours, whose own history fits this sample much better. */
  private findSwapCandidate(report: DemoReport, ownLoglik: number): SwapCandidate | null {
    const at = toMs(report.collected_at);
    const seen = new Set<string>();
    let best: SwapCandidate | null = null;
    for (const other of this.state.reports) {
      if (
        other.patient_id === report.patient_id ||
        other.is_demo !== report.is_demo ||
        Math.abs(toMs(other.collected_at) - at) > 36 * 3_600_000 ||
        seen.has(other.patient_id)
      ) {
        continue;
      }
      seen.add(other.patient_id);
      const child = this.isChild(this.patient(other.patient_id), report.collected_at);
      const model = buildPersonModel(this.priors(this.trusted(other.patient_id, at, other.id)), at, child);
      if (!model || model.sample_count < 2) continue;
      const { loglik, names } = samePersonLoglik(this.values(report), model);
      if (names.length < 3) continue;
      const gain = (loglik - ownLoglik) / Math.log(10);
      // The values must really look like this other patient's blood.
      if (scoreIdentity(this.values(report), model).log10_lr >= 0) continue;
      if (gain >= 3 && (!best || gain > best.log10_gain)) {
        best = {
          sample_ref_hex: sampleRef(other.patient_id, other.id),
          log10_gain: pyRound(gain, 2),
          times_better: gain >= 9 ? 'more than a billion' : fixed(10 ** gain, 0, true),
          candidate_report_id: other.id,
        };
      }
    }
    return best;
  }

  /** Run the identity check on one sample, store the decision and write its audit record. */
  verify(reportId: string): DemoVerification {
    const report = this.state.reports.find((r) => r.id === reportId);
    if (!report) throw new ApiError(404, `CBC report '${reportId}' not found`);
    const patient = this.patient(report.patient_id);
    const baseline = this.state.baselines.find((b) => b.patient_id === patient.id);
    const thresholds = this.state.thresholds;
    const values = this.values(report);
    const flags = (report.clinical_flags ?? []).filter((f) => f in CLINICAL_FLAGS);
    const ctx: EventContext = {
      transfusion: !!report.recent_transfusion,
      pregnancy: report.pregnancy_status === 'PREGNANT',
      flags,
    };
    const child = this.isChild(patient, report.collected_at);
    const history = this.trusted(patient.id, toMs(report.collected_at), report.id);

    const check = checkSample(values, this.priors(history), report.collected_at, ctx, child, thresholds);
    const { evidence, person, reasons, problems, second_opinion: second } = check;
    const nPrior = person ? history.length : 0;

    // Old reports from another lab: they may raise a warning, but they never clear a tube.
    const outside = history.length < OWN_SAMPLES_ENOUGH ? this.usableOutside(patient.id, toMs(report.collected_at)) : [];
    const outsideResult: 'FITS' | 'DOES_NOT_FIT' | null = !outside.length
      ? null
      : checkSample(
            values,
            [...outside.map((o) => ({ collected_at: o.collected_at, values: o.values as Values })), ...this.priors(history)].sort(
              (a, b) => toMs(a.collected_at) - toMs(b.collected_at),
            ),
            report.collected_at,
            ctx,
            child,
            thresholds,
          ).routing === 'PROCEED'
        ? 'FITS'
        : 'DOES_NOT_FIT';
    const routing: typeof check.routing =
      outsideResult === 'DOES_NOT_FIT' && check.routing !== 'HARD_LOCK' ? 'FLAG_FOR_REVIEW' : check.routing;
    const hasEvent = ctx.transfusion || ctx.pregnancy || child || flags.length > 0;
    const outputType: DemoVerification['output_type'] =
      nPrior === 0
        ? 'BASELINE_ESTABLISHING'
        : nPrior <= 2
          ? 'PRELIMINARY_LOW_CONFIDENCE'
          : hasEvent
            ? 'CONFOUND_ADJUSTED_VERIFICATION'
            : 'ESTABLISHED_BASELINE_VERIFICATION';

    const swapCandidate =
      person && check.routing !== 'PROCEED' && problems.length === 0
        ? this.findSwapCandidate(report, samePersonLoglik(values, person, ctx).loglik)
        : null;
    const score = evidence ? pyRound(100 * (1 - evidence.wbit_probability), 2) : null;

    const verification: DemoVerification = {
      id: newId(),
      report_id: report.id,
      patient_id: patient.id,
      baseline_id: baseline?.id ?? null,
      output_type: outputType,
      routing_decision: routing,
      consistency_score: score,
      rule_score: score,
      ml_score: second === null ? null : pyRound(100 * (1 - second), 1),
      confidence_level: baseline?.confidence_level ?? null,
      parameter_breakdown: breakdown(values, evidence),
      explanation: {
        ...withOutside(
          explain({
            routing: check.routing, outputType, evidence, reasons, values, ctx, swapCandidate, secondOpinion: second,
          }),
          outsideResult,
        ),
        outside: {
          history_basis: outside.length ? (nPrior ? 'MIXED' : 'OUTSIDE_ONLY') : nPrior ? 'IN_HOUSE' : 'NONE',
          outside_reports_used: outside.length,
          outside_result: outsideResult,
        },
        evidence: {
          engine_version: MODEL_VERSION,
          prior_samples_used: nPrior,
          decision_reasons: reasons,
          plausibility_problems: problems,
          thresholds: {
            flag_log10_lr: thresholds.flag_log10_lr,
            lock_log10_lr: thresholds.lock_log10_lr,
            second_opinion_flag: thresholds.second_opinion_flag,
            prior_wbit: thresholds.prior_wbit,
          },
          identity: evidence ? evidenceToDict(evidence) : null,
          second_opinion_probability: second === null ? null : pyRound(second, 4),
          swap_candidate: swapCandidate,
        },
      },
      confound_factors: {
        has_transfusion: ctx.transfusion,
        has_pregnancy: ctx.pregnancy,
        is_pediatric: child,
        clinical_flags: flags,
        is_stale_baseline: baseline?.is_stale ?? false,
        notes: evidence?.components_used ?? [],
      },
      is_reviewed: false,
      reviewer_notes: null,
      reviewed_at: null,
      created_at: this.nowIso(),
    };
    this.state.verifications.push(verification);

    // Keep the stored baseline clean: a locked or flagged sample drops out of it.
    const updated = this.recomputeBaseline(patient.id);
    if (!baseline) {
      verification.baseline_id = updated.id;
      verification.confidence_level = updated.confidence_level;
    }
    this.auditCheck(verification);
    return verification;
  }

  ingest(patientId: string, collectedAt: string, values: Values, extra: Partial<DemoReport> = {}): DemoReport {
    const report = this.addReport(patientId, collectedAt, values, extra);
    this.recomputeBaseline(patientId);
    return report;
  }

  // -------------------------------------------------------------- audit trail

  /** Audit record of a finished check. The demo system account anchors it straight away. */
  private auditCheck(v: DemoVerification): DemoAudit {
    const c = v.confound_factors;
    const pathway =
      v.output_type === 'BASELINE_ESTABLISHING'
        ? 'FIRST_SAMPLE_BASELINE_ESTABLISHING'
        : c.has_transfusion || c.has_pregnancy || c.is_pediatric
          ? 'CONFOUND_FLAGGED'
          : c.is_stale_baseline
            ? 'STALE_BASELINE_REDUCED_CONFIDENCE'
            : v.routing_decision === 'HARD_LOCK'
              ? 'ESTABLISHED_BASELINE_MISMATCH'
              : v.routing_decision === 'FLAG_FOR_REVIEW'
                ? 'ESTABLISHED_BASELINE_REVIEW'
                : 'ESTABLISHED_BASELINE_PROCEED';
    const hasScore = v.output_type !== 'BASELINE_ESTABLISHING' && v.consistency_score !== null;
    const audit = this.addAudit({
      verification: v,
      eventId: computeSha256(`HEMATRUST_EVENT:${v.id}`),
      eventType: 'AI_VERIFICATION_COMPLETED',
      pathway,
      modelVersion: MODEL_VERSION.slice(0, 60),
      score: hasScore ? v.consistency_score : null,
      actorRole: 'SYSTEM_WORKER',
      actorAddress: DEMO_SYSTEM_ADDRESS,
      payloadNotes: `Decision: ${v.routing_decision}`,
      parameterSummary: v.parameter_breakdown,
    });
    this.confirm(audit, this.writeToChain(audit, DEMO_SYSTEM_ADDRESS));
    return audit;
  }

  private addAudit(a: {
    verification: Pick<DemoVerification, 'id' | 'report_id' | 'patient_id'>;
    eventId: string;
    eventType: string;
    pathway: string;
    recordPathway?: string;
    modelVersion: string;
    score: number | null;
    actorRole: string;
    actorAddress: string | null;
    payloadNotes: string;
    recordNotes?: string;
    parameterSummary?: Breakdown;
    payloadExtra?: Record<string, unknown>;
  }): DemoAudit {
    const createdAt = this.nowIso();
    const ref = sampleRef(a.verification.patient_id, a.verification.report_id);
    // No name, record number, birth date or blood value goes into this payload:
    // only relative changes, the pathway and the decision.
    const payload: Record<string, unknown> = {
      actor_role: a.actorRole,
      event_type: a.eventType,
      has_score: a.score !== null,
      model_version: a.modelVersion,
      notes: a.payloadNotes,
      parameter_summary: Object.fromEntries(
        Object.entries(a.parameterSummary ?? {}).map(([p, s]) => [
          p,
          { delta: s.delta, percent_change: s.percent_change, z_score: s.z_score },
        ]),
      ),
      pathway: a.pathway,
      sample_ref: ref,
      score: a.score,
      timestamp: createdAt.replace(/\.\d{3}Z$/, 'Z'),
      ...a.payloadExtra,
    };
    const audit: DemoAudit = {
      id: newId(),
      verification_id: a.verification.id,
      report_id: a.verification.report_id,
      patient_id: a.verification.patient_id,
      event_id_hex: a.eventId,
      sample_ref_hex: ref,
      report_hash_hex: hashPayload(payload),
      event_type: a.eventType,
      pathway: a.recordPathway ?? a.pathway,
      model_version: a.modelVersion,
      score: a.score,
      has_score: a.score !== null,
      canonical_payload: payload,
      status: 'PENDING',
      tx_hash: null,
      block_number: null,
      network: DEMO_CHAIN_NAME,
      contract_address: DEMO_CONTRACT_ADDRESS,
      actor_address: a.actorAddress,
      actor_role: a.actorRole,
      retry_count: 0,
      error_message: null,
      notes: a.recordNotes ?? null,
      created_at: createdAt,
      submitted_at: null,
      confirmed_at: null,
    };
    this.state.audits.push(audit);
    return audit;
  }

  audit(id: string): DemoAudit {
    const a = this.state.audits.find((x) => x.id === id);
    if (!a) throw new ApiError(404, `Audit record '${id}' not found`);
    return a;
  }

  private writeToChain(a: DemoAudit, actor: string): DemoChainRecord {
    return this.chainRecord({
      event_id: a.event_id_hex,
      sample_ref: a.sample_ref_hex,
      report_hash: a.report_hash_hex,
      event_type: a.event_type,
      model_version: a.model_version,
      score: a.has_score && a.score !== null ? Math.round(a.score * 10) : 0,
      has_score: a.has_score,
      pathway: a.pathway,
      actor,
      actor_role: a.actor_role,
      notes: '',
    });
  }

  /**
   * Add one entry to the simulated chain. Like the real contract it refuses to
   * overwrite an event. Each entry's hash also covers the entry before it.
   */
  chainRecord(r: Omit<DemoChainRecord, 'tx_hash' | 'block_number' | 'timestamp'>): DemoChainRecord {
    if (this.chainFind(r.event_id)) throw new Error('This event is already on the demo chain.');
    const last = this.state.chain[this.state.chain.length - 1];
    const body = {
      ...r,
      block_number: (last?.block_number ?? 0) + 1,
      timestamp: Math.floor(this.clock() / 1000),
    };
    const entry: DemoChainRecord = {
      ...body,
      tx_hash: computeSha256(canonicalizeJson({ ...body, previous: last?.tx_hash ?? null })),
    };
    this.state.chain.push(entry);
    return entry;
  }

  chainFind(eventId: string): DemoChainRecord | undefined {
    return this.state.chain.find((c) => c.event_id.toLowerCase() === eventId.toLowerCase());
  }

  private confirm(a: DemoAudit, entry: DemoChainRecord): void {
    const at = this.nowIso();
    Object.assign(a, {
      status: 'CONFIRMED',
      tx_hash: entry.tx_hash,
      block_number: entry.block_number,
      submitted_at: a.submitted_at ?? at,
      confirmed_at: at,
      error_message: null,
    } satisfies Partial<DemoAudit>);
  }

  /** Accept an anchor only when the demo chain really holds this record's id and hash. */
  anchor(auditId: string, txHash: string, actor?: string): DemoAudit {
    const a = this.audit(auditId);
    const refuse = (why: string) => new ApiError(409, `Anchor not accepted: ${why}`);
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash ?? '')) throw refuse('Transaction hash has the wrong format');
    const entry = this.state.chain.find((c) => c.tx_hash === txHash);
    if (!entry) throw refuse('Transaction not found on chain');
    if (entry.event_id !== a.event_id_hex || entry.report_hash !== a.report_hash_hex) {
      throw refuse("Receipt does not contain this record's id and hash");
    }
    if (actor) a.actor_address = actor;
    this.confirm(a, entry);
    return a;
  }

  reconcile(auditId: string) {
    const a = this.audit(auditId);
    const recomputed = hashPayload(a.canonical_payload);
    const chainHash = this.chainFind(a.event_id_hex)?.report_hash;
    const onChain = chainHash ?? a.report_hash_hex;
    const matches = recomputed === onChain;
    const at = this.nowIso();
    return {
      audit_id: a.id,
      event_id: a.event_id_hex,
      event_id_hex: a.event_id_hex,
      status: matches ? 'VERIFIED' : 'TAMPER_DETECTED',
      matches,
      checked_against: chainHash ? 'chain' : 'database',
      on_chain_hash: onChain,
      recomputed_hash: recomputed,
      reconciled_at: at,
      checked_at: at,
      message: matches
        ? 'Cryptographic integrity verified: Off-chain record strictly matches blockchain proof.'
        : `SECURITY ALERT: Tampering detected in audit record ${a.id}! On-chain anchor hash (${onChain}) ` +
          `does not match recomputed hash (${recomputed}).`,
    };
  }

  /** Change the stored record on purpose, but not the chain, so a check can find it. */
  tamper(auditId: string) {
    const a = this.audit(auditId);
    const p = { ...a.canonical_payload };
    if (p.score !== null && p.score !== undefined) p.score = pyRound(Math.min(100, Number(p.score) + 15.5), 2);
    else Object.assign(p, { score: 98.5, has_score: true });
    p.notes = `ALTERED_PAYLOAD_TAMPER_TEST_${this.nowIso().slice(11, 19).replace(/:/g, '')}`;
    a.canonical_payload = p;
    return {
      audit_id: a.id,
      event_id_hex: a.event_id_hex,
      original_hash: a.report_hash_hex,
      tampered_hash: hashPayload(p),
      status: 'TAMPERED',
      message: 'Off-chain record payload was deliberately altered. On-chain anchor remains immutable.',
    };
  }

  recordMismatch(auditId: string, onChainHash: string, calculatedHash: string, notes?: string): DemoAudit {
    const orig = this.audit(auditId);
    const audit = this.addAudit({
      verification: { id: orig.verification_id, report_id: orig.report_id, patient_id: orig.patient_id },
      eventId: computeSha256(`HEMATRUST_EVENT:mismatch:${newId()}`),
      eventType: 'RECONCILIATION_MISMATCH_DETECTED',
      pathway: 'TAMPER_DETECTED',
      recordPathway: orig.pathway,
      modelVersion: orig.model_version,
      score: null,
      actorRole: 'AUDITOR',
      actorAddress: DEMO_SYSTEM_ADDRESS,
      payloadNotes: `Calculated: ${calculatedHash} vs OnChain: ${onChainHash}. ${notes ?? ''}`,
      recordNotes: `Cryptographic mismatch flagged on audit event ${orig.event_id_hex}`,
      payloadExtra: { original_audit_id: orig.id },
    });
    this.confirm(audit, this.writeToChain(audit, DEMO_SYSTEM_ADDRESS));
    return audit;
  }

  // -------------------------------------------------------------- reviewer actions

  verification(id: string): DemoVerification {
    const v = this.state.verifications.find((x) => x.id === id);
    if (!v) throw new ApiError(404, 'Verification record not found');
    return v;
  }

  /**
   * APPROVE: this is the patient's blood, release. OVERRIDE: release for urgent care, doubt
   * remains. REJECT: wrong blood confirmed, lock. FLAG_FOR_REVIEW: ask a senior reviewer.
   */
  review(
    verificationId: string,
    action: string,
    reason: string,
    actorName: string,
    actorAddress: string,
    chainOnline = true,
  ) {
    const v = this.verification(verificationId);
    const before = v.routing_decision;
    const at = this.nowIso();
    const outcome = {
      APPROVE: 'CONFIRMED_GENUINE',
      OVERRIDE: 'OVERRIDDEN',
      REJECT: 'CONFIRMED_WRONG_BLOOD',
      FLAG_FOR_REVIEW: 'ESCALATED',
    }[action];
    if (!outcome) throw new ApiError(422, `Unknown action '${action}'`);
    v.is_reviewed = true;
    v.reviewed_at = at;
    v.reviewer_notes = `[${action}] ${reason} (Sign-off: ${actorName})`;
    v.routing_decision =
      action === 'REJECT' ? 'HARD_LOCK' : action === 'FLAG_FOR_REVIEW' ? 'FLAG_FOR_REVIEW' : 'PROCEED';
    if (action === 'REJECT') {
      const report = this.state.reports.find((r) => r.id === v.report_id);
      if (report) report.status = 'ENTERED_IN_ERROR';
    }
    v.explanation = {
      ...v.explanation,
      review_outcome: { outcome, decision_before_review: before, reviewed_by: actorName, reviewed_at: at },
    };
    this.recomputeBaseline(v.patient_id);

    // Sent to the chain at once, as in the real app. If the chain is down it waits as PENDING.
    const audit = this.addAudit({
      verification: v,
      eventId: computeSha256(`HEMATRUST_EVENT:${v.id}_OVERRIDE_${newId().slice(0, 8)}`),
      eventType: 'EMERGENCY_OVERRIDE',
      pathway: 'EMERGENCY_OVERRIDE',
      modelVersion: 'CLINICAL_OVERRIDE',
      score: null,
      actorRole: 'PATHOLOGIST',
      actorAddress,
      payloadNotes: `[${action}] ${reason}`,
      recordNotes: `[${action}] ${reason}`,
    });
    if (chainOnline) this.confirm(audit, this.writeToChain(audit, actorAddress));
    return {
      verification_id: v.id,
      status: 'ACTION_RECORDED',
      action,
      new_decision: v.routing_decision,
      audit_event_id: audit.id,
      tx_hash: audit.tx_hash,
      block_number: audit.block_number,
    };
  }

  /** Send the records that are still waiting. */
  retryPending(): { tried: number; confirmed: number } {
    const waiting = this.state.audits.filter((a) => a.status === 'PENDING');
    for (const a of waiting) {
      this.confirm(a, this.chainFind(a.event_id_hex) ?? this.writeToChain(a, a.actor_address ?? DEMO_SYSTEM_ADDRESS));
    }
    return { tried: waiting.length, confirmed: waiting.length };
  }

  /** Remove the made-up patients and everything about them. Patients typed in by the user stay. */
  clearDemo(): number {
    const s = this.state;
    const gone = new Set(s.patients.filter((p) => p.is_demo).map((p) => p.id));
    const keep = <T extends { patient_id: string }>(rows: T[]) => rows.filter((r) => !gone.has(r.patient_id));
    s.audits = keep(s.audits);
    s.verifications = keep(s.verifications);
    s.baselines = keep(s.baselines);
    s.reports = keep(s.reports);
    s.outside = keep(s.outside);
    s.patients = s.patients.filter((p) => !gone.has(p.id));
    return gone.size;
  }
}

// ---------------------------------------------------------------- helpers

export const emptyState = (): DemoState => ({
  stamp: STATE_STAMP,
  outside: [],
  patients: [],
  reports: [],
  verifications: [],
  baselines: [],
  audits: [],
  chain: [],
  thresholds: { ...DEFAULT_THRESHOLDS },
});
/** Saved state from another model or another set of limits is thrown away. */
export const STATE_STAMP = `v2|${SECOND_OPINION_VERSION}|${DEFAULT_THRESHOLDS.source}`;

export const sampleRef = (patientId: string, reportId: string): string =>
  computeSha256(`HEMATRUST_SAMPLE_REF_V1:${patientId}:${reportId}`);

/** Add one plain sentence about the old reports from outside. */
function withOutside<T extends { model_inference: string; clinical_guidance: string }>(
  text: T,
  result: 'FITS' | 'DOES_NOT_FIT' | null,
): T {
  if (!result) return text;
  if (result === 'FITS') {
    return {
      ...text,
      model_inference: `${text.model_inference} It fits the old reports from outside, but it is not fully checked: an outside report can never clear a tube.`,
    };
  }
  return {
    ...text,
    model_inference: `${text.model_inference} It does not fit the old reports from outside. Either this tube or an old report may belong to someone else.`,
    clinical_guidance: `HOLD FOR REVIEW. Check the patient and the old report, then take a new sample. ${text.clinical_guidance}`,
  };
}

const hashPayload = (payload: Record<string, unknown>): string => computeSha256(canonicalizeJson(payload));

function breakdown(values: Values, evidence: ReturnType<typeof checkSample>['evidence']): Breakdown {
  const out: Breakdown = {};
  for (const p of PARAMS) {
    const d = evidence?.per_parameter[p];
    const val = values[p] ?? null;
    const both = d && val !== null;
    out[p] = {
      current_value: val,
      baseline_mean: d?.expected ?? null,
      baseline_std: d ? pyRound((d.expected_high - d.expected_low) / 4, 4) || null : null,
      expected_low: d?.expected_low ?? null,
      expected_high: d?.expected_high ?? null,
      delta: both ? pyRound(val - d.expected, 4) : null,
      z_score: d?.z_score ?? null,
      percent_change: both && d.expected ? pyRound(((val - d.expected) / d.expected) * 100, 2) : null,
      log10_lr: d?.log10_lr ?? null,
    };
  }
  return out;
}

/** Smallest spread the stored baseline may show, per value. */
const STD_FLOORS: Record<string, number> = {
  hemoglobin: 0.25, rbc: 0.08, mcv: 1.0, mch: 0.4, rdw: 0.3, wbc: 0.5, platelets: 10.0,
};

/** Averages of the patient's history; recent samples count more (half-life 180 days). */
function parameterStats(reports: DemoReport[]): Record<string, any> {
  const newest = toMs(reports[reports.length - 1].collected_at);
  const stats: Record<string, any> = {};
  for (const p of PARAMS) {
    const rows = reports.filter((r) => r[p] !== null);
    if (!rows.length) continue;
    const vals = rows.map((r) => r[p]!);
    const ws = rows.map((r) => Math.exp((-Math.log(2) / 180) * Math.max(0, (newest - toMs(r.collected_at)) / DAY)));
    const total = ws.reduce((a, b) => a + b, 0);
    const mean = vals.reduce((s, v, i) => s + ws[i] * v, 0) / total;
    const sd = vals.length > 1 ? Math.sqrt(vals.reduce((s, v, i) => s + ws[i] * (v - mean) ** 2, 0) / total) : 0;
    const sorted = [...vals].sort((a, b) => a - b);
    const mid = Math.floor(vals.length / 2);
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    let trend = 'stable';
    if (vals.length >= 4) {
      const first = avg(vals.slice(0, mid));
      const change = first === 0 ? 0 : (avg(vals.slice(mid)) - first) / Math.abs(first);
      trend = change > 0.05 ? 'increasing' : change < -0.05 ? 'decreasing' : 'stable';
    }
    stats[p] = {
      mean: pyRound(mean, 4),
      std: pyRound(Math.max(sd, STD_FLOORS[p]), 4),
      raw_std: pyRound(sd, 4),
      min: pyRound(sorted[0], 4),
      max: pyRound(sorted[sorted.length - 1], 4),
      median: pyRound(vals.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2, 4),
      count: vals.length,
      last_value: pyRound(vals[vals.length - 1], 4),
      trend,
    };
  }
  return stats;
}
