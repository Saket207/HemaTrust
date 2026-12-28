import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animate, motion, useInView, useReducedMotion } from 'framer-motion';
import './motion.css';

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Counts up once when it scrolls into view. Screen readers only hear the final number. */
export function CountUp({ value, decimals = 0, suffix = '' }: { value: number; decimals?: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const face = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.6 });
  const reduce = useReducedMotion();
  const shown = useRef(0);
  const text = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
  useEffect(() => {
    const put = (v: number) => { shown.current = v; if (face.current) face.current.textContent = text(v); };
    if (reduce) return put(value);
    if (!seen) return;
    const run = animate(shown.current, value, { duration: 1.5, ease: EASE, onUpdate: put, onComplete: () => put(value) });
    return () => run.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen, value, decimals, suffix, reduce]);
  return (
    <span ref={ref} className="fx-count">
      <span className="fx-hidden">{text(value)}</span>
      {/* The final number holds the width, so the text around it never jumps */}
      <span className="fx-count-size" aria-hidden="true">{text(value)}</span>
      <span ref={face} className="fx-count-face" aria-hidden="true">{text(reduce ? value : 0)}</span>
    </span>
  );
}

/** Lands like a rubber stamp: from above, a little too hard, then still. */
export function StampIn({ children }: { children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.7 });
  return (
    <span ref={ref} className="fx-stamp">
      <motion.span
        className="fx-stamp-ink"
        initial={false}
        animate={reduce || seen ? { opacity: 1, scale: 1, rotate: -4 } : { opacity: 0, scale: 1.9, rotate: -13 }}
        transition={reduce ? { duration: 0 } : { scale: { type: 'spring', stiffness: 520, damping: 24, mass: 0.9 }, rotate: { duration: 0.28, ease: EASE }, opacity: { duration: 0.12 } }}
      >
        {children}
      </motion.span>
    </span>
  );
}

/** Text that rises line by line from behind its own baseline. Use \n in the text to force a new line. */
export function RevealLines({ text, as = 'p', className = '' }: { text: string; as?: 'h1' | 'h2' | 'p'; className?: string }) {
  const Tag = as;
  const box = useRef<HTMLSpanElement>(null);
  const seen = useInView(box, { once: true, amount: 0.35 });
  const reduce = useReducedMotion();
  const [rows, setRows] = useState<number[]>([]);

  // Which line does every word stand on? Measured again when fonts or the width change, until the text has been shown.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || reduce || seen) return;
    const measure = () => {
      let row = -1;
      let top = -Infinity;
      const next = [...el.querySelectorAll<HTMLElement>('.fx-word')].map((w) => {
        if (w.offsetTop > top + 4) { row++; top = w.offsetTop; }
        return row;
      });
      setRows((old) => (old.length === next.length && old.every((v, i) => v === next[i]) ? old : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, reduce, seen]);

  if (reduce) return <Tag className={`fx-lines ${className}`}><span ref={box}>{text}</span></Tag>;

  let n = -1;
  return (
    <Tag className={`fx-lines ${className}`}>
      <span className="fx-hidden">{text}</span>
      <span ref={box} aria-hidden="true" className={seen ? 'is-seen' : ''}>
        {text.split('\n').map((line, l) => (
          <React.Fragment key={l}>
            {l > 0 && <br />}
            {line.split(/\s+/).filter(Boolean).map((word, w) => {
              n++;
              return (
                <React.Fragment key={w}>
                  {w > 0 && ' '}
                  <span className="fx-word"><span style={{ transitionDelay: `${(rows[n] ?? 0) * 95 + w * 12}ms` }}>{word}</span></span>
                </React.Fragment>
              );
            })}
          </React.Fragment>
        ))}
      </span>
    </Tag>
  );
}
