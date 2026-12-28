import React from 'react';
import { CircleCheck, Droplet, Lock, TriangleAlert } from 'lucide-react';
import type { RoutingDecision } from '../types';
import '../styles/workspace/status.css';

export type Tone = 'released' | 'review' | 'locked' | 'first';

export const STATUS: Record<Tone, { word: string; Icon: typeof Lock; infoId: string; meaning: string }> = {
  locked: { word: 'Locked', Icon: Lock, infoId: 'hard_lock', meaning: 'Looks like another patient. Do not release.' },
  review: { word: 'Needs review', Icon: TriangleAlert, infoId: 'flag_for_review', meaning: 'Something does not fit. A person must check.' },
  first: { word: 'First sample', Icon: Droplet, infoId: 'baseline_establishing', meaning: 'No earlier result to compare with yet.' },
  released: { word: 'Released', Icon: CircleCheck, infoId: 'proceed_status', meaning: 'Fits the patient’s own earlier results.' },
};

/** Most urgent first */
export const TONES: Tone[] = ['locked', 'review', 'first', 'released'];

const TONE_OF: Record<RoutingDecision, Tone> = {
  HARD_LOCK: 'locked',
  FLAG_FOR_REVIEW: 'review',
  BASELINE_ESTABLISHED: 'first',
  PROCEED: 'released',
};
export const toneOf = (decision: string): Tone => TONE_OF[decision as RoutingDecision] ?? 'review';

export const StatusBadge: React.FC<{ tone: Tone }> = ({ tone }) => {
  const { word, Icon } = STATUS[tone];
  return (
    <span className={`wk-status wk-tone-${tone}`}>
      <Icon size={16} aria-hidden="true" /> {word}
    </span>
  );
};

/** The big rubber stamp. It lands once, then stays still. */
export const Stamp: React.FC<{ tone: Tone; note?: string; size?: 'md' | 'lg' }> = ({ tone, note, size = 'lg' }) => {
  const { word, Icon } = STATUS[tone];
  return (
    <div className={`wk-stamp wk-stamp-${size} wk-tone-${tone}`}>
      <div className="wk-stamp-ink">
        <Icon aria-hidden="true" />
        <span className="wk-stamp-word">{word}</span>
        {note && <span className="wk-stamp-note">{note}</span>}
      </div>
    </div>
  );
};
