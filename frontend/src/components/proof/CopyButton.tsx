import React, { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';

/** Copies a long code and says so. `what` completes "Copy ..." for screen readers. */
export const CopyButton: React.FC<{ text: string; what: string }> = ({ text, what }) => {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  const copy = () => {
    if (!navigator.clipboard) return setState('failed');
    navigator.clipboard.writeText(text).then(() => setState('copied'), () => setState('failed'));
  };

  return (
    <button type="button" className="b-copy" onClick={copy} aria-label={`Copy ${what}`}>
      {state === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      <span aria-live="polite">{state === 'copied' ? 'Copied' : state === 'failed' ? 'Not copied' : 'Copy'}</span>
    </button>
  );
};
