import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { CircleCheck, CircleDashed, Droplet, FileText, Phone, Plus, QrCode, RotateCcw, TriangleAlert, UserCheck, type LucideIcon } from 'lucide-react';
import { checkSample, type PriorSample, type Values } from '../demo/engine';
import './first-test.css';

/* Leela is made up. Every stamp on today's paper comes from the real engine and the same rule as in the app:
   an old report from outside can raise a warning, but it can never make the answer better. */
const v = (hemoglobin: number, rbc: number, mcv: number, mch: number, rdw: number, wbc: number, platelets: number): Values => ({
  hemoglobin, rbc, mcv, mch, rdw, wbc, platelets,
});
const NOW = '2026-12-14T09:00:00Z';
const TODAY = v(11.9, 4.1, 87.0, 29.0, 13.4, 7.2, 240);
const OLD = {
  fits: v(12.1, 4.18, 86.6, 28.9, 13.5, 6.8, 248),
  misfit: v(14.6, 4.63, 94.6, 31.5, 12.4, 5.6, 205),
} as const;
type Old = keyof typeof OLD;
const OWN: PriorSample[] = [
  { collected_at: '2026-12-10T09:00:00Z', values: v(12.0, 4.13, 86.8, 29.1, 13.4, 6.9, 236) },
  { collected_at: '2026-12-11T09:00:00Z', values: v(11.8, 4.07, 87.2, 29.0, 13.5, 7.4, 245) },
  { collected_at: '2026-12-12T09:00:00Z', values: v(12.1, 4.16, 86.9, 29.1, 13.3, 6.6, 252) },
];
const ENOUGH = OWN.length;

type Tone = 'first' | 'review' | 'released';
const STAMPS: Record<Tone, { word: string; icon: LucideIcon }> = {
  first: { word: 'First sample', icon: Droplet },
  review: { word: 'Needs review', icon: TriangleAlert },
  released: { word: 'Released', icon: CircleCheck },
};

function judge(old: Old, count: number): Tone {
  const own = OWN.slice(0, count);
  const alone = checkSample(TODAY, own, NOW).routing;
  const outside = { collected_at: '2026-05-18T09:00:00Z', values: OLD[old] };
  const warns = count < ENOUGH && checkSample(TODAY, [outside, ...own], NOW).routing !== 'PROCEED';
  if (warns || alone === 'FLAG_FOR_REVIEW' || alone === 'HARD_LOCK') return 'review';
  return alone === 'PROCEED' ? 'released' : 'first';
}

const ROWS: [keyof Values, string, number][] = [['hemoglobin', 'Hgb', 1], ['mcv', 'Cell size', 1], ['platelets', 'Platelets', 0]];

const WAYS: { key: string; icon: LucideIcon; label: string; done: string }[] = [
  { key: 'phone', icon: Phone, label: 'Call the other lab', done: 'by phone' },
  { key: 'qr', icon: QrCode, label: 'Use its website or QR code', done: 'on the website of the other lab' },
  { key: 'paper', icon: FileText, label: 'See the original paper', done: 'with the original paper' },
];

/** A rubber stamp that lands again each time its word changes. */
const Stamp: React.FC<{ word: string; icon: LucideIcon; tone: string; turn?: number }> = ({ word, icon: Icon, tone, turn = -7 }) => {
  const reduce = useReducedMotion();
  return (
    <motion.span key={word} className={`nf-stamp nf-${tone}`}
      initial={reduce ? false : { opacity: 0, scale: 2, rotate: turn - 10 }}
      whileInView={{ opacity: 1, scale: 1, rotate: turn }} viewport={{ once: true, amount: 0.6 }}
      style={reduce ? { rotate: turn } : undefined}
      transition={{ delay: 0.12, type: 'spring', stiffness: 520, damping: 26, opacity: { delay: 0.12, duration: 0.1 } }}>
      <Icon size={18} strokeWidth={2.6} aria-hidden="true" />{word}
    </motion.span>
  );
};

const Sheet: React.FC<{ from: string; when: string; values: Values; odd?: boolean; children: React.ReactNode }> = ({ from, when, values, odd, children }) => (
  <div className="nf-sheet">
    <p className="nf-from">{from}</p>
    <p className="nf-when">{when}</p>
    <dl>
      {ROWS.map(([key, name, d]) => (
        <div key={key} className={odd ? 'is-odd' : ''}><dt>{name}</dt><dd>{values[key]!.toFixed(d)}</dd></div>
      ))}
    </dl>
    <div className="nf-mark">{children}</div>
  </div>
);

export const FirstTest: React.FC = () => {
  const reduce = useReducedMotion();
  const [old, setOld] = useState<Old>('misfit');
  const [way, setWay] = useState<string | null>(null);
  const [own, setOwn] = useState(0);
  const tone = judge(old, own);
  const away = own >= ENOUGH;
  const confirmed = WAYS.find((w) => w.key === way);
  const spring = reduce ? { duration: 0 } : { type: 'spring' as const, stiffness: 170, damping: 22 };

  const meaning = own
    ? 'Our own earlier tests decide now. See the last step below.'
    : tone === 'review'
      ? 'The two papers do not look like the same person. So the old report raises a warning, and a person must look before anything goes on.'
      : 'The two papers look like the same person. That is nice to know, but the tube still says "First sample". Old paper cannot clear it.';
  const ownLine = away
    ? 'Three of our own tests are enough. The old report is put away and is not used any more.'
    : own
      ? `Today's tube is now compared with ${own === 1 ? 'one test' : 'two tests'} that we made ourselves. The old report can still raise a warning, and nothing more.`
      : 'We trust the tests we make ourselves. Add them one by one, and watch the desk.';

  return (
    <section className="nf" aria-label="A first test, and old reports from another lab">
      <div className="nf-new-patient">
        <img src={`${import.meta.env.BASE_URL}media/cap.webp`} alt="A gloved hand holding up an empty blood tube" loading="lazy" />
        <div className="nf-np-copy">
          <h2>What if it is her first test?</h2>
          <p>Leela is new here. There is nothing to compare her blood with, so HemaTrust does not guess. It says so.</p>
          <div className="nf-card" role="img" aria-label="Leela's record card. All the lines for earlier results are empty. It is stamped: First sample.">
            <p>Leela, Bed 9</p>
            <span>Earlier results</span>
            <i /><i /><i />
            <Stamp {...STAMPS.first} tone="first" turn={-9} />
          </div>
          <p>If she needs donated blood, it asks for a second sample first, taken at another time. Two samples that agree are much safer than one.</p>
        </div>
      </div>

      <div className="nf-in">
        <div className="nf-head">
          <h2>What if an old report is fake?</h2>
          <p>Leela brings a report from another lab. Staff can add it. But paper can be wrong, and paper can be changed. So this report gets very little power.</p>
        </div>

        <div className="nf-work">
          <div className="nf-desk">
            <motion.div className="nf-paper nf-old" animate={away ? { x: '-7%', y: '9%', rotate: -11, scale: 0.9 } : { x: 0, y: 0, rotate: -3, scale: 1 }} initial={false} transition={spring}>
              <Sheet from="Another lab" when="Leela, in May" values={OLD[old]} odd={old === 'misfit' && !own}>
                {away
                  ? <Stamp word="Not used" icon={CircleDashed} tone="ink" turn={5} />
                  : confirmed
                    ? <Stamp word="Confirmed" icon={UserCheck} tone="ink" turn={4} />
                    : <Stamp word="Not confirmed" icon={CircleDashed} tone="ink" turn={5} />}
                <span className="nf-tape">From outside</span>
              </Sheet>
            </motion.div>
            <div className="nf-paper nf-new">
              {OWN.map((o, i) => (
                <motion.span key={o.collected_at} className="nf-under" aria-hidden="true" initial={false} transition={spring}
                  animate={i < own ? { opacity: 1, x: (i + 1) * 5, y: (i + 1) * -6, rotate: 2 + (i + 1) * 1.6 } : { opacity: 0, x: 60, y: -40, rotate: 14 }} style={{ zIndex: -1 - i }} />
              ))}
              <div className="nf-top"><Sheet from="Our lab" when="Leela, today" values={TODAY}><Stamp {...STAMPS[tone]} tone={tone} /></Sheet></div>
            </div>
          </div>

          <ol className="nf-steps">
            <li>
              <h3>Compare the two papers</h3>
              <div className="nf-choose" role="group" aria-label="Which old report does she bring">
                <button type="button" aria-pressed={old === 'fits'} onClick={() => { setOld('fits'); setOwn(0); }}>The old report fits</button>
                <button type="button" aria-pressed={old === 'misfit'} onClick={() => { setOld('misfit'); setOwn(0); }}>It does not fit</button>
              </div>
              <p aria-live="polite">{meaning}</p>
            </li>
            <li>
              <h3>A second person checks the paper</h3>
              <div className="nf-ways" role="group" aria-label="How the report is checked">
                {WAYS.map(({ key, icon: Icon, label }) => (
                  <button key={key} type="button" aria-pressed={way === key} onClick={() => setWay(way === key ? null : key)}>
                    <Icon size={22} aria-hidden="true" />{label}
                  </button>
                ))}
              </div>
              <p aria-live="polite">
                {confirmed
                  ? `Confirmed ${confirmed.done}. Now look at our own paper: its stamp did not change. Even a confirmed report can never clear a tube.`
                  : 'Until then the report is marked "From outside, not confirmed". The person who added it cannot be the one who confirms it.'}
              </p>
            </li>
            <li>
              <h3>Our own tests take over</h3>
              <div className="nf-own">
                <button type="button" onClick={() => setOwn(away ? 0 : own + 1)}>
                  {away ? <RotateCcw size={22} aria-hidden="true" /> : <Plus size={22} aria-hidden="true" />}{away ? 'Start again' : 'Add one of our own tests'}
                </button>
                <span className="nf-tubes" role="img" aria-label={`${own} of ${ENOUGH} own tests`}>
                  {OWN.map((o, i) => (
                    <svg key={o.collected_at} viewBox="0 0 24 60" width="20" height="50" aria-hidden="true">
                      <rect x="4" y="2" width="16" height="11" rx="2" fill="var(--cap)" />
                      <path d="M6 13h12v37a6 6 0 0 1-12 0z" fill="var(--paper-3)" stroke="var(--ink)" />
                      <motion.path d="M6.700 24h10.600v26a5.300 5.300 0 0 1-10.600 0z" fill="var(--blood)" initial={false}
                        animate={{ scaleY: i < own ? 1 : 0 }} transition={reduce ? { duration: 0 } : { duration: 0.5 }} style={{ transformBox: 'fill-box', transformOrigin: '50% 100%' }} />
                    </svg>
                  ))}
                </span>
              </div>
              <p aria-live="polite">{ownLine}</p>
            </li>
          </ol>
        </div>

        <div className="nf-limit">
          <h3>What the blockchain can show, and what it cannot</h3>
          <p><b>It can show</b> that this report was not changed after it was added.</p>
          <p><b>It cannot show</b> that the report was true before that. A careful fake can still get in. That is why an old report can raise a warning, but can never clear a tube.</p>
        </div>
      </div>
    </section>
  );
};
