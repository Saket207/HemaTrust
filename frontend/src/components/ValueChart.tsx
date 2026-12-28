import React from 'react';
import { formatDate, formatValue, type CheckedValue } from '../utils/bloodValues';
import { InfoButton } from './InfoButton';

const W = 256;
const H = 152;
const LEFT = 50;
const RIGHT = 22;
const TOP = 16;
const BOTTOM = 34;

/** The sentence under each chart. It says the same thing as the picture. */
function valueSentence(v: CheckedValue): string {
  const today = `${formatValue(v.today, v.digits)} ${v.unit}`;
  if (v.today === null) return 'Not measured in this sample.';
  if (v.low === null || v.high === null) return `Today ${today}. No expected range yet.`;
  const range = `${formatValue(v.low, v.digits)} to ${formatValue(v.high, v.digits)}`;
  const place = v.position === 'inside' ? 'Inside' : v.position === 'above' ? 'Above' : 'Below';
  return `${place} this patient’s range of ${range}.`;
}

/**
 * One blood value over time: the dotted band is the range expected for this patient,
 * round dots are earlier results, the big mark is today.
 */
export const ValueChart: React.FC<{ value: CheckedValue; collectedAt: string; order: number }> = ({ value: v, collectedAt, order }) => {
  const odd = v.position === 'above' || v.position === 'below';
  const points = v.history.map((h) => ({ ...h, isToday: false }));
  if (v.today !== null) points.push({ at: collectedAt, value: v.today, isToday: true });

  const all = [...points.map((p) => p.value), v.low, v.high].filter((n): n is number => n !== null);
  const min = Math.min(...all);
  const max = Math.max(...all);
  const pad = (max - min || Math.abs(max) * 0.1 || 1) * 0.16;
  const y = (n: number) => TOP + (1 - (n - (min - pad)) / (max - min + 2 * pad)) * (H - TOP - BOTTOM);
  const x = (i: number) => (points.length < 2 ? W - RIGHT : LEFT + 14 + (i * (W - LEFT - RIGHT - 14)) / (points.length - 1));
  const today = points.length - 1;
  const bandTop = v.high !== null ? y(v.high) : 0;
  const bandHeight = v.low !== null && v.high !== null ? y(v.low) - bandTop : 0;
  const pattern = `wk-dots-${v.key}`;

  return (
    <figure className={`wk-chart${odd ? ' wk-chart-odd' : ''}`} style={{ '--order': order } as React.CSSProperties}>
      <figcaption>
        <span className="wk-chart-name"><b>{v.name}</b> {v.code}</span>
        <InfoButton id={v.infoId} />
        <span className="wk-chart-today">{v.today === null ? '-' : v.today.toFixed(v.digits)}<small>{v.unit}</small></span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false">
        <defs>
          <pattern id={pattern} width="6" height="6" patternUnits="userSpaceOnUse">
            <circle cx="1.500" cy="1.500" r="1" className="wk-chart-dot" /><circle cx="4.500" cy="4.500" r="1" className="wk-chart-dot" />
          </pattern>
        </defs>
        {v.low !== null && v.high !== null && (
          <g className="wk-chart-band">
            <rect x={LEFT} y={bandTop} width={W - LEFT - 6} height={bandHeight} className="wk-chart-band-fill" />
            <rect x={LEFT} y={bandTop} width={W - LEFT - 6} height={bandHeight} fill={`url(#${pattern})`} />
            <path d={`M${LEFT} ${bandTop}H${W - 6}M${LEFT} ${bandTop + bandHeight}H${W - 6}`} className="wk-chart-band-edge" />
          </g>
        )}
        {v.low !== null && v.high !== null && (
          <>
            <text x={LEFT - 6} y={Math.min(bandTop + 4, bandTop + bandHeight / 2 - 4)} textAnchor="end">{formatValue(v.high, v.digits)}</text>
            <text x={LEFT - 6} y={Math.max(bandTop + bandHeight + 5, bandTop + bandHeight / 2 + 11)} textAnchor="end">{formatValue(v.low, v.digits)}</text>
          </>
        )}
        <path d={`M${LEFT} ${H - BOTTOM + 8}H${W - 6}`} className="wk-chart-axis" />
        {points.length > 1 && (
          <polyline className={`wk-chart-line${odd ? ' is-odd' : ''}`} points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} />
        )}
        {points.map((p, i) => (
          <g key={`${p.at}-${i}`}>
            <circle cx={x(i)} cy={y(p.value)} r="13" fill="transparent">
              <title>{`${p.isToday ? 'Today' : formatDate(p.at)}: ${formatValue(p.value, v.digits)} ${v.unit}`}</title>
            </circle>
            {!p.isToday && <circle cx={x(i)} cy={y(p.value)} r="4.500" className="wk-chart-past" />}
          </g>
        ))}
        {v.today !== null && (
          <g className="wk-chart-now" style={{ transformOrigin: `${x(today)}px ${y(v.today)}px` }}>
            {odd ? (
              <path d={`M${x(today)} ${y(v.today) - 11}l11 11-11 11-11-11z`} className="wk-chart-mark is-odd" />
            ) : (
              <circle cx={x(today)} cy={y(v.today)} r="8" className="wk-chart-mark" />
            )}
          </g>
        )}
        {points.length > 1 && <text x={LEFT} y={H - 8}>{formatDate(points[0].at)}</text>}
        <text x={W - 6} y={H - 8} textAnchor="end" className="wk-chart-nowlabel">this sample</text>
      </svg>
      <p>{valueSentence(v)}</p>
    </figure>
  );
};
