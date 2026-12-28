import React from 'react';
import { BadgeCheck, Ban, CircleHelp, Microscope } from 'lucide-react';
import type { OutsideStatus } from '../types';
import '../styles/workspace/status.css';

const BADGES: Record<OutsideStatus | 'OWN', { word: string; tone: string; Icon: typeof Ban }> = {
  OWN: { word: 'Tested here', tone: 'released', Icon: Microscope },
  UNCONFIRMED: { word: 'From outside, not confirmed', tone: 'review', Icon: CircleHelp },
  CONFIRMED: { word: 'From outside, confirmed', tone: 'first', Icon: BadgeCheck },
  REJECTED: { word: 'Rejected', tone: 'locked', Icon: Ban },
};

export const OutsideBadge: React.FC<{ status: OutsideStatus | 'OWN' }> = ({ status }) => {
  const { word, tone, Icon } = BADGES[status];
  return <span className={`wk-status wk-status-wrap wk-tone-${tone}`}><Icon size={16} aria-hidden="true" /> {word}</span>;
};
