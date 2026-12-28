import React from 'react';
import { Cpu, Eye, Stethoscope } from 'lucide-react';
import type { VerificationData } from '../types';
import { roundTimes } from '../utils/bloodValues';
import { InfoButton } from './InfoButton';

interface ExplainabilityPanelProps {
  explanation?: VerificationData['explanation'];
}

const PARTS = [
  { key: 'observed_evidence', title: 'What we saw', Icon: Eye },
  { key: 'model_inference', title: 'What the engine thinks', Icon: Cpu, infoId: 'isolation_forest' },
  { key: 'clinical_guidance', title: 'What to do', Icon: Stethoscope, infoId: 'reviewer_override' },
] as const;

/** The engine writes for the log. These small changes make its text easier to read, without changing its meaning. */
const tidy = (text: string) =>
  text
    .replace(/x10\^3\/uL/g, 'K/µL')
    .replace(/x10\^6\/uL/g, 'M/µL')
    .replace(/last one 0 day\(s\) before/, 'the last one is less than a day before')
    .replace(/\b1 earlier sample\(s\)/, '1 earlier sample')
    .replace(/\b1 day\(s\)/, '1 day')
    .replace('second opinion: 100% suspicious', 'second opinion: more than 99% suspicious')
    .replace('sample(s)', 'samples')
    .replace('day(s)', 'days')
    .replace('Plausibility checks PASSED.', 'All values are possible.')
    .replace(/about ([\d,]{5,}) times/g, (_, n: string) => `about ${roundTimes(Number(n.replace(/,/g, '')))} times`)
    .replace('HARD-LOCK REPORT.', 'Keep the report locked.')
    .replace('REVIEW BEFORE RELEASE.', 'Check before you release.')
    .replace(/ These values are about [^()]*\(((?:lock|review) limit)[^)]*\)\./, (_, limit) => ` This is above the ${limit}.`)
    .replace(/Chance of wrong blood in tube: 100\.0%/, 'Chance of wrong blood in tube: over 99.9%');

const sentences = (text: string) => text.split(/(?<=[.?!])\s+(?=[A-Z])/).filter(Boolean);

const splitEvidence = (text: string): { intro: string; rows: { text: string; odd: boolean }[] } => {
  const cut = text.indexOf('before. ');
  if (cut < 0) return { intro: text, rows: [] };
  const list = text.slice(cut + 8).replace(/\.$/, '').split('; ');
  return {
    intro: text.slice(0, cut + 7),
    rows: list.map((row) => ({ odd: row.includes('OUTSIDE'), text: row.replace(', OUTSIDE)', ')').replace(', inside)', ')') })),
  };
};

export const ExplainabilityPanel: React.FC<ExplainabilityPanelProps> = ({ explanation }) => {
  if (!explanation) return null;
  return (
    <div className="wk-explain">
      {PARTS.map((part) => {
        const source = explanation[part.key];
        if (!source) return null;
        const text = tidy(source);
        const { intro, rows } = part.key === 'observed_evidence' ? splitEvidence(text) : { intro: text, rows: [] };
        return (
          <section key={part.key}>
            <h3><part.Icon size={21} aria-hidden="true" /> {part.title} {'infoId' in part && <InfoButton id={part.infoId} />}</h3>
            {sentences(intro).map((line) => <p key={line}>{line}</p>)}
            {rows.length > 0 && (
              <ul>
                {rows.map((row) => (
                  <li key={row.text}>{row.text}{row.odd && <strong> Outside the range.</strong>}</li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
};
