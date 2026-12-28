import React, { useId } from 'react';

/** A round printed seal with a blood drop, for the proof certificates. Decoration only: the words are next to it. */
export const Seal: React.FC<{ line: string }> = ({ line }) => {
  const id = `seal${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const teeth = Array.from({ length: 32 }, (_, i) => {
    const a = (i / 32) * Math.PI * 2;
    const b = ((i + 0.5) / 32) * Math.PI * 2;
    return `${70 + 68 * Math.cos(a)},${70 + 68 * Math.sin(a)} ${70 + 62 * Math.cos(b)},${70 + 62 * Math.sin(b)}`;
  }).join(' ');
  return (
    <svg className="b-seal" viewBox="0 0 140 140" aria-hidden="true">
      <polygon points={teeth} className="b-seal-disc" />
      <circle cx="70" cy="70" r="55" className="b-seal-ring" />
      <circle cx="70" cy="70" r="36" className="b-seal-ring" />
      <path id={id} d="M70 70 m-42.500 0 a42.500 42.500 0 1 1 85 0 a42.500 42.500 0 1 1 -85 0" fill="none" />
      <text className="b-seal-text">
        <textPath href={`#${id}`} startOffset="0" textLength="262" lengthAdjust="spacing">{line}</textPath>
      </text>
      <path d="M70 46c11 13 18 21 18 31a18 18 0 0 1-36 0c0-10 7-18 18-31z" className="b-seal-drop" />
      <path d="M61 77l7 7 12-14" className="b-seal-tick" />
    </svg>
  );
};
