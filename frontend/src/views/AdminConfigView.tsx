import React, { useEffect, useState } from 'react';
import { CircleCheck, Lock, RotateCcw, Save, TriangleAlert } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { ThresholdConfig } from '../types';
import { timesWords } from '../components/charts/metrics';
import { InfoButton } from '../components/InfoButton';
import '../styles/workspace/b-pages.css';
import { readableError } from '../utils/bloodValues';

const SCALE_END = 10;
const at = (log10: number) => `${Math.min(100, Math.max(0, (log10 / SCALE_END) * 100))}%`;

/** The whole evidence scale as one bar: released, review, locked. */
const LimitScale: React.FC<{ cfg: ThresholdConfig }> = ({ cfg }) => {
  const review = Math.min(cfg.flag_log10_lr, SCALE_END);
  const lock = Math.min(Math.max(cfg.lock_log10_lr, review), SCALE_END);
  return (
    <figure className="b-scale">
      <figcaption>How much more likely the blood is to be someone else's</figcaption>
      <div className="b-scale-bar" aria-hidden="true">
        <span className="is-safe" style={{ width: at(review) }}><CircleCheck size={18} /> <b>Released</b></span>
        <span className="is-review" style={{ width: at(lock - review) }}><TriangleAlert size={18} /> <b>Needs review</b></span>
        <span className="is-locked" style={{ width: at(SCALE_END - lock) }}><Lock size={18} /> <b>Locked</b></span>
      </div>
      <div className="b-scale-ticks" aria-hidden="true">
        {[['1x', 0], ['1,000x', 3], ['1 million x', 6], ['1 billion x', 9]].map(([t, v]) => <span key={t} style={{ left: at(v as number) }}>{t}</span>)}
      </div>
      {cfg.lock_log10_lr < cfg.flag_log10_lr ? (
        <p className="b-note b-note-locked" role="alert">
          <TriangleAlert size={20} aria-hidden="true" /> <span>The lock limit is below the review limit. Raise the lock limit or lower the review limit.</span>
        </p>
      ) : (
      <ul className="b-scale-words" aria-live="polite">
        <li>A sample is <b>sent to review</b> when it is <b>{timesWords(cfg.flag_log10_lr)} times</b> more likely to be someone else's.</li>
        <li>A sample is <b>locked</b> when it is <b>{timesWords(cfg.lock_log10_lr)} times</b> more likely to be someone else's.</li>
        <li>A sample that passes is still <b>sent to review</b> when the second opinion is at least <b>{Math.round(cfg.second_opinion_flag * 100)}% suspicious</b>.</li>
      </ul>
      )}
    </figure>
  );
};

interface FieldProps {
  label: string;
  help: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled: boolean;
  onChange: (v: number) => void;
}

const LimitField: React.FC<FieldProps> = ({ label, help, value, min, max, step, disabled, onChange }) => (
  <div className="b-field-row">
    <div>
      <b>{label}</b>
      <p>{help}</p>
    </div>
    <div className="b-field-inputs">
      <input
        type="range" aria-label={`${label}, slider`} min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <input
        className="ht-input" type="number" aria-label={label} min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  </div>
);

/** Settings: the real limits the identity engine uses, with a live explanation. Only the lab director can change them. */
export const AdminConfigView: React.FC = () => {
  const { hasPermission } = useAuth();
  const canEdit = hasPermission('config:write');
  const [saved, setSaved] = useState<ThresholdConfig | null>(null);
  const [cfg, setCfg] = useState<ThresholdConfig | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getThresholds().then((c) => {
      setSaved(c);
      setCfg(c);
    }).catch((err) => setMessage({ ok: false, text: readableError(err, 'The limits could not be loaded.') }));
  }, []);

  if (!cfg || !saved)
    return <div className="ht-page">{message ? <p className="b-note b-note-locked" role="alert">{message.text}</p> : <p role="status">Loading the limits...</p>}</div>;

  const set = (key: 'flag_log10_lr' | 'lock_log10_lr' | 'second_opinion_flag' | 'prior_wbit') => (value: number) => {
    setMessage(null);
    setCfg({ ...cfg, [key]: value });
  };
  const changed = (['flag_log10_lr', 'lock_log10_lr', 'second_opinion_flag', 'prior_wbit'] as const).some((k) => cfg[k] !== saved[k]);
  const wrongOrder = cfg.lock_log10_lr < cfg.flag_log10_lr;
  const badRate = !(cfg.prior_wbit > 0 && cfg.prior_wbit < 0.1);

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const next = await api.updateThresholds(cfg);
      setSaved(next);
      setCfg(next);
      setMessage({ ok: true, text: 'Saved. New samples use these limits from now on. Older decisions stay as they were.' });
    } catch (err) {
      setMessage({ ok: false, text: readableError(err, 'The limits could not be saved.') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ht-page b-page">
      <header className="b-head">
        <div>
          <h1>Settings: decision limits <InfoButton id="likelihood_ratio" size="sm" /></h1>
          <p>
            These limits decide when a sample is stopped. Lower limits catch more swaps, but also stop more good samples.
            The starting values were chosen by the accuracy study, not by hand.
          </p>
        </div>
      </header>

      {!canEdit && (
        <p className="b-note b-note-review"><Lock size={20} aria-hidden="true" /> <span>You can look, but only the lab director (admin) can change these limits.</span></p>
      )}

      <LimitScale cfg={cfg} />

      <form
        className="b-settings"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <LimitField
          label="Review limit" min={0} max={SCALE_END} step={0.001} disabled={!canEdit} value={cfg.flag_log10_lr} onChange={set('flag_log10_lr')}
          help={`Written as a power of ten: ${cfg.flag_log10_lr} means ${timesWords(cfg.flag_log10_lr)} times.`}
        />
        <LimitField
          label="Lock limit" min={0} max={SCALE_END} step={0.001} disabled={!canEdit} value={cfg.lock_log10_lr} onChange={set('lock_log10_lr')}
          help={`Also a power of ten: ${cfg.lock_log10_lr} means ${timesWords(cfg.lock_log10_lr)} times. It must not be below the review limit.`}
        />
        <LimitField
          label="Second opinion limit" min={0} max={1} step={0.000001} disabled={!canEdit} value={cfg.second_opinion_flag} onChange={set('second_opinion_flag')}
          help={`From 0 (review everything) to 1 (never). Now ${Math.round(cfg.second_opinion_flag * 100)}%. The second opinion can only add reviews. It can never release a stopped sample.`}
        />
        <LimitField
          label="How common swaps are" min={0.0001} max={0.01} step={0.0001} disabled={!canEdit} value={cfg.prior_wbit} onChange={set('prior_wbit')}
          help={badRate ? 'Give a share between 0 and 0.1.' : `Now about 1 in ${Math.round(1 / cfg.prior_wbit).toLocaleString('en-GB')} samples. It turns the evidence into the "chance of wrong blood" shown on each case.`}
        />

        {message && <p className={`b-note ${message.ok ? 'b-note-safe' : 'b-note-locked'}`} role="status">{message.text}</p>}

        {canEdit && (
          <div className="b-settings-actions">
            <button type="submit" className="ht-btn ht-btn-primary" disabled={!changed || wrongOrder || badRate || saving}>
              <Save size={18} aria-hidden="true" /> {saving ? 'Saving...' : 'Save limits'}
            </button>
            <button type="button" className="ht-btn" disabled={!changed || saving} onClick={() => setCfg(saved)}>
              <RotateCcw size={18} aria-hidden="true" /> Undo changes
            </button>
          </div>
        )}
      </form>
      <p className="b-source">Where these values come from: {cfg.source || 'built-in values'}.</p>
    </div>
  );
};
