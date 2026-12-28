import type { AuditRecordItem } from '../../types';
import type { Tone } from '../status';

/** Turns the technical fields of an audit record into plain words for the screen. */
export type NoteIcon = 'note' | 'person' | 'broken' | 'clock';

export interface DecisionWords {
  /** Set when the record is one of the four stamps used across the site. */
  status?: Tone;
  icon?: NoteIcon;
  alarm?: boolean;
  word: string;
  meaning: string;
}

const DECISIONS: Record<string, DecisionWords> = {
  ESTABLISHED_BASELINE_PROCEED: {
    status: 'released', word: 'Released', meaning: "The values fitted the patient's own history.",
  },
  ESTABLISHED_BASELINE_REVIEW: {
    status: 'review', word: 'Needs review', meaning: 'The values did not fit well, so a person had to look.',
  },
  ESTABLISHED_BASELINE_MISMATCH: {
    status: 'locked', word: 'Locked', meaning: "The values looked like another person's blood.",
  },
  FIRST_SAMPLE_BASELINE_ESTABLISHING: {
    status: 'first', word: 'First sample', meaning: 'There was no earlier result to compare with.',
  },
  CONFOUND_FLAGGED: {
    icon: 'note', word: 'Special case',
    meaning: 'A child, a pregnancy or a recorded transfusion: the check allowed for it. Open the case for the decision.',
  },
  STALE_BASELINE_REDUCED_CONFIDENCE: {
    icon: 'clock', word: 'Old history',
    meaning: 'The earlier results were old, so the check was less certain. Open the case for the decision.',
  },
  EMERGENCY_OVERRIDE: {
    icon: 'person', word: 'Override', meaning: 'A reviewer released a stopped sample and gave a reason.',
  },
};

/** Reports from another lab have their own kinds of record. */
const OUTSIDE: Record<string, DecisionWords> = {
  OUTSIDE_REPORT_ADDED: { icon: 'note', word: 'Old report added', meaning: 'Someone added a report from another lab. It counts as not confirmed.' },
  OUTSIDE_REPORT_CONFIRMED: { icon: 'person', word: 'Report confirmed', meaning: 'A second person confirmed a report from another lab.' },
  OUTSIDE_REPORT_REJECTED: { icon: 'broken', word: 'Report rejected', meaning: 'A second person rejected a report from another lab. It is not used.' },
};

const CHANGED: DecisionWords = {
  icon: 'broken', alarm: true, word: 'Change found',
  meaning: 'A check found that a saved record no longer matches its fingerprint.',
};

export const isAlarmRecord = (r: AuditRecordItem) => r.event_type === 'RECONCILIATION_MISMATCH_DETECTED';

export const isAnchored = (r: AuditRecordItem) =>
  r.status === 'CONFIRMED' && !!r.tx_hash && !r.tx_hash.startsWith('0xsimulated') && !isAlarmRecord(r);

export const decisionWords = (r: AuditRecordItem): DecisionWords => {
  if (isAlarmRecord(r)) return CHANGED;
  return (
    OUTSIDE[r.event_type] ?? DECISIONS[r.pathway] ?? {
      icon: 'note', word: r.pathway.replace(/_/g, ' ').toLowerCase(), meaning: 'Recorded by the system.',
    }
  );
};

const ROLES: Record<string, string> = {
  SYSTEM_WORKER: 'HemaTrust (automatic)',
  PATHOLOGIST: 'Pathologist',
  LAB_TECHNICIAN: 'Lab technician',
  ADMIN: 'Lab director',
  AUDITOR: 'Record check',
};
export const roleWords = (role: string) => ROLES[role] ?? role.replace(/_/g, ' ').toLowerCase();

/** The network name is shown as the server gives it. A local test chain is also named as one. */
export const networkWords = (network: string) =>
  /localhost|hardhat|127\.0\.0\.1/i.test(network) ? `${network} (test chain on this computer)` : network;

export const shortHex = (hex: string, start = 10, end = 6) =>
  hex.length > start + end + 3 ? `${hex.slice(0, start)}...${hex.slice(-end)}` : hex;

export const timeWords = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
