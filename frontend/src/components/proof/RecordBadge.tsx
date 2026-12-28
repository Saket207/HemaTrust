import React from 'react';
import { ClipboardList, Clock, ShieldAlert, UserCheck } from 'lucide-react';
import type { AuditRecordItem } from '../../types';
import { StatusBadge } from '../status';
import { decisionWords, type NoteIcon } from './recordWords';
import '../../styles/workspace/b-proof.css';

const ICONS: Record<NoteIcon, typeof Clock> = { note: ClipboardList, person: UserCheck, broken: ShieldAlert, clock: Clock };

/** The decision of an audit record: one of the four stamps, or a plain note when the record is about something else. */
export const RecordBadge: React.FC<{ record: AuditRecordItem }> = ({ record }) => {
  const { status, icon, word, alarm } = decisionWords(record);
  if (status) return <StatusBadge tone={status} />;
  const Icon = ICONS[icon ?? 'note'];
  return (
    <span className={`wk-status ${alarm ? 'wk-tone-locked' : 'b-tone-note'}`}>
      <Icon size={16} aria-hidden="true" /> {word}
    </span>
  );
};
