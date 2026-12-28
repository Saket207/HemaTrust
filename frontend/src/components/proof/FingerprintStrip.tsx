import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import '../../styles/workspace/b-proof.css';

const digits = (hash: string) => hash.replace(/^0x/i, '').toLowerCase().split('');

interface Props {
  /** The fingerprint: 64 letters and digits, with or without 0x. */
  hash: string;
  label: string;
  /** When given, bars that differ from this fingerprint are drawn in red. */
  compareWith?: string;
  tone?: 'ink' | 'match';
}

/** Draws a fingerprint (hash) as a printed barcode, one bar per character, so two of them can be compared by eye. */
export const FingerprintStrip: React.FC<Props> = ({ hash, label, compareWith, tone = 'ink' }) => {
  const still = useReducedMotion();
  const own = digits(hash);
  const other = compareWith ? digits(compareWith) : null;
  const groups = own.join('').match(/.{1,8}/g) ?? [];

  return (
    <figure className={`b-strip b-strip-${tone}`}>
      <figcaption>{label}</figcaption>
      <svg viewBox={`0 0 ${own.length * 6} 60`} preserveAspectRatio="none" aria-hidden="true">
        {own.map((c, i) => {
          const height = 16 + (parseInt(c, 16) || 0) * 2.8;
          const changed = other !== null && other[i] !== c;
          return (
            <motion.rect
              key={i}
              className={changed ? 'b-bar-changed' : undefined}
              x={i * 6 + 1}
              y={60 - height}
              width={4}
              height={height}
              style={{ transformBox: 'fill-box', transformOrigin: 'bottom' }}
              initial={still ? false : { scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{ duration: 0.3, delay: i * 0.008, ease: 'easeOut' }}
            />
          );
        })}
      </svg>
      <code>{groups.map((g, i) => <span key={i}>{g}</span>)}</code>
    </figure>
  );
};

export const sameFingerprint = (a: string, b: string) => digits(a).join('') === digits(b).join('');
