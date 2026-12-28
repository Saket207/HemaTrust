import React, { useId, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { whole } from './metrics';
import '../../styles/workspace/b-charts.css';

interface Props {
  falseAlarms: number;
  caught: number;
  missed: number;
  alarmsPerRealSwap: number;
}

type Layer = 'all' | 'alarms' | 'swaps';

/** Fixed pseudo-random places, so the picture is the same on every visit. */
const places = (count: number) => {
  const taken = new Set<number>();
  let seed = 7;
  while (taken.size < count) {
    seed = (seed * 48271) % 2147483647;
    const cell = seed % 10000;
    const x = cell % 100;
    const y = Math.floor(cell / 100);
    if (x > 2 && x < 97 && y > 2 && y < 97) taken.add(cell);
  }
  return [...taken].map((c) => ({ x: (c % 100) * 10 + 5, y: Math.floor(c / 100) * 10 + 5 }));
};

/** 10,000 dots, one per sample: the few real swaps, the alarms and the misses, all at their true number. */
export const SampleField: React.FC<Props> = ({ falseAlarms, caught, missed, alarmsPerRealSwap }) => {
  const id = `dots${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const still = useReducedMotion();
  const [layer, setLayer] = useState<Layer>('all');
  const spots = useMemo(() => places(falseAlarms + caught + missed), [falseAlarms, caught, missed]);
  const swaps = spots.slice(0, caught + missed);
  const alarms = spots.slice(caught + missed);
  const good = 10000 - falseAlarms - caught - missed;

  const text: Record<Layer, string> = {
    all: 'Each dot is one blood sample. Almost all of them are good and pass without delay.',
    alarms: `HemaTrust stops ${whole(falseAlarms + caught)} samples. Only about 1 in ${alarmsPerRealSwap} of them is a real swap, so a person checks every alarm.`,
    swaps: `${caught + missed} samples hold someone else's blood. HemaTrust stops ${caught} and misses ${missed}. (Part of a swap cannot be drawn, so we round down what is caught.)`,
  };
  const fade = (on: boolean) => ({ opacity: on ? 1 : 0.12 });

  return (
    <div className="b-field">
      <div className="b-field-side">
        <div className="b-seg" role="group" aria-label="What to show in the picture">
          {([['all', 'All samples'], ['alarms', 'The alarms'], ['swaps', 'The real swaps']] as [Layer, string][]).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={layer === key} onClick={() => setLayer(key)}>{label}</button>
          ))}
        </div>
        <p className="b-field-text" aria-live="polite">{text[layer]}</p>
        <dl className="b-key">
          <div><dt><i className="b-key-good" aria-hidden="true" /> Good, passed on</dt><dd>{whole(good)}</dd></div>
          <div><dt><i className="b-key-false" aria-hidden="true" /> Good, but stopped for a check</dt><dd>{whole(falseAlarms)}</dd></div>
          <div><dt><i className="b-key-caught" aria-hidden="true" /> Real swap, stopped</dt><dd>{caught}</dd></div>
          <div><dt><i className="b-key-missed" aria-hidden="true" /> Real swap, missed</dt><dd>{missed}</dd></div>
        </dl>
      </div>
      <svg viewBox="0 0 1000 1000" role="img" aria-label={`10,000 dots: ${whole(good)} good samples passed on, ${falseAlarms} good samples stopped, ${caught} swaps stopped, ${missed} swaps missed.`}>
        <defs>
          <pattern id={id} width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="5" cy="5" r="2.4" className="b-dot-good" /></pattern>
        </defs>
        <rect width="1000" height="1000" fill={`url(#${id})`} />
        <motion.g animate={fade(layer !== 'swaps')} transition={{ duration: still ? 0 : 0.3 }}>
          {alarms.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="8" className="b-dot-false" />)}
        </motion.g>
        {swaps.map((p, i) => {
          const isMissed = i >= caught;
          return (
            <motion.g
              key={i}
              animate={{ scale: layer === 'swaps' ? 1.7 : 1, ...fade(!(isMissed && layer === 'alarms')) }}
              style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
              transition={{ duration: still ? 0 : 0.35 }}
            >
              <circle cx={p.x} cy={p.y} r="17" className={isMissed ? 'b-dot-missed' : 'b-dot-caught'} />
              {isMissed
                ? <path d={`M${p.x - 6} ${p.y - 6}l12 12m0 -12l-12 12`} className="b-dot-mark-missed" />
                : <path d={`M${p.x - 7} ${p.y}l5 6 9 -11`} className="b-dot-mark" />}
            </motion.g>
          );
        })}
      </svg>
    </div>
  );
};
