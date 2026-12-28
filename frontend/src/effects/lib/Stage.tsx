import React, { Component, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useReducedMotion, type MotionValue } from 'framer-motion';
import {
  BackSide, BoxGeometry, Color, Mesh, MeshBasicMaterial, NeutralToneMapping, PMREMGenerator, Scene, SphereGeometry, type Texture,
} from 'three';
import { color } from './theme';
import './stage.css';

let supported: boolean | null = null;
function hasWebGL(): boolean {
  if (supported === null) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      supported = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      supported = false;
    }
  }
  return supported;
}

/** If the 3D part throws for any reason, the drawing takes its place. */
class Guard extends Component<{ onFail: () => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail(); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** Reads a number or a MotionValue the same way. */
export const readProgress = (p: MotionValue<number> | number | undefined) =>
  Math.min(1, Math.max(0, typeof p === 'number' ? p : p?.get() ?? 0));

/** A small photo studio built from light panels: reflections for glass and blood, with no image file. */
export function Studio({ intensity = 1, warm = 0.35 }: { intensity?: number; warm?: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const room = new Scene();
    const box = new BoxGeometry(1, 1, 1);
    const ball = new SphereGeometry(20, 24, 16);
    const mats: MeshBasicMaterial[] = [];
    const paint = (c: Color, power: number) => {
      const m = new MeshBasicMaterial({ color: c.multiplyScalar(power) });
      mats.push(m);
      return m;
    };
    const walls = paint(color('paper-2').lerp(color('blood-deep'), warm), 0.42);
    walls.side = BackSide;
    room.add(new Mesh(ball, walls));
    const panel = (x: number, y: number, z: number, w: number, h: number, d: number, power: number) => {
      const m = new Mesh(box, paint(color('paper-3'), power));
      m.position.set(x, y, z);
      m.scale.set(w, h, d);
      room.add(m);
    };
    panel(-9, 3, 5, 0.4, 13, 3.4, 9);   // tall window on the left
    panel(9.5, 2, 1.5, 0.4, 11, 1.3, 7); // thin strip on the right
    panel(0, 12, 0, 12, 0.3, 8, 4.2);   // ceiling light
    panel(4, 0, -12, 9, 5, 0.3, 1.4);    // soft glow from behind
    const pmrem = new PMREMGenerator(gl);
    const target = pmrem.fromScene(room, 0.035);
    const before: Texture | null = scene.environment;
    scene.environment = target.texture;
    scene.environmentIntensity = intensity;
    box.dispose();
    ball.dispose();
    mats.forEach((m) => m.dispose());
    pmrem.dispose();
    return () => {
      scene.environment = before;
      target.dispose();
    };
  }, [gl, scene, intensity, warm]);
  return null;
}

/** Prepares all shaders in the background before the first frame, so scrolling does not stop while the scene is built. */
function WarmUp({ onDone }: { onDone: () => void }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    let gone = false;
    const done = () => { if (!gone) onDone(); };
    gl.compileAsync(scene, camera).then(done, done);
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene, camera]);
  return null;
}

const waiting: (() => void)[] = [];
let lastScroll = 0;
let timer = 0;
if (typeof window !== 'undefined') window.addEventListener('scroll', () => { lastScroll = performance.now(); }, { passive: true });

/** Building a 3D scene takes a moment. Doing it in the middle of a scroll would stop the page. */
function buildWhenQuiet(job: () => void): () => void {
  waiting.push(job);
  const tick = () => {
    timer = 0;
    if (performance.now() - lastScroll > 220) waiting.shift()?.();
    if (waiting.length) timer = window.setTimeout(tick, 700);
  };
  timer ||= window.setTimeout(tick, 400);
  return () => {
    const i = waiting.indexOf(job);
    if (i >= 0) waiting.splice(i, 1);
  };
}

/** Tells the wrapper that a first frame exists, so the canvas can fade in without a flash. */
function FirstFrame({ onReady }: { onReady: () => void }) {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    requestAnimationFrame(onReady);
  });
  return null;
}

/**
 * Decides when a picture is drawn. The page always comes first:
 * - a scene that only floats is drawn 30 times a second, and rests while the page is scrolling
 * - a scene moved by scrolling is drawn whenever the scroll position changes
 * - when the computer cannot keep up, the picture gets fewer pixels, but never in the middle of a scroll
 */
function Pace({ on, follow, dpr, setDpr }: { on: boolean; follow?: MotionValue<number>; dpr: number; setDpr: (v: number) => void }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!on) return;
    let id = 0;
    let drawn = 0;
    let before = 0;
    let moved = 0;
    let seen = follow?.get();
    let frames = 0;
    let time = 0;
    const loop = (now: number) => {
      id = requestAnimationFrame(loop);
      const gap = now - before;
      before = now;
      const at = follow?.get();
      if (at !== seen) { seen = at; moved = now; }
      const scrolling = now - lastScroll < 160;
      const wait = follow && now - moved < 500 ? 0 : scrolling ? Infinity : 32;
      if (now - drawn >= wait) { drawn = now; invalidate(); }
      if (gap > 250) { frames = time = 0; return; } // came back from a pause
      frames++;
      time += gap;
      if (time < 900 || scrolling) return;
      const fps = (frames * 1000) / time;
      frames = time = 0;
      if (fps < 50 && dpr > 0.75) setDpr(Math.max(0.75, dpr * 0.82));
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [on, follow, dpr, setDpr, invalidate]);
  return null;
}

type StageProps = {
  label: string;
  fallback: React.ReactNode;
  /** Shown while the scene is being prepared */
  loading?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  camera?: { position: [number, number, number]; fov: number };
  shadows?: boolean;
  exposure?: number;
  style?: React.CSSProperties;
  onPointer?: (x: number, y: number, inside: boolean) => void;
  /** Scroll position that moves this scene */
  follow?: MotionValue<number>;
};

/**
 * Shared frame for every 3D scene: one accessible name, a capped pixel ratio, no work while off screen,
 * and a still drawing when WebGL is missing or the visitor asked for less motion.
 */
export function Stage({ label, fallback, loading, children, className = '', camera, shadows, exposure = 1, style, onPointer, follow }: StageProps) {
  const reduce = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [visible, setVisible] = useState(false);
  const [warm, setWarm] = useState(false);
  const [ready, setReady] = useState(false);
  const [lost, setLost] = useState(false);
  const [dpr, setDpr] = useState(() => Math.min(window.innerWidth <= 860 ? 1.5 : 1.25, Math.max(1, window.devicePixelRatio || 1)));
  const live = useMemo(() => !reduce && hasWebGL(), [reduce]) && !lost;

  useEffect(() => {
    const el = box.current;
    if (!el || !live) return;
    // Build the scene shortly before it is needed; draw only while it can be seen.
    const build = new IntersectionObserver(([e]) => { if (e.isIntersecting) setNear(true); }, { rootMargin: window.innerWidth <= 860 ? '150% 0px' : '30% 0px' });
    // Bigger screens: build it early, one scene at a time, and only while nobody is scrolling.
    const leaveQueue = window.innerWidth <= 860 ? undefined : buildWhenQuiet(() => setNear(true));
    const draw = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '40px 0px' });
    build.observe(el);
    draw.observe(el);
    return () => { build.disconnect(); draw.disconnect(); leaveQueue?.(); };
  }, [live]);

  useEffect(() => {
    const el = box.current;
    if (!el || !live || !onPointer) return;
    // Listen on the window: the canvas may sit behind text.
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || !r.width || !r.height) return;
      const x = ((e.clientX - r.left) / r.width) * 2 - 1;
      const y = -(((e.clientY - r.top) / r.height) * 2 - 1);
      onPointer(Math.max(-1.4, Math.min(1.4, x)), Math.max(-1.4, Math.min(1.4, y)), Math.abs(x) <= 1 && Math.abs(y) <= 1);
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => window.removeEventListener('pointermove', move);
  }, [live, onPointer]);

  return (
    <div ref={box} className={`fx-stage ${className}`} role="img" aria-label={label} style={style}>
      {!live && <div className="fx-stage-still" aria-hidden="true">{fallback}</div>}
      {live && loading && <div className={`fx-stage-still ${ready ? 'is-gone' : ''}`} aria-hidden="true">{loading}</div>}
      {live && near && (
        <div className={`fx-stage-live ${ready ? 'is-ready' : ''}`} aria-hidden="true">
          <Guard onFail={() => setLost(true)}>
            <Canvas
              dpr={dpr}
              frameloop={warm && (visible || !ready) ? 'demand' : 'never'}
              shadows={shadows ? 'percentage' : false}
              camera={{ position: camera?.position ?? [0, 0, 8], fov: camera?.fov ?? 35, near: 0.1, far: 80 }}
              gl={{ antialias: true, alpha: true, toneMapping: NeutralToneMapping, toneMappingExposure: exposure }}
              onCreated={({ gl }) => {
                gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); setReady(false); setLost(true); }, { once: true });
              }}
              tabIndex={-1}
            >
              {children}
              <WarmUp onDone={() => setWarm(true)} />
              <Pace on={warm && (visible || !ready)} follow={follow} dpr={dpr} setDpr={setDpr} />
              <FirstFrame onReady={() => setReady(true)} />
            </Canvas>
          </Guard>
        </div>
      )}
    </div>
  );
}
