import React, { useEffect, useState } from 'react';
import { ExternalLink, ReceiptText } from 'lucide-react';
import type { AuditRecordItem } from '../types';
import { Dialog } from './Dialog';
import { CopyButton } from './proof/CopyButton';
import { RecordBadge } from './proof/RecordBadge';
import { networkWords, roleWords, timeWords } from './proof/recordWords';
import { formatDate } from '../utils/bloodValues';

interface RpcReceipt {
  blockNumber: string;
  gasUsed: string;
  status: string;
}

const isLocal = (network: string) => /localhost|hardhat|31337/i.test(network);

/** Ask the chain itself for the receipt: through the wallet if there is one, else the local test node. */
async function readReceipt(record: AuditRecordItem): Promise<RpcReceipt | null> {
  const params = [record.tx_hash];
  const wallet = (window as any).ethereum;
  if (wallet) return wallet.request({ method: 'eth_getTransactionReceipt', params });
  if (!isLocal(record.network)) return null;
  const res = await fetch('http://127.0.0.1:8545', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionReceipt', params }),
  });
  return (await res.json()).result ?? null;
}

/** The receipt for one entry on the chain. Values that could not be read are left out, never filled in. */
export const TransactionReceiptModal: React.FC<{ record: AuditRecordItem; onClose: () => void }> = ({ record, onClose }) => {
  const [live, setLive] = useState<RpcReceipt | null>(null);
  const simulated = /simulated|demo/i.test(record.network);

  useEffect(() => {
    if (simulated || !record.tx_hash) return;
    let open = true;
    readReceipt(record).then((r) => open && setLive(r)).catch(() => undefined);
    return () => {
      open = false;
    };
  }, [record, simulated]);

  const explorer = !simulated && record.explorer_url?.startsWith('https://') ? record.explorer_url : null;
  const raw = {
    transactionHash: record.tx_hash,
    blockNumber: record.block_number,
    contractAddress: record.contract_address,
    network: record.network,
    eventId: record.event_id_hex,
    sampleRef: record.sample_ref_hex,
    reportHash: record.report_hash_hex,
    pathway: record.pathway,
    score: record.score,
    actorRole: record.actor_role,
    timestamp: record.created_at,
    ...(live ? { receiptFromChain: live } : {}),
  };

  return (
    <Dialog
      title="Chain receipt"
      icon={<ReceiptText size={24} />}
      size="lg"
      onClose={onClose}
      footer={
        <>
          {explorer && (
            <a className="ht-btn" href={explorer} target="_blank" rel="noreferrer">
              <ExternalLink size={18} aria-hidden="true" /> See it on the public explorer
            </a>
          )}
          <button type="button" className="ht-btn ht-btn-primary" onClick={onClose}>Done</button>
        </>
      }
    >
      <div className="b-form">
      <p>
        {simulated
          ? 'This is a demo. The chain is simulated in your browser: nothing was written to a public network.'
          : 'Proof that the entry was accepted by the chain.'}
      </p>
      <div className="b-receipt">
        <dl className="b-facts">
          <div className="b-wide">
            <dt>Transaction id</dt>
            <dd><code>{record.tx_hash}</code> <CopyButton text={record.tx_hash || ''} what="transaction id" /></dd>
          </div>
          <div><dt>Network</dt><dd>{networkWords(record.network)}</dd></div>
          <div><dt>Block</dt><dd>{record.block_number ?? 'Not given'}</dd></div>
          <div><dt>Written</dt><dd>{formatDate(record.created_at)}, {timeWords(record.created_at)}</dd></div>
          {live && <div><dt>Cost (gas used)</dt><dd>{parseInt(live.gasUsed, 16).toLocaleString('en-GB')} units</dd></div>}
          <div className="b-wide"><dt>Contract</dt><dd><code>{record.contract_address ?? 'Not given'}</code></dd></div>
        </dl>
        <h3>What the entry says</h3>
        <dl className="b-facts">
          <div><dt>Decision</dt><dd><RecordBadge record={record} /></dd></div>
          <div><dt>Made by</dt><dd>{roleWords(record.actor_role)}</dd></div>
          <div>
            <dt>Identity score</dt>
            <dd>{record.has_score && record.score !== null ? `${record.score.toFixed(1)}%` : 'None (nothing to compare)'}</dd>
          </div>
          <div className="b-wide"><dt>Coded sample reference</dt><dd><code>{record.sample_ref_hex}</code></dd></div>
          <div className="b-wide"><dt>Fingerprint</dt><dd><code>{record.report_hash_hex}</code></dd></div>
        </dl>
      </div>
      <details className="b-details">
        <summary>Show the raw data (for developers)</summary>
        <pre tabIndex={0}>{JSON.stringify(raw, null, 2)}</pre>
      </details>
      </div>
    </Dialog>
  );
};
