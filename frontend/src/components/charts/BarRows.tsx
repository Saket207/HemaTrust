import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import '../../styles/workspace/b-charts.css';

export interface BarRow {
  label: string;
  /** Printed under the label, for example "24 of 32 swaps" */
  note?: string;
  value: number;
  /** The value as text, printed at the end of the bar */
  text: string;
  strong?: boolean;
}

/** Horizontal bars from one shared zero line. Every value is printed, so the chart is also its own text version. */
export const BarRows: React.FC<{ rows: BarRow[]; max?: number; label: string }> = ({ rows, max, label }) => {
  const still = useReducedMotion();
  const top = max ?? Math.max(...rows.map((r) => r.value), 0.000001);
  return (
    // The list starts the animation, not the bar: a bar that starts with no width may never count as "in view".
    <motion.ul className="b-bars" aria-label={label} initial={still ? false : 'empty'} whileInView="full" viewport={{ once: true, amount: 0.15 }}>
      {rows.map((r) => (
        <li key={r.label} className={r.strong ? 'is-strong' : undefined}>
          <span className="b-bars-label">{r.label}{r.note && <small>{r.note}</small>}</span>
          <span className="b-bars-track">
            <motion.span
              className="b-bars-bar"
              aria-hidden="true"
              style={{ width: `${Math.max((r.value / top) * 100, 0.6)}%`, transformOrigin: 'left' }}
              variants={{ empty: { scaleX: 0 }, full: { scaleX: 1 } }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            />
            <b>{r.text}</b>
          </span>
        </li>
      ))}
    </motion.ul>
  );
};
