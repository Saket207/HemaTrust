import React from 'react';
import type { CheckedValue } from '../utils/bloodValues';

const C = 150;
const MID = 66;
const HALF = 17;
const EDGE = 112;

/**
 * The blood "fingerprint": one spoke per value. The dotted ring is the range expected for this patient,
 * so a sample that fits stays inside the ring and a strange one breaks out of it.
 */
export const RadarChart: React.FC<{ values: CheckedValue[] }> = ({ values }) => {
  const spokes = values.map((v, i) => {
    const angle = (i / values.length) * 2 * Math.PI - Math.PI / 2;
    const at = (r: number): [number, number] => [C + r * Math.cos(angle), C + r * Math.sin(angle)];
    let r: number | null = null;
    if (v.today !== null && v.low !== null && v.high !== null && v.high > v.low) {
      const middle = (v.low + v.high) / 2;
      r = Math.max(14, Math.min(EDGE, MID + ((v.today - middle) / ((v.high - v.low) / 2)) * HALF));
    }
    return { v, at, r, odd: v.position === 'above' || v.position === 'below' };
  });
  const drawn = spokes.filter((s) => s.r !== null);
  const odd = drawn.filter((s) => s.odd).length;

  return (
    <figure className="wk-ring">
      <svg viewBox="-16 -2 332 304" role="img" aria-label={`${drawn.length - odd} of ${drawn.length} values are inside the range expected for this patient.`}>
        <defs>
          <pattern id="wk-ring-dots" width="6" height="6" patternUnits="userSpaceOnUse">
            <circle cx="1.500" cy="1.500" r="1" className="wk-chart-dot" /><circle cx="4.500" cy="4.500" r="1" className="wk-chart-dot" />
          </pattern>
        </defs>
        <circle cx={C} cy={C} r={MID} fill="none" className="wk-ring-band" strokeWidth={HALF * 2} />
        <circle cx={C} cy={C} r={MID} fill="none" stroke="url(#wk-ring-dots)" strokeWidth={HALF * 2} />
        <circle cx={C} cy={C} r={MID + HALF} fill="none" className="wk-chart-band-edge" />
        <circle cx={C} cy={C} r={MID - HALF} fill="none" className="wk-chart-band-edge" />
        {spokes.map((s) => {
          const [x2, y2] = s.at(EDGE);
          const [tx, ty] = s.at(EDGE + 27);
          return (
            <g key={s.v.key}>
              <line x1={C} y1={C} x2={x2} y2={y2} className="wk-ring-spoke" />
              <text x={tx} y={ty + 5} textAnchor="middle" className={s.odd ? 'is-odd' : undefined}>{s.v.code}</text>
            </g>
          );
        })}
        <g className="wk-ring-shape">
          <polygon points={drawn.map((s) => s.at(s.r!).join(',')).join(' ')} className={odd ? 'is-odd' : undefined} />
          {drawn.map((s) => {
            const [x, y] = s.at(s.r!);
            return s.odd
              ? <path key={s.v.key} d={`M${x} ${y - 9}l9 9-9 9-9-9z`} className="wk-chart-mark is-odd" />
              : <circle key={s.v.key} cx={x} cy={y} r="6" className="wk-chart-mark" />;
          })}
        </g>
      </svg>
      <figcaption>
        {odd === 0
          ? 'The whole shape stays inside the dotted ring: every value fits this patient.'
          : `${odd} of ${drawn.length} values break out of the dotted ring, the range expected for this patient.`}
      </figcaption>
    </figure>
  );
};
