'use client';

// ─── Rain effects ─────────────────────────────────────────────────────────────
// Rainy-day details for the Lo-Fi Rain preset:
//   • small expanding rings on the lake and outer sea;
//   • tiny splash rings on the ground around the player;
//   • a few soft puddles on the paved plaza and avenues.
// Wet paving itself lives in voxel-scene (the paving material turns darker and
// shinier while `wet` is on). Everything here uses one instanced draw call per
// layer, pooled transforms (zero per-frame allocations), fewer items on phones,
// and turns off under reduced motion or Lite graphics.

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FLAT_BOUND, LAKE, ROADS, WATER_LEVEL, isPaved } from './world-layout';
import { playerRef } from './world-store';
import type { WeatherPreset } from '@/lib/nexus/weather-system';

const TAU = Math.PI * 2;
const WATER_Y = WATER_LEVEL + 0.04;
const GROUND_Y = 3.035;
const MAX_SPLASH_R = 0.28;

/** True only for the rainy preset while motion and full graphics are on. */
export function rainEffectsActive(preset: WeatherPreset, calm: boolean): boolean {
  return preset === 'lofi_rain' && !calm;
}

export const RAIN_EFFECT_COUNTS = {
  light: { ripples: 10, splashes: 14, puddles: 6, snow: 8, lanterns: 6 },
  full: { ripples: 28, splashes: 40, puddles: 14, snow: 20, lanterns: 12 },
} as const;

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

// ─── Expanding ring pool (water ripples + ground splashes) ───────────────────

interface RingPool {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  age: Float32Array;
  ttl: Float32Array;
  maxR: Float32Array;
  rnd: () => number;
}

// Pools live at module scope (outside React) so useFrame may mutate them.
type RingKind = 'water' | 'ground' | 'snow';
const RING_POOLS = new Map<string, RingPool>();
function getRingPool(kind: RingKind, count: number): RingPool {
  const key = `${kind}:${count}`;
  const cached = RING_POOLS.get(key);
  if (cached) return cached;
  const pool = makePool(count, kind === 'water' ? 731 : kind === 'snow' ? 1013 : 947);
  RING_POOLS.set(key, pool);
  return pool;
}

const RING_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const RING_M = new THREE.Matrix4();
const RING_POS = new THREE.Vector3();
const RING_SCALE = new THREE.Vector3();
const RING_COLOR = new THREE.Color();

function makePool(count: number, seed: number): RingPool {
  return {
    x: new Float32Array(count),
    y: new Float32Array(count),
    z: new Float32Array(count),
    age: new Float32Array(count),
    ttl: new Float32Array(count),
    maxR: new Float32Array(count),
    rnd: mulberry32(seed),
  };
}

function spawnWaterRing(pool: RingPool, i: number): void {
  const rnd = pool.rnd;
  if (rnd() < 0.68) {
    // Small lake beside the Break Pavilion.
    const ang = rnd() * TAU;
    const r = Math.sqrt(rnd()) * 8.4;
    pool.x[i] = LAKE.x + Math.cos(ang) * r;
    pool.z[i] = LAKE.z + Math.sin(ang) * r;
    pool.maxR[i] = 0.5 + rnd() * 0.65;
    pool.ttl[i] = 0.95 + rnd() * 0.7;
  } else {
    // Outer sea beyond the coastline.
    const ang = rnd() * TAU;
    const r = 74 + rnd() * 10;
    pool.x[i] = Math.cos(ang) * r;
    pool.z[i] = Math.sin(ang) * r;
    pool.maxR[i] = 0.8 + rnd() * 0.9;
    pool.ttl[i] = 1.0 + rnd() * 0.8;
  }
  pool.y[i] = WATER_Y;
}

function spawnGroundRing(pool: RingPool, i: number): void {
  const rnd = pool.rnd;
  let x = playerRef.x + (rnd() * 2 - 1) * 15;
  let z = playerRef.z + (rnd() * 2 - 1) * 15;
  x = Math.max(-FLAT_BOUND + 2, Math.min(FLAT_BOUND - 2, x));
  z = Math.max(-FLAT_BOUND + 2, Math.min(FLAT_BOUND - 2, z));
  // Do not splash on the lake surface; the water ring layer covers it.
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.radius + 0.6) {
    x = playerRef.x - (x - playerRef.x);
    z = playerRef.z - (z - playerRef.z);
  }
  pool.x[i] = x;
  pool.y[i] = GROUND_Y;
  pool.z[i] = z;
  pool.maxR[i] = MAX_SPLASH_R * (0.55 + rnd() * 0.55);
  pool.ttl[i] = 0.3 + rnd() * 0.2;
}

function spawnSnowRing(pool: RingPool, i: number): void {
  const rnd = pool.rnd;
  const ang = rnd() * TAU;
  const r = Math.sqrt(rnd()) * 12;
  let x = Math.max(-FLAT_BOUND + 2, Math.min(FLAT_BOUND - 2, playerRef.x + Math.cos(ang) * r));
  let z = Math.max(-FLAT_BOUND + 2, Math.min(FLAT_BOUND - 2, playerRef.z + Math.sin(ang) * r));
  const onWater = Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.radius;
  if (!onWater && Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.radius + 0.6) {
    // Push shore-edge flakes fully onto land or the lake.
    x = playerRef.x - (x - playerRef.x);
    z = playerRef.z - (z - playerRef.z);
  }
  pool.x[i] = x;
  pool.y[i] = onWater ? WATER_Y : GROUND_Y;
  pool.z[i] = z;
  pool.maxR[i] = 0.12 + rnd() * 0.14;
  pool.ttl[i] = 0.85 + rnd() * 0.6;
}

function spawnRing(kind: RingKind, pool: RingPool, i: number): void {
  if (kind === 'water') spawnWaterRing(pool, i);
  else if (kind === 'snow') spawnSnowRing(pool, i);
  else spawnGroundRing(pool, i);
}

function initRings(kind: RingKind, count: number, mesh: THREE.InstancedMesh): void {
  const pool = getRingPool(kind, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < count; i += 1) {
    spawnRing(kind, pool, i);
    // Stagger the first cycle so rings do not all start together.
    pool.age[i] = pool.rnd() * pool.ttl[i]!;
    mesh.setColorAt(i, RING_COLOR.setRGB(0, 0, 0));
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function stepRings(kind: RingKind, count: number, dt: number, mesh: THREE.InstancedMesh): void {
  const pool = getRingPool(kind, count);
  const tint = kind === 'water'
    ? { r: 0.62, g: 0.78, b: 1.0, peak: 0.72 }
    : kind === 'snow'
      ? { r: 0.9, g: 0.95, b: 1.0, peak: 0.5 }
      : { r: 0.72, g: 0.84, b: 1.0, peak: 0.85 };
  for (let i = 0; i < count; i += 1) {
    let age = pool.age[i]! + dt;
    if (age >= pool.ttl[i]!) {
      age = 0;
      spawnRing(kind, pool, i);
    }
    pool.age[i] = age;
    const p = Math.min(1, age / pool.ttl[i]!);
    const radius = pool.maxR[i]! * (0.16 + 0.84 * p);
    RING_POS.set(pool.x[i]!, pool.y[i]!, pool.z[i]!);
    RING_SCALE.set(radius, radius, 1);
    RING_M.compose(RING_POS, RING_Q, RING_SCALE);
    mesh.setMatrixAt(i, RING_M);
    // Additive blending: fading the colour fades the ring smoothly.
    const fade = Math.pow(1 - p, 1.4) * tint.peak;
    mesh.setColorAt(i, RING_COLOR.setRGB(tint.r * fade, tint.g * fade, tint.b * fade));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function RingLayer({ kind, count }: { kind: RingKind; count: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    initRings(kind, count, mesh);
    return () => {
      mesh.geometry.dispose();
      const mat = mesh.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
    };
  }, [count, kind]);

  useFrame((_, rawDt) => {
    const mesh = ref.current;
    if (!mesh) return;
    stepRings(kind, count, Math.min(rawDt, 0.05), mesh);
  });

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
      <ringGeometry args={[0.78, 1, 20]} />
      <meshBasicMaterial
        color="#ffffff"
        transparent
        opacity={1}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </instancedMesh>
  );
}

// ─── Puddles on paved roads and the plaza ────────────────────────────────────

interface Puddle {
  x: number;
  z: number;
  w: number;
  d: number;
}

let puddleTexture: THREE.CanvasTexture | null = null;
function getPuddleTexture(): THREE.CanvasTexture | null {
  if (puddleTexture) return puddleTexture;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(215,232,255,0.66)');
  grad.addColorStop(0.55, 'rgba(168,198,238,0.44)');
  grad.addColorStop(0.86, 'rgba(118,152,204,0.16)');
  grad.addColorStop(1, 'rgba(118,152,204,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(64, 64, 62, 62, 0, 0, TAU);
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  puddleTexture = tex;
  return tex;
}

function buildPuddles(light: boolean): Puddle[] {
  const rnd = mulberry32(919);
  const out: Puddle[] = [];
  const tryAdd = (x: number, z: number, alongX: boolean) => {
    const cx = Math.floor(x) + 0.5;
    const cz = Math.floor(z) + 0.5;
    if (!isPaved(Math.floor(x), Math.floor(z))) return;
    if (out.some((p) => Math.hypot(p.x - cx, p.z - cz) < 2.4)) return;
    const long = 1.25 + rnd() * 1.15;
    const short = 0.62 + rnd() * 0.34;
    out.push({
      x: cx,
      z: cz,
      w: alongX ? long : short,
      d: alongX ? short : long,
    });
  };
  for (let i = 0; i < 12; i += 1) {
    tryAdd((rnd() * 2 - 1) * 10, (rnd() * 2 - 1) * 10, rnd() > 0.5);
  }
  for (const r of ROADS) {
    const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
    for (let k = 0; k < 4; k += 1) {
      // Pull toward the road centre line so the puddle never hangs off the edge.
      const cx = alongX ? r.x0 + rnd() * (r.x1 - r.x0) : (r.x0 + r.x1) / 2;
      const cz = alongX ? (r.z0 + r.z1) / 2 : r.z0 + rnd() * (r.z1 - r.z0);
      tryAdd(cx, cz, alongX);
    }
  }
  const cap = light ? RAIN_EFFECT_COUNTS.light.puddles : RAIN_EFFECT_COUNTS.full.puddles;
  return out.slice(0, cap);
}

function PuddleLayer({ count, animate }: { count: number; animate: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const puddles = useMemo(() => buildPuddles(count <= RAIN_EFFECT_COUNTS.light.puddles), [count]);
  const tex = useMemo(() => getPuddleTexture(), []);

  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const scale = new THREE.Vector3();
    for (let i = 0; i < puddles.length; i += 1) {
      const p = puddles[i]!;
      pos.set(p.x, GROUND_Y, p.z);
      scale.set(p.w, p.d, 1);
      m.compose(pos, q, scale);
      mesh.setMatrixAt(i, m);
    }
    mesh.count = puddles.length;
    mesh.instanceMatrix.needsUpdate = true;
  }, [puddles]);

  useEffect(() => () => {
    const mesh = ref.current;
    if (!mesh) return;
    mesh.geometry.dispose();
  }, []);

  useFrame((state) => {
    if (!mat.current) return;
    mat.current.opacity = animate ? 0.56 + Math.sin(state.clock.elapsedTime * 0.7) * 0.05 : 0.56;
  });

  if (puddles.length === 0 || !tex) return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, Math.max(1, puddles.length)]} frustumCulled={false} renderOrder={1}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial
        ref={mat}
        map={tex}
        color="#dceaff"
        transparent
        opacity={0.56}
        depthWrite={false}
        toneMapped={false}
      />
    </instancedMesh>
  );
}

// ─── Faint warm lantern glints on wet paving ─────────────────────────────────

let lanternGlintTexture: THREE.CanvasTexture | null = null;
function getLanternGlintTexture(): THREE.CanvasTexture | null {
  if (lanternGlintTexture) return lanternGlintTexture;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 64, 2, 32, 64, 62);
  grad.addColorStop(0, 'rgba(255,206,120,0.85)');
  grad.addColorStop(0.45, 'rgba(255,170,80,0.35)');
  grad.addColorStop(1, 'rgba(255,150,60,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  lanternGlintTexture = tex;
  return tex;
}

function LanternReflection({ lanterns, light, animate, glow }: {
  lanterns: { x: number; y: number; z: number }[]; light: boolean; animate: boolean; glow: number;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const tex = useMemo(() => getLanternGlintTexture(), []);
  const spots = useMemo(() => {
    const out: { x: number; z: number }[] = [];
    const seen = new Set<string>();
    for (const l of lanterns) {
      const lx = Math.floor(l.x);
      const lz = Math.floor(l.z);
      // Find the nearest paved cell beside the lantern (within 2 blocks).
      let px = 0; let pz = 0; let found = false;
      for (let r = 1; r <= 2 && !found; r += 1) {
        for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]] as const) {
          if (isPaved(lx + dx, lz + dz)) { px = lx + dx + (dx > 0 ? 0.4 : dx < 0 ? 0.6 : 0.5); pz = lz + dz + (dz > 0 ? 0.4 : dz < 0 ? 0.6 : 0.5); found = true; break; }
        }
      }
      if (!found) continue;
      const key = `${Math.round(px * 2)}:${Math.round(pz * 2)}`;
      if (seen.has(key)) continue;
      if (out.some((p) => Math.hypot(p.x - px, p.z - pz) < 1.2)) continue;
      seen.add(key);
      out.push({ x: px, z: pz });
    }
    const cap = light ? RAIN_EFFECT_COUNTS.light.lanterns : RAIN_EFFECT_COUNTS.full.lanterns;
    return out.slice(0, cap);
  }, [lanterns, light]);

  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const scale = new THREE.Vector3();
    for (let i = 0; i < spots.length; i += 1) {
      const s = spots[i]!;
      pos.set(s.x, GROUND_Y + 0.012, s.z);
      // Elongated streak pointing toward the lantern side.
      scale.set(0.55, 1.5, 1);
      m.compose(pos, q, scale);
      mesh.setMatrixAt(i, m);
    }
    mesh.count = spots.length;
    mesh.instanceMatrix.needsUpdate = true;
  }, [spots]);

  useFrame((state) => {
    if (!mat.current) return;
    const base = 0.2 + Math.min(0.35, glow * 0.5);
    mat.current.opacity = animate ? base + Math.sin(state.clock.elapsedTime * 1.3) * 0.04 : base;
  });

  if (spots.length === 0 || !tex) return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, Math.max(1, spots.length)]} frustumCulled={false} renderOrder={2}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial
        ref={mat}
        map={tex}
        color="#ffd79a"
        transparent
        opacity={0.22}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </instancedMesh>
  );
}

/** Mounted inside the Canvas only while it is raining/snowing and motion is allowed. */
export default function RainEffects({ active, snow = false, light, animate, lanterns = [], lanternGlow = 0 }: {
  active: boolean; snow?: boolean; light: boolean; animate: boolean;
  lanterns?: { x: number; y: number; z: number }[]; lanternGlow?: number;
}) {
  const counts = light ? RAIN_EFFECT_COUNTS.light : RAIN_EFFECT_COUNTS.full;
  return (
    <>
      {active && (
        <group name="rain-effects">
          <RingLayer kind="water" count={counts.ripples} />
          <RingLayer kind="ground" count={counts.splashes} />
          <PuddleLayer count={counts.puddles} animate={animate} />
          <LanternReflection lanterns={lanterns} light={light} animate={animate} glow={lanternGlow} />
        </group>
      )}
      {snow && (
        <group name="snow-landings">
          <RingLayer kind="snow" count={counts.snow} />
        </group>
      )}
    </>
  );
}
