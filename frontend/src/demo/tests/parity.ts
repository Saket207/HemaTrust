/** Compares the browser engine with the answers Python wrote into a cases file. */
import { readFileSync } from 'node:fs';
import { checkSample, evidenceToDict, explain, SECOND_OPINION_VERSION, DEFAULT_THRESHOLDS } from '../engine';
import { computeSha256 } from '../../utils/canonicalHash';
import metrics from '../data/metrics.json';
import { ks2samp } from '../ksTest';
import { fixed, general, percent, pyRound } from '../pyFormat';

const data = JSON.parse(readFileSync(process.argv[2], 'utf-8'));
const failures: string[] = [];
const expect = (ok: boolean, what: string) => {
  if (!ok) failures.push(what);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// The copied data files must be the current ones.
const stale = 'data files are old, run: python scripts/export_demo_model.py';
expect(data.sources.model_version === SECOND_OPINION_VERSION, `model: ${stale}`);
expect(same(data.sources.thresholds, DEFAULT_THRESHOLDS), `thresholds: ${stale}`);
expect(same(data.sources.metrics, metrics), `metrics: ${stale}`);
expect(computeSha256('abc') === data.sha256_abc, 'SHA-256 differs from Python');

// "161,762,190,598,407,328 times": the last digits of such a number are only rounding noise.
const firstDigits = (text: string) => text.replace(/\d{1,3}(,\d{3}){3,}/g, (n) => `${n.slice(0, 11)}~${n.length}`);

const worst = { log10_lr: 0, wbit_probability: 0, second_opinion: 0 };
const count: Record<string, number> = {};
let sameText = 0;
let sameEvidence = 0;
data.cases.forEach(({ input, expected }: any, i: number) => {
  const ctx = { transfusion: input.transfusion, pregnancy: input.pregnancy, flags: input.flags };
  const r = checkSample(input.values, input.priors, input.collected_at, ctx, input.pediatric);
  count[expected.routing] = (count[expected.routing] ?? 0) + 1;
  expect(r.routing === expected.routing, `case ${i}: decision ${r.routing}, Python says ${expected.routing}`);

  const got = {
    log10_lr: r.evidence?.log10_lr ?? null,
    wbit_probability: r.evidence?.wbit_probability ?? null,
    second_opinion: r.second_opinion,
  };
  for (const [key, limit] of [['log10_lr', 1e-3], ['wbit_probability', 1e-6], ['second_opinion', 1e-9]] as const) {
    const a = got[key];
    const b = expected[key];
    if (a === null || b === null) {
      expect(a === b, `case ${i}: ${key} is ${a}, Python says ${b}`);
      continue;
    }
    const diff = Math.abs(a - b);
    worst[key] = Math.max(worst[key], diff);
    expect(diff < limit, `case ${i}: ${key} is ${a}, Python says ${b}`);
  }

  const evidenceOk = same(r.evidence && evidenceToDict(r.evidence), expected.evidence);
  expect(evidenceOk, `case ${i}: rounded evidence differs`);
  if (evidenceOk) sameEvidence++;
  const text = explain({
    routing: r.routing,
    outputType: input.output_type,
    evidence: r.evidence,
    reasons: r.reasons,
    values: input.values,
    ctx,
    secondOpinion: r.second_opinion,
  });
  const textOk = firstDigits(JSON.stringify(text)) === firstDigits(JSON.stringify(expected.explanation));
  expect(textOk, `case ${i}: explanation differs\n  browser: ${JSON.stringify(text)}\n  Python:  ${JSON.stringify(expected.explanation)}`);
  if (textOk) sameText++;
});

for (const f of data.formats) {
  expect(pyRound(f.x, 2) === f.r2 && pyRound(f.x, 0) === f.r0, `rounding ${f.x}`);
  expect(fixed(f.x, 0, true) === f.c0 && percent(f.x, 1) === f.p1, `number text ${f.x}`);
  expect(general(f.x) === f.g, `short number text ${f.x}: ${general(f.x)}, Python says ${f.g}`);
}
for (const k of data.ks) {
  const r = ks2samp(k.a, k.b);
  expect(Math.abs(r.statistic - k.stat) < 1e-9 && Math.abs(r.pvalue - k.p) < 1e-9, `KS test ${JSON.stringify(r)} vs ${k.stat}, ${k.p}`);
}

console.log(`Parity: ${data.cases.length} cases, decisions ${JSON.stringify(count)}`);
console.log(`  largest difference: ${Object.entries(worst).map(([k, v]) => `${k} ${v.toExponential(1)}`).join(', ')}`);
console.log(`  identical rounded evidence ${sameEvidence}, identical explanation text ${sameText}`);
if (failures.length) {
  console.log(`FAILED: ${failures.length}\n${failures.slice(0, 15).join('\n')}`);
  process.exitCode = 1;
} else console.log('  PASSED');
