import { useMemo, useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from 'framer-motion';
import { usePhone } from './usePhone';
import { useScrub } from './useScrub';
import { ASHA_HISTORY, SAMPLES, check } from './asha';

const WIDE = 760, NARROW = 430, H = 400, L = 56, R = 24, T = 30, B = 52;
const LOW = 80, HIGH = 100;
const y = (mcv: number) => T + ((HIGH - mcv) / (HIGH - LOW)) * (H - T - B);
/** On a phone the chart is drawn narrower, so its numbers stay large enough to read. */
const place = (i: number, w: number) => L + (w > 500 ? 40 : 26) + (i * (w - L - R - (w > 500 ? 90 : 56))) / 5;
const MONTHS = ['Feb', 'Apr', 'Jun', 'Aug', 'Nov', 'Today'];

const Dot: React.FC<{ cx: number; i: number; mcv: number; p: MotionValue<number> }> = ({ cx, i, mcv, p }) => {
  const at = 0.05 + i * 0.07;
  const scale = useScrub(p, [at, at + 0.05], [0, 1]);
  return (
    <motion.g style={{ scale, transformBox: 'fill-box', transformOrigin: 'center' }}>
      <circle cx={cx} cy={y(mcv)} r="9" fill="var(--ink)" />
      <text x={cx} y={y(mcv) - 18} textAnchor="middle" className="hw-num">{mcv.toFixed(1)}</text>
    </motion.g>
  );
};

/** Scroll draws Asha's earlier results, then her own expected range, then today's tube outside it. */
export const Handwriting: React.FC = () => {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const phone = usePhone();
  const W = phone ? NARROW : WIDE;
  const x = (i: number) => place(i, W);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const still = useTransform(scrollYProgress, () => 1);
  const p = reduce ? still : scrollYProgress;
  const range = useMemo(() => check(SAMPLES.swapped.values).evidence!.per_parameter.mcv!, []);
  const today = SAMPLES.swapped.values.mcv!;
  const band = useScrub(p, [0.42, 0.56], [0, 1]);
  const line = useScrub(p, [0.06, 0.42], [0, 1]);
  const dropY = useScrub(p, [0.64, 0.76], [-50, 0]);
  const dropO = useScrub(p, [0.64, 0.7], [0, 1]);
  // Wide screens show all three texts and dim two of them. A phone shows one at a time, in the same place.
  const dim = phone ? 0 : 0.72;
  const one = useScrub(p, [0, 0.38, 0.41], [1, 1, dim]);
  const two = useScrub(p, [0.41, 0.44, 0.61, 0.64], [dim, 1, 1, dim]);
  const three = useScrub(p, [0.64, 0.67], [dim, 1]);
  const path = ASHA_HISTORY.map((h, i) => `${i ? 'L' : 'M'}${x(i)} ${y(h.values.mcv!)}`).join(' ');
  return (
    <section ref={ref} className="hw" style={{ height: reduce ? 'auto' : phone ? '250vh' : '320vh' }}>
      <div className={reduce ? 'hw-in' : 'st-pin hw-in'}>
        <div className="hw-copy">
          <h2>Your blood has a handwriting</h2>
          <div className={reduce ? '' : 'hw-lines'}>
          <motion.p style={{ opacity: reduce ? 1 : one }}>
            A red blood cell lives for about 120 days, so the average size of your red cells changes very slowly. Here is Asha's cell size (doctors call it MCV) over five visits.
          </motion.p>
          <motion.p style={{ opacity: reduce ? 1 : two }}>
            From her own past results, HemaTrust works out where her next result should land. That is her range, not everybody's range.
          </motion.p>
          <motion.p style={{ opacity: reduce ? 1 : three }}>
            Today's tube says {today}. That is a normal number for many people. It is not a normal number for Asha.
          </motion.p>
          </div>
        </div>
        <svg className="hw-chart" viewBox={`0 0 ${W} ${H}`} role="img"
          aria-label={`Asha's red cell size over five visits stays between 85.6 and 86.4. Her expected range is ${range.expected_low.toFixed(1)} to ${range.expected_high.toFixed(1)}. Today's value ${today} is outside it.`}>
          {[80, 85, 90, 95, 100].map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--line)" />
              <text x={L - 10} y={y(v) + 5} textAnchor="end" className="hw-num">{v}</text>
            </g>
          ))}
          <motion.g style={{ opacity: band }}>
            <rect x={L} width={W - L - R} y={y(range.expected_high)} height={y(range.expected_low) - y(range.expected_high)} fill="var(--safe)" opacity="0.24" />
            <text x={W - R - 6} y={y(range.expected_low) + 20} textAnchor="end" className="hw-tag">Asha's expected range</text>
          </motion.g>
          <motion.path d={path} fill="none" stroke="var(--ink)" strokeWidth="2" strokeDasharray="5 5" style={{ opacity: line }} />
          {ASHA_HISTORY.map((h, i) => <Dot key={h.collected_at} cx={x(i)} i={i} mcv={h.values.mcv!} p={p} />)}
          <motion.g style={{ y: dropY, opacity: dropO }}>
            <path transform={`translate(${x(5)} ${y(today)})`} d="M0-24C9-11 13-5 13 3a13 13 0 0 1-26 0c0-8 4-14 13-27z" fill="var(--blood)" />
            <text x={x(5)} y={y(today) + 40} textAnchor="middle" className="hw-num hw-hot">{today.toFixed(1)}</text>
          </motion.g>
          {MONTHS.map((m, i) => <text key={m} x={x(i)} y={H - 16} textAnchor="middle" className="hw-num">{m}</text>)}
        </svg>
      </div>
    </section>
  );
};
