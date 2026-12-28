import { useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from 'framer-motion';
import { usePhone } from './usePhone';
import { useScrub } from './useScrub';

export type Shot = { src: string; alt: string; focus: [number, number]; line: string; sub: string };

const media = (name: string) => `${import.meta.env.BASE_URL}media/${name}`;

const Frame: React.FC<{ shot: Shot; index: number; count: number; progress: MotionValue<number> }> = ({ shot, index, count, progress }) => {
  const size = 1 / count;
  const from = index * size;
  const to = from + size;
  const [fx, fy] = shot.focus;
  const last = index === count - 1;
  // The camera walks into each photo, and the next photo opens where the camera is looking.
  const scale = useScrub(progress, [Math.max(0, from - size * 0.35), from + size * 0.2, to], [1.22, 1.03, last ? 1.9 : 2.7]);
  const hole = useScrub(progress, [from - size * 0.32, from], index ? [0, 150] : [150, 150]);
  const clipPath = useTransform(hole, (r) => (r >= 150 ? 'none' : `circle(${r}% at 50% 48%)`));
  // A photo that cannot be seen is not drawn.
  const visibility = useTransform(progress, (p) => (p < from - size * 0.36 || (!last && p > to + size * 0.02) ? 'hidden' : 'visible'));
  const text = useScrub(progress, [from + size * (index ? -0.06 : -0.2), from + size * 0.04, to - size * 0.27, to - size * 0.18], [index ? 0 : 1, 1, 1, last ? 1 : 0]);
  const lift = useScrub(text, [0, 1], [26, 0]);
  return (
    <motion.figure className="zf-shot" style={{ clipPath, visibility }}>
      <motion.img src={media(shot.src)} alt={shot.alt} style={{ scale, transformOrigin: `${fx}% ${fy}%`, objectPosition: `${fx}% ${fy}%` }} />
      <motion.figcaption className="st-label zf-caption" style={{ opacity: text, y: lift }}>
        <strong>{shot.line}</strong>
        <span>{shot.sub}</span>
      </motion.figcaption>
    </motion.figure>
  );
};

/** Photos joined into one slow camera walk. The scroll position is the playhead. */
export const ZoomFilm: React.FC<{ shots: Shot[] }> = ({ shots }) => {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const phone = usePhone();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  if (reduce)
    return (
      <div className="zf-still">
        {shots.map((s) => (
          <figure key={s.src}>
            <img src={media(s.src)} alt={s.alt} />
            <figcaption className="st-label"><strong>{s.line}</strong><span>{s.sub}</span></figcaption>
          </figure>
        ))}
      </div>
    );
  return (
    <div ref={ref} style={{ height: `${shots.length * (phone ? 85 : 120) + (phone ? 70 : 60)}vh` }}>
      <div className="st-pin st-pin-full">
        {shots.map((s, i) => <Frame key={s.src} shot={s} index={i} count={shots.length} progress={scrollYProgress} />)}
      </div>
    </div>
  );
};
