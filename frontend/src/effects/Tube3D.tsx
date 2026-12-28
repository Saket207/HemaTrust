import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { CatmullRomCurve3, DoubleSide, MathUtils, TorusGeometry, TubeGeometry, Vector3, type Group, type PerspectiveCamera } from 'three';
import { Stage, Studio } from './lib/Stage';
import { TubeStill } from './lib/TubeStill';
import { contactTexture, labelTexture, tagTexture } from './lib/print';
import { STATUS, color, mix, type Status } from './lib/theme';
import { LabelMesh, LabelShape, TUBE, TubeModel, newBlood, useDisposable } from './lib/tube';
import './tube.css';

type Props = { label?: string; bed?: string; status?: Status; className?: string };
type Hand = { x: number; y: number; spin: number; held: boolean };

const { damp, degToRad } = MathUtils;
const NECK = TUBE.height - 0.5;

function Scene({ label, bed, status, hand }: Required<Omit<Props, 'className'>> & { hand: React.RefObject<Hand> }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const blood = useMemo(() => newBlood(2.98), []);
  const shape = useMemo(() => { const s = new LabelShape(); s.bend(0, 0, 1); return s; }, []);
  const print = useDisposable(() => labelTexture(label, bed, 'cap-ink'), [label, bed]);
  const tagMap = useDisposable(() => tagTexture(status), [status]);
  const contact = useDisposable(contactTexture, []);
  const loop = useDisposable(() => new TorusGeometry(TUBE.radius + 0.022, 0.017, 10, 56), []);
  const cord = useDisposable(() => new TubeGeometry(new CatmullRomCurve3([new Vector3(0, 0, 0), new Vector3(0.16, -0.05, 0.06), new Vector3(0.27, -0.25, 0.08), new Vector3(0.31, -0.42, 0.07)]), 24, 0.017, 8), []);
  const twine = useMemo(() => mix('paper-2', 'plasma-ink', 0.45), []);

  const all = useRef<Group>(null);
  const spinner = useRef<Group>(null);
  const tag = useRef<Group>(null);
  const sim = useRef({ sx: 0, sz: 0, vx: 0, vz: 0, lx: 0, lz: 0, tag: 0, tagV: 0, turn: 0, intro: 0 });

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.033);
    const t = state.clock.elapsedTime;
    const s = sim.current;
    const h = hand.current;
    const g = all.current;
    if (!g || !spinner.current || !tag.current) return;

    // Fit the tube and its tag in any frame
    const half = Math.tan(degToRad(camera.fov / 2));
    camera.position.set(0.62, 2.1, Math.max(5.4 / (2 * half), 4.75 / (2 * half * camera.aspect)));
    camera.lookAt(0.62, 0.02, 0);

    const tiltX = -h.y * 0.2 + Math.sin(t * 0.7) * 0.03;
    const tiltZ = -h.x * 0.24 + Math.sin(t * 0.53 + 1) * 0.04 - 0.09;
    g.rotation.x = damp(g.rotation.x, tiltX, 4.5, dt);
    g.rotation.z = damp(g.rotation.z, tiltZ, 4.5, dt);
    g.position.y = -2.2 + Math.sin(t * 0.9) * 0.05;

    // Turned by hand it keeps the angle for a moment, then slowly swings around the front again
    if (!h.held) h.spin = damp(h.spin, 0, 0.55, dt);
    s.turn = damp(s.turn, h.spin + Math.sin(t * 0.42) * 0.42 - 0.06, 7, dt);
    spinner.current.rotation.y = s.turn;

    // The blood wants to stay level: it swings after the glass like a damped spring
    const goalX = -Math.tan(g.rotation.x);
    const goalZ = Math.tan(g.rotation.z);
    const pushX = (g.rotation.x - s.lx) / Math.max(dt, 0.001);
    const pushZ = (g.rotation.z - s.lz) / Math.max(dt, 0.001);
    s.lx = g.rotation.x;
    s.lz = g.rotation.z;
    s.vx += ((goalX - s.sx) * 70 - s.vx * 3.4 - pushX * 9) * dt;
    s.vz += ((goalZ - s.sz) * 70 - s.vz * 3.4 + pushZ * 9) * dt;
    s.sx = MathUtils.clamp(s.sx + s.vx * dt, -0.6, 0.6);
    s.sz = MathUtils.clamp(s.sz + s.vz * dt, -0.6, 0.6);
    // The blood sits inside the turning part, so the slope is turned back
    const c = Math.cos(s.turn), n = Math.sin(s.turn);
    const ax = -s.sz, az = -s.sx;
    blood.tilt.value.set(ax * c - az * n, ax * n + az * c);

    // The tag hangs from its string
    s.tagV += (-g.rotation.z * 0.8 - s.tag) * 34 * dt - s.tagV * 2.6 * dt - pushZ * 1.6 * dt;
    s.tag += s.tagV * dt;
    tag.current.rotation.z = s.tag;
    tag.current.rotation.y = -0.12 + Math.sin(t * 0.8) * 0.12 + h.x * 0.12;
  });

  return (
    <>
      <Studio intensity={0.75} />
      <hemisphereLight args={[color('paper-3'), mix('paper-2', 'blood-deep', 0.4), 1.2]} />
      <directionalLight position={[-4, 6, 6]} intensity={2.3} color={color('paper-3')} />
      <mesh position={[0, -2.42, 0]} rotation-x={-Math.PI / 2} scale={[2.6, 1.5, 1]}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={contact} color={mix('ink', 'plasma-ink', 0.3)} transparent opacity={0.5} depthWrite={false} />
      </mesh>
      <group ref={all} position={[0, -2.2, 0]}>
        <group ref={spinner}>
          <TubeModel blood={blood} castShadow={false} />
          <group position={[0, TUBE.labelY - 0.12, 0]}><LabelMesh shape={shape} map={print} /></group>
        </group>
        <group position={[0, NECK, 0]}>
          <mesh geometry={loop} rotation-x={Math.PI / 2}><meshStandardMaterial color={twine} roughness={0.95} /></mesh>
          <group ref={tag} position={[TUBE.radius * 0.72, 0, TUBE.radius * 0.76]}>
            <mesh geometry={cord}><meshStandardMaterial color={twine} roughness={0.95} /></mesh>
            <group position={[0.31, -0.42, 0.08]} rotation-z={-0.22}>
              <mesh position={[0.66, 0, 0]}>
                <planeGeometry args={[1.66, 0.83]} />
                <meshStandardMaterial map={tagMap} roughness={0.8} side={DoubleSide} transparent />
              </mesh>
            </group>
          </group>
        </group>
      </group>
    </>
  );
}

/** One blood tube that turns slowly, leans toward the pointer and can be turned by dragging. A paper tag shows its status. */
export function Tube3D({ label = 'Asha', bed = 'Bed 4', status = 'first', className = '' }: Props) {
  const hand = useRef<Hand>({ x: 0, y: 0, spin: 0, held: false });
  const from = useRef(0);
  const point = useCallback((x: number, y: number) => { hand.current.x = x; hand.current.y = y; }, []);
  useEffect(() => {
    const drop = () => { hand.current.held = false; };
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', drop);
    return () => { window.removeEventListener('pointerup', drop); window.removeEventListener('pointercancel', drop); };
  }, []);
  return (
    <div
      className={`tube3d ${className}`}
      onPointerDown={(e) => { hand.current.held = true; from.current = e.clientX - hand.current.spin * 120; }}
      onPointerMove={(e) => { if (hand.current.held) hand.current.spin = (e.clientX - from.current) / 120; }}
    >
      <Stage
        label={`Blood tube with the label ${label}, ${bed}. The tag on it says: ${STATUS[status].word}.`}
        camera={{ position: [0, 0.5, 12], fov: 26 }}
        onPointer={point}
        fallback={<TubeStill label={label} bed={bed} status={status} />}
        loading={<TubeStill label={label} bed={bed} status={status} />}
      >
        <Scene label={label} bed={bed} status={status} hand={hand} />
      </Stage>
    </div>
  );
}
