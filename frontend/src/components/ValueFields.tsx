import React from 'react';
import { BLOOD_VALUES, type BloodValue, type ValueKey } from '../utils/bloodValues';
import type { TypedValues } from '../utils/exampleSamples';
import { InfoButton } from './InfoButton';

interface ValueFieldsProps {
  values: TypedValues;
  errors: Partial<Record<ValueKey, string>>;
  onChange: (key: ValueKey, text: string) => void;
  onLeave: (value: BloodValue) => void;
  /** Hint under a field when there is no error */
  hint?: (value: BloodValue) => string | undefined;
  placeholder?: (value: BloodValue) => string | undefined;
}

/** The seven blood values, each with its unit, its usual range and an "i" button. */
export const ValueFields: React.FC<ValueFieldsProps> = ({ values, errors, onChange, onLeave, hint, placeholder }) => (
  <div className="wk-value-grid">
    {BLOOD_VALUES.map((v) => (
      <div className="wk-field" key={v.key}>
        <div className="wk-field-top">
          <label htmlFor={`wk-v-${v.key}`}>{v.name} <small>{v.code}</small></label>
          <InfoButton id={v.infoId} />
        </div>
        <div className="wk-unit">
          <input
            id={`wk-v-${v.key}`} data-field={v.key} className="ht-input" inputMode="decimal" enterKeyHint="next" autoComplete="off" value={values[v.key]}
            placeholder={placeholder?.(v)} onChange={(e) => onChange(v.key, e.target.value.replace(',', '.'))} onBlur={() => onLeave(v)}
            aria-invalid={!!errors[v.key]} aria-describedby={`wk-h-${v.key}`}
          />
          <span>{v.unit}</span>
        </div>
        <p id={`wk-h-${v.key}`} className={errors[v.key] ? 'wk-error' : 'wk-help'}>
          {errors[v.key] ?? hint?.(v) ?? `Usual in adults: ${v.usual[0]} to ${v.usual[1]}`}
        </p>
      </div>
    ))}
  </div>
);
