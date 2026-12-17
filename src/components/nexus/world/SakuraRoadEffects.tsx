'use client';

// ─── Sakura road effects ──────────────────────────────────────────────────────
// Three pooled, zero-allocation instanced systems tuned for phones:
//   1. Static flat petal decals along the stone road edges (centre stays clear).
//   2. Drifting pink / soft-white petals localized over avenues and sakura rows.
//   3. A small reactive pool: sprint swirls near roadside trees (6–10 petals)
//      and a warm Pomodoro-break burst along the road to the Break Pavilion.
// Phone budget: 30 drifting + 12 reactive = 42 active petals (<= 45).
// Reduced motion / reduce3d hides the floating fields and keeps only decals.

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { inputBus } from './input-bus';
import { playerRef } from './world-store';
import { worldDeviceProfile } from './device-profile';
import { useNexus } from '@/lib/nexus/store';
import { useIsland } from '@/lib/nexus/island-store';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { ROADS, sakuraRowPositions } from './world-layout';

const TAU = Math.PI * 2;
const ROAD_SURFACE_Y = 3.02;
const PETAL_COLORS = ['#ffb7d2', '#ffd6e5', '#fff3f8', '#f79ac0'] as const;
const SWIRL_COLORS = ['#ffb7d2', '#ffd9e8', '#fff3f8', '#ffe0ee'] as const;
const BURST_COLORS = ['#ffb0cf', '#ffc9dd', '#fff0f6', '#ffd9a0'] as const;

const FALL_COLORS = new Uint8Array(192);
const FALL_POOL_STATIC = (() => {
  const rnd = mulberry32(555);
  const trees = sakuraRowPositions().map((p) => ({ x: p.x + 0.5, z: p.z + 0.5 }));
  const ax = new Float32Array(192);
  const az = new Float32Array(192);
  const y = new Float32Array(192);
  const speed = new Float32Array(192);
  const phase = new Float32Array(192);
  const size = new Float32Array(192);
  for (let i = 0; i < 192; i += 1) {
    let bx: number;
    let bz: number;
    if (rnd() < 0.64 || trees.length === 0) {
      const r = ROADS[Math.floor(rnd() * ROADS.length)]!;
      bx = r.x0 - 1 + rnd() * (r.x1 - r.x0 + 2);
      bz = r.z0 - 1 + rnd() * (r.z1 - r.z0 + 2);
    } else {
      const tree = trees[Math.floor(rnd() * trees.length)]!;
      bx = tree.x + (rnd() - 0.5) * 3.2;
      bz = tree.z + (rnd() - 0.5) * 3.2;
    }
    ax[i] = bx;
    az[i] = bz;
    y[i] = 3.4 + rnd() * 7.4;
    speed[i] = 0.5 + rnd() * 0.65;
    phase[i] = rnd() * TAU;
    size[i] = 0.75 + rnd() * 0.75;
    FALL_COLORS[i] = Math.floor(rnd() * PETAL_COLORS.length);
  }
  return { ax, az, y, speed, phase, size };
})();

const SAKURA_TREES = sakuraRowPositions().map((p) => ({ x: p.x + 0.5, z: p.z + 0.5 }));

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function frac(n: number): number {
  return n - Math.floor(n);
}

interface DecalPoint {
  x: number;
  z: number;
  rot: number;
  scale: number;
  color: number;
}

/** Deterministic edge-only petal scatter along every stone road corridor. */
function buildDecals(light: boolean): DecalPoint[] {
  const out: DecalPoint[] = [];
  const cap = light ? 110 : 250;
  for (const r of ROADS) {
    for (let x = r.x0; x <= r.x1; x += 1) {
      for (let z = r.z0; z <= r.z1; z += 1) {
        // Edge cells only: the centre walkway stays clean and readable.
        if (x !== r.x0 && x !== r.x1 && z !== r.z0 && z !== r.z1) continue;
        const h = frac(Math.sin(x * 127.1 + z * 311.7 + r.x0 * 0.13 + r.z0 * 0.17) * 43758.5453);
        const keep = light ? 0.46 : 0.62;
        if (h > keep) continue;
        if (out.length >= cap) break;
        out.push({
          x: x + 0.5,
          z: z + 0.5,
          rot: h * TAU * 3.7,
          scale: 0.6 + h * 1.1,
          color: Math.floor(h * 997) % PETAL_COLORS.length,
        });
      }
      if (out.length >= cap) break;
    }
    if (out.length >= cap) break;
  }
  return out;
}

interface ReactivePool {
  capacity: number;
  px: Float32Array;
  py: Float32Array;
  pz: Float32Array;
  ax: Float32Array;
  ay: Float32Array;
  az: Float32Array;
  age: Float32Array;
  ttl: Float32Array;
  size: Float32Array;
  phase: Float32Array;
  mode: Uint8Array;
  rnd: () => number;
  cursor: number;
}

function makeReactivePool(capacity: number, seed: number): ReactivePool {
  return {
    capacity,
    px: new Float32Array(capacity),
    py: new Float32Array(capacity),
    pz: new Float32Array(capacity),
    ax: new Float32Array(capacity),
    ay: new Float32Array(capacity),
    az: new Float32Array(capacity),
    age: new Float32Array(capacity),
    ttl: new Float32Array(capacity),
    size: new Float32Array(capacity),
    phase: new Float32Array(capacity),
    mode: new Uint8Array(capacity),
    rnd: mulberry32(seed),
    cursor: 0,
  };
}

// Module-level cache: mutable pools live outside React so useFrame may update them.
const REACTIVE_POOLS = new Map<number, ReactivePool>();
function getReactivePool(capacity: number): ReactivePool {
  const hit = REACTIVE_POOLS.get(capacity);
  if (hit) return hit;
  const pool = makeReactivePool(capacity, 777);
  REACTIVE_POOLS.set(capacity, pool);
  return pool;
}

/** Road samples leading from the plaza along the east avenue to the Break Pavilion. */
const PAVILION_ROAD_POINTS: { x: number; z: number }[] = (() => {
  const pts: { x: number; z: number }[] = [];
  for (let x = 13; x <= 26; x += 2) pts.push({ x, z: x % 4 === 1 ? 0.6 : -0.6 });
  for (let z = 4; z <= 24; z += 2) pts.push({ x: 26 + (z % 4 === 0 ? 0.55 : -0.55), z });
  return pts;
})();

// Module-scope scratch resources for the reactive pool (no hook values mutated).
const R_COLOR = new THREE.Color();
const R_M = new THREE.Matrix4();
const R_Q = new THREE.Quaternion();
const R_E = new THREE.Euler();
const R_POS = new THREE.Vector3();
const R_SCALE = new THREE.Vector3();

function nextSlot(pool: ReactivePool): number {
  const { age, ttl, capacity } = pool;
  for (let n = 0; n < capacity; n += 1) {
    const i = (pool.cursor + n) % capacity;
    if (age[i]! >= ttl[i]!) {
      pool.cursor = (i + 1) % capacity;
      return i;
    }
  }
  return -1;
}

function spawnSwirlAt(capacity: number, mesh: THREE.InstancedMesh, cx: number, cy: number, cz: number, count: number): void {
  const pool = getReactivePool(capacity);
  const { px, py, pz, ax, ay, az, age, ttl, size, phase, mode, rnd } = pool;
  for (let k = 0; k < count; k += 1) {
    const i = nextSlot(pool);
    if (i < 0) break;
    px[i] = cx;
    py[i] = cy;
    pz[i] = cz;
    ax[i] = 0.55 + rnd() * 1.15; // radius
    ay[i] = (rnd() > 0.5 ? 1 : -1) * (2.2 + rnd() * 1.3); // angular speed
    az[i] = 0.42 + rnd() * 0.58; // rise speed
    age[i] = 0;
    ttl[i] = 1.05 + rnd() * 0.5;
    size[i] = 0.75 + rnd() * 0.55;
    phase[i] = rnd() * TAU;
    mode[i] = 1;
    mesh.setColorAt(i, R_COLOR.set(SWIRL_COLORS[k % SWIRL_COLORS.length]!));
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function spawnPavilionBurst(capacity: number, mesh: THREE.InstancedMesh, count: number): void {
  const pool = getReactivePool(capacity);
  const { px, py, pz, ax, ay, az, age, ttl, size, phase, mode, rnd } = pool;
  const points = PAVILION_ROAD_POINTS;
  for (let k = 0; k < count; k += 1) {
    const i = nextSlot(pool);
    if (i < 0) break;
    const p = points[k % points.length]!;
    px[i] = p.x + (rnd() - 0.5) * 1.6;
    py[i] = 3.25 + rnd() * 0.7;
    pz[i] = p.z + (rnd() - 0.5) * 1.6;
    ax[i] = (rnd() - 0.5) * 2.4; // vx
    ay[i] = 2.0 + rnd() * 2.6; // vy
    az[i] = (rnd() - 0.5) * 2.4; // vz
    age[i] = 0;
    ttl[i] = 1.9 + rnd() * 1.0;
    size[i] = 0.95 + rnd() * 0.7;
    phase[i] = rnd() * TAU;
    mode[i] = 2;
    mesh.setColorAt(i, R_COLOR.set(BURST_COLORS[k % BURST_COLORS.length]!));
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function settleReactive(capacity: number, dt: number, t: number, mesh: THREE.InstancedMesh): void {
  const pool = getReactivePool(capacity);
  const { px, py, pz, ax, ay, az, age, ttl, size, phase, mode } = pool;
  for (let i = 0; i < capacity; i += 1) {
    const a = age[i]!;
    const life = ttl[i]!;
    if (a >= life) {
      R_M.makeScale(0, 0, 0);
      mesh.setMatrixAt(i, R_M);
      continue;
    }
    const nextAge = a + dt;
    age[i] = nextAge;
    let x: number;
    let yy: number;
    let z: number;
    const sp = phase[i]!;
    if (mode[i] === 1) {
      const th = sp + nextAge * ay[i]!;
      const r = ax[i]! * (0.62 + 0.55 * (nextAge / life));
      x = px[i]! + Math.cos(th) * r;
      z = pz[i]! + Math.sin(th) * r;
      yy = py[i]! + az[i]! * nextAge * (1 - 0.32 * (nextAge / life));
    } else {
      ax[i] = ax[i]! * (1 - 0.6 * dt);
      az[i] = az[i]! * (1 - 0.6 * dt);
      ay[i] = ay[i]! - 1.9 * dt;
      px[i] = px[i]! + ax[i]! * dt;
      py[i] = Math.max(3.05, py[i]! + ay[i]! * dt);
      pz[i] = pz[i]! + az[i]! * dt;
      x = px[i]! + Math.sin(t * 2.1 + sp) * 0.22;
      yy = py[i]!;
      z = pz[i]! + Math.cos(t * 1.8 + sp) * 0.22;
    }
    const fadeIn = Math.min(1, nextAge * 7);
    const fadeOut = Math.min(1, (life - nextAge) / 0.42);
    const s = size[i]! * Math.max(0, Math.min(fadeIn, fadeOut));
    R_POS.set(x, yy, z);
    R_E.set(t * 2.3 + sp, t * 1.9 + sp, Math.sin(t * 2.6 + sp) * 1.1);
    R_Q.setFromEuler(R_E);
    R_SCALE.setScalar(s);
    R_M.compose(R_POS, R_Q, R_SCALE);
    mesh.setMatrixAt(i, R_M);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

function initReactiveMesh(mesh: THREE.InstancedMesh, capacity: number): void {
  const color = new THREE.Color('#ffc4dc');
  for (let i = 0; i < capacity; i += 1) mesh.setColorAt(i, color);
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  R_M.makeScale(0, 0, 0);
  for (let i = 0; i < capacity; i += 1) mesh.setMatrixAt(i, R_M);
  mesh.instanceMatrix.needsUpdate = true;
}

function PetalDecals({ light }: { light: boolean }) {
  const decals = useMemo(() => buildDecals(light), [light]);
  const ref = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const mesh = ref.current;
    if (!mesh || decals.length === 0) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    for (let i = 0; i < decals.length; i += 1) {
      const d = decals[i]!;
      pos.set(d.x, ROAD_SURFACE_Y, d.z);
      e.set(-Math.PI / 2, 0, d.rot);
      q.setFromEuler(e);
      scale.set(d.scale, d.scale * 0.68, 1);
      m.compose(pos, q, scale);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, color.set(PETAL_COLORS[d.color] ?? PETAL_COLORS[0]));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return () => {
      mesh.geometry.dispose();
      const mat = mesh.material;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat.dispose();
    };
  }, [decals]);

  if (decals.length === 0) return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, decals.length]} frustumCulled={false}>
      <planeGeometry args={[0.34, 0.22]} />
      <meshBasicMaterial color="#ffffff" side={THREE.DoubleSide} transparent opacity={0.86} depthWrite={false} toneMapped={false} />
    </instancedMesh>
  );
}

export default function SakuraRoadEffects() {
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const motion = useEffectiveMotion();
  const paused = reduce3d || motion === 'off';
  const pomoPhase = useIsland((s) => s.pomo.phase);
  const light = useMemo(() => {
    const d = worldDeviceProfile();
    return d.compact || d.touch;
  }, []);

  const fallCount = light ? 30 : 150;
  const reactiveCapacity = light ? 12 : 48;
  const swirlCount = light ? 6 : 9;
  const burstCount = light ? 12 : 36;

  const fallRef = useRef<THREE.InstancedMesh>(null);
  const reactiveRef = useRef<THREE.InstancedMesh>(null);
  const lastSwirl = useRef(-10);
  const lastNearCheck = useRef(-10);
  const nearTree = useRef<{ x: number; z: number } | null>(null);
  const prevPhase = useRef(pomoPhase);

  const tmp = useRef({
    m: new THREE.Matrix4(),
    q: new THREE.Quaternion(),
    e: new THREE.Euler(),
    pos: new THREE.Vector3(),
    scale: new THREE.Vector3(),
  }).current;

  const spawnBurst = useCallback(() => {
    const mesh = reactiveRef.current;
    if (mesh) spawnPavilionBurst(reactiveCapacity, mesh, burstCount);
  }, [burstCount, reactiveCapacity]);

  // Focus → break transition: fire the warm sakura burst toward the Break Pavilion.
  useEffect(() => {
    const prev = prevPhase.current;
    prevPhase.current = pomoPhase;
    const enteringBreak = pomoPhase === 'break' || pomoPhase === 'longBreak';
    if (prev === 'focus' && enteringBreak && !paused) spawnBurst();
  }, [pomoPhase, paused, spawnBurst]);

  // Initialise instance colors + dispose the GPU resources of the dynamic fields.
  useEffect(() => {
    const fall = fallRef.current;
    const reactiveMesh = reactiveRef.current;
    if (fall) {
      const c = new THREE.Color();
      for (let i = 0; i < fallCount; i += 1) {
        fall.setColorAt(i, c.set(PETAL_COLORS[FALL_COLORS[i]! % PETAL_COLORS.length]!));
      }
      if (fall.instanceColor) fall.instanceColor.needsUpdate = true;
    }
    if (reactiveMesh) initReactiveMesh(reactiveMesh, reactiveCapacity);
    return () => {
      for (const mesh of [fall, reactiveMesh]) {
        if (!mesh) continue;
        mesh.geometry.dispose();
        const mat = mesh.material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat.dispose();
      }
    };
  }, [fallCount, reactiveCapacity]);

  useFrame((state, rawDt) => {
    if (paused) return;
    const dt = Math.min(rawDt, 0.05);
    const t = state.clock.elapsedTime;
    const { ax, az, y, speed, phase, size } = FALL_POOL_STATIC;

    // 1) Drifting roadside petals.
    const fall = fallRef.current;
    if (fall) {
      for (let i = 0; i < fallCount; i += 1) {
        let yy = y[i]! - speed[i]! * dt;
        if (yy < 3.2) yy += 7.6;
        y[i] = yy;
        const ph = phase[i]!;
        tmp.pos.set(
          ax[i]! + Math.sin(t * 0.55 + ph) * 0.95,
          yy,
          az[i]! + Math.cos(t * 0.42 + ph) * 0.65,
        );
        tmp.e.set(t * 0.9 + ph, ph, Math.sin(t * 0.7 + ph) * 0.9);
        tmp.q.setFromEuler(tmp.e);
        tmp.scale.setScalar(size[i]!);
        tmp.m.compose(tmp.pos, tmp.q, tmp.scale);
        fall.setMatrixAt(i, tmp.m);
      }
      fall.instanceMatrix.needsUpdate = true;
    }

    // 2) Reactive petals: sprint swirls + break burst.
    const mesh = reactiveRef.current;
    if (mesh) settleReactive(reactiveCapacity, dt, t, mesh);

    // 3) Sprint past a roadside sakura tree kicks up 6–10 local petals.
    if (inputBus.sprint && playerRef.moving) {
      if (t - lastNearCheck.current > 0.12) {
        lastNearCheck.current = t;
        let best: { x: number; z: number } | null = null;
        let bestD = 7.4 * 7.4;
        for (const tree of SAKURA_TREES) {
          const dx = tree.x - playerRef.x;
          const dz = tree.z - playerRef.z;
          const d = dx * dx + dz * dz;
          if (d < bestD) {
            bestD = d;
            best = tree;
          }
        }
        nearTree.current = best;
      }
      const tree = nearTree.current;
      if (tree && mesh && t - lastSwirl.current > 0.72) {
        lastSwirl.current = t;
        spawnSwirlAt(reactiveCapacity, mesh, tree.x, 3.5, tree.z, swirlCount);
      }
    }
  });

  return (
    <group>
      <PetalDecals light={light} />
      <instancedMesh ref={fallRef} args={[undefined, undefined, fallCount]} visible={!paused} frustumCulled={false}>
        <planeGeometry args={[0.15, 0.095]} />
        <meshBasicMaterial color="#ffffff" side={THREE.DoubleSide} transparent opacity={0.9} depthWrite={false} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={reactiveRef} args={[undefined, undefined, reactiveCapacity]} visible={!paused} frustumCulled={false}>
        <planeGeometry args={[0.17, 0.11]} />
        <meshBasicMaterial color="#ffffff" side={THREE.DoubleSide} transparent opacity={0.95} depthWrite={false} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}
