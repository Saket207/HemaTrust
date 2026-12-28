import { useEffect, useState } from 'react';
import { Link2, Unlink } from 'lucide-react';

const sha256 = async (text: string) => {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
};
const ORIGINAL = 'Sample A-0417: locked, sent for a new blood draw';

const Strip: React.FC<{ hash: string; broken?: boolean }> = ({ hash, broken }) => (
  <svg className={`fp-strip ${broken ? 'is-broken' : ''}`} viewBox="0 0 640 56" preserveAspectRatio="none" aria-hidden="true">
    {[...hash].map((c, i) => <rect key={i} x={i * 10} y={0} width={1.5 + parseInt(c, 16) / 2} height={56} />)}
  </svg>
);

/** A real SHA-256 fingerprint: change one letter and the whole strip changes. */
export const Fingerprint: React.FC = () => {
  const [text, setText] = useState(ORIGINAL);
  const [first, setFirst] = useState('');
  const [now, setNow] = useState('');
  useEffect(() => { void sha256(ORIGINAL).then(setFirst); }, []);
  useEffect(() => {
    let live = true;
    void sha256(text).then((h) => { if (live) setNow(h); });
    return () => { live = false; };
  }, [text]);
  const same = first === now;
  return (
    <section className="fp">
      <div className="fp-in">
        <div>
          <h2>Nobody can quietly change the record</h2>
          <p>Every decision gets a fingerprint: a code worked out from its exact words. The fingerprint is written on a blockchain, a shared notebook where old pages cannot be edited. No name and no blood values go there.</p>
          <p>Try it. Change one letter of this record.</p>
          <label className="fp-field">
            <span>The record</span>
            <textarea className="ht-input" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <button type="button" className="ht-btn" onClick={() => setText(ORIGINAL)} disabled={same}>Put it back</button>
          {/* On a phone the two strips are further down, so the answer is repeated next to the text */}
          <p className={`fp-verdict fp-near ${same ? '' : 'is-broken'}`} aria-hidden="true">
            {same ? <Link2 size={22} /> : <Unlink size={22} />}{same ? 'The fingerprints match.' : 'The fingerprints do not match any more.'}
          </p>
        </div>
        <div className="fp-proof">
          <p className="fp-cap">Fingerprint in the shared notebook</p>
          <Strip hash={first || '0'.repeat(64)} />
          <p className="fp-cap">Fingerprint of the record you see now</p>
          <Strip hash={now || '0'.repeat(64)} broken={!same} />
          <p className={`fp-verdict ${same ? '' : 'is-broken'}`} role="status">
            {same ? <Link2 size={22} aria-hidden="true" /> : <Unlink size={22} aria-hidden="true" />}
            {same ? 'They match. The record is untouched.' : 'They do not match. Someone changed the record.'}
          </p>
        </div>
      </div>
    </section>
  );
};
