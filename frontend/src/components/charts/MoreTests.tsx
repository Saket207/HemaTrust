import React from 'react';
import { BarRows } from './BarRows';
import { NumbersTable } from './NumbersTable';
import { pct, whole, type Calibration, type Robustness, type RobustnessCheck } from './metrics';

/** Plain names for the harder tests. An unknown test shows its own description from the file. */
const WORLD_WORDS: Record<string, string> = {
  more_noise: 'Results jump around 1.5 times as much',
  more_unrecorded_events: 'Twice as many treatments and bleeds, more often not written down',
  different_patient_mix: 'More children, more women, more long-term illness',
  more_missing_values: 'Three times as many missing values',
  longer_gaps: 'Four times as long between samples',
  only_same_sex_swaps: 'Every swap is between two people of the same sex',
  donors_never_ill: 'The other person in the swap is never ill',
  everything_a_bit_worse: 'Everything a bit worse at the same time',
};
const worldWords = (w: RobustnessCheck) => WORLD_WORDS[w.name ?? ''] ?? w.description ?? 'Other test';

const range = (values: number[], digits: number) => {
  const low = pct(Math.min(...values), digits);
  const high = pct(Math.max(...values), digits);
  return low === high ? low : `${low} to ${high}`;
};

const HarderTests: React.FC<{ data: Robustness }> = ({ data }) => {
  const worlds = data.shifted_worlds;
  const fewest = worlds.reduce((a, b) => (b.sensitivity < a.sensitivity ? b : a));
  const most = worlds.reduce((a, b) => (b.false_alarm_rate > a.false_alarm_rate ? b : a));
  const topFalse = most.false_alarm_rate;
  return (
    <section>
      <h2>What happens when things get harder</h2>
      <p className="b-lead">
        The same check with the same limits, on new groups of {whole(data.patients_per_check)} simulated patients. Each group is
        made harder in a different way. The weakest result catches {pct(fewest.sensitivity, 0)} of swaps. The most good samples
        wrongly stopped is {pct(most.false_alarm_rate)}.
      </p>
      <div className="b-compare">
        <div>
          <h3>Swaps caught <span>longer is better</span></h3>
          <BarRows
            label="Share of swaps caught in each harder test"
            max={1}
            rows={worlds.map((w) => ({ label: worldWords(w), value: w.sensitivity, text: pct(w.sensitivity, 0), strong: w === fewest }))}
          />
        </div>
        <div>
          <h3>Good samples wrongly stopped <span>shorter is better</span></h3>
          <BarRows
            label="Share of good samples wrongly stopped in each harder test"
            max={topFalse * 1.25}
            rows={worlds.map((w) => ({ label: worldWords(w), value: w.false_alarm_rate, text: pct(w.false_alarm_rate), strong: w === most }))}
          />
        </div>
      </div>
      <p className="b-aside">The red bar is the weakest result on each side.</p>
      {data.new_seeds.length > 0 && (
        <p>
          Was the main result just luck? The normal test was run again on {data.new_seeds.length} new groups. It caught{' '}
          {range(data.new_seeds.map((s) => s.sensitivity), 0)} of swaps and wrongly stopped{' '}
          {range(data.new_seeds.map((s) => s.false_alarm_rate), 1)} of good samples.
        </p>
      )}
      <NumbersTable
        summary="Show the harder tests as a table"
        caption="Results of every harder test on simulated patients"
        head={['Test', 'Swaps caught', 'Good samples wrongly stopped', 'Old single-value check: caught', 'Old single-value check: wrongly stopped']}
        rows={[
          ...data.new_seeds.map((s, i) => ({ words: `Normal test, new group ${i + 1}`, r: s })),
          ...worlds.map((w) => ({ words: worldWords(w), r: w })),
        ].map(({ words, r }) => [
          words, pct(r.sensitivity), pct(r.false_alarm_rate, 2), pct(r.classic_check_sensitivity), pct(r.classic_check_false_alarm_rate, 2),
        ])}
      />
    </section>
  );
};

const edge = (x: number) => `${Number((x * 100).toPrecision(3))}%`;

const CanWeBelieve: React.FC<{ data: Calibration }> = ({ data }) => {
  const second = data.second_opinion;
  const engineTop = data.engine?.table[data.engine.table.length - 1];
  return (
    <section>
      <h2>Can the percentages be believed?</h2>
      <p className="b-lead">
        If the second opinion says "30%", then about 30 of 100 such samples should be swaps. This compares what it said with what
        was true. In this test {pct(second.swap_share, 0)} of samples were swaps. In real life swaps are far rarer, so the real
        chance is much lower than the number it says.
      </p>
      <NumbersTable
        caption="What the second opinion said, and how many samples really were swaps"
        head={['It said', 'Samples', 'Average it said', 'Really swaps']}
        rows={second.table.map((b) => [
          `${edge(b.from)} to ${edge(b.to)}`, whole(b.samples), pct(b.predicted), `${pct(b.observed)} (${whole(b.swaps)} of ${whole(b.samples)})`,
        ])}
      />
      {engineTop && (
        <p className="b-aside">
          The identity engine's own percentage is a way to sort samples, not an exact chance. In its highest group it says{' '}
          {pct(engineTop.predicted)} on average, and with swaps as rare as in real life {pct(engineTop.observed)} of those samples
          are swaps.
        </p>
      )}
    </section>
  );
};

/** Extra tests from metrics.json. Shown only when the file has them. */
export const MoreTests: React.FC<{ robustness?: Robustness; calibration?: Calibration }> = ({ robustness, calibration }) => (
  <>
    {robustness && robustness.shifted_worlds.length > 0 && <HarderTests data={robustness} />}
    {calibration && calibration.second_opinion.table.length > 0 && <CanWeBelieve data={calibration} />}
  </>
);
