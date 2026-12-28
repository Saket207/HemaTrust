import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, FileInput, RefreshCw, Search, TestTube, Trash2, UserPlus } from 'lucide-react';
import { api } from '../services/api';
import type { DataSourceFilter, PatientOption, VerificationQueueItem } from '../types';
import { useAuth } from '../context/AuthContext';
import { IS_DEMO } from '../demo/isDemo';
import { Dialog } from '../components/Dialog';
import { InfoButton } from '../components/InfoButton';
import { NewPatientModal } from '../components/NewPatientModal';
import { NewSampleModal } from '../components/NewSampleModal';
import { OldReportModal } from '../components/OldReportModal';
import { STATUS, StatusBadge, TONES, toneOf, type Tone } from '../components/status';
import { formatDateTime, formatFit, readableError, sexWord } from '../utils/bloodValues';
import '../styles/workspace/queue.css';

interface QueueViewProps {
  onSelectCase: (verificationId: string) => void;
}

const MAX_TUBES = 14;

/** One short line from the engine's long evidence text. */
function shortReason(item: VerificationQueueItem): string {
  const note = item.notes_summary ?? '';
  if (item.is_reviewed) {
    const reason = note.replace(/^\[[A-Z_]+\]\s*/, '').replace(/\s*\(Sign-off:.*\)$/, '');
    return reason ? `A person checked it: ${reason}` : 'A person checked it.';
  }
  if (item.is_first_sample && item.routing_decision === 'BASELINE_ESTABLISHED') return 'No earlier result to compare with yet.';
  const outside = note
    .split(/;\s*|\.\s+(?=[A-Z])/)
    .filter((part) => part.includes('OUTSIDE'))
    .map((part) => part.split(':')[0].trim());
  if (outside.length > 0 && item.routing_decision === 'PROCEED') return 'Some values moved, but not enough to stop it.';
  if (outside.length > 0) {
    const names = outside.slice(0, 2).join(', ');
    const more = outside.length > 2 ? ` and ${outside.length - 2} more` : '';
    return `Outside this patient’s range: ${names}${more}.`;
  }
  return item.routing_decision === 'PROCEED' ? 'All values fit the earlier results.' : STATUS[toneOf(item.routing_decision)].meaning;
}

export const QueueView: React.FC<QueueViewProps> = ({ onSelectCase }) => {
  const { role } = useAuth();
  const [items, setItems] = useState<VerificationQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [tone, setTone] = useState<Tone | null>(null);
  const [uncheckedOnly, setUncheckedOnly] = useState(false);
  const [source, setSource] = useState<DataSourceFilter>('ALL');
  const [dialog, setDialog] = useState<'patient' | 'sample' | 'old-report' | 'clear' | null>(null);
  const [samplePatientId, setSamplePatientId] = useState<string | null>(null);
  const [reportPatient, setReportPatient] = useState<PatientOption | undefined>();
  const [clearError, setClearError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await api.getQueue(false, source));
      setError(null);
    } catch (err) {
      setError(readableError(err, 'The samples could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [source]);

  useEffect(() => {
    load();
  }, [load]);

  // After sign-in or after a case, the tray starts at its top
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);

  const byTone = useMemo(() => {
    const groups: Record<Tone, VerificationQueueItem[]> = { locked: [], review: [], first: [], released: [] };
    items.forEach((item) => groups[toneOf(item.routing_decision)].push(item));
    return groups;
  }, [items]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return TONES.flatMap((t) =>
      (tone && tone !== t ? [] : byTone[t])
        .filter((i) => !uncheckedOnly || !i.is_reviewed)
        .filter((i) => !q || i.patient_mrn.toLowerCase().includes(q) || i.sample_ref_hex.toLowerCase().includes(q))
        .sort((a, b) => Number(a.is_reviewed) - Number(b.is_reviewed) || b.collected_at.localeCompare(a.collected_at)),
    );
  }, [byTone, tone, uncheckedOnly, search]);

  const openSample = (patientId: string | null) => {
    setSamplePatientId(patientId);
    setDialog('sample');
  };

  const openOldReport = (patient?: PatientOption) => {
    setReportPatient(patient);
    setDialog('old-report');
  };

  const clearDemo = async () => {
    setClearError(null);
    try {
      await api.clearDemoData();
      setDialog(null);
      load();
    } catch (err) {
      setClearError(readableError(err, 'The made-up patients could not be removed.'));
    }
  };

  const waiting = byTone.locked.concat(byTone.review).filter((i) => !i.is_reviewed).length;
  const filtered = tone !== null || uncheckedOnly || search.trim() !== '';

  return (
    <div className="ht-page wk-queue">
      <header className="wk-queue-head">
        <div>
          <h1>Sample tray</h1>
          <p>
            {loading && items.length === 0
              ? 'Loading the samples...'
              : waiting === 0
                ? 'No sample is waiting for a person.'
                : `${waiting} ${waiting === 1 ? 'sample is' : 'samples are'} waiting for a person to check.`}
          </p>
        </div>
        <div className="wk-queue-actions">
          <button type="button" className="ht-btn" onClick={() => setDialog('patient')}>
            <UserPlus size={19} aria-hidden="true" /> Add a patient
          </button>
          <button type="button" className="ht-btn" onClick={() => openOldReport()}>
            <FileInput size={19} aria-hidden="true" /> Add an old report
          </button>
          <button type="button" className="ht-btn ht-btn-primary wk-main-action" onClick={() => openSample(null)}>
            <TestTube size={19} aria-hidden="true" /> Check a new sample
          </button>
        </div>
      </header>

      <section className="wk-rack" aria-label="Samples by result. Press one to see only that group.">
        {TONES.map((t) => {
          const { word, Icon, meaning } = STATUS[t];
          const count = byTone[t].length;
          return (
            <button
              key={t} type="button" className={`wk-rack-slot wk-tone-${t}`} aria-pressed={tone === t}
              onClick={() => setTone(tone === t ? null : t)}
            >
              <span className="wk-rack-count">{count}</span>
              <span className="wk-rack-word"><Icon size={19} aria-hidden="true" /> {word}</span>
              <span className="wk-rack-meaning">{meaning}</span>
              <span className="wk-rack-tubes" aria-hidden="true">
                {Array.from({ length: Math.min(count, MAX_TUBES) }, (_, i) => (
                  <i key={i} style={{ '--i': i } as React.CSSProperties} />
                ))}
              </span>
            </button>
          );
        })}
      </section>

      <div className="wk-filters">
        <label className="wk-search">
          <span className="sr-only">Search by patient number or sample code</span>
          <Search size={19} aria-hidden="true" />
          <input
            className="ht-input" type="search" enterKeyHint="search" autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search patient number or sample code"
          />
        </label>
        {!IS_DEMO && (
          <span className="wk-source">
            <label className="sr-only" htmlFor="wk-source">Which patients</label>
            <select id="wk-source" className="ht-input" value={source} onChange={(e) => setSource(e.target.value as DataSourceFilter)}>
              <option value="ALL">All patients</option>
              <option value="LIVE">Entered by staff</option>
              <option value="DEMO">Made-up patients</option>
            </select>
            <InfoButton id="data_source_filter" />
          </span>
        )}
        <label className="wk-check">
          <input type="checkbox" checked={uncheckedOnly} onChange={(e) => setUncheckedOnly(e.target.checked)} />
          Not yet checked by a person
        </label>
        <button type="button" className="ht-btn wk-refresh" onClick={load} disabled={loading}>
          <RefreshCw size={18} aria-hidden="true" /> {loading ? 'Loading...' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div className="wk-alert" role="alert">
          <b>{error}</b>
          <button type="button" className="ht-btn" onClick={load}>Try again</button>
        </div>
      )}

      {!error && shown.length === 0 && !loading && (
        <div className="wk-empty">
          <h2>{filtered ? 'No sample matches this search' : 'The tray is empty'}</h2>
          <p>{filtered ? 'Clear the filters to see every sample again.' : 'Add a patient, then check a first sample.'}</p>
          {filtered ? (
            <button type="button" className="ht-btn" onClick={() => { setTone(null); setUncheckedOnly(false); setSearch(''); }}>Clear the filters</button>
          ) : (
            <button type="button" className="ht-btn ht-btn-primary" onClick={() => setDialog('patient')}>Add a patient</button>
          )}
        </div>
      )}

      {shown.length > 0 && (
        <table className="wk-table">
          <caption className="sr-only">Samples, most urgent first</caption>
          <thead>
            <tr>
              <th scope="col">Result</th>
              <th scope="col">Patient on the label <InfoButton id="mrn" /></th>
              <th scope="col">Blood taken</th>
              <th scope="col">What we saw</th>
              <th scope="col">Fit <InfoButton id="match_score" /></th>
              <th scope="col"><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((item) => {
              const t = toneOf(item.routing_decision);
              return (
                <tr key={item.verification_id} className={`wk-tone-${t}`} onClick={() => onSelectCase(item.verification_id)}>
                  <td className="wk-td-status"><StatusBadge tone={t} /></td>
                  <td className="wk-td-patient">
                    <b>{item.patient_mrn}</b>
                    <span>{sexWord(item.patient_sex)}{item.is_demo && !IS_DEMO && ', made-up'}</span>
                  </td>
                  <td className="wk-td-date">{formatDateTime(item.collected_at).split(', ').map((part, i) => <span key={part}>{part}{i === 0 && ', '}</span>)}</td>
                  <td className="wk-td-why">{shortReason(item)}</td>
                  <td className="wk-td-fit" data-label="Fit">
                    {item.consistency_score !== null ? formatFit(item.consistency_score) : 'none yet'}
                  </td>
                  <td className="wk-td-open">
                    <button
                      type="button" className="ht-btn" aria-label={`Open the case of ${item.patient_mrn}`}
                      onClick={(e) => { e.stopPropagation(); onSelectCase(item.verification_id); }}
                    >
                      Open <ArrowRight size={18} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {role === 'ADMIN' && items.some((i) => i.is_demo) && (
        <button type="button" className="wk-textbtn" onClick={() => { setClearError(null); setDialog('clear'); }}>
          <Trash2 size={18} aria-hidden="true" /> {IS_DEMO ? 'Remove the made-up patients' : 'Remove all made-up patients'}
        </button>
      )}

      {dialog === 'patient' && (
        <NewPatientModal
          onClose={() => setDialog(null)}
          onPatientCreated={(patient, next) => {
            if (next === 'sample') openSample(patient.id);
            else if (next === 'old-report') openOldReport(patient);
            else load();
          }}
        />
      )}
      {dialog === 'sample' && (
        <NewSampleModal
          initialPatientId={samplePatientId}
          onClose={() => setDialog(null)}
          onSampleVerified={load}
          onOpenCase={onSelectCase}
        />
      )}
      {dialog === 'old-report' && (
        <OldReportModal patient={reportPatient} onClose={() => setDialog(null)} onCheckSample={openSample} />
      )}
      {dialog === 'clear' && (
        <Dialog
          title="Remove the made-up patients?"
          icon={<Trash2 size={22} />}
          size="sm"
          sheet
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="ht-btn" onClick={() => setDialog(null)}>Keep them</button>
              <button type="button" className="ht-btn ht-btn-danger" onClick={clearDemo}>Remove them</button>
            </>
          }
        >
          <p>This deletes every made-up patient and their samples. Patients entered by staff stay.</p>
          {clearError && <p role="alert" className="wk-field-error">{clearError}</p>}
        </Dialog>
      )}
    </div>
  );
};
