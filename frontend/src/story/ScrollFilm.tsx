import { useEffect, useRef, useState } from 'react';
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useSpring, type MotionValue } from 'framer-motion';
import { usePhone } from './usePhone';
import { useScrub } from './useScrub';

/* A film that does not play: scrolling moves it. Idea from the 21st.dev "Stone House Scroll Hero" by @systra-tools.
   Seeks are rounded to whole frames, and a new seek waits until the last one has landed. */
const FPS = 24;
const media = (name: string) => `${import.meta.env.BASE_URL}media/${name}`;

type Line = { at: [number, number]; title: string; text: string };

const Caption: React.FC<{ line: Line; progress: MotionValue<number> }> = ({ line, progress }) => {
  const [a, b] = line.at;
  const opacity = useScrub(progress, [a, a + 0.03, b - 0.025, b], [0, 1, 1, 0]);
  const y = useScrub(progress, [a, a + 0.04], [28, 0]);
  return (
    <motion.div className="st-label sf-caption" style={{ opacity, y }}>
      <strong>{line.title}</strong>
      <span>{line.text}</span>
    </motion.div>
  );
};

export const ScrollFilm: React.FC<{ lines: Line[] }> = ({ lines }) => {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const wanted = useRef(0);
  const reduce = useReducedMotion();
  const phone = usePhone();
  const [near, setNear] = useState(false);
  const [failed, setFailed] = useState(false);
  const { scrollYProgress } = useScroll({ target: box, offset: ['start start', 'end end'] });
  const smooth = useSpring(scrollYProgress, { stiffness: 140, damping: 30, mass: 0.4 });

  const seek = () => {
    const el = video.current;
    if (!el || el.seeking || el.readyState < 1) return;
    const time = Math.round(wanted.current * Math.max(0, el.duration - 0.1) * FPS) / FPS;
    if (Math.abs(el.currentTime - time) >= 0.5 / FPS) el.currentTime = time;
  };
  useMotionValueEvent(smooth, 'change', (p) => {
    wanted.current = Math.min(1, Math.max(0, p));
    seek();
  });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // The film is only loaded when the visitor comes close to it.
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect(); } }, { rootMargin: '300% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [reduce]);
  useEffect(() => {
    const el = video.current;
    if (!el || !near) return;
    // iPhones show no frame until the video has been played once.
    el.play().then(() => el.pause()).catch(() => undefined);
  }, [near]);

  if (reduce)
    return (
      <div className="zf-still">
        <figure>
          <img src={media('lab-film-first.webp')} alt="A hospital corridor" />
          {lines.map((l) => <figcaption key={l.title} className="st-label"><strong>{l.title}</strong><span>{l.text}</span></figcaption>)}
        </figure>
      </div>
    );
  return (
    <div ref={box} style={{ height: phone ? '290vh' : '380vh' }}>
      <div className="st-pin st-pin-full">
        {/* The still picture lies under the film, so there is always something to see */}
        <img className="sf-video sf-first" src={media('lab-film-first.webp')} alt="" />
        {!failed && <video ref={video} className="sf-video" src={near ? media('lab-film.mp4') : undefined} poster={media('lab-film-first.webp')} muted playsInline preload="auto" onError={() => setFailed(true)}
          onSeeked={seek} onLoadedMetadata={seek} aria-label="A worker walks down a hospital corridor, a scientist works in a lab, a person looks into a microscope" />}
        {lines.map((l) => <Caption key={l.title} line={l} progress={scrollYProgress} />)}
      </div>
    </div>
  );
};
