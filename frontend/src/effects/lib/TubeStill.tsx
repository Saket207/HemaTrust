import React, { useId } from 'react';
import { seeded } from './print';
import { STATUS, type Status } from './theme';
import './tube-still.css';

/** Flat drawings of the tubes. They are shown when 3D is not available or not wanted. */

const Icon: React.FC<{ status: Status }> = ({ status }) => (
  <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    {status === 'released' && <><circle r="9" /><path d="M-4 .5-1 3.6 4.6-3" /></>}
    {status === 'review' && <><path d="M0-9 10 8h-20Z" /><path d="M0-3v5M0 5.2v.1" /></>}
    {status === 'locked' && <><rect x="-8" y="-1" width="16" height="10" rx="1" /><path d="M-5-1v-3a5 5 0 0 1 10 0v3" /></>}
    {status === 'first' && <path d="M0-9c9 8 8 17 0 17S-9-1 0-9Z" />}
  </g>
);

function Bars({ code, x, y, w, h }: { code: string; x: number; y: number; w: number; h: number }) {
  const rnd = seeded(code);
  const out: React.ReactNode[] = [];
  for (let at = 0; at < w - 3;) {
    const bw = [1, 1, 2, 3][Math.floor(rnd() * 4)];
    out.push(<rect key={at} x={x + at} y={y} width={bw} height={h} />);
    at += bw + [1, 1.5, 2.2][Math.floor(rnd() * 3)];
  }
  return <g className="ts-ink">{out}</g>;
}

const DrawnTube: React.FC<{ name: string; bed: string; band: 'plasma' | 'cap'; wrong?: boolean; empty?: boolean }> = ({ name, bed, band, wrong, empty }) => {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <g>
      <clipPath id={id}><path d="M-32 0V218a32 32 0 0 0 64 0V0Z" /></clipPath>
      <path className="ts-glass" d="M-35-20V218a35 35 0 0 0 70 0V-20Z" />
      {!empty && <g clipPath={`url(#${id})`}>
        <rect className="ts-blood" x="-32" y="34" width="64" height="222" />
        <ellipse className="ts-blood-top" cx="0" cy="34" rx="32" ry="6" />
        <rect className="ts-deep" x="8" y="42" width="24" height="214" />
      </g>}
      <path className="ts-shine" d="M-24-8V214" />
      <path className="ts-cap" d="M-37-66h74a5 5 0 0 1 5 5v40a5 5 0 0 1-5 5h-74a5 5 0 0 1-5-5v-40a5 5 0 0 1 5-5Z" />
      <path className="ts-cap" d="M-34-92h68q4 0 4 5v21h-76v-21q0-5 4-5Z" />
      <path className="ts-rib" d="M-34-62v42M-26-62v42M-18-62v42M-10-62v42M-2-62v42M6-62v42M14-62v42M22-62v42M30-62v42" />
      <g>
        <rect className="ts-label" x="-37" y="56" width="74" height="100" />
        <rect className={`ts-band-${band}`} x="-37" y="56" width="74" height="16" />
        <text className="ts-name" x="0" y="98">{name}</text>
        <text className="ts-bed" x="0" y="117">{bed}</text>
        <Bars code={name} x={-24} y={126} w={48} h={20} />
      </g>
      {wrong && (
        <g className="ts-ring" transform="translate(0 108) rotate(-9)">
          <circle r="66" /><circle r="57" strokeWidth="1.6" />
        </g>
      )}
    </g>
  );
};

/** The end of the story in one picture: both labels sit on the wrong tube. With before: the labels are still right. */
export const SwapStill: React.FC<{ before?: boolean }> = ({ before }) => (
  <svg viewBox="0 0 420 460" preserveAspectRatio="xMidYMid meet" className="ts">
    <ellipse className="ts-shadow" cx="210" cy="430" rx="186" ry="14" />
    <g transform={`translate(${before ? 295 : 125} 110)`}><DrawnTube name="MEERA" bed="Bed 7" band="cap" empty={before} /></g>
    <g transform={`translate(${before ? 125 : 295} 110)`}><DrawnTube name="ASHA" bed="Bed 4" band="plasma" wrong={!before} empty={before} /></g>
    {!before && <path className="ts-arrow" d="M176 150C196 128 224 128 244 150M244 150l-3-11M244 150l-11-3M244 218c-20 22-48 22-68 0M176 218l3 11M176 218l11 3" />}
    <rect className="ts-rack" x="24" y="322" width="372" height="108" rx="6" />
    {([['Asha', 'Bed 4', 'plasma', 125], ['Meera', 'Bed 7', 'cap', 295]] as const).map(([name, bed, band, x]) => (
      <g key={name} transform={`translate(${x} 336)`}>
        <rect className="ts-label" x="-74" y="0" width="148" height="80" />
        <rect className={`ts-band-${band}`} x="-74" y="0" width="148" height="21" />
        <text className={`ts-small ts-on-${band}`} x="0" y="15.5">Blood taken from</text>
        <text className="ts-plate" x="0" y="50">{name}</text>
        <text className="ts-bed" x="0" y="70">{bed}</text>
      </g>
    ))}
  </svg>
);

export const TubeStill: React.FC<{ label: string; bed: string; status: Status }> = ({ label, bed, status }) => {
  const s = STATUS[status];
  return (
    <svg viewBox="0 0 340 420" preserveAspectRatio="xMidYMid meet" className="ts">
      <ellipse className="ts-shadow" cx="130" cy="392" rx="70" ry="9" />
      <g transform="translate(130 120)"><DrawnTube name={label} bed={bed} band="cap" /></g>
      <path className="ts-string" d="M96 114C120 130 170 122 196 150" />
      <g transform="translate(190 128) rotate(10)">
        <path className="ts-label" d="M14 0h118v62H14L0 46V16Z" />
        <path className={`ts-tag-${s.token}`} d="M14 0h118v12H3Z" />
        <g className={`ts-word-${s.ink}`}>
          <g transform="translate(32 38)"><Icon status={status} /></g>
          {s.word.split(' ').map((w, i, all) => <text key={w} className="ts-status" x="50" y={(all.length > 1 ? 33 : 43) + i * 18}>{w}</text>)}
        </g>
      </g>
    </svg>
  );
};

export const CellsStill: React.FC = () => {
  const rnd = seeded('cells');
  return (
    <svg viewBox="0 0 800 500" preserveAspectRatio="xMidYMid slice" className="ts">
      {Array.from({ length: 34 }, (_, i) => {
        const near = i / 34;
        const r = 16 + near * near * 62;
        return (
          <g key={i} opacity={0.25 + near * 0.7} transform={`translate(${rnd() * 800} ${rnd() * 500}) rotate(${rnd() * 180}) scale(1 ${0.45 + rnd() * 0.55})`}>
            <circle className="ts-cell" r={r} /><circle className="ts-cell-dip" r={r * 0.52} /><path className="ts-cell-light" d={`M${-r * 0.7} ${-r * 0.35}A${r * 0.8} ${r * 0.8} 0 0 1 ${r * 0.1} ${-r * 0.78}`} strokeWidth={r * 0.1} />
          </g>
        );
      })}
    </svg>
  );
};
