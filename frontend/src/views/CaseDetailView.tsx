import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, Gavel } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { CaseDetailData } from '../types';
import { ConfidenceMeter } from '../components/ConfidenceMeter';
import { CryptographicReconciler } from '../components/CryptographicReconciler';
import { ExplainabilityPanel } from '../components/ExplainabilityPanel';
import { InfoButton } from '../components/InfoButton';
import { LikelihoodScale } from '../components/LikelihoodScale';
import { OutsideReports } from '../components/OutsideReports';
import { RadarChart } from '../components/RadarChart';
import { ReviewerActionModal } from '../components/ReviewerActionModal';
import { SpecimenLabel } from '../components/SpecimenLabel';
import { Stamp, toneOf, type Tone } from '../components/status';
import { ValueChart } from '../components/ValueChart';
import { ReceiptPrinter } from '../effects/ReceiptPrinter';
import {
  checkValues, formatDate, formatDateTime, formatFit, formatSuspicion, formatValue, likelihoodWords, readLog10, readableError, sexWord, type CheckedValue,
} from '../utils/bloodValues';
import '../styles/workspace/case.css';

interface CaseDetailViewProps {
  verificationId: string;
  onBack: () => void;
}

interface Evidence {
  problems: string[];
  suspicion: number | null;
  limits?: { flag_log10_lr?: number; lock_log10_lr?: number };
  swap?: { sample_ref_hex?: string; times_better?: string } | null;
}

const OUTCOME_WORDS: Record<string, string> = {
  CONFIRMED_GENUINE: 'It is this patient’s blood',
  OVERRIDDEN: 'Released anyway',
  CONFIRMED_WRONG_BLOOD: 'Wrong blood or a bad sample',
  ESCALATED: 'Passed on to a senior colleague',
};

function headline(tone: Tone, reviewed: boolean, impossible: boolean, outsideOnly: boolean): string {
  if (reviewed) {
    return {
      released: 'A person checked this sample and released it.',
      locked: 'A person confirmed it: do not use this sample.',
      review: 'This sample is waiting for a senior colleague.',
      first: 'A person checked this first sample.',
    }[tone];
  }
  if (impossible) return 'One of these values is not possible.';
  if (outsideOnly) return 'It does not fit the old report from another lab.';
  return {
    locked: 'This does not look like this patient’s blood.',
    review: 'Something does not fit. A person must check.',
    released: 'This blood fits the patient.',
    first: 'This is the patient’s first sample.',
  }[tone];
}

function reason(tone: Tone, values: CheckedValue[], evidence: Evidence, log10: number | null, reviewed: boolean, outsideOnly: boolean): string {
  if (evidence.problems.length > 0) return 'No living person and no working machine can produce this value. Look for a typing mistake or a machine fault.';
  if (outsideOnly) return 'This tube or the old report may belong to another person. We cannot tell which one, so a person must check.';
  if (tone === 'first') return 'There is no earlier result from our own lab yet, so nobody can tell from the values alone whose blood it is.';
  const odd = values.filter((v) => v.position === 'above' || v.position === 'below').sort((a, b) => b.weight - a.weight);
  if (odd.length === 0) {
    return evidence.suspicion !== null && tone === 'review'
      ? `Each value is inside the range, but the second-opinion model finds the mix unusual (${formatSuspicion(evidence.suspicion)} suspicious).`
      : `All ${values.filter((v) => v.position === 'inside').length} values are inside the range we expect from this patient’s own earlier results.`;
  }
  if (tone === 'released' && !reviewed) {
    const why = log10 !== null && log10 < 0 ? 'all values together fit this patient better than another one' : 'the change is too small to stop the sample';
    return `${odd.length} of 7 values ${odd.length === 1 ? 'is' : 'are'} outside the expected range (${odd.map((v) => v.code).join(', ')}), but ${why}.`;
  }
  const top = odd[0];
  const range = `${formatValue(top.low, top.digits)} to ${formatValue(top.high, top.digits)}`;
  const others = odd.length > 1 ? ` In total, ${odd.length} of 7 values do not fit.` : '';
  return `${top.name} (${top.code}) is ${formatValue(top.today, top.digits)} ${top.unit}. For this patient we expect ${range}.${others}`;
}

function nextSteps(tone: Tone, hasSwap: boolean, impossible: boolean, outsideOnly: boolean): string[] {
  if (impossible) return ['Do not release the result.', 'Check the typed values and the blood machine.', 'Take a new sample.'];
  if (outsideOnly) {
    return [
      'Hold the result.',
      'Call the other lab. Is the old report real, and is it this patient’s?',
      'Take a new sample. Check the patient’s wristband at the bedside.',
    ];
  }
  if (tone === 'locked') {
    return [
      'Do not release the result.',
      'Keep the tube apart and call the ward.',
      'Take a new sample. Check the patient’s wristband at the bedside.',
      ...(hasSwap ? ['Also hold the other tube shown below.'] : []),
    ];
  }
  if (tone === 'review') {
    return [
      'Hold the result.',
      'Look in the patient’s notes for a transfusion, bleeding, chemotherapy or infection.',
      'Nothing found? Take a new sample.',
    ];
  }
  if (tone === 'first') {
    return ['Release it with your normal checks.', 'Before a blood transfusion, take a second sample at another time. This confirms the blood group.'];
  }
  return ['Release the result. Nothing else is needed.'];
}

const NumbersTable: React.FC<{ values: CheckedValue[]; compared: boolean }> = ({ values, compared }) => (
  <div className={`wk-numbers-scroll${compared ? ' is-wide' : ''}`} tabIndex={0} role="region" aria-label="All numbers">
    <table>
      <thead>
        <tr>
          <th scope="col">Value</th>
          <th scope="col">This sample</th>
          <th scope="col">{compared ? 'Expected for this patient' : 'Usual in adults'}</th>
          {compared && <th scope="col">Earlier results</th>}
        </tr>
      </thead>
      <tbody>
        {values.map((v) => (
          <tr key={v.key}>
            <th scope="row">{v.name} ({v.code}) <InfoButton id={v.infoId} /></th>
            <td data-label="This sample">{formatValue(v.today, v.digits)} {v.today !== null && v.unit}</td>
            <td data-label={compared ? 'Expected' : 'Usual in adults'}>{compared ? (v.low === null ? 'not known' : `${formatValue(v.low, v.digits)} to ${formatValue(v.high, v.digits)}`) : `${v.usual[0]} to ${v.usual[1]}`}</td>
            {compared && <td data-label="Earlier">{v.history.length > 0 ? v.history.map((h) => formatValue(h.value, v.digits)).join(', ') : 'none'}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export const CaseDetailView: React.FC<CaseDetailViewProps> = ({ verificationId, onBack }) => {
  const { role } = useAuth();
  const [data, setData] = useState<CaseDetailData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.getCaseDetail(verificationId));
      setError(null);
    } catch (err) {
      setError(readableError(err, 'This case could not be loaded.'));
    }
  }, [verificationId]);

  useEffect(() => {
    setData(null);
    load();
    window.scrollTo({ top: 0 });
  }, [load]);

  const back = (
    <button type="button" className="ht-btn" onClick={onBack}>
      <ArrowLeft size={18} aria-hidden="true" /> All samples
    </button>
  );

  if (!data) {
    return (
      <div className="ht-page wk-case">
        <div>{back}</div>
        {error ? (
          <div className="wk-case-message" role="alert">
            <h1>{error}</h1>
            <button type="button" className="ht-btn ht-btn-primary" onClick={load}>Try again</button>
          </div>
        ) : (
          <p className="wk-case-message" role="status">Opening the case...</p>
        )}
      </div>
    );
  }

  const { verification, patient, current_report: report, baseline, audit_event: audit } = data;
  const raw = verification.explanation?.evidence as (NonNullable<typeof verification.explanation>['evidence'] & { thresholds?: Evidence['limits'] }) | undefined;
  const evidence: Evidence = {
    problems: raw?.plausibility_problems ?? [],
    suspicion: raw?.second_opinion_probability ?? null,
    limits: raw?.thresholds,
    swap: raw?.swap_candidate,
  };
  const tone = toneOf(verification.routing_decision);
  const values = checkValues(verification, report, data.historical_reports);
  const compared = values.some((v) => v.low !== null);
  const log10 = readLog10(verification);
  const impossible = evidence.problems.length > 0;
  const open = tone === 'locked' || tone === 'review';
  // Stopped only because of a report from another lab: our own results raised no warning.
  const ownOdd = values.some((v) => v.position === 'above' || v.position === 'below');
  const outsideOnly = data.outside_result === 'DOES_NOT_FIT' && tone === 'review' && !ownOdd && !impossible;
  const ownReports = data.historical_reports.filter((r) => r.id !== report.id);
  const canDecide = role === 'PATHOLOGIST' || role === 'ADMIN';
  const review = verification.explanation?.review_outcome as unknown as { outcome?: string; reviewed_by?: string } | undefined;
  const note = verification.reviewer_notes?.replace(/^\[[A-Z_]+\]\s*/, '').replace(/\s*\(Sign-off:.*\)$/, '');
  const byStrength = [...values].sort((a, b) => Number(b.position === 'above' || b.position === 'below') - Number(a.position === 'above' || a.position === 'below') || b.weight - a.weight);
  const events = [
    report.recent_transfusion && `Transfusion${report.transfusion_date ? ` on ${formatDate(report.transfusion_date)}` : ''}`,
    report.pregnancy_status === 'PREGNANT' && 'Pregnancy',
    ...((verification.confound_factors?.clinical_flags as string[] | undefined) ?? []).map((f) => f.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())),
  ].filter(Boolean) as string[];

  return (
    <div className="ht-page wk-case">
      <div className="wk-case-bar">{back}</div>

      <section className={`wk-verdict wk-tone-${tone}`} aria-label="Result">
        <SpecimenLabel patient={patient} collectedAt={report.collected_at} />
        <div className="wk-verdict-main">
          <Stamp tone={tone} note={verification.is_reviewed ? 'checked by a person' : undefined} />
          <h2>{headline(tone, verification.is_reviewed, impossible, outsideOnly)}</h2>
          <p className="wk-verdict-why">{reason(tone, values, evidence, log10, verification.is_reviewed, outsideOnly)}</p>
          {data.outside_result && !(outsideOnly && !verification.is_reviewed) && (
            <p className="wk-verdict-outside">
              {data.outside_result === 'FITS'
                ? 'It fits the old reports from outside, but it is not fully checked.'
                : 'It does not fit the old reports from outside.'}
            </p>
          )}
          {data.outside_result && (
            <p className="wk-verdict-rule">A report from outside never clears a tube. Only our own tests can. <InfoButton id="outside_report" /></p>
          )}
        </div>
        <div className="wk-verdict-next">
          {verification.is_reviewed ? (
            <>
              <h3>The decision</h3>
              <dl>
                <div><dt>Decision</dt><dd>{OUTCOME_WORDS[review?.outcome ?? ''] ?? 'Checked'}</dd></div>
                {review?.reviewed_by && <div><dt>By</dt><dd>{review.reviewed_by}</dd></div>}
                {verification.reviewed_at && <div><dt>When</dt><dd>{formatDateTime(verification.reviewed_at)}</dd></div>}
                {note && <div><dt>Reason</dt><dd>{note}</dd></div>}
              </dl>
            </>
          ) : (
            <>
              <h3>What to do now</h3>
              <ol>{nextSteps(tone, !!evidence.swap, impossible, outsideOnly).map((step) => <li key={step}>{step}</li>)}</ol>
            </>
          )}
          {canDecide ? (
            <button type="button" className={`ht-btn${open && !verification.is_reviewed ? ' ht-btn-primary wk-main-action' : ''}`} onClick={() => setDeciding(true)}>
              <Gavel size={19} aria-hidden="true" /> {verification.is_reviewed ? 'Change the decision' : 'Decide on this sample'}
            </button>
          ) : (
            open && !verification.is_reviewed && <p className="wk-verdict-role">A pathologist or the lab director must decide on this sample.</p>
          )}
        </div>
      </section>

      {evidence.swap && (
        <section className="wk-swap" aria-label="Possible swap partner">
          <div className="wk-swap-tubes" aria-hidden="true">
            <i /><ArrowLeftRight size={34} /><i />
          </div>
          <div>
            <h2>Maybe two tubes were swapped <InfoButton id="swap_candidate" /></h2>
            <p>
              Another patient gave blood at about the same time. This blood fits that patient’s history{' '}
              <strong>{evidence.swap.times_better ? `${evidence.swap.times_better} times better` : 'much better'}</strong>.
              Hold that tube too, and take new samples from both patients.
            </p>
            <p className="wk-swap-code">The other sample code: <b>{evidence.swap.sample_ref_hex?.slice(0, 18)}</b></p>
          </div>
        </section>
      )}

      {compared && (
        <section className="wk-compare">
          <h2>This blood next to the patient’s own history</h2>
          <div className="wk-compare-grid">
            <RadarChart values={values} />
            <div className="wk-compare-side">
              {log10 !== null && <LikelihoodScale log10={log10} limits={evidence.limits} />}
              <ConfidenceMeter sampleCount={raw?.prior_samples_used ?? 0} isStale={baseline?.is_stale} />
              {events.length > 0 && (
                <div className="wk-events">
                  <h3>Recorded events <InfoButton id="confound_detection" /></h3>
                  <p>{events.join(', ')}. The engine allows a bigger change in the values these events can affect.</p>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="wk-values">
        <h2>{compared ? 'Each blood value over time' : 'The blood values'}</h2>
        {compared && (
          <div className="wk-charts">
            {byStrength.map((v, i) => <ValueChart key={v.key} value={v} collectedAt={report.collected_at} order={i} />)}
            <aside className="wk-chart-help">
              <h3>How to read a chart</h3>
              <ul>
                <li><svg viewBox="0 0 28 20" aria-hidden="true"><rect width="28" height="14" y="3" className="wk-chart-band-fill" /><path d="M0 3h28M0 17h28" className="wk-chart-band-edge" /></svg>The range we expect for this patient</li>
                <li><svg viewBox="0 0 28 20" aria-hidden="true"><circle cx="14" cy="10" r="4.500" className="wk-chart-past" /></svg>An earlier result</li>
                <li><svg viewBox="0 0 28 20" aria-hidden="true"><circle cx="14" cy="10" r="7.500" className="wk-chart-mark" /></svg>This sample: it fits</li>
                <li><svg viewBox="0 0 28 20" aria-hidden="true"><path d="M14 0l10 10-10 10L4 10z" className="wk-chart-mark is-odd" /></svg>This sample: it does not fit</li>
              </ul>
            </aside>
          </div>
        )}
        {compared ? (
          <details className="wk-numbers">
            <summary>All numbers as a table</summary>
            <NumbersTable values={values} compared />
          </details>
        ) : (
          <NumbersTable values={values} compared={false} />
        )}
      </section>

      <OutsideReports patient={patient} ownReports={ownReports} ownUsed={raw?.prior_samples_used ?? 0} />

      <section className="wk-paper">
        <div>
          <h2>The full explanation</h2>
          <ExplainabilityPanel explanation={verification.explanation} />
        </div>
        <ReceiptPrinter
          title="HemaTrust"
          subtitle="Blood identity check"
          meta={[
            ['Patient', patient.mrn],
            ['Sex', sexWord(patient.sex)],
            ['Taken', formatDateTime(report.collected_at)],
            ['Earlier results', String(raw?.prior_samples_used ?? 0)],
          ]}
          rows={values.map((v) => ({
            label: v.code,
            value: v.today === null ? 'not measured' : `${formatValue(v.today, v.digits)} ${v.unit}`,
            note: v.position === 'unknown' ? 'none' : v.position === 'inside' ? 'ok' : 'odd',
          }))}
          verdict={{ label: { locked: 'LOCKED', review: 'NEEDS REVIEW', first: 'FIRST SAMPLE', released: 'RELEASED' }[tone], tone }}
          footer={log10 !== null ? likelihoodWords(log10).replace(/^\w/, (c) => c.toUpperCase()) : 'There is no earlier result to compare with'}
          code={patient.sample_ref.slice(0, 18)}
          autoPrint
          display={{ label: 'FIT', value: verification.consistency_score !== null ? formatFit(verification.consistency_score) : 'none yet' }}
        />
      </section>

      {audit && (
        <section className="wk-proof">
          <h2>Check that nobody changed this</h2>
          <CryptographicReconciler auditId={audit.id} reportHashHex={audit.report_hash_hex} eventIdHex={audit.event_id_hex} />
        </section>
      )}

      {deciding && (
        <ReviewerActionModal
          verificationId={verification.id}
          patientMrn={patient.mrn}
          onClose={() => setDeciding(false)}
          onSuccess={() => {
            setDeciding(false);
            load();
            window.scrollTo({ top: 0 });
          }}
        />
      )}
    </div>
  );
};
