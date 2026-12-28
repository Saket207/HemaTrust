import { useEffect, useMemo, useRef, type Ref } from 'react';
import {
  BackSide, BufferAttribute, CylinderGeometry, DoubleSide, FrontSide, LatheGeometry, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial,
  PlaneGeometry, RingGeometry, Vector2, type Group, type Texture,
} from 'three';
import { color, mix } from './theme';

/** Sizes of the tube, in scene units. The origin is the lowest point of the glass, on the axis. */
export const TUBE = { radius: 0.5, height: 3.7, cap: 0.98, inner: 0.452, floor: 0.06, labelY: 2.03, labelW: 1.56, labelH: 1.5, full: 3.02 } as const;

/* ---------------------------------- Blood --------------------------------- */

export type Blood = { level: { value: number }; tilt: { value: Vector2 }; rim: { value: number } };
export const newBlood = (level: number): Blood => ({ level: { value: level }, tilt: { value: new Vector2() }, rim: { value: 0.045 } });

/** One material for the wall of the blood and one for its surface; both follow the same level and tilt. */
function bloodMaterial(blood: Blood, surface: boolean) {
  const m = new MeshPhysicalMaterial({ color: mix('blood', 'blood-deep', 0.5), roughness: surface ? 0.12 : 0.5, clearcoat: surface ? 0.5 : 0, clearcoatRoughness: 0.2, side: surface ? DoubleSide : FrontSide });
  m.customProgramCacheKey = () => (surface ? 'blood-top' : 'blood-wall');
  m.onBeforeCompile = (s) => {
    s.uniforms.uLevel = blood.level;
    s.uniforms.uTilt = blood.tilt;
    s.uniforms.uRim = blood.rim;
    s.uniforms.uGlow = { value: color('blood') };
    s.uniforms.uDeep = { value: color('blood-deep') };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uLevel; uniform vec2 uTilt; uniform float uRim; varying float vH;')
      .replace('#include <beginnormal_vertex>', surface
        ? 'vec3 objectNormal = normalize(vec3(-uTilt.x - position.x * 0.35, 1.0, -uTilt.y - position.z * 0.35));'
        : '#include <beginnormal_vertex>')
      .replace('#include <begin_vertex>', surface
        ? `vec3 transformed = position;
           float inR = ${TUBE.inner.toFixed(3)};
           float d = clamp((uLevel - ${TUBE.floor.toFixed(3)}) / inR, 0.02, 1.0);
           float shrink = sqrt(max(0.0, 1.0 - (1.0 - d) * (1.0 - d)));
           transformed.xz *= shrink;
           float edge = length(position.xz) / inR;
           transformed.y = uLevel + dot(uTilt, transformed.xz) + uRim * pow(edge, 7.0);
           vH = 0.0;`
        : `vec3 transformed = position;
           float top = uLevel + dot(uTilt, position.xz) + uRim;
           transformed.y = min(position.y, max(top, ${TUBE.floor.toFixed(3)}));
           vH = top - transformed.y;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uGlow; uniform vec3 uDeep; varying float vH;')
      .replace('#include <opaque_fragment>', `
        float ndv = abs(dot(normal, normalize(vViewPosition)));
        // Light passes through the thin parts, so the outline and the top edge look brighter than the middle.
        float thin = pow(1.0 - ndv, 2.2) * 0.55 + smoothstep(0.1, 0.0, vH) * ${surface ? '0.12' : '0.4'};
        outgoingLight += uGlow * thin;
        outgoingLight = mix(outgoingLight, outgoingLight * uDeep * 3.2, smoothstep(0.3, 3.0, vH) * 0.6);
        #include <opaque_fragment>`);
  };
  return m;
}

/* ---------------------------------- Glass --------------------------------- */

/** Clear glass without a second render pass: only reflections and the darker outline are drawn. */
export function glassMaterial(strength = 1) {
  const m = new MeshPhysicalMaterial({ color: 0x000000, roughness: 0.06, metalness: 0, ior: 1.9, transparent: true, depthWrite: false });
  m.customProgramCacheKey = () => `glass-${strength}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uEdge = { value: mix('ink-soft', 'cap-ink', 0.35) };
    s.uniforms.uShine = { value: color('paper-3') };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vG;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvG = position.y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uEdge; uniform vec3 uShine; varying float vG;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        float gN = abs(dot(normal, normalize(vViewPosition)));
        float rim = smoothstep(0.62, 0.0, gN) * 0.6 * ${strength.toFixed(2)};
        // Two window reflections, always at the same place on the round glass, as in a studio photo.
        float nx = normalize(normal).x;
        float streak = smoothstep(0.075, 0.05, abs(nx + 0.6)) * 0.62 + smoothstep(0.022, 0.012, abs(nx + 0.44)) * 0.4 + smoothstep(0.05, 0.02, abs(nx - 0.74)) * 0.38;
        streak *= smoothstep(0.4, 0.95, vG);
        outgoingLight += uShine * streak;
        float hot = clamp(max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)), 0.0, 1.0);
        float ga = clamp(hot + rim + 0.025, 0.0, 1.0);
        gl_FragColor = vec4((outgoingLight + uEdge * rim) / ga, ga);`);
  };
  return m;
}

function profile(radius: number, top: number, floor: number, rows: number) {
  const pts: Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * (Math.PI / 2);
    pts.push(new Vector2(Math.max(0.0001, Math.sin(a) * radius), floor + radius - Math.cos(a) * radius));
  }
  for (let i = 1; i <= rows; i++) pts.push(new Vector2(radius, floor + radius + ((top - floor - radius) * i) / rows));
  return pts;
}

/** The lavender safety cap: a ribbed skirt, a rounded shoulder and a dimple on top. */
function capGeometry() {
  const p: [number, number][] = [[0.5, 0], [0.592, 0.0], [0.606, 0.02], [0.606, 0.06], [0.6, 0.075], [0.6, 0.3], [0.6, 0.52], [0.592, 0.555], [0.555, 0.58], [0.548, 0.6], [0.54, 0.84], [0.525, 0.91], [0.49, 0.95], [0.44, 0.965], [0.33, 0.965], [0.3, 0.95], [0.285, 0.9], [0.27, 0.885], [0.0001, 0.885]];
  const g = new LatheGeometry(p.map(([x, y]) => new Vector2(x, y)), 144);
  const pos = g.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y > 0.07 && y < 0.53) {
      const k = 1 - 0.022 * (0.5 + 0.5 * Math.cos(Math.atan2(x, z) * 36));
      pos.setXYZ(i, x * k, y, z * k);
    }
  }
  g.computeVertexNormals();
  return g;
}

export function TubeModel({ blood, castShadow = true }: { blood: Blood; castShadow?: boolean }) {
  const parts = useMemo(() => {
    const surface = new RingGeometry(0.0001, TUBE.inner, 48, 10);
    surface.rotateX(-Math.PI / 2);
    return {
      glass: new LatheGeometry(profile(TUBE.radius, TUBE.height, 0, 2), 64),
      wall: new LatheGeometry(profile(TUBE.inner, TUBE.height - 0.1, TUBE.floor, 54), 56),
      surface,
      cap: capGeometry(),
      stopper: new CylinderGeometry(0.44, 0.415, 0.34, 40),
      shade: new CylinderGeometry(0.49, 0.4, TUBE.height, 20),
      glassMat: glassMaterial(),
      wallMat: bloodMaterial(blood, false),
      topMat: bloodMaterial(blood, true),
      capMat: new MeshStandardMaterial({ color: color('cap'), roughness: 0.4 }),
      stopMat: new MeshStandardMaterial({ color: mix('cap-ink', 'ink', 0.25), roughness: 0.7 }),
      shadeMat: new MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
    };
  }, [blood]);
  useEffect(() => () => Object.values(parts).forEach((p) => p.dispose()), [parts]);

  return (
    <group>
      <mesh geometry={parts.wall} material={parts.wallMat} frustumCulled={false} receiveShadow={false} />
      <mesh geometry={parts.surface} material={parts.topMat} frustumCulled={false} />
      <mesh geometry={parts.stopper} material={parts.stopMat} position={[0, TUBE.height - 0.2, 0]} />
      <mesh geometry={parts.cap} material={parts.capMat} position={[0, TUBE.height - 0.42, 0]} castShadow={castShadow} receiveShadow />
      <mesh geometry={parts.shade} material={parts.shadeMat} position={[0, TUBE.height / 2, 0]} castShadow={castShadow} />
      <mesh geometry={parts.glass} material={parts.glassMat} renderOrder={3} />
    </group>
  );
}

/* ---------------------------------- Label --------------------------------- */

const COLS = 40;
const ROWS = 10;

export class LabelShape {
  geometry = new PlaneGeometry(TUBE.labelW, TUBE.labelH, COLS, ROWS);
  private last = '';

  /**
   * Bends the sticker. peel 0: it hugs the tube. peel 1: it is free and curls slightly toward the viewer.
   * The loose edge travels across the sticker at an angle, starting at the side given by from.
   */
  bend(peel: number, curl: number, from: 1 | -1) {
    const key = `${peel.toFixed(4)}|${curl.toFixed(4)}|${from}`;
    if (key === this.last) return;
    this.last = key;
    const pos = this.geometry.attributes.position as BufferAttribute;
    const nor = this.geometry.attributes.normal as BufferAttribute;
    const w = TUBE.labelW;
    const ds = w / COLS;
    const hug = 1 / (TUBE.radius + 0.012);
    const lean = w * 0.45;
    const soft = w * 0.22;
    const mid = COLS / 2;
    for (let r = 0; r <= ROWS; r++) {
      const v = r / ROWS;
      const front = peel * (w + lean + soft) - v * lean;
      const k = (i: number) => {
        const s = from === -1 ? i * ds : w - i * ds;
        const free = Math.min(1, Math.max(0, (front - s) / soft));
        return hug + (curl - hug) * free * free * (3 - 2 * free);
      };
      const put = (i: number, x: number, z: number, a: number) => {
        const n = r * (COLS + 1) + i;
        pos.setXYZ(n, x, TUBE.labelH * (0.5 - v), z);
        nor.setXYZ(n, Math.sin(a), 0, Math.cos(a));
      };
      const z0 = TUBE.radius + 0.012;
      put(mid, 0, z0, 0);
      for (const dir of [1, -1]) {
        let a = 0, x = 0, z = z0;
        for (let i = 1; i <= mid; i++) {
          const step = k(mid + dir * (i - 0.5)) * ds;
          a += step / 2;
          x += Math.cos(a) * ds;
          z -= Math.sin(a) * ds;
          a += step / 2;
          put(mid + dir * i, x * dir, z, a * dir);
        }
      }
    }
    pos.needsUpdate = nor.needsUpdate = true;
  }
}

/** A paper sticker: printed on the front, plain on the back. */
export function LabelMesh({ shape, map, groupRef, castShadow = false }: { shape: LabelShape; map: Texture; groupRef?: Ref<Group>; castShadow?: boolean }) {
  const mats = useMemo(() => ({
    front: new MeshStandardMaterial({ map, roughness: 0.72, side: FrontSide, emissive: color('paper-3'), emissiveMap: map, emissiveIntensity: 0.14 }),
    back: new MeshStandardMaterial({ color: color('paper-2'), roughness: 0.9, side: BackSide }),
  }), [map]);
  useEffect(() => () => { mats.front.dispose(); mats.back.dispose(); }, [mats]);
  const own = useRef<Group>(null);
  return (
    <group ref={groupRef ?? own}>
      <mesh geometry={shape.geometry} material={mats.front} frustumCulled={false} receiveShadow />
      <mesh geometry={shape.geometry} material={mats.back} frustumCulled={false} castShadow={castShadow} />
    </group>
  );
}

/** Makes a value once and frees its GPU memory when the scene goes away. */
export function useDisposable<T extends { dispose: () => void }>(make: () => T, deps: unknown[]): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const thing = useMemo(make, deps);
  useEffect(() => () => thing.dispose(), [thing]);
  return thing;
}
