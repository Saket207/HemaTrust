import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

/* Drawings for the manual, in the style of an old printed handbook: ink lines, flat colour, halftone shade.
   Colours come from the CSS classes in b-manual.css. */

/** A red cell seen from above: a disc with a pale middle. */
const Cell: React.FC<{ x: number; y: number; r: number; className?: string }> = ({ x, y, r, className = 'd-blood' }) => (
  <>
    <circle cx={x} cy={y} r={r} className={`d-line ${className}`} />
    <circle cx={x} cy={y} r={r * 0.42} className="d-shine" />
  </>
);

const Small: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg className="d-small" viewBox="0 0 96 96" aria-hidden="true">{children}</svg>
);

export const WORD_DRAWINGS: Record<string, React.ReactNode> = {
  hgb: (
    <Small>
      <Cell x={48} y={52} r={34} />
      {[[30, 38], [66, 38], [28, 66], [68, 66]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="8" className="d-line d-paper" />)}
      <text x="30" y="42" className="d-text">O</text><text x="66" y="42" className="d-text">O</text>
      <text x="28" y="70" className="d-text">O</text><text x="68" y="70" className="d-text">O</text>
    </Small>
  ),
  rbc: <Small>{[[26, 28], [58, 22], [76, 50], [44, 52], [18, 62], [64, 78], [36, 80]].map(([x, y]) => <Cell key={x} x={x} y={y} r={14} />)}</Small>,
  mcv: (
    <Small>
      <Cell x={48} y={40} r={27} />
      <path d="M21 76h54M21 70v12M75 70v12M27 72l-6 4 6 4M69 72l6 4-6 4" className="d-stroke" />
    </Small>
  ),
  mch: (
    <Small>
      <circle cx="48" cy="48" r="36" className="d-line d-paper" />
      <path d="M13.500 40a36 36 0 1 0 69 0c-12 7-22-5-34 0s-23 6-35 0z" className="d-line d-blood" />
      <path d="M34 60h.1M48 68h.1M62 60h.1M48 54h.1" className="d-dots" />
    </Small>
  ),
  rdw: <Small><Cell x={13} y={63} r={10} /><Cell x={37} y={57} r={16} /><Cell x={71} y={49} r={23} /><path d="M3 80h91" className="d-stroke" /></Small>,
  wbc: (
    <Small>
      <circle cx="48" cy="48" r="37" className="d-line d-plasma" />
      <path d="M31 34c8-9 19-3 17 6 9-6 21 0 18 10-2 8-11 9-16 5 0 9-12 14-19 7-6-6-2-13 3-15-7-1-8-8-3-13z" className="d-line d-cap" />
    </Small>
  ),
  plt: (
    <Small>
      <path d="M4 26c26-10 62-10 88 0M4 76c26 10 62 10 88 0" className="d-stroke" />
      {[[38, 40, 6], [52, 36, 5], [60, 48, 7], [44, 54, 7], [56, 62, 5], [34, 60, 5], [70, 60, 5]].map(([x, y, r]) => (
        <path key={`${x}${y}`} d={`M${x - r} ${y}l${r * 0.7}-${r} ${r}${' '}${r * 0.4} ${r * 0.3} ${r}-${r} ${r * 0.6}z`} className="d-line d-plasma" />
      ))}
    </Small>
  ),
  baseline: (
    <Small>
      <rect x="8" y="34" width="80" height="26" className="d-safe-soft" />
      <path d="M8 88V8M8 88h82" className="d-stroke" />
      {[[20, 50], [34, 43], [48, 52], [62, 45]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="5" className="d-line d-paper" />)}
      <circle cx="79" cy="18" r="6.500" className="d-line d-blood" />
    </Small>
  ),
  ratio: (
    <Small>
      <path d="M48 16v66M32 84h32M14 38l68-18" className="d-stroke" />
      <path d="M2 58l12-20 12 20a12 9 0 0 1-24 0zM70 40l12-20 12 20a12 9 0 0 1-24 0z" className="d-line d-paper" />
      <path d="M14 42c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z" className="d-blood" />
      <circle cx="48" cy="28" r="4" className="d-line d-plasma" />
    </Small>
  ),
  hash: (
    <Small>
      <rect x="10" y="8" width="52" height="42" className="d-line d-paper" />
      <path d="M18 18h36M18 27h36M18 36h24" className="d-stroke" />
      <path d="M36 54v10m-5-5l5 6 5-6" className="d-stroke" />
      <path d="M12 70v20M18 76v14M24 72v18M31 80v10M37 70v20M43 74v16M50 82v8M56 70v20M62 76v14M69 72v18M75 80v10M82 70v20" className="d-bars" />
    </Small>
  ),
  swap: (
    <Small>
      <path d="M16 20h20v50a10 10 0 0 1-20 0zM60 20h20v50a10 10 0 0 1-20 0z" className="d-line d-paper" />
      <path d="M17.500 42h17v28a8.500 8.500 0 0 1-17 0z" className="d-blood" /><path d="M61.500 42h17v28a8.500 8.500 0 0 1-17 0z" className="d-deep" />
      <rect x="13" y="10" width="26" height="12" className="d-line d-cap" /><rect x="57" y="10" width="26" height="12" className="d-line d-cap" />
      <path d="M42 48h12m-4-4l5 4-5 4M54 62H42m4-4l-5 4 5 4" className="d-stroke" />
    </Small>
  ),
  cbc: (
    <Small>
      <rect x="22" y="6" width="52" height="84" className="d-line d-paper" />
      <path d="M30 20h20M30 32h14M30 44h18M30 56h12M30 68h16M30 80h14M58 20h8M58 32h8M58 44h8M58 56h8M58 68h8M58 80h8" className="d-stroke" />
    </Small>
  ),
};

/** Cover: two tubes whose labels change places. That is the whole problem in one picture. */
export const SwapDrawing: React.FC = () => {
  const still = useReducedMotion();
  const tube = (x: number, blood: string, own: string) => (
    <>
      <path d={`M${x} 84h78v196a39 39 0 0 1-78 0z`} className="d-line d-glass" />
      <path d={`M${x + 4} 148h70v132a35 35 0 0 1-70 0z`} className={blood} />
      <path d={`M${x + 14} 96v170`} className="d-glint" />
      <rect x={x - 9} y="44" width="96" height="46" rx="5" className="d-line d-cap" />
      <path d={`M${x + 4} 54v26M${x + 18} 54v26M${x + 32} 54v26M${x + 46} 54v26M${x + 60} 54v26M${x + 74} 54v26`} className="d-ridge" />
      <text x={x + 39} y="352" className="d-caption">{own}</text>
    </>
  );
  const label = (x: number, name: string, to: number, lift: number) => (
    <motion.g
      initial={still ? { x: to } : { x: 0, y: 0, rotate: 0 }}
      animate={still ? { x: to } : { x: [0, 0, to, to], y: [0, lift, lift, 0], rotate: [0, lift / 14, lift / 14, 0] }}
      transition={{ duration: 2.2, delay: 0.9, times: [0, 0.25, 0.75, 1], ease: 'easeInOut' }}
    >
      <rect x={x - 12} y="172" width="102" height="66" className="d-line d-paper" />
      <text x={x + 39} y="197" className="d-label">Name: {name}</text>
      <path d={`M${x} 208v20M${x + 5} 208v20M${x + 13} 208v20M${x + 18} 208v20M${x + 27} 208v20M${x + 36} 208v20M${x + 40} 208v20M${x + 49} 208v20M${x + 57} 208v20M${x + 62} 208v20M${x + 70} 208v20M${x + 77} 208v20`} className="d-code" />
    </motion.g>
  );
  return (
    <svg className="d-cover" viewBox="0 0 420 370" role="img" aria-label="Two blood tubes. Their name labels have changed places, so each tube carries the other person's name.">
      <defs><pattern id="d-dots" width="13" height="13" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="6.5" cy="6.5" r="2.7" className="d-disc-dot" /></pattern></defs>
      <circle cx="210" cy="176" r="150" className="d-disc" />
      <path d="M210 176m-150 0a150 150 0 0 0 300 0z" fill="url(#d-dots)" opacity="0.55" />
      {tube(70, 'd-blood', 'blood of A')}
      {tube(272, 'd-deep', 'blood of B')}
      {label(70, 'A', 202, -34)}
      {label(272, 'B', -202, 34)}
    </svg>
  );
};

/** Chapter 1: today's blood is held against the patient's own past. */
export const CompareDrawing: React.FC = () => {
  const still = useReducedMotion();
  return (
    <svg className="d-wide" viewBox="56 10 568 236" role="img" aria-label="Three earlier results of one patient lie in a narrow band. The new result falls far outside it.">
      <rect x="60" y="112" width="560" height="56" className="d-safe-soft" />
      <text x="72" y="190" className="d-note">what is normal for this patient</text>
      <path d="M60 20v190h560" className="d-stroke" />
      {[[130, 138, 'January'], [250, 150, 'April'], [370, 132, 'August']].map(([x, y, t]) => (
        <g key={x}><circle cx={x} cy={y} r="11" className="d-line d-paper" /><text x={x} y="234" className="d-note d-mid">{t}</text></g>
      ))}
      <motion.g
        initial={still ? false : { opacity: 0, y: 80 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.8 }}
        transition={{ duration: 0.7, delay: 0.3, ease: [0.22, 1, 0.36, 1] }}
      >
        <path d="M530 24c13 16 21 26 21 37a21 21 0 0 1-42 0c0-11 8-21 21-37z" className="d-line d-blood" />
        <text x="498" y="66" className="d-note d-end">does not fit</text>
      </motion.g>
      <text x="530" y="234" className="d-note d-mid">today</text>
    </svg>
  );
};

/** Chapter 4: a record card. It has a number, never a name. */
export const CardDrawing: React.FC = () => (
  <svg className="d-side" viewBox="0 0 340 230" role="img" aria-label="A patient card with a number, birth date and sex. The name line is crossed out.">
    <rect x="28" y="28" width="300" height="190" className="d-shadow" />
    <rect x="16" y="16" width="300" height="190" className="d-line d-paper" />
    <path d="M16 52h300" className="d-stroke d-red" />
    <text x="32" y="41" className="d-note">PATIENT CARD</text>
    <text x="32" y="82" className="d-note">Number</text><text x="130" y="82" className="d-note d-strong">MRN 100 214</text>
    <text x="32" y="114" className="d-note">Born</text><text x="130" y="114" className="d-note d-strong">14 May 1981</text>
    <text x="32" y="146" className="d-note">Sex</text><text x="130" y="146" className="d-note d-strong">Female</text>
    <text x="32" y="178" className="d-note">Name</text><path d="M130 173h120" className="d-stroke" /><path d="M126 182l128-18" className="d-stroke d-red" />
  </svg>
);

/** Chapter 5: the tube goes into the machine, the numbers come out. */
export const MachineDrawing: React.FC = () => {
  const still = useReducedMotion();
  return (
    <svg className="d-side" viewBox="0 0 340 280" role="img" aria-label="A tube stands in a blood machine. The machine prints a slip with seven numbers.">
      <rect x="118" y="112" width="206" height="122" rx="6" className="d-shadow" />
      <rect x="110" y="104" width="206" height="122" rx="6" className="d-line d-plasma" />
      <rect x="128" y="122" width="78" height="44" className="d-line d-ink" />
      <path d="M136 152l10-14 9 8 12-18 10 20 9-10 12 6" className="d-stroke d-trace" />
      <circle cx="226" cy="134" r="8" className="d-line d-blood" /><circle cx="250" cy="134" r="8" className="d-line d-paper" />
      <path d="M128 188h78M128 200h78M128 212h78" className="d-stroke" />
      <path d="M34 96h40v106a20 20 0 0 1-40 0z" className="d-line d-glass" /><path d="M36 136h36v66a18 18 0 0 1-36 0z" className="d-blood" />
      <rect x="29" y="76" width="50" height="24" rx="3" className="d-line d-cap" />
      <path d="M84 160h18m-6-6l7 6-7 6" className="d-stroke" />
      <motion.g initial={still ? false : { scaleY: 0.12 }} whileInView={{ scaleY: 1 }} viewport={{ once: true, amount: 0.8 }} transition={{ duration: 1, delay: 0.3, ease: 'easeOut' }} style={{ transformBox: 'fill-box', transformOrigin: 'bottom' }}>
        <path d="M216 104V12l8 5 8-5 8 5 8-5 8 5 8-5 8 5 8-5v92z" className="d-line d-paper" />
        <path d="M226 32h28M226 42h22M226 52h28M226 62h18M226 72h26M226 82h20M226 92h24M262 32h9M262 42h9M262 52h9M262 62h9M262 72h9M262 82h9M262 92h9" className="d-stroke d-thin" />
      </motion.g>
      <rect x="208" y="100" width="72" height="8" className="d-ink" />
      <path d="M100 226h226v14H100z" className="d-line d-paper" />
    </svg>
  );
};
