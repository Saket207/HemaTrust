/** Walks the demo through every function of services/api.ts and services/web3Service.ts. */
import assert from 'node:assert/strict';
import { api } from '../../services/api';
import { web3Service } from '../../services/web3Service';
import { buildFrontendCanonicalPayload } from '../../utils/canonicalHash';
import { DEMO_CHAIN_NAME } from '../isDemo';
import metrics from '../data/metrics.json';

const calls = new Set<string>();
const tracked = new Proxy(api, {
  get(target, key) {
    const value = (target as any)[key];
    if (typeof value !== 'function') return value;
    return (...args: unknown[]) => {
      calls.add(String(key));
      return value.apply(target, args);
    };
  },
});
const refused = (p: Promise<unknown>, text: RegExp) => assert.rejects(p, (e: Error) => text.test(e.message));

let signedOut = 0;
tracked.setUnauthorizedHandler(() => signedOut++);
await refused(tracked.getQueue(), /Login required/);
assert.equal(signedOut, 1, 'a 401 signs the user out');

// ---- roles
const tech = await tracked.enterDemo('LAB_TECHNICIAN');
assert.ok(!tech.user.permissions.includes('verification:review'));
await refused(tracked.getThresholds(), /Only the lab director can do this/);
await refused(tracked.runDemoScenario('a'), /Only the lab director can do this/);
const seeded = await tracked.getQueue();
console.log('Seeded patients:');
for (const q of seeded) {
  const d = await tracked.getCaseDetail(q.verification_id);
  const e = d.verification.explanation!.evidence!;
  console.log(
    `  ${q.patient_mrn.padEnd(16)} ${q.routing_decision.padEnd(20)} log10 LR ${String((e.identity as any)?.log10_likelihood_ratio ?? '-').padStart(7)}` +
      `  second opinion ${String(e.second_opinion_probability ?? '-').padStart(6)}  ${d.ui_state_category}${e.swap_candidate ? '  swap partner found' : ''}`,
  );
}
await refused(
  tracked.submitReviewerAction(seeded[0].verification_id, 'APPROVE', 'not my job', undefined),
  /Only a pathologist or the lab director can do this/,
);
await refused(tracked.login('nobody', 'x'), /tech, pathologist, admin/);
assert.equal((await tracked.login('pathologist', 'x')).user.role, 'PATHOLOGIST');
await tracked.enterDemo('ADMIN');
assert.equal((await tracked.getCurrentUser()).role, 'ADMIN');
assert.ok(tracked.hasSession());

assert.deepEqual(
  [...new Set(seeded.map((q) => q.routing_decision))].sort(),
  ['BASELINE_ESTABLISHED', 'FLAG_FOR_REVIEW', 'HARD_LOCK', 'PROCEED'],
  'the example patients show every kind of decision (change seed.ts if a new model moved one)',
);

// ---- a swap: each tube names the other patient
const byName = (name: string) => seeded.find((q) => q.patient_mrn.includes(name))!;
for (const [a, b] of [['ROWAN', 'HAZEL'], ['HAZEL', 'ROWAN']]) {
  const d = await tracked.getCaseDetail(byName(a).verification_id);
  assert.equal(d.verification.routing_decision, 'HARD_LOCK');
  assert.equal(d.verification.explanation?.evidence?.swap_candidate?.sample_ref_hex, byName(b).sample_ref_hex);
}

// ---- lists
assert.equal((await tracked.listPatients()).total, seeded.length);
assert.equal((await tracked.listPatients('fern')).total, 1);
assert.equal((await tracked.getQueue(false, 'LIVE')).length, 0);
assert.ok((await tracked.getQueue(true, 'DEMO')).every((q) => !q.is_reviewed));

// ---- a judge types in a new patient and values
const patient = await tracked.createPatient({ mrn: 'JUDGE-1', date_of_birth: '1990-01-01', sex: 'MALE', source: 'LOCAL' });
await refused(tracked.createPatient({ mrn: 'JUDGE-1', date_of_birth: '1990-01-01', sex: 'MALE', source: 'LOCAL' }), /already exists/);
const sample = (daysAgo: number, v: object, extra = {}) => ({
  patient_id: patient.id,
  collected_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
  hemoglobin: 14.5, rbc: 4.8, mcv: 90, rdw: 13, wbc: 6.5, platelets: 240, ...v, ...extra,
});
const check = async (s: object) => (await tracked.ingestAndVerifySample(s)).verification;
assert.equal((await check(sample(90, {}))).routing_decision, 'BASELINE_ESTABLISHED');
assert.equal((await check(sample(60, { hemoglobin: 14.3, rbc: 4.75 }))).routing_decision, 'PROCEED');
assert.equal((await check(sample(30, { wbc: 7 }))).routing_decision, 'PROCEED');
const wrong = await check(sample(1, { hemoglobin: 10.4, rbc: 4.6, mcv: 72, rdw: 18, wbc: 9, platelets: 410 }));
assert.equal(wrong.routing_decision, 'HARD_LOCK');
const next = await check(sample(0.5, {}));
assert.equal(next.explanation.evidence.prior_samples_used, 3, 'a locked sample stays out of the history');
await refused(tracked.ingestAndVerifySample(sample(-3, {})), /future/);
await refused(tracked.ingestAndVerifySample(sample(1, {}, { recent_transfusion: true })), /transfusion_date/);
await refused(tracked.ingestAndVerifySample(sample(1, { rbc: 'abc' })), /valid number/);

// ---- reviewer actions and their effect
for (const [action, decision] of [
  ['FLAG_FOR_REVIEW', 'FLAG_FOR_REVIEW'], ['REJECT', 'HARD_LOCK'], ['OVERRIDE', 'PROCEED'], ['APPROVE', 'PROCEED'],
] as const) {
  assert.equal((await tracked.submitReviewerAction(wrong.id, action, 'Checked at bedside')).new_decision, decision);
}
await refused(tracked.submitReviewerAction(wrong.id, 'APPROVE', 'ok'), /5 to 1000/);
await tracked.getCaseDetail(wrong.id);

// ---- old reports from another lab: may warn, never clear
const newcomer = await tracked.createPatient({ mrn: 'JUDGE-2', date_of_birth: '1985-01-01', sex: 'FEMALE', source: 'EXTERNAL' });
const old = (daysAgo: number, no: string, v = {}) => ({
  ...sample(daysAgo, { hemoglobin: 12.8, rbc: 4.3, mcv: 89, wbc: 6, platelets: 260, ...v }),
  patient_id: newcomer.id, outside_lab_name: 'Other Lab', outside_report_no: no, document_sha256: 'ab'.repeat(32).slice(0, 62) + no.padStart(2, '0'),
});
const added = await tracked.addOutsideReport(old(100, '1'));
assert.equal(added.outside_status, 'UNCONFIRMED');
await refused(tracked.addOutsideReport(old(100, '1')), /already added/);
await refused(tracked.addOutsideReport(old(-2, '9')), /future/);
await refused(tracked.addOutsideReport(old(90, '9', { hemoglobin: 128 })), /Not possible/);
await refused(tracked.confirmOutsideReport(added.id, { decision: 'CONFIRMED', method: 'PHONE' }), /another person/);
const mineNow = (daysAgo: number, v = {}) => check({ ...old(daysAgo, 'x', v), analyzer_id: 'own' });
const good = await mineNow(3);
assert.equal(good.routing_decision, 'BASELINE_ESTABLISHED', 'a fitting old report never clears a first sample');
let caseNow = await tracked.getCaseDetail(good.id);
assert.deepEqual([caseNow.history_basis, caseNow.outside_result, caseNow.outside_reports_used], ['OUTSIDE_ONLY', 'FITS', 1]);
await tracked.enterDemo('PATHOLOGIST');
await refused(tracked.confirmOutsideReport(added.id, { decision: 'CONFIRMED' }), /how you checked/);
assert.equal((await tracked.confirmOutsideReport(added.id, { decision: 'CONFIRMED', method: 'PHONE' })).outside_status, 'CONFIRMED');
await refused(tracked.confirmOutsideReport(added.id, { decision: 'REJECTED' }), /already checked/);
await tracked.enterDemo('ADMIN');
const strange = await tracked.createPatient({ mrn: 'JUDGE-3', date_of_birth: '1985-01-01', sex: 'FEMALE', source: 'EXTERNAL' });
const misfit = await tracked.addOutsideReport({ ...old(100, '7', { hemoglobin: 9.4, rbc: 4.6, mcv: 68, rdw: 19, wbc: 9, platelets: 430 }), patient_id: strange.id });
const held = await check({ ...old(3, 'x'), patient_id: strange.id });
assert.equal(held.routing_decision, 'FLAG_FOR_REVIEW', 'an old report that does not fit asks for a person, it does not lock');
await tracked.enterDemo('PATHOLOGIST');
await tracked.confirmOutsideReport(misfit.id, { decision: 'REJECTED' });
const after = await check({ ...old(1, 'x'), patient_id: strange.id });
assert.equal(after.routing_decision, 'BASELINE_ESTABLISHED', 'a rejected report is not used');
assert.equal((await tracked.listOutsideReports(strange.id)).length, 1);
await tracked.enterDemo('ADMIN');

// ---- scenarios
const scenarioIds = (await tracked.listDemoScenarios()).map((s) => s.id);
const results: Record<string, any> = {};
for (const id of scenarioIds) results[id] = await tracked.runDemoScenario(id);
console.log('Scenarios:', Object.entries(results).map(([k, r]) => `${k}=${r.decision ?? r.new_decision}`).join(' '));
assert.deepEqual(
  Object.values(results).map((r) => r.decision ?? r.new_decision),
  ['PROCEED', 'HARD_LOCK', 'BASELINE_ESTABLISHED', 'PROCEED', 'PROCEED'],
);
await refused(tracked.runDemoScenario('z'), /Unknown scenario/);

// ---- audit trail
const records = await tracked.getAuditRecords();
assert.ok(records.every((r) => r.network === DEMO_CHAIN_NAME && !r.explorer_url));
const anchored = records.find((r) => r.status === 'CONFIRMED')!;
assert.equal((await tracked.reconcileAuditRecord(anchored.id)).status, 'VERIFIED');
assert.equal((await tracked.reconcileAuditRecord(anchored.id)).checked_against, 'chain');
assert.ok((await web3Service.verifyHashOnChain(anchored.event_id_hex, anchored.report_hash_hex)).matches);
const changed = await tracked.simulateTampering(anchored.id);
assert.notEqual(changed.tampered_hash, changed.original_hash);
const found = await tracked.reconcileAuditRecord(anchored.id);
assert.equal(found.status, 'TAMPER_DETECTED');
assert.equal(found.recomputed_hash, changed.tampered_hash);
const mismatch = await tracked.recordMismatchEvent(anchored.id, {
  on_chain_hash: found.on_chain_hash, calculated_hash: found.recomputed_hash, notes: 'walk test',
});
assert.equal(mismatch.event_type, 'RECONCILIATION_MISMATCH_DETECTED');
assert.equal((await tracked.reconcileAuditRecord(mismatch.id)).status, 'VERIFIED');

// Sign a waiting record with the demo wallet, the way the reconciliation window does it.
const waiting = records.find((r) => r.status === 'PENDING')!;
assert.ok(web3Service.isMetaMaskAvailable() && (await web3Service.getConnectedAccount()));
const { hash } = buildFrontendCanonicalPayload({
  sample_ref: waiting.sample_ref_hex, event_type: waiting.event_type, pathway: waiting.pathway,
  model_version: waiting.model_version, score: waiting.score, has_score: waiting.has_score,
  timestamp: waiting.created_at, actor_role: waiting.actor_role, notes: waiting.notes,
});
assert.equal(hash, waiting.report_hash_hex);
const receipt = await web3Service.recordVerificationOnChain({
  eventId: waiting.event_id_hex, sampleRef: waiting.sample_ref_hex, reportHash: hash, eventType: waiting.event_type,
  modelVersion: waiting.model_version, score: null, hasScore: false, pathway: waiting.pathway,
  actorRole: waiting.actor_role, notes: waiting.notes ?? '',
});
assert.equal(receipt.networkName, DEMO_CHAIN_NAME);
const signed = await tracked.anchorAuditRecord(waiting.id, { tx_hash: receipt.txHash, block_number: receipt.blockNumber, actor_address: receipt.from });
assert.equal(signed.status, 'CONFIRMED');
await refused(tracked.anchorAuditRecord(waiting.id, { tx_hash: '0x' + 'a'.repeat(64), block_number: 1 }), /Anchor not accepted/);
assert.deepEqual(await tracked.retryPendingAnchors(), { tried: 0, confirmed: 0 });

// ---- limits, monitoring, health
const limits = await tracked.getThresholds();
const saved = await tracked.updateThresholds({ ...limits, flag_log10_lr: 9, lock_log10_lr: 4 });
assert.equal(saved.lock_log10_lr, 9);
await refused(tracked.updateThresholds({ ...limits, prior_wbit: 0 }), /prior_wbit/);
await tracked.updateThresholds(limits);
assert.deepEqual((await tracked.getModelMetrics()).methods, metrics.methods);
const live = await tracked.getLiveOutcomes();
console.log('Live:', JSON.stringify(live.decisions_before_review), JSON.stringify(live.review_outcomes));
console.log('Drift:', (await tracked.getModelDrift()).map((d) => `${d.parameter} ${d.status}`).join(', '));
assert.equal((await tracked.getHealth()).environment, 'demo');

// ---- clearing keeps what the judge typed in; signing in again brings the examples back only when empty
const cleared = await tracked.clearDemoData();
assert.ok(cleared.demo_patients_deleted >= seeded.length);
assert.deepEqual((await tracked.listPatients()).items.map((p) => p.mrn), ['JUDGE-3', 'JUDGE-2', 'JUDGE-1']);

// ---- a patient without a number gets the next free one
const own = [];
for (let i = 0; i < 2; i++) own.push((await tracked.createPatient({ date_of_birth: '1990-01-01', sex: 'MALE', source: 'LOCAL' })).mrn);
assert.deepEqual(own, ['HT-000001', 'HT-000002']);

tracked.logout();
assert.ok(!tracked.hasSession());

const all = Object.getOwnPropertyNames(Object.getPrototypeOf(api)).filter((n) => !['constructor', 'getHeaders'].includes(n));
assert.deepEqual(all.filter((n) => !calls.has(n)), [], 'every api.ts function was called');
console.log(`Walk: all ${all.length} api.ts functions called. PASSED`);
