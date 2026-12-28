import { useCallback, useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { AnimatePresence, animate, motion, useInView, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform } from 'framer-motion';
import { CircleCheck, Droplet, Lock, TriangleAlert, type LucideIcon } from 'lucide-react';
import { seeded } from './lib/print';
import type { Status } from './lib/theme';
import './receipt-printer.css';

// Based on "Receipt Printer" by @emiralbayrak038, https://21st.dev/@emiralbayrak038/components/receipt-printer

export type ReceiptRow = { label: string; value: string; note?: 'ok' | 'odd' | 'none' };
export interface ReceiptPrinterProps {
  title: string;
  subtitle?: string;
  meta?: [string, string][];
  rows: ReceiptRow[];
  /** Pressed on the paper like a rubber stamp */
  verdict: { label: string; tone: Status };
  /** Last line, under the barcode */
  footer?: string;
  /** Any text; it gives its own bars */
  code?: string;
  /** Print once as soon as the printer scrolls into view */
  autoPrint?: boolean;
  /** The small screen on the printer */
  display?: { label: string; value: string };
  onTear?: () => void;
  className?: string;
}

type Phase = 'idle' | 'printing' | 'printed' | 'torn' | 'leaving';

const TEAR = 74; // px of pulling before the paper gives
const HOLD = 0.24; // how much it follows until then
const REST = { y: 30, r: -2.2 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const STAMP: Record<Status, LucideIcon> = { released: CircleCheck, review: TriangleAlert, locked: Lock, first: Droplet };
const NOTE = { ok: 'usual', odd: 'odd', none: 'no history' } as const;

/** The motor: one line, a breath, the next line. Longer breaths where the layout changes. */
const LINES = 23;
const feed = (() => {
  const at = [0];
  const times = [0];
  const weight = Array.from({ length: LINES }, (_, i) => 1 + ((i * 7) % 5) * 0.13 + (i === 4 || i === 12 || i === 18 ? 0.9 : 0));
  const sum = weight.reduce((a, b) => a + b, 0);
  let t = 0;
  weight.forEach((w, i) => {
    at.push((i + 1) / LINES, (i + 1) / LINES);
    times.push((t + Math.min(0.62, w * 0.6)) / sum, i === LINES - 1 ? 1 : (t + w) / sum);
    t += w;
  });
  return { at, times };
})();

export function ReceiptPrinter({ title, subtitle, meta = [], rows, verdict, footer, code = title, autoPrint = true, display, onTear, className = '' }: ReceiptPrinterProps) {
  const reduce = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const seen = useInView(root, { once: true, amount: 0.15 });
  const ink = `ink-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [phase, setPhase] = useState<Phase>('idle');
  const now = useRef<Phase>('idle');
  const go = (p: Phase) => {
    now.current = p;
    setPhase(p);
  };

  /* ---- Paper ---- */
  const fed = useMotionValue(0); // 0 inside the printer, 1 fully out
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const r = useMotionValue(0);
  const fade = useMotionValue(1);
  const grip = useMotionValue(0); // 1 while the teeth still hold, 0 once the hand has it
  const paper = useTransform([fed, x, y, r], ([f, dx, dy, deg]: number[]) => `translate(${dx.toFixed(2)}px, calc(${((f - 1) * 100).toFixed(2)}% + ${dy.toFixed(2)}px)) rotate(${deg.toFixed(2)}deg)`);

  const print = useCallback(() => {
    if (now.current !== 'idle') return;
    if (reduce) {
      fed.set(1);
      return go('printed');
    }
    go('printing');
    animate(fed, feed.at, { duration: 1.9, times: feed.times, ease: 'linear', onComplete: () => go('printed') });
  }, [fed, reduce]);

  const started = useRef(false);
  useEffect(() => {
    if (!autoPrint || !seen || started.current) return;
    const id = window.setTimeout(() => {
      started.current = true;
      print();
    }, 150);
    return () => window.clearTimeout(id);
  }, [autoPrint, seen, print]);

  const settle = (vx = 0, vy = 0) => {
    const s = reduce ? { duration: 0 } : { type: 'spring' as const, duration: 0.55, bounce: 0.24 };
    animate(y, REST.y, { ...s, velocity: vy });
    animate(x, 0, { ...s, velocity: vx });
    animate(r, REST.r, s);
  };
  const tear = () => {
    go('torn');
    if ('vibrate' in navigator) navigator.vibrate?.([8, 14, 12]);
    onTear?.();
  };
  const next = () => {
    go('leaving');
    const out = { duration: reduce ? 0.01 : 0.24, ease: [0.4, 0, 0.8, 0.6] as [number, number, number, number] };
    if (!reduce) animate(y, REST.y + 90, out);
    animate(fade, 0, {
      ...out,
      onComplete: () => {
        fed.set(0);
        x.set(0);
        y.set(0);
        r.set(0);
        fade.set(1);
        go('idle');
        // One press takes the old paper away and prints the next one
        window.setTimeout(print, reduce ? 0 : 160);
      },
    });
  };

  /* ---- Pull ---- */
  const drag = useRef<{ id: number; sx: number; sy: number; bx: number; by: number; dx: number; dy: number; free: boolean; held: number } | null>(null);
  const follow = () => {
    const d = drag.current;
    if (!d) return;
    if (!d.free) {
      // The cutter holds the top edge: the paper only gives a little, and leans toward the hand
      const pull = d.dy < 0 ? d.dy * 0.06 : d.dy * HOLD;
      y.set(pull);
      x.set(d.dx * 0.03);
      r.set(clamp(-d.dx * 0.014 * clamp(d.dy / TEAR, 0, 1), -2.4, 2.4));
    } else {
      const g = grip.get();
      y.set(d.by + d.dy - g * d.held);
      x.set(d.bx + d.dx * (1 - g * 0.97));
      r.set(clamp(d.dx * 0.035, -9, 9) * (1 - g) + r.get() * g);
    }
  };
  useMotionValueEvent(grip, 'change', follow);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if ((phase !== 'printed' && phase !== 'torn') || drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    // A finger on the paper scrolls the page. On a phone the button tears the paper.
    if (e.pointerType === 'touch') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    [x, y, r].forEach((m) => m.stop());
    grip.stop();
    grip.set(0);
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, bx: x.get(), by: phase === 'torn' ? y.get() : 0, dx: 0, dy: 0, free: phase === 'torn', held: 0 };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.dx = e.clientX - d.sx;
    d.dy = e.clientY - d.sy;
    if (!d.free && d.dy > TEAR) {
      d.held = d.dy * (1 - HOLD);
      d.free = true;
      grip.set(1);
      if (reduce) grip.set(0);
      else animate(grip, 0, { type: 'spring', duration: 0.32, bounce: 0.2 });
      tear();
    }
    follow();
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    grip.stop();
    if (d.free) return settle(x.getVelocity(), y.getVelocity());
    const s = reduce ? { duration: 0 } : { type: 'spring' as const, duration: 0.4, bounce: 0.3 };
    animate(y, 0, s);
    animate(x, 0, s);
    animate(r, 0, s);
  };

  const action = { idle: 'Print the result', printing: 'Printing', printed: 'Tear it off', torn: 'Print again', leaving: 'Print again' }[phase];
  const press = () => {
    if (phase === 'idle') print();
    else if (phase === 'printed') {
      tear();
      settle(0, 260);
    } else if (phase === 'torn') next();
  };
  const status = { idle: 'Ready', printing: 'Printing', printed: 'Printed', torn: 'Done', leaving: 'Ready' }[phase];
  const out = phase === 'printed' || phase === 'torn';
  const cut = phase === 'torn' || phase === 'leaving';
  const shown = out || phase === 'leaving';
  const screen = display ?? { label: 'Result', value: shown ? verdict.label : phase === 'printing' ? 'Checking' : 'Waiting' };
  const Icon = STAMP[verdict.tone];
  const pick = seeded(code);

  return (
    <div ref={root} className={`rp ${className}`} data-phase={phase}>
      {/* ------------------------------ Printer ------------------------------ */}
      <motion.div
        className="rp-body"
        animate={{ y: phase === 'printing' && !reduce ? [0, 0.7, 0, 0.5, 0] : 0 }}
        transition={phase === 'printing' ? { duration: 0.22, repeat: Infinity, ease: 'linear' } : { duration: 0.1 }}
      >
        <span className="rp-screw" /><span className="rp-screw" />
        <div className="rp-screen">
          <div className="rp-read">
            <p className="rp-small">{screen.label}</p>
            <p className="rp-value">{screen.value}</p>
          </div>
          <p role="status" className="rp-small rp-status">{status}<span aria-hidden="true" className="rp-lamp" /></p>
        </div>
        <button type="button" onClick={press} aria-disabled={phase === 'printing' || phase === 'leaving'} className="rp-button">
          <AnimatePresence initial={false}>
            <motion.span
              key={action}
              initial={{ opacity: 0, y: reduce ? 0 : 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: reduce ? 0 : -10 }}
              transition={{ duration: reduce ? 0 : 0.18, ease: [0.23, 1, 0.32, 1] }}
            >
              {action}
            </motion.span>
          </AnimatePresence>
        </button>
        {/* Slot, with the stub that stays behind after tearing */}
        <div aria-hidden="true" className="rp-slot">{cut && <span className="rp-stub" />}</div>
      </motion.div>

      {/* ------------------------------- Paper ------------------------------- */}
      <div className="rp-chute">
        <motion.div
          role="group"
          aria-label={`Printed result: ${title}`}
          aria-hidden={!out}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          style={{ transform: paper, opacity: fade, transformOrigin: '50% 0%' }}
          className="rp-paper"
        >
          <div className="rp-shadow">
            {/* Until it is torn there is more paper on the roll */}
            {!cut && <span aria-hidden="true" className="rp-roll" />}
            <div className={`rp-sheet ${cut ? 'is-cut' : ''}`}>
              <p className="rp-title">{title}</p>
              {subtitle && <p className="rp-center">{subtitle}</p>}
              {meta.length > 0 && <>
                <div className="rp-rule" />
                <dl>{meta.map(([k, v]) => <div key={k} className="rp-line"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
              </>}
              <div className="rp-rule" />
              <dl>
                {rows.map((row) => (
                  <div key={row.label} className={`rp-line rp-row-${row.note ?? 'plain'}`}>
                    <dt>{row.label}</dt>
                    <dd>{row.value}{row.note && <span className="rp-note">{NOTE[row.note]}</span>}</dd>
                  </div>
                ))}
              </dl>
              <div className="rp-rule" />
              <div className="rp-verdict">
                <motion.p
                  className={`rp-stamp rp-${verdict.tone}`}
                  initial={false}
                  animate={reduce || shown ? { opacity: 1, scale: 1, rotate: -5 } : { opacity: 0, scale: 1.8, rotate: -14 }}
                  transition={reduce || !shown ? { duration: 0 } : { delay: 0.12, scale: { delay: 0.12, type: 'spring', stiffness: 520, damping: 25 }, rotate: { delay: 0.12, duration: 0.25 }, opacity: { delay: 0.12, duration: 0.1 } }}
                >
                  <span className="rp-ink" style={{ filter: `url(#${ink})` }}><Icon aria-hidden="true" size={26} strokeWidth={2.6} />{verdict.label}</span>
                </motion.p>
              </div>
              <svg viewBox="0 0 220 34" preserveAspectRatio="none" className="rp-bars" aria-hidden="true">
                {Array.from({ length: 55 }, (_, i) => <rect key={i} x={i * 4} width={[1.3, 2.6, 1.3, 3.2, 0, 2][Math.floor(pick() * 6)]} height={34} />)}
              </svg>
              {footer && <p className="rp-center rp-foot">{footer}</p>}
            </div>
          </div>
        </motion.div>
        <span aria-hidden="true" className="rp-lip" />
      </div>
      <svg className="rp-filter" aria-hidden="true" focusable="false">
        <filter id={ink} x="-4%" y="-8%" width="108%" height="116%">
          <feTurbulence type="fractalNoise" baseFrequency="0.055" numOctaves="2" seed="7" result="wave" />
          <feDisplacementMap in="SourceGraphic" in2="wave" scale="2.6" result="rough" />
          <feTurbulence type="fractalNoise" baseFrequency="0.5" numOctaves="2" seed="3" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 5.1" result="gaps" />
          <feComposite in="rough" in2="gaps" operator="in" />
        </filter>
      </svg>
    </div>
  );
}
