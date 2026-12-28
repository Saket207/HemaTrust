import React, { useEffect, useRef, useState } from 'react';
import { FingerprintStrip, sameFingerprint } from '../components/proof/FingerprintStrip';

const START = 'Sample 7F3A: locked, 16 November 2026';

const fingerprint = async (text: string) => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

/** Lets the reader change one letter and watch the real SHA-256 fingerprint change. */
export const HashToy: React.FC = () => {
  const [text, setText] = useState(START);
  const [sealed, setSealed] = useState('');
  const [now, setNow] = useState('');
  const latest = useRef(text);
  latest.current = text;

  useEffect(() => {
    if (!window.crypto?.subtle) return; // only offered on https or localhost
    fingerprint(START).then(setSealed);
  }, []);
  useEffect(() => {
    if (!window.crypto?.subtle) return;
    fingerprint(text).then((h) => latest.current === text && setNow(h));
  }, [text]);

  if (!sealed || !now) return null;
  const same = sameFingerprint(sealed, now);
  return (
    <div className="m-toy">
      <label htmlFor="m-toy-text">Change one letter of this record:</label>
      <div className="m-toy-line">
        <input id="m-toy-text" className="ht-input" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="button" className="ht-btn" onClick={() => setText(START)} disabled={text === START}>Put it back</button>
      </div>
      <div className="b-strips">
        <FingerprintStrip hash={sealed} label="Sealed fingerprint" tone={same ? 'match' : 'ink'} />
        <FingerprintStrip hash={now} label="Fingerprint of the text now" compareWith={sealed} tone={same ? 'match' : 'ink'} />
      </div>
      <p className={`m-toy-verdict ${same ? 'is-same' : 'is-broken'}`} role="status">
        {same ? 'Match: nothing was changed.' : 'Broken: the text was changed. The red bars show where the two codes differ.'}
      </p>
    </div>
  );
};
