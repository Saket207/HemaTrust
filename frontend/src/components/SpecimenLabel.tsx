import React from 'react';
import { formatDateTime, sexWord } from '../utils/bloodValues';
import type { CaseDetailData } from '../types';
import { InfoButton } from './InfoButton';

/** Bars drawn from the sample code, so every label looks different. */
const Barcode: React.FC<{ code: string }> = ({ code }) => {
  let x = 0;
  const bars = [...code.replace(/^0x/, '').slice(0, 40)].map((ch, i) => {
    const n = parseInt(ch, 16) || 0;
    const bar = { x, w: 1 + (n % 4), i };
    x += bar.w + 1 + (n >> 2);
    return bar;
  });
  return (
    <svg className="wk-barcode" viewBox={`0 0 ${x || 1} 40`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {bars.map((b) => <rect key={b.i} x={b.x} width={b.w} height="40" />)}
    </svg>
  );
};

const ageAt = (born: string, when: string) => {
  const years = (new Date(when).getTime() - new Date(born).getTime()) / (365.25 * 86400000);
  return Number.isFinite(years) ? Math.floor(years) : null;
};

export const SpecimenLabel: React.FC<{ patient: CaseDetailData['patient']; collectedAt: string }> = ({ patient, collectedAt }) => {
  const age = ageAt(patient.date_of_birth, collectedAt);
  return (
    <div className="wk-label">
      <p className="wk-label-kicker">The label on the tube says</p>
      <h1 className="wk-label-mrn">{patient.mrn} <InfoButton id="mrn" /></h1>
      <dl>
        <div><dt>Patient</dt><dd>{sexWord(patient.sex)}{age !== null && `, ${age} years`}</dd></div>
        <div><dt>Blood taken</dt><dd>{formatDateTime(collectedAt)}</dd></div>
        <div><dt>Sample code <InfoButton id="sample_ref" /></dt><dd>{patient.sample_ref.slice(0, 14)}</dd></div>
      </dl>
      <Barcode code={patient.sample_ref} />
    </div>
  );
};
