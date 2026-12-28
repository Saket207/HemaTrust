import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { AuditRecordItem } from '../types';
import { api } from '../services/api';
import { InfoButton } from './InfoButton';
import { ReconciliationModal } from './ReconciliationModal';
import { FingerprintStrip } from './proof/FingerprintStrip';
import { readableError } from '../utils/bloodValues';

interface CryptographicReconcilerProps {
  auditId: string;
  reportHashHex: string;
  eventIdHex: string;
}

/** The small proof panel on the case page: shows the fingerprint and opens the check. */
export const CryptographicReconciler: React.FC<CryptographicReconcilerProps> = ({ auditId, reportHashHex, eventIdHex }) => {
  const [record, setRecord] = useState<AuditRecordItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const open = async () => {
    setLoading(true);
    setMessage(null);
    try {
      const match = (await api.getAuditRecords()).find((r) => r.id === auditId);
      if (match) setRecord(match);
      else setMessage('This record is not in the latest part of the audit log, so it cannot be checked from here.');
    } catch (err) {
      setMessage(readableError(err, 'The audit log could not be opened.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="b-proof-panel" aria-label="Fingerprint of this decision">
      <div className="b-proof-panel-head">
        <h3>Fingerprint of this decision <InfoButton id="canonical_hash" size="sm" /></h3>
        <button type="button" className="ht-btn" onClick={open} disabled={loading}>
          <ShieldCheck size={18} aria-hidden="true" /> {loading ? 'Opening...' : 'Check this record'}
        </button>
      </div>
      <p>If anyone changes the saved decision later, its fingerprint will no longer match this one.</p>
      <FingerprintStrip hash={reportHashHex} label="Sealed when the decision was made" />
      <p className="b-small">Entry id: <code>{eventIdHex}</code></p>
      {message && <p className="b-note b-note-review" role="alert">{message}</p>}
      {record && <ReconciliationModal record={record} onClose={() => setRecord(null)} onRecordUpdated={() => undefined} />}
    </section>
  );
};
