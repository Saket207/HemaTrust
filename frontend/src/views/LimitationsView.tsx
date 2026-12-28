import React, { useEffect, useState } from 'react';
import { BookOpen, TriangleAlert } from 'lucide-react';
import { api } from '../services/api';
import { inTenThousand, pct, runningMethod, whole, type Metrics } from '../components/charts/metrics';
import { navigate } from '../shell/routes';
import '../styles/workspace/b-pages.css';

interface Limit {
  title: string;
  cannot: string;
  instead: string;
}

/** The text follows docs/11-limitations.md. Numbers are read from the evaluation file, so they can never go out of date. */
const limits = (m: Metrics | null): Limit[] => {
  const run = m && runningMethod(m);
  const real = m && run && inTenThousand(m, run);
  const missedOneIn = run && Math.round(1 / (1 - run.sensitivity));
  const oneBefore = (m?.combined_by_group ?? m?.engine_by_group)?.history_1_sample?.sensitivity;
  const by = m?.combined_by_group ?? m?.engine_by_group;
  const worlds = m?.robustness?.shifted_worlds ?? [];
  const worstFalse = worlds.length > 0 ? Math.max(...worlds.map((w) => w.false_alarm_rate)) : undefined;
  return [
    {
      title: 'It cannot catch every swap',
      cannot: `Two people can have almost the same blood values. A blood count alone cannot tell their tubes apart.${missedOneIn ? ` With simulated patients, HemaTrust missed about 1 in ${missedOneIn} swaps.` : ''}`,
      instead: 'Keep the first line of safety: ask the patient for their name and birth date, and label the tube at the bedside, one patient at a time.',
    },
    {
      title: 'Most of its alarms are false',
      cannot: `Swaps are rare, about 1 in 2,000 samples. So even a careful check stops more good samples than bad ones.${real ? ` Expect about 1 real swap in every ${real.alarmsPerRealSwap} alarms.` : ''}`,
      instead: 'Let a person look at every alarm. An alarm is a question, not a verdict. Never throw a sample away only because HemaTrust stopped it.',
    },
    {
      title: 'It cannot check a first sample',
      cannot: `With no earlier result there is nothing to compare with. With only one earlier result the check is weaker${oneBefore !== undefined ? `: ${pct(oneBefore, 0)} of swaps caught with simulated patients` : ''}.`,
      instead: 'Before a blood transfusion, follow the two-sample rule: take a second sample at another time, as a separate draw.',
    },
    {
      title: 'It does not know what nobody wrote down',
      cannot: `Transfusion, bleeding, chemotherapy, surgery, iron or B12 treatment, infection and drips all change the blood.${by?.event_not_recorded?.rate !== undefined && by?.no_event?.rate !== undefined ? ` With simulated patients, good samples were stopped ${pct(by.event_not_recorded.rate)} of the time when such an event was not recorded, against ${pct(by.no_event.rate)} when nothing had happened.` : ''}`,
      instead: 'Record these events when the sample is entered. If an alarm comes, look in the patient notes first.',
    },
    {
      title: 'Very large events can make the history useless',
      cannot: "After a massive transfusion, a bone marrow transplant or time on a heart-lung machine, the patient's old results may say little about the new ones.",
      instead: 'A reviewer must judge these cases. Start a new history with samples taken after the event.',
    },
    {
      title: 'It assumes an average hospital',
      cannot: `The normal day-to-day changes it uses come mostly from healthy European adults. They may not fit every population, children or very sick patients.${worstFalse !== undefined ? ` When we made the simulated patients harder to check, up to ${pct(worstFalse)} of good samples were wrongly stopped.` : ''}`,
      instead: "Run the accuracy study again with the hospital's own past results before any real use, and choose the limits from that.",
    },
    {
      title: 'It cannot prove that an old report from another lab is true',
      cannot: 'The blockchain shows that a report was not changed after it was added. It cannot show that the report was true before that. A careful fake can still get in.',
      instead: 'Call the other lab, use its website or QR code, or look at the paper original. A second person must confirm it. An outside report may warn, but HemaTrust never lets it release a tube.',
    },
    {
      title: 'A badly set analyser can look like a swap',
      cannot: 'If the machine that counts the cells slowly goes out of tune, results move for everyone. The drift check on the Accuracy page helps, but it is not enough.',
      instead: 'Keep doing the normal daily quality control of the analyser.',
    },
    {
      title: 'Its second opinion learned from simulated swaps',
      cannot: 'The machine-learning model has only seen computer-made swaps. It can send more samples to review, but it can never release a stopped one.',
      instead: 'Train it again on real, confirmed cases before trusting its score.',
    },
    {
      title: 'The chain proves "unchanged", not "correct"',
      cannot: 'A fingerprint on the chain shows that a record was not changed after it was written. It does not show that the record was right. A local test chain also disappears when it is switched off.',
      instead: 'Use a lasting network for a lasting audit trail, and keep reviewing the decisions themselves.',
    },
  ];
};

const NEXT = [
  'Test it on real, anonymous past blood counts that include confirmed swaps.',
  'Choose the limits again from that data, and check the false alarms by ward, age and sex.',
  'Run it silently beside a real lab, without touching any result, and check every alarm.',
  'Ask the regulator for permission before any use on patients.',
];

/** Limits: what HemaTrust cannot do, and what a lab must do instead. */
export const LimitationsView: React.FC = () => {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  useEffect(() => {
    api.getModelMetrics().then(setMetrics).catch(() => setMetrics(null));
  }, []);

  return (
    <div className="ht-page b-page b-limits">
      <header className="b-head">
        <div>
          <h1>What HemaTrust cannot do</h1>
          <p>Read this before you trust any number on this site. A safety tool that hides its weak points is not safe.</p>
        </div>
        <button type="button" className="ht-btn" onClick={() => navigate('manual')}>
          <BookOpen size={18} aria-hidden="true" /> User manual
        </button>
      </header>

      <div className="b-warning">
        <TriangleAlert size={34} aria-hidden="true" />
        <div>
          <strong>Research prototype. Not a medical device.</strong>
          <p>
            No regulator has cleared it, and it has never been tested on real patients. Every accuracy number comes from
            {metrics ? ` ${whole(metrics.cohort.patients)}` : ''} simulated patients, made by the same team that wrote the engine.
          </p>
        </div>
      </div>

      <ol className="b-limit-list">
        {limits(metrics).map((l) => (
          <li key={l.title}>
            <h2>{l.title}</h2>
            <p>{l.cannot}</p>
            <div>
              <h3>What the lab must do</h3>
              <p>{l.instead}</p>
            </div>
          </li>
        ))}
      </ol>

      <section className="b-next">
        <h2>What would make it ready for real use</h2>
        <ol>{NEXT.map((t) => <li key={t}>{t}</li>)}</ol>
      </section>
    </div>
  );
};
