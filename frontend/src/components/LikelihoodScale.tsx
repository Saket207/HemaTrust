import React from 'react';
import { likelihoodWords } from '../utils/bloodValues';
import { InfoButton } from './InfoButton';

const MIN = -8;
const MAX = 10;
const place = (log10: number) => ((Math.max(MIN, Math.min(MAX, log10)) - MIN) / (MAX - MIN)) * 100;

interface LikelihoodScaleProps {
  log10: number;
  limits?: { flag_log10_lr?: number; lock_log10_lr?: number };
}

/** A ruler from "this patient" to "another patient", with the lab's review and lock limits on it. */
export const LikelihoodScale: React.FC<LikelihoodScaleProps> = ({ log10, limits }) => {
  const words = likelihoodWords(log10);
  const flag = limits?.flag_log10_lr;
  const lock = limits?.lock_log10_lr;
  return (
    <div className="wk-scale">
      <h3>Whose blood is it? <InfoButton id="likelihood_ratio" /></h3>
      <p className="wk-scale-words">These values are <strong>{words}</strong>.</p>
      <div className="wk-scale-ruler" aria-hidden="true">
        <div className="wk-scale-bar">
          {flag !== undefined && lock !== undefined && (
            <>
              <span className="is-fit" style={{ width: `${place(flag)}%` }} />
              <span className="is-review" style={{ width: `${place(lock) - place(flag)}%` }} />
              <span className="is-lock" style={{ width: `${100 - place(lock)}%` }} />
            </>
          )}
        </div>
        <span className="wk-scale-needle" style={{ left: `${place(log10)}%` }} />
      </div>
      <div className="wk-scale-ends"><span>This patient</span><span>Another patient</span></div>
      {flag !== undefined && lock !== undefined && (
        <ul className="wk-scale-key">
          <li><i className="is-fit" />Released</li>
          <li><i className="is-review" />Needs review</li>
          <li><i className="is-lock" />Locked</li>
        </ul>
      )}
    </div>
  );
};
