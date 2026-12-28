import React, { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { Stamp, STATUS, toneOf } from '../components/status';
import { FingerprintStrip } from '../components/proof/FingerprintStrip';
import { timesWords } from '../components/charts/metrics';
import { BLOOD_VALUES, formatDate, formatValue, likelihoodWords } from '../utils/bloodValues';
import { WORKED_EXAMPLE as EX } from './exampleData';

type RunKey = keyof typeof EX.runs;
const STATIONS = ['Possible?', 'Own history', 'Same person?', 'Second opinion', 'Decision', 'Seal'];

/** A range line: the pale bar is usual for any adult, teal is expected for this patient, the dot is today. */
const Range: React.FC<{ run: RunKey; showOwn: boolean }> = ({ run, showOwn }) => {
  const still = useReducedMotion();
  return (
    <ul className="m-ranges">
      {BLOOD_VALUES.map((v) => {
        const { today, low, high } = EX.runs[run].values[v.key];
        const [min, max] = [v.usual[0], v.usual[1]];
        const pad = (max - min) * 0.12;
        const at = (n: number) => ((n - (min - pad)) / (max - min + 2 * pad)) * 100;
        const outside = showOwn && (today < low || today > high);
        return (
          <li key={v.key} className={outside ? 'is-outside' : undefined}>
            <span className="m-range-name">{v.name} <small>{v.code}</small></span>
            <span className="m-range-line" aria-hidden="true">
              <i className="m-range-usual" style={{ left: `${at(min)}%`, right: `${100 - at(max)}%` }} />
              {showOwn && (
                <motion.i
                  className="m-range-own" style={{ left: `${at(low)}%`, width: `${at(high) - at(low)}%` }}
                  initial={still ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.45, ease: 'easeOut' }}
                />
              )}
              <i className="m-range-dot" style={{ left: `${at(today)}%` }} />
            </span>
            <span className="m-range-value">
              <b>{formatValue(today, v.digits)}</b> <small>{v.unit}</small>
              <em>{showOwn ? (outside ? 'does not fit' : 'fits') : 'usual'}</em>
            </span>
          </li>
        );
      })}
    </ul>
  );
};

const END = 9;
/** Evidence line, in powers of ten: left is this patient, right is someone else. */
const Evidence: React.FC<{ run: RunKey }> = ({ run }) => {
  const still = useReducedMotion();
  const { review, lock } = EX.limits;
  const at = (n: number) => ((Math.max(-END, Math.min(END, n)) + END) / (2 * END)) * 100;
  return (
    <div className="m-evidence">
      <div className="m-evidence-ends"><b>This patient</b><b>Someone else</b></div>
      <div className="m-evidence-bar" aria-hidden="true">
        <i className="is-safe" style={{ width: `${at(review)}%` }} />
        <i className="is-review" style={{ width: `${at(lock) - at(review)}%` }} />
        <i className="is-locked" style={{ width: `${100 - at(lock)}%` }} />
        <motion.span
          key={run}
          initial={still ? false : { left: '50%' }}
          animate={{ left: `${at(EX.runs[run].log10Lr)}%` }}
          transition={{ duration: 0.9, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
      <p>Review starts at {timesWords(review)} times, the lock at {timesWords(lock)} times.</p>
    </div>
  );
};

/** Chapter "How it decides": one real run of the engine, station by station. */
export const WorkedExample: React.FC = () => {
  const still = useReducedMotion();
  const [run, setRun] = useState<RunKey>('swapped');
  const [step, setStep] = useState(0);
  const data = EX.runs[run];
  const tone = toneOf(data.routing);
  const values = Object.entries(data.values) as [string, { today: number; low: number; high: number; log10Lr: number }][];
  const misfits = values.filter(([, v]) => v.today < v.low || v.today > v.high).length;
  const strongest = [...values].sort((a, b) => b[1].log10Lr - a[1].log10Lr)[0][0];
  const strongestName = BLOOD_VALUES.find((v) => v.key === strongest)!.name.toLowerCase();
  const second = data.secondOpinion < 0.01 ? 'less than 1%' : data.secondOpinion > 0.99 ? 'more than 99%' : `${Math.round(data.secondOpinion * 100)}%`;
  const suspicious = data.secondOpinion >= EX.limits.secondOpinion;

  /** Points to someone else, but not strongly enough for the engine to stop the tube by itself. */
  const belowReview = data.log10Lr > 0 && data.log10Lr < EX.limits.review;

  const panels: { title: string; text: React.ReactNode; picture: React.ReactNode }[] = [
    {
      title: 'Can a living person have these values?',
      text: <>Yes. All seven are even inside the usual range for a healthy adult (the pale bar). A person who looks only at this report sees nothing wrong. An impossible value would be locked here.</>,
      picture: <Range run={run} showOwn={false} />,
    },
    {
      title: "Do they fit this patient's own past?",
      text: (
        <>
          The engine takes the three earlier results ({EX.earlier.map((e) => formatDate(e.at)).join(', ')}) and works out a
          narrow band for each value (teal). {misfits === 0 ? 'All seven of today\'s values lie inside it.' : `${misfits} of the 7 values lie outside it.`} New
          samples count more than old ones, and values that jump easily get a wider band.
        </>
      ),
      picture: <Range run={run} showOwn />,
    },
    {
      title: 'Same person, or someone else?',
      text: (
        <>
          Now all values are weighed together. The answer: this blood is <b>{likelihoodWords(data.log10Lr)}</b>.
          {data.log10Lr > 0 && <> The strongest clue is the {strongestName}.</>}
          {belowReview && <> That is still not enough for the engine to stop the tube by itself.</>}
        </>
      ),
      picture: <Evidence run={run} />,
    },
    {
      title: 'What does the second opinion say?',
      text: (
        <>
          A machine-learning model that has practised on simulated swaps looks at the same evidence. It is <b>{second} suspicious</b>.
          At {Math.round(EX.limits.secondOpinion * 100)}% or more it sends a sample to review. It can only add a review. It can never release a stopped sample.
        </>
      ),
      picture: (
        <div className="m-meter" aria-hidden="true">
          <motion.i className={suspicious ? 'is-high' : ''} key={run} style={{ width: `${Math.max(1, data.secondOpinion * 100)}%` }} initial={still ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.8, ease: 'easeOut' }} />
          <b style={{ left: `${EX.limits.secondOpinion * 100}%` }}>review from here</b>
        </div>
      ),
    },
    {
      title: 'The decision',
      text: (
        <>
          {STATUS[tone].meaning} {belowReview && suspicious && <>The engine alone would have let it pass. The second opinion caught it. </>}{data.log10Lr > 0 && <>Because real swaps are rare, the engine still says the chance of wrong blood is {Math.round(data.wrongBloodChance * 100)}%, not 100%. </>}
          {tone === 'released' ? 'The result goes to the doctor without delay.' : 'The result waits until a person has looked.'}
        </>
      ),
      picture: <div className="m-example-stamp"><Stamp tone={tone} key={run} /></div>,
    },
    {
      title: 'Sealed',
      text: <>The decision gets a fingerprint, and only that code goes to the chain, with no name and no blood values. If anyone changes the decision later, the code no longer matches.</>,
      picture: <FingerprintStrip hash={data.fingerprint} label="Fingerprint of this example" />,
    },
  ];
  const panel = panels[step];

  return (
    <div className="m-example">
      <div className="b-seg" role="group" aria-label="Which blood is in the tube">
        {([['swapped', "Someone else's blood in the tube"], ['own', "The patient's own blood"]] as [RunKey, string][]).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={run === key} onClick={() => setRun(key)}>{label}</button>
        ))}
      </div>

      <ol className="m-line">
        {STATIONS.map((name, i) => (
          <li key={name} className={i < step ? 'is-done' : i === step ? 'is-now' : undefined}>
            <button type="button" onClick={() => setStep(i)} aria-current={i === step ? 'step' : undefined}>
              <span>
                {i === step && <motion.i layoutId="m-drop" className="m-line-drop" transition={still ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 26 }} />}
                <b>{i < step ? <Check size={17} strokeWidth={3} aria-label="Done" /> : i + 1}</b>
              </span>
              {name}
            </button>
          </li>
        ))}
      </ol>

      <div className="m-panel">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${step}${run}`} className="m-panel-in"
            initial={still ? false : { opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={still ? undefined : { opacity: 0, x: -10 }}
            transition={{ duration: 0.2 }}
          >
            <div aria-live="polite">
              <h3>{step + 1}. {panel.title}</h3>
              <p>{panel.text}</p>
            </div>
            {panel.picture}
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="m-example-nav">
        <button type="button" className="ht-btn" onClick={() => setStep(step - 1)} disabled={step === 0}><ArrowLeft size={18} aria-hidden="true" /> Back</button>
        <button type="button" className="ht-btn ht-btn-primary" onClick={() => setStep(step === STATIONS.length - 1 ? 0 : step + 1)}>
          {step === STATIONS.length - 1 ? 'Start again' : 'Next step'} <ArrowRight size={18} aria-hidden="true" />
        </button>
      </div>
      <p className="m-example-source">The patient is made up. The results are not: they were printed by the same engine that runs in this app, with the limits from the accuracy study.</p>
    </div>
  );
};
