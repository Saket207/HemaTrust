import React from 'react';
import { InfoButton } from './InfoButton';

const FULL = 6;

/** How much history there is to compare with, shown as filled tubes. */
export const ConfidenceMeter: React.FC<{ sampleCount: number; isStale?: boolean }> = ({ sampleCount, isStale = false }) => {
  const words =
    sampleCount === 0
      ? 'There is no earlier result, so nothing can be compared.'
      : sampleCount < 3
        ? 'That is little history, so a swap is harder to see. The expected ranges are wider.'
        : 'That is enough history for a good comparison.';
  return (
    <div className="wk-history">
      <h3>Earlier results used: {sampleCount} <InfoButton id="biological_baseline" /></h3>
      <div className="wk-history-tubes" aria-hidden="true">
        {Array.from({ length: FULL }, (_, i) => (
          <i key={i} className={i < sampleCount ? 'is-full' : undefined} style={{ '--i': i } as React.CSSProperties} />
        ))}
      </div>
      <p>{words}{isStale && ' The last one is more than two years old, so be extra careful.'}</p>
    </div>
  );
};
