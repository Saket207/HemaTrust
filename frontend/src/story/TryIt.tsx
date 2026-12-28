import { useMemo, useState } from 'react';
import { ReceiptPrinter } from '../effects/ReceiptPrinter';
import { SAMPLES, check, times, type SampleKey } from './asha';
import type { Param } from '../demo/engine';

const NAMES: [Param, string, string, number][] = [
  ['hemoglobin', 'Hgb', 'g/dL', 1], ['rbc', 'RBC', 'M/uL', 2], ['mcv', 'MCV', 'fL', 1], ['mch', 'MCH', 'pg', 1],
  ['rdw', 'RDW', '%', 1], ['wbc', 'WBC', 'K/uL', 1], ['platelets', 'PLT', 'K/uL', 0],
];

/** The reader picks a tube, and the real engine answers on paper. */
export const TryIt: React.FC = () => {
  const [pick, setPick] = useState<SampleKey>('swapped');
  const { values, result } = useMemo(() => {
    const values = SAMPLES[pick].values;
    return { values, result: check(values) };
  }, [pick]);
  const lr = result.evidence!.log10_lr;
  const released = result.routing === 'PROCEED';
  const verdict = released
    ? ({ label: 'Released', tone: 'released' } as const)
    : result.routing === 'HARD_LOCK'
      ? ({ label: 'Locked', tone: 'locked' } as const)
      : ({ label: 'Needs review', tone: 'review' } as const);
  const plain = lr > 0
    ? `These values are about ${times(lr)} times more likely to come from another patient than from Asha.`
    : `These values fit Asha about ${times(-lr)} times better than another patient.`;
  return (
    <section className="ty" id="try-it">
      <div className="ty-in">
        <div className="ty-copy">
          <h2>Put a tube in the machine</h2>
          <p>Both tubes say "Asha" on the label. Only one holds her blood. Pick one, and the real HemaTrust engine checks it here in your browser.</p>
          <div className="ty-pick" role="radiogroup" aria-label="Which tube">
            {(Object.keys(SAMPLES) as SampleKey[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={pick === k} onClick={() => setPick(k)}>
                <svg viewBox="0 0 24 60" width="22" height="54" aria-hidden="true">
                  <rect x="4" y="2" width="16" height="11" rx="2" fill="var(--cap)" />
                  <path d="M6 13h12v37a6 6 0 0 1-12 0z" fill="var(--paper-3)" stroke="var(--ink)" />
                  <path d="M6.700 27h10.600v23a5.300 5.300 0 0 1-10.600 0z" fill={k === 'own' ? 'var(--blood)' : 'var(--blood-deep)'} />
                </svg>
                {SAMPLES[k].button}
              </button>
            ))}
          </div>
          <p className="ty-plain" aria-live="polite">{plain}</p>
          <p className="ty-small">Asha and Meera are made-up patients. Press the button on the printer to tear the paper off.</p>
        </div>
        <ReceiptPrinter key={pick} title="HemaTrust" subtitle="Blood identity check" code={`asha-${pick}`}
          meta={[['Label says', 'ASHA, Bed 4'], ['Earlier samples', '5']]}
          display={{ label: 'Checking label', value: 'ASHA' }}
          rows={NAMES.map(([key, label, unit, d]) => {
            const e = result.evidence!.per_parameter[key]!;
            const odd = values[key]! < e.expected_low || values[key]! > e.expected_high;
            return { label, value: `${values[key]!.toFixed(d)} ${unit}`, note: odd ? 'odd' as const : 'ok' as const };
          })}
          verdict={verdict} footer={released ? 'Fits her own history' : 'Hold. Take a new sample.'} />
      </div>
    </section>
  );
};
