import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, Database, ExternalLink, Fingerprint, FlaskConical, Link2, Loader, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { AuditRecordItem } from '../types';
import { IS_DEMO } from '../demo/isDemo';
import { api } from '../services/api';
import { web3Service, type BlockchainTransactionReceipt } from '../services/web3Service';
import { useAuth } from '../context/AuthContext';
import { Dialog } from './Dialog';
import { FingerprintStrip, sameFingerprint } from './proof/FingerprintStrip';
import { CopyButton } from './proof/CopyButton';
import { isAnchored, networkWords } from './proof/recordWords';
import { readableError } from '../utils/bloodValues';

interface ReconciliationModalProps {
  record: AuditRecordItem;
  onClose: () => void;
  onRecordUpdated: () => void;
}

type View = 'START' | 'CHECKING' | 'SENDING' | 'SENT' | 'MATCH' | 'BROKEN';

const SEND_STEPS = [
  'Get ready',
  'Read the fingerprint',
  IS_DEMO ? 'The demo wallet approves it' : 'You approve it in your wallet',
  'Sent to the chain',
  'The chain confirms it',
  'Confirmed',
  'Our record is updated',
];

/** Says where the sealed fingerprint came from. Only a fingerprint read from the chain itself is strong proof. */
const SealedSource: React.FC<{ source: 'chain' | 'database' }> = ({ source }) => {
  if (IS_DEMO)
    return <p className="b-note b-note-review"><FlaskConical size={20} aria-hidden="true" /> <span>Compared with the simulated blockchain in this browser. No real blockchain was used.</span></p>;
  if (source === 'chain')
    return <p className="b-note b-note-safe"><Link2 size={20} aria-hidden="true" /> <span>Compared with the blockchain: the sealed fingerprint was read from there just now.</span></p>;
  return (
    <p className="b-note b-note-review">
      <Database size={20} aria-hidden="true" />
      <span>Compared with our own database only. The blockchain was not read, so this check is weaker: someone who can change the database could change both.</span>
    </p>
  );
};

/** Checks one saved record against its fingerprint, sends a waiting record to the chain, and runs the change demo. */
export const ReconciliationModal: React.FC<ReconciliationModalProps> = ({ record, onClose, onRecordUpdated }) => {
  const { hasPermission } = useAuth();
  const still = useReducedMotion();
  const anchored = isAnchored(record);

  const [view, setView] = useState<View>(anchored ? 'CHECKING' : 'START');
  const [sendStep, setSendStep] = useState({ step: 1, note: '' });
  const [sealed, setSealed] = useState(record.report_hash_hex);
  const [today, setToday] = useState('');
  const [source, setSource] = useState<'chain' | 'database'>('database');
  const [receipt, setReceipt] = useState<BlockchainTransactionReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [wasDemo, setWasDemo] = useState(false);
  const [wallet, setWallet] = useState<string | null>(null);

  const hasWallet = web3Service.isMetaMaskAvailable();
  const canChange = hasPermission('config:write');

  useEffect(() => {
    if (hasWallet) web3Service.getConnectedAccount().then(setWallet);
  }, [hasWallet]);

  /** Compare: the server makes the fingerprint of the saved record again and returns both. */
  const check = useCallback(async () => {
    setError(null);
    setWasDemo(false);
    setView('CHECKING');
    try {
      const res = await api.reconcileAuditRecord(record.id);
      setSource(res.checked_against ?? 'database'); // only "chain" when the server says so
      setSealed(res.on_chain_hash);
      setToday(res.recomputed_hash);
      if (res.matches) return setView('MATCH');
      setView('BROKEN');
      // A failed check is itself written to the log, so it cannot be ignored quietly.
      await api.recordMismatchEvent(record.id, {
        on_chain_hash: res.on_chain_hash,
        calculated_hash: res.recomputed_hash,
        notes: 'Automatic record check found a difference',
      });
      onRecordUpdated();
    } catch (err) {
      setError(readableError(err, 'The check could not be finished. Please try again.'));
      setView((v) => (v === 'BROKEN' ? v : 'START'));
    }
  }, [record.id, onRecordUpdated]);

  // The button that opened this form already said "Check this record", so start at once (one time only).
  const started = useRef(false);
  useEffect(() => {
    if (!anchored || started.current) return;
    started.current = true;
    check();
  }, [anchored, check]);

  /** Demo only: the server changes the saved copy, never the fingerprint that was sealed before. */
  const tryChange = async () => {
    setChanging(true);
    setError(null);
    try {
      const res = await api.simulateTampering(record.id);
      setSealed(res.original_hash);
      setToday(res.tampered_hash);
      setWasDemo(true);
      setView('BROKEN');
      onRecordUpdated();
    } catch (err) {
      setError(readableError(err, 'The demo change did not work.'));
    } finally {
      setChanging(false);
    }
  };

  const sendToChain = async () => {
    setError(null);
    if (!web3Service.isMetaMaskAvailable()) {
      setError('This needs the MetaMask browser extension, a wallet that signs the entry. It was not found in this browser.');
      return;
    }
    setView('SENDING');
    setSendStep({ step: 1, note: IS_DEMO ? 'The demo wallet approves it for you.' : 'Your wallet will ask you to approve.' });
    try {
      const tx = await web3Service.recordVerificationOnChain(
        {
          eventId: record.event_id_hex,
          sampleRef: record.sample_ref_hex,
          // The server accepts the entry only when the chain holds exactly this fingerprint.
          reportHash: record.report_hash_hex,
          eventType: record.event_type,
          modelVersion: record.model_version,
          score: record.score,
          hasScore: record.has_score,
          pathway: record.pathway,
          actorRole: record.actor_role,
          notes: record.notes || '',
        },
        (step, _title, details) => setSendStep({ step, note: details || '' }),
      );
      setReceipt(tx);
      setWallet(tx.from);
      await api.anchorAuditRecord(record.id, {
        tx_hash: tx.txHash,
        block_number: tx.blockNumber,
        actor_address: tx.from,
        network: tx.networkName,
        contract_address: tx.to,
      });
      onRecordUpdated();
      setView('SENT');
    } catch (err) {
      setError(readableError(err, 'The entry was not written.'));
      setView('START');
    }
  };

  const demoButton = (
    <div className="b-demo-change">
      <button type="button" className="ht-btn" onClick={tryChange} disabled={!canChange || changing}>
        <FlaskConical size={18} aria-hidden="true" />
        {changing ? 'Changing the record...' : 'Try changing a record (demo)'}
      </button>
      <p>
        {canChange
          ? 'This changes the score in our own copy of this record, as a dishonest person might. Demo records only.'
          : 'Only the lab director (admin) account can run this demo.'}
      </p>
    </div>
  );

  const showsResult = view === 'MATCH' || view === 'BROKEN';
  const matches = showsResult && sameFingerprint(sealed, today);

  const footer = (
    <>
      {view === 'START' && !anchored && (
        <button type="button" className="ht-btn ht-btn-blockchain" onClick={sendToChain}>
          <Link2 size={18} aria-hidden="true" /> {IS_DEMO ? 'Write it on the simulated chain' : 'Write this record on the chain'}
        </button>
      )}
      {(showsResult || (view === 'START' && anchored)) && (
        <button type="button" className="ht-btn" onClick={check}>
          <ShieldCheck size={18} aria-hidden="true" /> Check again
        </button>
      )}
      <button type="button" className="ht-btn ht-btn-primary" onClick={onClose}>{view === 'START' ? 'Close' : 'Done'}</button>
    </>
  );

  return (
    <Dialog
      title={anchored ? 'Check this record' : 'This record is not on the chain yet'}
      icon={<Fingerprint size={24} />}
      size="lg"
      onClose={onClose}
      footer={view === 'CHECKING' || view === 'SENDING' ? undefined : footer}
    >
      <div className="b-form">
      <p>A fingerprint (hash) is a short code made from a record. Change one letter of the record and the whole code changes.</p>
      {error && (
        <p className="b-note b-note-locked" role="alert">
          <TriangleAlert size={20} aria-hidden="true" /> <span>{error}</span>
        </p>
      )}

      {view === 'START' && (
        <>
          <FingerprintStrip hash={record.report_hash_hex} label="Fingerprint saved with this record" />
          {!anchored && (
            <p>
              The record is saved, but its fingerprint has no confirmed entry on the chain. You can send it now
              {IS_DEMO ? ' with the demo wallet, to a simulated blockchain in this browser. No real chain is used. ' : ' with a MetaMask wallet. '}
              Only the fingerprint, the coded sample reference, the decision and the score are written.
              No name, no hospital number, no blood values.
            </p>
          )}
          {!anchored && wallet && <p className="b-small">{IS_DEMO ? 'Demo wallet:' : 'Connected wallet:'} <code>{wallet}</code></p>}
          {!anchored && !hasWallet && <p className="b-small">No MetaMask wallet was found in this browser.</p>}
        </>
      )}

      {view === 'CHECKING' && (
        <p className="b-wait" role="status">
          <Loader size={22} aria-hidden="true" /> Making the fingerprint again from the saved record...
        </p>
      )}

      {showsResult && (
        <>
          <motion.div
            className={`b-verdict ${matches ? 'b-verdict-match' : 'b-verdict-broken'}`}
            role="status"
            initial={still ? false : { opacity: 0, scale: 1.12 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.3, delay: still ? 0 : 0.6 }}
          >
            {matches ? <ShieldCheck size={34} aria-hidden="true" /> : <ShieldAlert size={34} aria-hidden="true" />}
            <div>
              <strong>{matches ? 'Match' : 'Broken'}</strong>
              <span>
                {matches
                  ? 'Both fingerprints are the same. This record has not changed since it was sealed.'
                  : 'The fingerprints are different. The saved record was changed after it was sealed.'}
              </span>
            </div>
          </motion.div>
          <div className="b-strips">
            <FingerprintStrip key={`s${sealed}`} hash={sealed} label="Sealed when the decision was made" tone={matches ? 'match' : 'ink'} />
            <FingerprintStrip key={`t${today}`} hash={today} label="Made again from the record now" compareWith={sealed} tone={matches ? 'match' : 'ink'} />
          </div>
          {!wasDemo && <SealedSource source={source} />}
          {!matches && (
            <p>
              {wasDemo
                ? 'The demo changed the score in our own copy. The sealed fingerprint could not be changed with it, so the change shows at once. This demo record stays changed, so the next check will fail too.'
                : 'Do not trust the saved copy. Compare it with the original report and ask who had access. This failed check has been added to the audit log.'}
            </p>
          )}
          {matches && demoButton}
        </>
      )}

      {view === 'SENDING' && (
        <>
          <ol className="b-steps">
            {SEND_STEPS.map((label, i) => {
              const n = i + 1;
              const state = sendStep.step > n ? 'done' : sendStep.step === n ? 'now' : 'next';
              return (
                <li key={label} className={`is-${state}`} aria-current={state === 'now' ? 'step' : undefined}>
                  <span aria-hidden="true">{state === 'done' ? <Check size={15} strokeWidth={3} /> : n}</span>
                  {label}
                </li>
              );
            })}
          </ol>
          <p className="b-small" role="status">{sendStep.note}</p>
        </>
      )}

      {view === 'SENT' && receipt && (
        <>
          <div className="b-verdict b-verdict-match" role="status">
            <ShieldCheck size={34} aria-hidden="true" />
            <div>
              <strong>{IS_DEMO ? 'On the simulated chain' : 'On the chain'}</strong>
              <span>The fingerprint is written and confirmed. Later changes to our copy can now be found.</span>
            </div>
          </div>
          <dl className="b-facts">
            <div className="b-wide">
              <dt>Transaction id</dt>
              <dd><code>{receipt.txHash}</code> <CopyButton text={receipt.txHash} what="transaction id" /></dd>
            </div>
            <div><dt>Block</dt><dd>{receipt.blockNumber}</dd></div>
            <div><dt>Network</dt><dd>{networkWords(receipt.networkName)}</dd></div>
            <div className="b-wide"><dt>Contract</dt><dd><code>{receipt.to}</code></dd></div>
            <div className="b-wide"><dt>{IS_DEMO ? 'Signed by the demo wallet' : 'Signed by wallet'}</dt><dd><code>{receipt.from}</code></dd></div>
          </dl>
          {receipt.explorerUrl.startsWith('https://') && (
            <a className="ht-btn" href={receipt.explorerUrl} target="_blank" rel="noreferrer">
              <ExternalLink size={18} aria-hidden="true" /> See it on the public explorer
            </a>
          )}
        </>
      )}
      </div>
    </Dialog>
  );
};
