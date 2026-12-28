import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { MotionValue } from 'framer-motion';
import {
  Color, DynamicDrawUsage, Euler, IcosahedronGeometry, InstancedBufferAttribute, LatheGeometry, MathUtils, Matrix4, MeshStandardMaterial, Quaternion, Vector2, Vector3,
  type Group, type InstancedMesh, type PerspectiveCamera,
} from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Stage, Studio, readProgress } from './lib/Stage';
import { CellsStill } from './lib/TubeStill';
import { seeded } from './lib/print';
import { color, mix } from './lib/theme';
import { useDisposable } from './lib/tube';
import './blood-cells.css';

type Props = { count?: number; progress?: MotionValue<number> | number; density?: 'calm' | 'rush'; background?: 'transparent' | 'vein'; className?: string };

const { clamp, lerp, smoothstep } = MathUtils;

/** The stream runs from the far right to the near left. Every place is written as (along, across, up). */
const LENGTH = 30;
const RADIUS = 5.2;
const FLOW = new Vector3(-0.72, -0.03, 0.7).normalize();
const SIDE = new Vector3(0, 1, 0).cross(FLOW).normalize();
const UP = FLOW.clone().cross(SIDE).normalize();
const START = new Vector3(3.6, 0.2, -8);

/** Outline of a red cell: thick ring, thin middle (Evans and Fung, 1972), radius 1. */
function redCellGeometry() {
  const pts: Vector2[] = [];
  const n = 20;
  const thick = (r: number) => 0.62 * Math.sqrt(Math.max(0, 1 - r * r)) * (0.207 + 2.003 * r * r - 1.123 * r ** 4);
  for (let i = 0; i <= n; i++) { const r = Math.sin((i / n) * (Math.PI / 2)); pts.push(new Vector2(Math.max(r, 0.0001), -thick(r))); }
  for (let i = n - 1; i >= 0; i--) { const r = Math.sin((i / n) * (Math.PI / 2)); pts.push(new Vector2(Math.max(r, 0.0001), thick(r))); }
  return new LatheGeometry(pts, 44);
}

/** A round cell with a soft, bumpy skin. */
function whiteCellGeometry() {
  const raw = new IcosahedronGeometry(1, 14);
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const g = mergeVertices(raw);
  raw.dispose();
  const rnd = seeded('white');
  const dirs = Array.from({ length: 260 }, () => new Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize());
  const v = new Vector3();
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let near = 0;
    for (const d of dirs) near = Math.max(near, smoothstep(v.dot(d), 0.968, 1));
    v.multiplyScalar(0.955 + near * 0.06);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function cellMaterial(skin: Color, rim: Color, deep: Color, soft: boolean) {
  const m = new MeshStandardMaterial({ color: skin, roughness: soft ? 0.36 : 0.7, transparent: soft, depthWrite: true });
  m.customProgramCacheKey = () => `cell-${soft}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uRimC = { value: rim };
    s.uniforms.uDeepC = { value: deep };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        ${soft ? 'attribute vec4 aCell;' : ''} varying vec4 vCell; varying float vR; varying vec3 vO;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vCell = ${soft ? 'aCell' : 'vec4(1.0, 0.0, 0.5, 0.0)'};
        objectNormal = normalize(objectNormal - vec3(2.0 * vCell.w * position.x, 0.0, 0.0) * objectNormal.y);`)
      .replace('#include <begin_vertex>', `vec3 transformed = position;
        transformed.y += vCell.w * position.x * position.x;
        vR = length(position.xz); vO = position;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRimC; uniform vec3 uDeepC; varying vec4 vCell; varying float vR; varying vec3 vO;')
      .replace('#include <opaque_fragment>', `
        float cN = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        float edge = pow(1.0 - cN, 2.6);
        // Warm light leaks through the thin outline; the dip in the middle stays deeper.
        ${soft
          ? `outgoingLight = mix(outgoingLight, outgoingLight * 0.62 + uDeepC * 0.10, smoothstep(0.62, 0.08, vR));
             outgoingLight += uRimC * edge * (0.34 + 0.3 * vCell.z);
             outgoingLight *= mix(0.72, 1.12, vCell.z);`
          : `vec3 o = normalize(vO);
             // Three lobes of the nucleus shimmer through the pale skin.
             float lobe = max(max(dot(o, vec3(0.62, 0.36, 0.7)), dot(o, vec3(-0.66, 0.2, 0.72))), max(dot(o, vec3(0.05, -0.75, 0.66)), dot(o, vec3(0.1, 0.3, -0.95))));
             outgoingLight = mix(outgoingLight, outgoingLight * uDeepC * 1.25, smoothstep(0.62, 0.95, lobe) * smoothstep(0.15, 0.8, cN) * 0.72);
             outgoingLight *= 0.86;
             outgoingLight += uRimC * edge * 0.3;`}
        // vCell.x is how solid the cell is, vCell.y is how far it is out of focus.
        diffuseColor.a = vCell.x * mix(1.0, smoothstep(0.0, 0.85, cN), vCell.y);
        #include <opaque_fragment>`);
  };
  return m;
}

type Body = { along: number; r: number; a: number; size: number; tilt: Euler; spin: Vector3; tint: number; bend: number; phase: number; squash: number; dx: number; dy: number };

function makeBodies(n: number, seed: string, size: [number, number], inner = 0): Body[] {
  const rnd = seeded(seed);
  return Array.from({ length: n }, (_, i) => ({
    along: ((i + rnd() * 0.9) / n) * LENGTH,
    r: inner + (RADIUS - inner) * Math.sqrt(rnd()),
    a: rnd() * Math.PI * 2,
    size: lerp(size[0], size[1], rnd()),
    tilt: new Euler(rnd() * 6.3, rnd() * 6.3, rnd() * 6.3),
    spin: new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.75),
    tint: rnd(), bend: (rnd() - 0.5) * 0.34, phase: rnd() * 6.3, squash: 0.9 + rnd() * 0.16, dx: 0, dy: 0,
  }));
}

type Pointer = { x: number; y: number; on: boolean };

function Scene({ count, progress, rush, hand }: { count: number; progress: Props['progress']; rush: boolean; hand: React.RefObject<Pointer> }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const red = useRef<InstancedMesh>(null);
  const plate = useRef<InstancedMesh>(null);
  const white = useRef<Group>(null);

  const nWhite = Math.max(2, Math.round(count / 42));
  const nPlate = Math.round(count * 0.24);
  const cells = useMemo(() => makeBodies(count, 'red', [0.62, 0.8]), [count]);
  const plates = useMemo(() => makeBodies(nPlate, 'platelet', [0.1, 0.17]), [nPlate]);
  const whites = useMemo(() => makeBodies(nWhite, 'white cells', [0.92, 1.12], 1.6), [nWhite]);

  const redGeo = useDisposable(redCellGeometry, []);
  const whiteGeo = useDisposable(whiteCellGeometry, []);
  const plateGeo = useDisposable(() => { const g = new IcosahedronGeometry(1, 3); g.scale(1, 0.45, 0.8); return g; }, []);
  const redMat = useDisposable(() => cellMaterial(mix('blood', 'blood-deep', 0.12), mix('blood', 'plasma', 0.42), color('blood-deep'), true), []);
  const whiteMat = useDisposable(() => cellMaterial(mix('paper-3', 'cap', 0.14), color('paper-3'), mix('cap', 'paper-3', 0.12), false), []);
  const plateMat = useDisposable(() => cellMaterial(mix('plasma', 'paper-3', 0.5), color('paper-3'), color('plasma'), false), []);

  const data = useMemo(() => {
    const a = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    a.setUsage(DynamicDrawUsage);
    return a;
  }, [count]);
  useEffect(() => { redGeo.setAttribute('aCell', data); }, [redGeo, data]);

  const tmp = useMemo(() => ({
    m: new Matrix4(), q: new Quaternion(), s: new Vector3(), p: new Vector3(), v: new Vector3(),
    order: Array.from({ length: count }, (_, i) => ({ i, depth: 0 })),
    places: Array.from({ length: count }, () => new Vector3()),
    view: new Matrix4(),
  }), [count]);
  const sim = useRef({ px: 0, py: 0, push: 0, last: readProgress(progress), speed: 0, dolly: readProgress(progress) });

  /** Moves one body along the stream and writes its place to out. */
  const place = (b: Body, t: number, step: number, out: Vector3) => {
    const lane = 1 - 0.62 * (b.r / RADIUS) ** 2; // the middle of a vein runs faster than its wall
    b.along = (b.along + step * lane + LENGTH) % LENGTH;
    const r = b.r + Math.sin(t * 0.5 + b.phase) * 0.16;
    const a = b.a + Math.sin(t * 0.21 + b.phase * 2) * 0.09;
    out.copy(START).addScaledVector(FLOW, b.along - LENGTH * 0.42).addScaledVector(SIDE, Math.cos(a) * r).addScaledVector(UP, Math.sin(a) * r * 0.78);
  };
  const turn = (b: Body, dt: number, k: number) => {
    b.tilt.x += b.spin.x * dt * k;
    b.tilt.y += b.spin.y * dt * k;
    b.tilt.z += b.spin.z * dt * k;
  };
  /** 0 at both ends of the stream, so nothing pops in or out. */
  const ends = (b: Body) => smoothstep(b.along, 0.2, 5) * (1 - smoothstep(b.along, LENGTH - 3, LENGTH - 0.3));

  useFrame((state, delta) => {
    if (!red.current || !plate.current || !white.current) return;
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const s = sim.current;
    const now = readProgress(progress);
    s.speed = MathUtils.damp(s.speed, clamp(Math.abs(now - s.last) / Math.max(dt, 0.001), 0, 1.2), 3, dt);
    s.last = now;
    s.dolly = MathUtils.damp(s.dolly, now, 4, dt);
    const h = hand.current;
    s.px = MathUtils.damp(s.px, h.x, 3.2, dt);
    s.py = MathUtils.damp(s.py, h.y, 3.2, dt);
    s.push = MathUtils.damp(s.push, h.on ? 1 : 0, 2.5, dt);

    camera.position.set(s.px * 0.55, s.py * 0.35 + s.dolly * 0.5, 7.6 - s.dolly * 2.6);
    camera.lookAt(s.px * 0.12 + s.dolly * 0.8, s.py * 0.08, -4);
    camera.rotateZ(s.dolly * 0.12);
    camera.updateMatrixWorld();
    tmp.view.copy(camera.matrixWorldInverse);
    const half = Math.tan(MathUtils.degToRad(camera.fov / 2));

    const beat = 1 + 0.32 * Math.max(0, Math.sin(t * 2.1)) ** 3; // a soft pulse
    const step = dt * beat * ((rush ? 4.4 : 0.85) + s.speed * 7);

    cells.forEach((b, i) => {
      place(b, t, step, tmp.places[i]);
      turn(b, dt, rush ? 1.9 : 0.75);
      // The pointer parts the stream a little
      const p = tmp.v.copy(tmp.places[i]).applyMatrix4(tmp.view);
      const depth = -p.z;
      let gx = 0, gy = 0;
      if (depth > 1) {
        const ox = p.x - s.px * half * camera.aspect * depth;
        const oy = p.y - s.py * half * depth;
        const d = Math.hypot(ox, oy) || 1;
        const k = Math.max(0, 1 - d / 2.4) ** 2 * 1.05 * s.push;
        gx = (ox / d) * k;
        gy = (oy / d) * k;
      }
      b.dx = MathUtils.damp(b.dx, gx, 3, dt);
      b.dy = MathUtils.damp(b.dy, gy, 3, dt);
      tmp.places[i].x += b.dx;
      tmp.places[i].y += b.dy;
      tmp.order[i].depth = depth;
      tmp.order[i].i = i;
    });
    tmp.order.sort((a, b) => b.depth - a.depth);
    tmp.order.forEach(({ i, depth }, slot) => {
      const b = cells[i];
      const e = ends(b);
      tmp.q.setFromEuler(b.tilt);
      const k = b.size * (0.6 + 0.4 * e);
      tmp.m.compose(tmp.places[i], tmp.q, tmp.s.set(k, k, k * b.squash));
      red.current!.setMatrixAt(slot, tmp.m);
      const close = 1 - smoothstep(depth, 2.4, 5.2);
      const away = smoothstep(depth, 10, 24);
      data.setXYZW(slot, e * smoothstep(depth, 1.5, 3) * (1 - away * 0.72), clamp(close * 0.95 + away * 0.6, 0, 1), b.tint * (1 - away * 0.5), b.bend);
    });
    red.current.instanceMatrix.needsUpdate = true;
    data.needsUpdate = true;

    plates.forEach((b, i) => {
      place(b, t, step * 1.05, tmp.p);
      turn(b, dt, 1.6);
      tmp.q.setFromEuler(b.tilt);
      tmp.m.compose(tmp.p, tmp.q, tmp.s.setScalar(b.size * ends(b)));
      plate.current!.setMatrixAt(i, tmp.m);
    });
    plate.current.instanceMatrix.needsUpdate = true;

    whites.forEach((b, i) => {
      const g = white.current!.children[i];
      place(b, t, step * 0.72, g.position);
      turn(b, dt, 0.4);
      g.rotation.copy(b.tilt);
      const depth = -tmp.v.copy(g.position).applyMatrix4(tmp.view).z;
      g.scale.setScalar(Math.max(0.0001, b.size * ends(b) * smoothstep(depth, 2.6, 5.5)));
    });
  });

  return (
    <>
      <Studio intensity={0.55} warm={0.75} />
      <ambientLight intensity={0.75} color={mix('paper-3', 'blood', 0.3)} />
      <directionalLight position={[-5, 7, 6]} intensity={2.7} color={color('paper-3')} />
      <directionalLight position={[7, -3, -8]} intensity={2.4} color={mix('plasma', 'blood', 0.35)} />
      <group ref={white}>{whites.map((_, i) => <mesh key={i} geometry={whiteGeo} material={whiteMat} scale={0.0001} />)}</group>
      <instancedMesh ref={plate} key={`p${nPlate}`} args={[plateGeo, plateMat, nPlate]} frustumCulled={false} />
      <instancedMesh ref={red} key={`r${count}`} args={[redGeo, redMat, count]} frustumCulled={false} renderOrder={2} />
    </>
  );
}

/** Red cells, a few white cells and platelets drifting through a vein. They make way for the pointer and hurry when the page moves. */
export function BloodCells3D({ count, progress = 0, density = 'calm', background = 'transparent', className = '' }: Props) {
  const hand = useRef<Pointer>({ x: 0, y: 0, on: false });
  const point = useCallback((x: number, y: number, on: boolean) => { hand.current = { x, y, on }; }, []);
  const rush = density === 'rush';
  const n = useMemo(() => {
    const base = count ?? (rush ? 190 : 130);
    const small = typeof window !== 'undefined' && window.innerWidth < 720;
    return Math.max(12, Math.min(320, Math.round(small ? base * 0.62 : base)));
  }, [count, rush]);
  return (
    <Stage
      className={`cells3d cells3d-${background} ${className}`}
      label="Red blood cells, a few pale white cells and small platelets drifting through a vein."
      camera={{ position: [0, 0, 7.6], fov: 42 }}
      onPointer={point}
      fallback={<CellsStill />}
    >
      <Scene count={n} progress={progress} rush={rush} hand={hand} />
    </Stage>
  );
}
