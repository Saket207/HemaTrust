import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { CircleCheck, CircleHelp, TriangleAlert } from 'lucide-react';
import { api } from '../services/api';
import { InfoButton } from '../components/InfoButton';
import { BarRows, type BarRow } from '../components/charts/BarRows';
import { NumbersTable } from '../components/charts/NumbersTable';
import { SampleField } from '../components/charts/SampleField';
import { MoreTests } from '../components/charts/MoreTests';
import {
  inTenThousand, methodWords, oneIn, pct, runningMethod, whole, type GroupResult, type Metrics,
} from '../components/charts/metrics';
import '../styles/workspace/b-pages.css';
import { readableError } from '../utils/bloodValues';
import { IS_DEMO } from '../demo/isDemo';

interface Live {
  samples: number;
  checked_against_history: number;
  alarms: number;
  alarm_rate: number | null;
  review_outcomes: Record<string, number>;
  observed_ppv: number | null;
}

interface Drift {
  parameter: string;
  status: string;
  baseline_mean?: number;
  live_mean?: number;
  p_value?: number;
  recent_n?: number;
  reference_n?: number;
}

const SWAP_GROUPS: [string, string][] = [
  ['history_1_sample', 'Patient has 1 earlier result'],
  ['history_2_samples', 'Patient has 2 earlier results'],
  ['history_3plus_samples', 'Patient has 3 or more'],
  ['swap_same_sex', 'Swapped with someone of the same sex'],
  ['swap_opposite_sex', 'Swapped between a man and a woman'],
  ['children', 'Children'],
];
const GOOD_GROUPS: [string, string][] = [
  ['no_event', 'Nothing special happened'],
  ['event_recorded', 'An event is on file, such as a transfusion'],
  ['event_not_recorded', 'An event happened, but nobody wrote it down'],
];

const swapRows = (groups: Record<string, GroupResult>): BarRow[] =>
  SWAP_GROUPS.flatMap(([key, label]) => {
    const g = groups[key];
    const value = g?.sensitivity ?? g?.rate;
    const total = g?.swaps ?? g?.samples;
    if (value === undefined || total === undefined) return [];
    return [{ label, note: `${whole(g.caught ?? 0)} of ${whole(total)} swaps`, value, text: pct(value, 0) }];
  });

const goodRows = (groups: Record<string, GroupResult>): BarRow[] =>
  GOOD_GROUPS.flatMap(([key, label]) => {
    const g = groups[key];
    if (g?.rate === undefined) return [];
    return [{ label, note: `${whole(g.false_alarms ?? 0)} of ${whole(g.samples ?? 0)} good samples`, value: g.rate, text: pct(g.rate) }];
  });

const DRIFT_NAMES: Record<string, string> = {
  HEMOGLOBIN: 'Hemoglobin', RBC: 'Red cell count', MCV: 'Red cell size (MCV)', MCH: 'Hemoglobin per cell (MCH)',
  RDW: 'Size spread (RDW)', WBC: 'White cells', PLATELETS: 'Platelets',
};

const DriftStatus: React.FC<{ status: string }> = ({ status }) => {
  const [tone, Icon, word] =
    status === 'STABLE' ? ['released', CircleCheck, 'Steady'] as const
    : status === 'DRIFT_DETECTED' ? ['locked', TriangleAlert, 'Shifted: check the analyser'] as const
    : status === 'WARNING' ? ['review', TriangleAlert, 'Watch this one'] as const
    : ['none', CircleHelp, 'Too few results to say'] as const;
  return <span className={`b-chain ${tone === 'none' ? 'b-tone-note' : `wk-tone-${tone}`}`}><Icon size={18} aria-hidden="true" /> {word}</span>;
};

const Tubes: React.FC<{ caught: number }> = ({ caught }) => {
  const still = useReducedMotion();
  return (
    <svg className="b-tubes" viewBox="0 0 420 150" role="img" aria-label={`${caught} of 10 swapped tubes are caught, ${10 - caught} are missed.`}>
      {Array.from({ length: 10 }, (_, i) => {
        const x = 6 + i * 41;
        const hit = i < caught;
        return (
          <g key={i}>
            <path d={`M${x + 3} 24h28v78a14 14 0 0 1-28 0z`} className="b-tube-glass" />
            {hit && (
              <motion.path
                d={`M${x + 5} 50h24v52a12 12 0 0 1-24 0z`}
                className="b-tube-blood"
                style={{ transformBox: 'fill-box', transformOrigin: 'bottom' }}
                initial={still ? false : { scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ duration: 0.45, delay: 0.1 + i * 0.07, ease: 'easeOut' }}
              />
            )}
            <rect x={x} y="10" width="34" height="17" rx="2" className={hit ? 'b-tube-cap' : 'b-tube-cap-off'} />
            {hit
              ? <path d={`M${x + 10} 135l5 6 10-12`} className="b-tube-tick" />
              : <path d={`M${x + 11} 129l12 12m0-12l-12 12`} className="b-tube-cross" />}
          </g>
        );
      })}
    </svg>
  );
};

/** Accuracy: the plain story first, then the proof behind it. All numbers come from the evaluation file or this lab's own records. */
export const ModelMonitoringView: React.FC = () => {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [drift, setDrift] = useState<Drift[] | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const fail = (key: string) => (err: unknown) => setErrors((old) => ({ ...old, [key]: readableError(err, 'These numbers could not be loaded.') }));
    api.getModelMetrics().then(setMetrics).catch(fail('metrics'));
    api.getLiveOutcomes().then(setLive).catch(fail('live'));
    api.getModelDrift().then(setDrift).catch(fail('drift'));
  }, []);

  if (errors.metrics) return <div className="ht-page"><p className="b-note b-note-locked" role="alert">{errors.metrics}</p></div>;
  if (!metrics) return <div className="ht-page" role="status">Loading the accuracy numbers...</div>;

  const run = runningMethod(metrics);
  const outOfTen = Math.round(run.sensitivity * 10);
  const real = inTenThousand(metrics, run);
  const groups = metrics.combined_by_group ?? metrics.engine_by_group ?? {};
  const groupMethod = metrics.combined_by_group ? 'HemaTrust today (engine plus second opinion)' : 'the identity engine alone, without the second opinion';
  const swaps = swapRows(groups);
  const good = goodRows(groups);
  const smallGroup = Object.values(groups).some((g) => g.swaps !== undefined && g.swaps < 100);
  const compared = metrics.methods.filter((m) => !m.method.toLowerCase().includes('hard-lock'));
  const confirmed = live?.review_outcomes.CONFIRMED_WRONG_BLOOD ?? 0;
  const judged = confirmed + (live?.review_outcomes.CONFIRMED_GENUINE ?? 0);
  const topFalse = Math.max(...compared.map((m) => m.false_alarm_rate));

  return (
    <div className="ht-page b-page b-accuracy">
      <header className="b-story">
        <div>
          <h1>
            Catches about {outOfTen} of 10 swaps,{' '}
            and wrongly stops about {oneIn(run.false_alarm_rate)} good samples
          </h1>
          <p>
            Measured on <strong>simulated patients</strong>, not real ones: {whole(metrics.cohort.test_samples)} test samples from
            a computer-made group of {whole(metrics.cohort.patients)} patients, with {whole(metrics.cohort.test_swaps)} swaps hidden among them.
            Real blood is likely to be harder.
          </p>
        </div>
        <Tubes caught={outOfTen} />
      </header>

      <section>
        <h2>Compared with other ways of checking</h2>
        <p className="b-lead">A good check catches many swaps and leaves good samples alone. One without the other is not enough.</p>
        <div className="b-compare">
          <div>
            <h3>Swaps caught <span>longer is better</span></h3>
            <BarRows
              label="Share of swaps caught by each method"
              max={1}
              rows={compared.map((m) => ({ label: methodWords(m).name, note: methodWords(m).note, value: m.sensitivity, text: pct(m.sensitivity, 0), strong: m === run }))}
            />
          </div>
          <div>
            <h3>Good samples wrongly stopped <span>shorter is better</span></h3>
            <BarRows
              label="Good samples wrongly stopped by each method, out of 1,000"
              max={topFalse * 1.35}
              rows={compared.map((m) => ({
                label: methodWords(m).name,
                note: methodWords(m).note,
                value: m.false_alarm_rate,
                text: `${(m.false_alarm_rate * 1000).toFixed(m.false_alarm_rate < 0.01 ? 1 : 0)} in 1,000`,
                strong: m === run,
              }))}
            />
          </div>
        </div>
        {metrics.engine_alone_full_budget && (
          <p className="b-aside">
            The identity engine alone looks weak here because it shares its alarms with the second opinion. If it could use every
            allowed alarm by itself, it would catch {pct(metrics.engine_alone_full_budget.sensitivity, 0)} of swaps and wrongly
            stop {pct(metrics.engine_alone_full_budget.false_alarm_rate)} of good samples.
          </p>
        )}
        <NumbersTable
          summary="Show all numbers as a table"
          caption="Results of every method on simulated patients"
          head={['Method', 'Swaps caught', 'Likely range', 'Good samples wrongly stopped', 'Alarms that are real swaps (real life)', 'Overall sorting score (AUROC, 1 is perfect)']}
          rows={metrics.methods.map((m) => [
            methodWords(m).name,
            pct(m.sensitivity),
            m.sensitivity_95ci ? `${pct(m.sensitivity_95ci[0], 0)} to ${pct(m.sensitivity_95ci[1], 0)}` : 'not measured',
            pct(m.false_alarm_rate, 2),
            pct(m.real_world_ppv),
            m.auroc?.toFixed(3) ?? 'not measured',
          ])}
        />
      </section>

      <section>
        <h2>What 10,000 samples look like in real life <InfoButton id="ppv" size="sm" /></h2>
        <p className="b-lead">
          Swaps are rare: about 1 in {whole(1 / metrics.cohort.real_world_prevalence_used)} samples. So even a good check rings
          more often for good samples than for bad ones. Worked out from the simulated results above.
        </p>
        <SampleField {...real} />
      </section>

      {(swaps.length > 0 || good.length > 0) && (
        <section>
          <h2>Who is easier and who is harder to check</h2>
          <p className="b-lead">Simulated patients, checked by {groupMethod}.{smallGroup && ' Some groups are small, so read those bars as rough.'}</p>
          <div className="b-compare">
            <div>
              <h3>Swaps caught <span>longer is better</span></h3>
              <BarRows label="Share of swaps caught in each group" max={1} rows={swaps} />
            </div>
            <div>
              <h3>Good samples wrongly stopped <span>shorter is better</span></h3>
              <BarRows label="Share of good samples wrongly stopped in each group" max={Math.max(...good.map((r) => r.value), 0.01) * 1.25} rows={good} />
              <p className="b-aside">Transfusions, bleeding and treatment really change the blood, so good samples are stopped more often after them. That is why a person looks at every stopped sample.</p>
            </div>
          </div>
        </section>
      )}

      <MoreTests robustness={metrics.robustness} calibration={metrics.calibration} />

      <section>
        <h2>In this lab, so far</h2>
        <p className="b-lead">
          Counted from the samples checked here. Example cases are left out.
          {IS_DEMO && ' This demo starts with made-up samples that were chosen to show every kind of result, so far more are stopped than in real life.'}
        </p>
        {errors.live && <p className="b-note b-note-locked" role="alert">{errors.live}</p>}
        {live && live.samples === 0 && <p>No samples have been checked yet. The counts start with the first one.</p>}
        {live && live.samples > 0 && (
          <dl className="b-counts">
            <div><dt>Samples compared with a history</dt><dd>{whole(live.checked_against_history)}</dd></div>
            <div><dt>Stopped (review or lock)</dt><dd>{whole(live.alarms)}{live.alarm_rate !== null && <small> {pct(live.alarm_rate)}</small>}</dd></div>
            <div><dt>A reviewer confirmed wrong blood</dt><dd>{confirmed}</dd></div>
            <div><dt>A reviewer said the blood was right</dt><dd>{live.review_outcomes.CONFIRMED_GENUINE ?? 0}</dd></div>
            <div><dt>Released by override</dt><dd>{live.review_outcomes.OVERRIDDEN ?? 0}</dd></div>
            <div><dt>Judged alarms that were real swaps</dt><dd>{judged === 0 ? <small>None judged yet</small> : <>{confirmed} of {judged}{judged >= 20 && live.observed_ppv !== null && <small> {pct(live.observed_ppv, 0)}</small>}</>}</dd></div>
          </dl>
        )}
      </section>

      <section>
        <h2>Is the analyser drifting? <InfoButton id="ks_drift" size="sm" /></h2>
        <p className="b-lead">
          The analyser is the machine that counts the cells. If it slowly goes out of tune, everyone's results shift together.
          Here the last 30 days are compared with the months before.
        </p>
        {errors.drift && <p className="b-note b-note-locked" role="alert">{errors.drift}</p>}
        {drift && drift.length === 0 && <p>No results to compare yet.</p>}
        {drift && drift.length > 0 && (
          <NumbersTable
            caption="Average results before and now"
            head={['Value', 'Average before', 'Last 30 days', 'Result']}
            rows={drift.map((d) => [
              DRIFT_NAMES[d.parameter.toUpperCase()] ?? d.parameter,
              d.baseline_mean ?? `${d.reference_n ?? 0} results`,
              d.live_mean ?? `${d.recent_n ?? 0} results`,
              <DriftStatus status={d.status} />,
            ])}
          />
        )}
      </section>

      <p className="b-source">Source: ml/evaluation/results/metrics.json, made on {new Date(metrics.generated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} by running "python -m ml.evaluation.run". Not clinical performance.</p>
    </div>
  );
};
