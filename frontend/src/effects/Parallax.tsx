import React, { useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from 'framer-motion';
import './parallax.css';

/** depth: 0 is far away and almost stands still, 1 is near and moves with the page. */
export type ParallaxLayer = { src?: string; node?: React.ReactNode; depth: number; className?: string; alt?: string };
type Props = { layers: ParallaxLayer[]; height?: string; className?: string; children?: React.ReactNode };

function Layer({ layer, order, past, still }: { layer: ParallaxLayer; order: number; past: MotionValue<number>; still: boolean }) {
  const depth = Math.min(1, Math.max(0, layer.depth));
  const travel = still ? 0 : (1 - depth) * 58;
  // Before the scene reaches the top of the screen it only moves a little, so no gap opens at the bottom.
  const y = useTransform(past, [-1, 0, 1], [`${-travel * 0.16}%`, '0%', `${travel}%`]);
  return (
    <motion.div className={`px-layer ${layer.className ?? ''}`} style={{ y, zIndex: order }}>
      {layer.src
        ? <img src={layer.src} alt={layer.alt ?? ''} loading={order === 0 ? 'eager' : 'lazy'} decoding="async" draggable={false} />
        : layer.node}
    </motion.div>
  );
}

/**
 * Pictures stacked in depth. While the page scrolls, far layers stay behind and near layers leave first.
 * Idea: "Parallax Scrolling" by Osmo Supply, https://21st.dev/@osmosupply/components/parallax-scrolling. Written from scratch.
 */
export function Parallax({ layers, height = '140vh', className = '', children }: Props) {
  const box = useRef<HTMLElement>(null);
  const still = !!useReducedMotion();
  const leave = useScroll({ target: box, offset: ['start start', 'end start'] }).scrollYProgress;
  const enter = useScroll({ target: box, offset: ['start end', 'start start'] }).scrollYProgress;
  const past = useTransform([enter, leave], ([a, b]: number[]) => (a < 1 ? a - 1 : b));
  const sorted = [...layers].sort((a, b) => a.depth - b.depth);
  return (
    <section ref={box} className={`px ${className}`} style={{ height }}>
      {sorted.map((layer, i) => <Layer key={i} layer={layer} order={i} past={past} still={still} />)}
      {children && <div className="px-content">{children}</div>}
    </section>
  );
}
