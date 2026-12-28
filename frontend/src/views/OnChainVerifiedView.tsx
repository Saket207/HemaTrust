import React, { useCallback, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { BookOpenCheck, EyeOff, ReceiptText, RefreshCw, Search, ShieldCheck, TriangleAlert } from 'lucide-react';
import { api } from '../services/api';
import type { AuditRecordItem } from '../types';
import { InfoButton } from '../components/InfoButton';
import { ReconciliationModal } from '../components/ReconciliationModal';
import { TransactionReceiptModal } from '../components/TransactionReceiptModal';
import { CopyButton } from '../components/proof/CopyButton';
import { FingerprintStrip } from '../components/proof/FingerprintStrip';
import { Seal } from '../components/proof/Seal';
import { RecordBadge } from '../components/proof/RecordBadge';
import {
  decisionWords, isAnchored, networkWords, roleWords, shortHex, timeWords,
} from '../components/proof/recordWords';
import '../styles/workspace/b-pages.css';
import { formatDate, readableError } from '../utils/bloodValues';

const PAGE = 6;

/** Proof on chain: only confirmed entries, each shown as a printed certificate. */
export const OnChainVerifiedView: React.FC<{ onNavigateToAudit?: () => void }> = ({ onNavigateToAudit }) => {
  const still = useReducedMotion();
  const [records, setRecords] = useState<AuditRecordItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(PAGE);
  const [toCheck, setToCheck] = useState<AuditRecordItem | null>(null);
  const [toShow, setToShow] = useState<AuditRecordItem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRecords((await api.getAuditRecords()).filter(isAnchored));
    } catch (err) {
      setError(readableError(err, 'The certificates could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const q = query.trim().toLowerCase();
  const shown = (records ?? []).filter(
    (r) =>
      !q ||
      [r.sample_ref_hex, r.event_id_hex, r.pathway, r.event_type, r.tx_hash ?? '', String(r.block_number ?? ''), decisionWords(r).word].some(
        (t) => t.toLowerCase().includes(q),
      ),
  );
  const page = shown.slice(0, count);
  const networks = [...new Set((records ?? []).map((r) => r.network))];
  const blocks = new Set((records ?? []).map((r) => r.block_number).filter((b) => b !== undefined && b !== null)).size;

  return (
    <div className="ht-page b-page">
      <header className="b-head">
        <div>
          <h1>Proof on chain <InfoButton id="smart_contract" size="sm" /></h1>
          <p>
            A chain is a shared log that only grows: entries can be added, but not edited. When a decision is made, its
            fingerprint is written there. If our own copy is changed later, the two no longer match.
          </p>
        </div>
        <div className="b-head-actions">
          <button type="button" className="ht-btn" onClick={load} disabled={loading}>
            <RefreshCw size={18} aria-hidden="true" /> {loading ? 'Loading...' : 'Reload'}
          </button>
        </div>
      </header>

      {error && <p className="b-note b-note-locked" role="alert"><TriangleAlert size={20} aria-hidden="true" /> <span>{error}</span></p>}

      <div className="b-vault-top">
        <p className="b-vault-count">
          {records === null ? 'Loading the certificates...' : (
            <>
              <strong>{records.length}</strong> {records.length === 1 ? 'decision' : 'decisions'} sealed in{' '}
              <strong>{blocks}</strong> {blocks === 1 ? 'block' : 'blocks'}
              {networks.length > 0 && <> on: <b>{networks.map(networkWords).join(', ')}</b></>}
            </>
          )}
        </p>
        <p className="b-vault-privacy">
          <EyeOff size={22} aria-hidden="true" />
          <span>Written on the chain: the fingerprint, a coded sample reference, the decision and the score. Never written: names, hospital numbers, birth dates or blood values.</span>
        </p>
      </div>

      <label className="b-search">
        <span>Find a certificate</span>
        <span className="b-search-box">
          <Search size={20} aria-hidden="true" />
          <input
            className="ht-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Sample reference, transaction id or block"
          />
        </span>
      </label>

      {records !== null && shown.length === 0 && (
        <div className="b-empty">
          <p>
            {records.length === 0
              ? 'No decision has a confirmed entry on the chain yet. New decisions are sent there by themselves when the chain is running.'
              : 'No certificate fits your search. Try fewer letters.'}
          </p>
          {records.length === 0 && onNavigateToAudit && (
            <button type="button" className="ht-btn ht-btn-primary" onClick={onNavigateToAudit}>
              <BookOpenCheck size={18} aria-hidden="true" /> Open the audit log
            </button>
          )}
        </div>
      )}

      <ul className="b-certs">
        {page.map((r, i) => (
            <motion.li
              key={r.id}
              className="b-cert"
              initial={still ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: (i % PAGE) * 0.06 }}
            >
              <div className="b-cert-in">
                <div className="b-cert-head">
                  <div>
                    <h2>Certificate of record</h2>
                    <p>Sample <code>{shortHex(r.sample_ref_hex)}</code><br />{formatDate(r.created_at)} at {timeWords(r.created_at)}</p>
                    <RecordBadge record={r} />
                  </div>
                  <Seal line="FINGERPRINT SEALED * HEMATRUST * " />
                </div>
                <FingerprintStrip hash={r.report_hash_hex} label="Fingerprint" />
                <dl className="b-facts">
                  <div className="b-wide">
                    <dt>Transaction id</dt>
                    <dd className="b-cert-tx"><code>{r.tx_hash}</code> <CopyButton text={r.tx_hash || ''} what="transaction id" /></dd>
                  </div>
                  <div><dt>Block</dt><dd>{r.block_number ?? 'Not given'}</dd></div>
                  <div><dt>Made by</dt><dd>{roleWords(r.actor_role)}</dd></div>
                  <div className="b-wide"><dt>Network</dt><dd>{networkWords(r.network)}</dd></div>
                  <div className="b-wide"><dt>Contract (the program that keeps the log)</dt><dd><code>{r.contract_address ?? 'Not given'}</code></dd></div>
                </dl>
                <div className="b-cert-actions">
                  <button type="button" className="ht-btn" onClick={() => setToCheck(r)}>
                    <ShieldCheck size={18} aria-hidden="true" /> Check this record
                  </button>
                  <button type="button" className="ht-btn" onClick={() => setToShow(r)}>
                    <ReceiptText size={18} aria-hidden="true" /> Chain receipt
                  </button>
                </div>
              </div>
            </motion.li>
        ))}
      </ul>
      {shown.length > page.length && (
        <div className="b-more">
          <p>Showing {page.length} of {shown.length} certificates, newest first.</p>
          <button type="button" className="ht-btn" onClick={() => setCount((c) => c + PAGE)}>Show more</button>
        </div>
      )}

      {toCheck && <ReconciliationModal record={toCheck} onClose={() => setToCheck(null)} onRecordUpdated={load} />}
      {toShow && <TransactionReceiptModal record={toShow} onClose={() => setToShow(null)} />}
    </div>
  );
};
