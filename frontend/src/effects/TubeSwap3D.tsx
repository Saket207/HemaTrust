import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { MotionValue } from 'framer-motion';
import {
  CatmullRomCurve3, MathUtils, MeshBasicMaterial, MeshStandardMaterial, TubeGeometry, Vector3,
  type DirectionalLight, type Group, type Mesh, type PerspectiveCamera,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Stage, Studio, readProgress } from './lib/Stage';
import { SwapStill } from './lib/TubeStill';
import { contactTexture, labelTexture, matTexture, plateTexture, ringTexture, woodTexture } from './lib/print';
import { color, mix } from './lib/theme';
import { LabelMesh, LabelShape, TUBE, TubeModel, newBlood, useDisposable } from './lib/tube';
import './tube-swap.css';

type Props = { progress: MotionValue<number>; className?: string };

const GAP = 1.02;       // half the distance between the tubes
const STAND = 0.22;     // height of the glass bottom above the bench
const RACK = { w: 3.95, h: 1.12, d: 1.5 };
const FOV = 26;

const { clamp, lerp, smootherstep } = MathUtils;
const part = (p: number, a: number, b: number) => clamp((p - a) / (b - a), 0, 1);
const ease = (p: number, a: number, b: number) => smootherstep(p, a, b);

/** Distance at which a box of this size fits the picture, for wide and for tall screens. */
const distance = (cam: PerspectiveCamera, w: number, h: number) => {
  const t = Math.tan(MathUtils.degToRad(cam.fov / 2));
  return Math.max(h / (2 * t), w / (2 * t * cam.aspect));
};

function Bench() {
  const wood = useDisposable(woodTexture, []);
  const mat = useDisposable(matTexture, []);
  const contact = useDisposable(contactTexture, []);
  const box = useDisposable(() => new RoundedBoxGeometry(RACK.w, RACK.h, RACK.d, 4, 0.07), []);
  const asha = useDisposable(() => plateTexture('Asha', 'Bed 4', 'plasma'), []);
  const meera = useDisposable(() => plateTexture('Meera', 'Bed 7', 'cap-ink'), []);
  const tone = useMemo(() => ({ dark: mix('night', 'blood-deep', 0.2), brass: mix('plasma', 'plasma-ink', 0.35), shade: mix('ink', 'plasma-ink', 0.3) }), []);

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[40, 30]} />
        <shadowMaterial color={tone.shade} opacity={0.34} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.002, 0.35]}>
        <planeGeometry args={[7.2, 4.05]} />
        <meshBasicMaterial map={mat} transparent depthWrite={false} toneMapped={false} opacity={0.75} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.004, 0.06]} scale={[RACK.w * 1.26, RACK.d * 1.7, 1]}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={contact} color={tone.shade} transparent depthWrite={false} opacity={0.55} />
      </mesh>
      <mesh geometry={box} position={[0, RACK.h / 2 + 0.02, 0]} castShadow receiveShadow>
        <meshStandardMaterial map={wood} roughness={0.62} />
      </mesh>
      {[-GAP, GAP].map((x, i) => (
        <group key={x} position={[x, 0, 0]}>
          <mesh rotation-x={-Math.PI / 2} position={[0, RACK.h + 0.023, 0]}>
            <circleGeometry args={[0.6, 48]} />
            <meshBasicMaterial color={tone.dark} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position={[0, RACK.h + 0.026, 0]} receiveShadow castShadow>
            <torusGeometry args={[0.6, 0.045, 14, 64]} />
            <meshStandardMaterial color={tone.brass} metalness={0.75} roughness={0.32} />
          </mesh>
          <mesh position={[0, RACK.h / 2 + 0.02, RACK.d / 2 + 0.012]} castShadow>
            <boxGeometry args={[1.8, 0.9, 0.03]} />
            <meshStandardMaterial color={color('paper-3')} roughness={0.35} />
          </mesh>
          <mesh position={[0, RACK.h / 2 + 0.02, RACK.d / 2 + 0.029]}>
            <planeGeometry args={[1.8, 0.9]} />
            <meshStandardMaterial map={i ? meera : asha} roughness={0.3} envMapIntensity={0.8} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.83, RACK.h / 2 + 0.02, RACK.d / 2 + 0.03]}>
              <sphereGeometry args={[0.03, 14, 10]} />
              <meshStandardMaterial color={tone.brass} metalness={0.8} roughness={0.3} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

function Scene({ progress }: Props) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const blood = useMemo(() => [newBlood(TUBE.floor), newBlood(TUBE.floor)], []);
  const shapes = useMemo(() => [new LabelShape(), new LabelShape()], []);
  const asha = useDisposable(() => labelTexture('Asha', 'Bed 4', 'plasma'), []);
  const meera = useDisposable(() => labelTexture('Meera', 'Bed 7', 'cap-ink'), []);
  const ringMap = useDisposable(() => ringTexture('WRONG BLOOD IN TUBE'), []);
  const hose = useDisposable(() => new TubeGeometry(new CatmullRomCurve3([new Vector3(0, 0.62, 0), new Vector3(0, 1.1, 0), new Vector3(0.25, 1.9, -0.3), new Vector3(1.4, 3.1, -1.1), new Vector3(3.4, 5.2, -2)]), 60, 0.05, 12), []);
  const hoseMat = useDisposable(() => new MeshStandardMaterial({ color: mix('blood', 'blood-deep', 0.3), roughness: 0.25 }), []);
  const hubMat = useDisposable(() => new MeshStandardMaterial({ color: color('paper-3'), roughness: 0.3 }), []);
  const streamMat = useDisposable(() => new MeshBasicMaterial({ color: mix('blood', 'blood-deep', 0.25) }), []);

  const labels = [useRef<Group>(null), useRef<Group>(null)];
  const needle = useRef<Group>(null);
  const stream = useRef<Mesh>(null);
  const ring = useRef<Mesh>(null);
  const light = useRef<DirectionalLight>(null);
  const now = useRef(-1);
  const look = useMemo(() => new Vector3(), []);
  const eye = useMemo(() => new Vector3(), []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const want = readProgress(progress);
    // A little weight on the scroll, so wheel steps become one smooth move
    now.current = now.current < 0 ? want : MathUtils.damp(now.current, want, 9, dt);
    const p = now.current;
    const t = state.clock.elapsedTime;

    /* 1. The tubes are filled, one after the other */
    const fills = [part(p, 0.02, 0.115), part(p, 0.135, 0.23)];
    fills.forEach((f, i) => {
      blood[i].level.value = lerp(TUBE.floor + 0.002, TUBE.full, f);
      const wave = f > 0 && f < 1 ? 0.035 : 0.006;
      blood[i].tilt.value.set(Math.sin(t * 5 + i) * wave, Math.cos(t * 4.2 + i) * wave * 0.6);
    });
    const over = ease(p, 0.115, 0.135);
    const down = ease(p, -0.02, 0.015) * (1 - ease(p, 0.232, 0.262));
    const hop = Math.sin(over * Math.PI) * 0.7;
    if (needle.current) {
      needle.current.visible = down > 0.001;
      needle.current.position.set(lerp(-GAP, GAP, over), STAND + TUBE.height + 0.5 + (1 - down) * 4.5 + hop, 0);
    }
    if (stream.current) {
      const i = p < 0.125 ? 0 : 1;
      const running = fills[i] > 0.001 && fills[i] < 0.999;
      stream.current.visible = running;
      const top = TUBE.height - 0.3;
      const len = Math.max(0.01, top - blood[i].level.value);
      stream.current.position.set(i ? GAP : -GAP, STAND + top - len / 2, 0);
      stream.current.scale.set(1 + Math.sin(t * 31) * 0.14, len, 1 + Math.cos(t * 27) * 0.14);
    }

    /* 2. The labels come off, cross in an arc and stick to the other tube */
    const off = ease(p, 0.25, 0.345);
    const fly = ease(p, 0.3, 0.5);
    const on = ease(p, 0.465, 0.55);
    const loose = Math.min(off, 1 - on);
    const arc = Math.sin(fly * Math.PI);
    labels.forEach((ref, i) => {
      const g = ref.current;
      if (!g) return;
      const side = i ? 1 : -1;
      const flutter = arc * Math.sin(t * 3.1 + i * 2) * 0.05;
      shapes[i].bend(loose, lerp(-0.75, -0.16, arc) + flutter, (fly < 0.5 ? side : -side) as 1 | -1);
      const lift = Math.min(1, loose * 1.4);
      g.position.set(
        lerp(side * GAP, -side * GAP, fly),
        STAND + TUBE.labelY + arc * (i ? -0.5 : 1.02) + flutter,
        lift * 0.12 + arc * (i ? 0.62 : 1.05),
      );
      g.rotation.set(arc * (i ? 0.1 : -0.12), side * arc * 0.22 * (fly < 0.5 ? 1 : -1) * Math.min(1, Math.abs(fly - 0.5) * 6), side * arc * 0.17);
    });

    /* 3. The camera moves in on the wrong label, 4. and the stamp lands */
    const push = ease(p, 0.55, 0.79);
    const settle = ease(p, 0.88, 1);
    const hit = part(p, 0.815, 0.865);
    const wide = camera.aspect > 1;
    const far = distance(camera, 4.5, 5.75);
    const near = distance(camera, wide ? 5 : 2.75, wide ? 4.2 : 3.75);
    const dist = lerp(lerp(far, near, push), lerp(far, near, 0.6), settle);
    const yaw = lerp(lerp(-0.15, 0.11, ease(p, 0.05, 0.55)), 0.07, push);
    const pitch = lerp(0.2, 0.09, push);
    // On wide screens the whole rack stays in the picture
    look.set(lerp(0, wide ? GAP * 0.55 : GAP, push) - settle * (wide ? 0.2 : 0), lerp(2.32, 1.72, push), 0);
    const jolt = hit > 0.55 && p < 0.9 ? Math.sin(Math.min(1, (hit - 0.55) / 0.45) * Math.PI) * 0.035 : 0;
    eye.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist).add(look);
    camera.position.copy(eye);
    camera.position.y += jolt;
    camera.lookAt(look.x, look.y + jolt * 0.4, look.z);

    if (ring.current) {
      const m = ring.current.material as MeshBasicMaterial;
      ring.current.visible = hit > 0;
      m.opacity = Math.min(1, hit * 2.4) * 0.96;
      const fall = 1 - Math.pow(1 - Math.min(1, hit / 0.6), 3);
      const bounce = hit > 0.6 ? Math.sin(((hit - 0.6) / 0.4) * Math.PI) * 0.045 : 0;
      ring.current.scale.setScalar(lerp(2.3, 1, fall) + bounce);
      ring.current.position.set(GAP, STAND + TUBE.labelY - 0.02, TUBE.radius + 0.1);
      ring.current.quaternion.copy(camera.quaternion);
      ring.current.rotateZ(lerp(0.5, 0.16, fall));
    }
  });

  return (
    <>
      <Studio intensity={0.62} />
      <hemisphereLight args={[color('paper-3'), mix('paper-2', 'blood-deep', 0.4), 1.1]} />
      <directionalLight
        ref={light} position={[-4.2, 8.5, 6]} intensity={2.5} color={color('paper-3')} castShadow
        shadow-mapSize={window.innerWidth <= 860 ? [1024, 1024] : [1536, 1536]} shadow-radius={7} shadow-bias={-0.0004} shadow-normalBias={0.03}
        shadow-camera-left={-5} shadow-camera-right={5} shadow-camera-top={6} shadow-camera-bottom={-3} shadow-camera-far={24}
      />
      <Bench />
      {blood.map((b, i) => <group key={i} position={[i ? GAP : -GAP, STAND, 0]}><TubeModel blood={b} /></group>)}
      <LabelMesh shape={shapes[0]} map={asha} groupRef={labels[0]} castShadow />
      <LabelMesh shape={shapes[1]} map={meera} groupRef={labels[1]} castShadow />
      <group ref={needle}>
        <mesh material={hubMat} position={[0, 0.2, 0]} castShadow><cylinderGeometry args={[0.2, 0.13, 0.42, 28]} /></mesh>
        <mesh material={hubMat} position={[0, 0.5, 0]}><cylinderGeometry args={[0.085, 0.11, 0.26, 20]} /></mesh>
        <mesh geometry={hose} material={hoseMat} />
      </group>
      <mesh ref={stream} material={streamMat} visible={false}><cylinderGeometry args={[0.028, 0.02, 1, 10]} /></mesh>
      <mesh ref={ring} renderOrder={20} visible={false}>
        <planeGeometry args={[2.5, 2.5]} />
        <meshBasicMaterial map={ringMap} transparent depthTest={false} depthWrite={false} toneMapped={false} />
      </mesh>
    </>
  );
}

/**
 * The heart of the story, moved by scroll. 0 to 0.25: two tubes are filled. To 0.55: their labels change places.
 * To 0.8: the camera moves in on the right tube, which holds Meera's blood and now says Asha. To 1: the red stamp lands there.
 */
export function TubeSwap3D({ progress, className = '' }: Props) {
  return (
    <Stage
      className={`tube-swap ${className}`}
      label="Two blood tubes stand in a rack, one from Asha in bed 4 and one from Meera in bed 7. Their name labels change places, so each tube now carries the wrong name. A red stamp marks the tube that says Asha but holds the blood of Meera."
      camera={{ position: [0, 3, 14], fov: FOV }}
      shadows
      follow={typeof progress === 'number' ? undefined : progress}
      fallback={<SwapStill />}
      loading={<SwapStill before />}
    >
      <Scene progress={progress} />
    </Stage>
  );
}
