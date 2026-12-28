import React, { useCallback, useEffect, useState } from 'react';
import { CircleCheck, Hourglass, RefreshCw, Search, Send, ShieldCheck, TriangleAlert } from 'lucide-react';
import { api } from '../services/api';
import type { AuditRecordItem } from '../types';
import { useAuth } from '../context/AuthContext';
import { InfoButton } from '../components/InfoButton';
import { ReconciliationModal } from '../components/ReconciliationModal';
import { FingerprintStrip } from '../components/proof/FingerprintStrip';
import { RecordBadge } from '../components/proof/RecordBadge';
import {
  decisionWords, isAlarmRecord, isAnchored, networkWords, roleWords, shortHex, timeWords,
} from '../components/proof/recordWords';
import '../styles/workspace/b-pages.css';
import { formatDate, readableError } from '../utils/bloodValues';

const ChainStatus: React.FC<{ record: AuditRecordItem }> = ({ record }) => {
  if (isAlarmRecord(record)) return <span className="b-chain wk-tone-locked"><TriangleAlert size={18} aria-hidden="true" /> Alarm entry</span>;
  if (isAnchored(record))
    return <span className="b-chain wk-tone-released"><CircleCheck size={18} aria-hidden="true" /> On chain, block {record.block_number ?? 'not given'}</span>;
  if (record.status === 'FAILED') return <span className="b-chain wk-tone-locked"><TriangleAlert size={18} aria-hidden="true" /> Not written</span>;
  return <span className="b-chain wk-tone-review"><Hourglass size={18} aria-hidden="true" /> Waiting for the chain</span>;
};

const PAGE = 10;

/** Audit log: every decision as one line in a printed ledger, each with its own check. */
export const AuditExplorerView: React.FC = () => {
  const { hasPermission } = useAuth();
  const [records, setRecords] = useState<AuditRecordItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [count, setCount] = useState(PAGE);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<AuditRecordItem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRecords(await api.getAuditRecords());
    } catch (err) {
      setError(readableError(err, 'The audit log could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sendWaiting = async () => {
    setNotice(null);
    setError(null);
    try {
      const { tried, confirmed } = await api.retryPendingAnchors();
      setNotice(tried === 0 ? 'Nothing to send automatically.' : `Sent ${tried}. Confirmed by the chain: ${confirmed}.`);
      await load();
    } catch (err) {
      setError(readableError(err, 'The waiting records could not be sent.'));
    }
  };

  const q = query.trim().toLowerCase();
  const shown = (records ?? []).filter(
    (r) =>
      !q ||
      [r.sample_ref_hex, r.event_id_hex, r.pathway, r.event_type, r.tx_hash ?? '', decisionWords(r).word].some((t) =>
        t.toLowerCase().includes(q),
      ),
  );
  const waiting = (records ?? []).some((r) => !isAnchored(r) && !isAlarmRecord(r));

  return (
    <div className="ht-page b-page">
      <header className="b-head">
        <div>
          <h1>Audit log <InfoButton id="blockchain_audit" size="sm" /></h1>
          <p>
            Every decision is one line here. Each line has a fingerprint (a "hash"): a short code made from the record, which
            changes completely if anyone changes even one letter of it.
          </p>
        </div>
        <div className="b-head-actions">
          {waiting && hasPermission('audit:anchor') && (
            <button type="button" className="ht-btn" onClick={sendWaiting}>
              <Send size={18} aria-hidden="true" /> Send waiting records
            </button>
          )}
          <button type="button" className="ht-btn" onClick={load} disabled={loading}>
            <RefreshCw size={18} aria-hidden="true" /> {loading ? 'Loading...' : 'Reload'}
          </button>
        </div>
      </header>

      {error && <p className="b-note b-note-locked" role="alert"><TriangleAlert size={20} aria-hidden="true" /> <span>{error}</span></p>}
      {notice && <p className="b-note b-note-safe" role="status">{notice}</p>}

      <label className="b-search">
        <span>Find a record</span>
        <span className="b-search-box">
          <Search size={20} aria-hidden="true" />
          <input
            className="ht-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Sample reference, decision or transaction id"
          />
        </span>
      </label>

      <section className="b-ledger" aria-label="Audit records">
        <div className="b-ledger-cols" aria-hidden="true">
          <span>Time</span><span>Sample reference</span><span>Decision</span><span>Chain status</span><span>Check</span>
        </div>
        {records === null && !error && <p className="b-empty" role="status">Loading the log...</p>}
        {records !== null && shown.length === 0 && (
          <p className="b-empty">
            {records.length === 0
              ? 'The log is empty. Check a sample or run a demo scenario, and the first line appears here.'
              : 'No record fits your search. Try fewer letters.'}
          </p>
        )}
        <ul>
          {shown.slice(0, count).map((r) => {
            const words = decisionWords(r);
            return (
              <li key={r.id}>
                <div className="b-ledger-row">
                  <div className="b-cell-time">
                    <time dateTime={r.created_at}><b>{formatDate(r.created_at)}</b> {timeWords(r.created_at)}</time>
                  </div>
                  <div><span className="b-cell-label">Sample </span><code title={r.sample_ref_hex}>{shortHex(r.sample_ref_hex)}</code></div>
                  <div><RecordBadge record={r} /></div>
                  <div><ChainStatus record={r} /></div>
                  <div className="b-cell-action">
                    {isAlarmRecord(r) ? (
                      <span className="b-small">Written by a failed check</span>
                    ) : (
                      <button type="button" className="ht-btn" onClick={() => setSelected(r)}>
                        <ShieldCheck size={18} aria-hidden="true" /> Check this record
                      </button>
                    )}
                  </div>
                </div>
                <details className="b-details">
                  <summary>Details</summary>
                  <div className="b-ledger-more">
                    <p>{words.meaning}</p>
                    <FingerprintStrip hash={r.report_hash_hex} label="Fingerprint" />
                    <dl className="b-facts">
                      <div className="b-wide"><dt>Coded sample reference (no name)</dt><dd><code>{r.sample_ref_hex}</code></dd></div>
                      {r.tx_hash && <div className="b-wide"><dt>Transaction id</dt><dd><code>{r.tx_hash}</code></dd></div>}
                      <div><dt>Made by</dt><dd>{roleWords(r.actor_role)}</dd></div>
                      <div><dt>Network</dt><dd>{networkWords(r.network)}</dd></div>
                      <div><dt>Identity score</dt><dd>{r.has_score && r.score !== null ? `${r.score.toFixed(1)}%` : 'None'}</dd></div>
                      <div><dt>Engine version</dt><dd><code>{r.model_version}</code></dd></div>
                      {r.notes && <div className="b-wide"><dt>Note</dt><dd>{r.notes}</dd></div>}
                    </dl>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
        {shown.length > 0 && (
          <p className="b-ledger-foot">{shown.length > count ? `Showing ${count} of ${shown.length} lines` : `${shown.length} ${shown.length === 1 ? 'line' : 'lines'}`}, newest first. Names and hospital numbers are never kept in this log.</p>
        )}
      </section>
      {shown.length > count && (
        <div className="b-more"><button type="button" className="ht-btn" onClick={() => setCount((c) => c + PAGE)}>Show more lines</button></div>
      )}

      {selected && <ReconciliationModal record={selected} onClose={() => setSelected(null)} onRecordUpdated={load} />}
    </div>
  );
};
