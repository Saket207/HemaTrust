import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BadgeCheck, Ban, FileInput, Plus } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { CBCReportData, OutsideConfirmMethod, OutsideReport } from '../types';
import { BLOOD_VALUES, formatDate, formatValue, readableError } from '../utils/bloodValues';
import { Dialog } from './Dialog';
import { InfoButton } from './InfoButton';
import { OldReportModal } from './OldReportModal';
import { OutsideBadge } from './OutsideBadge';
import '../styles/workspace/forms.css';
import '../styles/workspace/outside.css';

const METHODS: { id: OutsideConfirmMethod; title: string; text: string; done: string }[] = [
  { id: 'PHONE', title: 'By phone', text: 'I called the other lab. They read the same numbers to me.', done: 'by phone' },
  { id: 'WEBSITE_OR_QR', title: 'On their website or QR code', text: 'I opened the report on the other lab’s own website.', done: 'on the lab’s website or QR code' },
  { id: 'PAPER_ORIGINAL', title: 'The original paper', text: 'I saw the original paper, not a copy or a photo.', done: 'with the original paper' },
];

const ConfirmModal: React.FC<{ report: OutsideReport; onClose: () => void; onDone: () => void }> = ({ report, onClose, onDone }) => {
  const [decision, setDecision] = useState<'CONFIRMED' | 'REJECTED' | null>(null);
  const [method, setMethod] = useState<OutsideConfirmMethod | null>(null);
  const [errors, setErrors] = useState<{ decision?: string; method?: string; send?: string }>({});
  const [sending, setSending] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const found: typeof errors = {};
    if (!decision) found.decision = 'Choose one.';
    else if (decision === 'CONFIRMED' && !method) found.method = 'Choose how you checked it.';
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      form.current?.querySelector<HTMLElement>(`[data-field="${first}"]`)?.focus();
      return;
    }
    setSending(true);
    try {
      await api.confirmOutsideReport(report.id, { decision: decision!, ...(decision === 'CONFIRMED' ? { method: method! } : {}) });
      onDone();
    } catch (err) {
      setErrors({ send: readableError(err, 'This could not be saved. The person who added a report cannot confirm it.') });
      setSending(false);
    }
  };

  return (
    <Dialog
      title="Is this old report real?"
      label={`${report.outside_lab_name}, ${report.outside_report_no}`}
      icon={<BadgeCheck size={22} />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ht-btn" onClick={onClose} disabled={sending}>Cancel</button>
          <button type="submit" form="wk-confirm" className="ht-btn ht-btn-primary" disabled={sending}>
            {sending ? 'Saving...' : decision === 'REJECTED' ? 'Reject the report' : 'Confirm the report'}
          </button>
        </>
      }
    >
      <form id="wk-confirm" ref={form} className="wk-form" onSubmit={submit} noValidate>
        <p className="wk-note">Added by {report.added_by_name}. A second person must check it. Compare these numbers with the other lab:</p>
        <ValueList report={report} />
        <fieldset className="wk-choices">
          <legend>What did you find? <InfoButton id="outside_confirm" /></legend>
          <label className="wk-choice wk-tone-released">
            <input
              type="radio" name="or-decision" data-field="decision" checked={decision === 'CONFIRMED'}
              onChange={() => { setDecision('CONFIRMED'); setErrors({}); }}
            />
            <BadgeCheck size={22} aria-hidden="true" />
            <span><b>It is real</b>The other lab has the same report with the same numbers.</span>
          </label>
          <label className="wk-choice wk-tone-locked">
            <input type="radio" name="or-decision" checked={decision === 'REJECTED'} onChange={() => { setDecision('REJECTED'); setErrors({}); }} />
            <Ban size={22} aria-hidden="true" />
            <span><b>It is wrong</b>The other lab does not know it, or a number is different. It is not used any more.</span>
          </label>
          {errors.decision && <p className="wk-error" role="alert">{errors.decision}</p>}
        </fieldset>
        {decision === 'CONFIRMED' && (
          <fieldset className="wk-choices">
            <legend>How did you check it?</legend>
            {METHODS.map((m, i) => (
              <label key={m.id} className="wk-choice wk-choice-plain wk-tone-first">
                <input
                  type="radio" name="or-method" data-field={i === 0 ? 'method' : undefined} checked={method === m.id}
                  onChange={() => { setMethod(m.id); setErrors({}); }}
                />
                <span><b>{m.title}</b>{m.text}</span>
              </label>
            ))}
            {errors.method && <p className="wk-error" role="alert">{errors.method}</p>}
          </fieldset>
        )}
        {errors.send && <p className="wk-error" role="alert">{errors.send}</p>}
      </form>
    </Dialog>
  );
};

const ValueList: React.FC<{ report: { values: Record<string, number | null> } }> = ({ report }) => (
  <dl className="wk-or-values">
    {BLOOD_VALUES.filter((v) => typeof report.values[v.key] === 'number').map((v) => (
      <div key={v.key}><dt>{v.code}</dt><dd>{formatValue(report.values[v.key], v.digits)} <small>{v.unit}</small></dd></div>
    ))}
  </dl>
);

interface OutsideReportsProps {
  patient: { id: string; mrn: string; date_of_birth: string };
  /** Earlier results from our own lab */
  ownReports: CBCReportData[];
  /** How many own results this check could use */
  ownUsed: number;
}

/** Every earlier report of the patient: tested here, or brought from another lab. */
export const OutsideReports: React.FC<OutsideReportsProps> = ({ patient, ownReports, ownUsed }) => {
  const { user } = useAuth();
  const [reports, setReports] = useState<OutsideReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [checking, setChecking] = useState<OutsideReport | null>(null);

  const load = useCallback(async () => {
    try {
      setReports(await api.listOutsideReports(patient.id));
      setError(null);
    } catch (err) {
      setError(readableError(err, 'The old reports could not be loaded.'));
    }
  }, [patient.id]);

  useEffect(() => { load(); }, [load]);

  const outsideIds = new Set(reports?.map((r) => r.id));
  const rows = [
    ...(reports ?? []).map((r) => ({ at: r.collected_at, outside: r, id: r.id, values: r.values })),
    ...ownReports
      .filter((r) => !outsideIds.has(r.id))
      .map((r) => ({ at: r.collected_at, outside: null, id: r.id, values: r as unknown as Record<string, number | null> })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <section className="wk-or">
      <div className="wk-or-head">
        <div>
          <h2>Earlier reports <InfoButton id="outside_report" /></h2>
          <p>
            {ownUsed >= 3
              ? 'This patient has enough results from our own lab. So reports from outside are not used in this check.'
              : 'A report from outside can raise a warning, but it can never clear a tube.'}
          </p>
        </div>
        <button type="button" className="ht-btn" onClick={() => setAdding(true)}><Plus size={19} aria-hidden="true" /> Add an old report</button>
      </div>

      {error && <div className="wk-alert" role="alert"><b>{error}</b><button type="button" className="ht-btn" onClick={load}>Try again</button></div>}
      {rows.length === 0 && !error && (
        <p className="wk-or-empty">{reports === null ? 'Loading the reports...' : 'There is no earlier report yet. Does the patient have an old paper from another lab? Add it here.'}</p>
      )}

      {rows.length > 0 && (
        <ul className="wk-or-list">
          {rows.map(({ id, at, outside, values }) => (
            <li key={id} className={outside ? 'is-outside' : undefined}>
              <div className="wk-or-what">
                <OutsideBadge status={outside ? outside.outside_status : 'OWN'} />
                <h3>{formatDate(at)}</h3>
                {outside && <p>{outside.outside_lab_name}<br /><span className="wk-or-no">Report {outside.outside_report_no}</span></p>}
              </div>
              <ValueList report={{ values }} />
              {outside && (
                <div className="wk-or-more">
                  {outside.flags.length > 0 && <ul className="wk-or-flags">{outside.flags.map((flag) => <li key={flag}>{flag}</li>)}</ul>}
                  <p>
                    Added by {outside.added_by_name}.
                    {outside.confirmed_by_name && (
                      <> {outside.outside_status === 'REJECTED' ? 'Rejected' : 'Confirmed'} by {outside.confirmed_by_name}
                        {outside.confirm_method && ` ${METHODS.find((m) => m.id === outside.confirm_method)?.done}`}
                        {outside.confirmed_at && `, ${formatDate(outside.confirmed_at)}`}.</>
                    )}
                    {outside.document_sha256 && <> File fingerprint: <span className="mono">{outside.document_sha256.slice(0, 12)}...</span></>}
                  </p>
                  {outside.outside_status === 'UNCONFIRMED' && (
                    <div className="wk-or-act">
                      <button type="button" className="ht-btn" onClick={() => setChecking(outside)}>Confirm or reject</button>
                      {user?.name === outside.added_by_name && <p>You added this report, so another person must confirm it.</p>}
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <p className="wk-or-limit">
        <FileInput size={20} aria-hidden="true" />
        <span>
          The blockchain shows that a report was not changed after it was added. It cannot show that the report was true before that.
          A careful fake can still get in. That is why it can never clear a tube.
        </span>
      </p>

      {adding && <OldReportModal patient={patient} onClose={() => setAdding(false)} onSaved={load} />}
      {checking && <ConfirmModal report={checking} onClose={() => setChecking(null)} onDone={() => { setChecking(null); load(); }} />}
    </section>
  );
};
