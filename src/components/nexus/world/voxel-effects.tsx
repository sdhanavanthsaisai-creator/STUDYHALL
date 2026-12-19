'use client';

// ─── Campus particle effects ──────────────────────────────────────────────────
// Three tiny GPU-friendly systems (THREE.Points, one draw call each):
//   • the streak monument flame — ember column scaled by the streak level
//   • break fireworks above the lake
//   • completion / reaction bursts (task done, habit ticked, hangout emoji)
// All additive-blended, so a particle fades out simply by going black.
//
// The simulation state lives entirely behind module functions: components only
// pass primitives in and hand the geometry over for upload, which keeps the
// mutable pools invisible to React's render (and its compiler).

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LAKE, MONUMENT, BUILDINGS, SPIRIT_TREE } from './world-layout';
import { worldDeviceProfile } from './device-profile';
import { useNexus } from '@/lib/nexus/store';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { useWorldUI } from './world-store';
import { SEASON_PALETTES } from './island-look';
import type { SimSeason } from '@/lib/nexus/sim-engine';

/** Scale a particle count for this device (phones run at half, capped light). */
function scaled(n: number, min: number): number {
  const profile = worldDeviceProfile();
  const s = Math.max(min, Math.round(n * profile.particleScale));
  return profile.compact || profile.touch ? Math.min(40, s) : s;
}

/** Pool size with a strict cap on phones so effects stay light on battery. */
function poolScaled(n: number, min: number, phoneCap: number): number {
  const profile = worldDeviceProfile();
  const s = Math.max(min, Math.round(n * profile.particleScale));
  return profile.compact || profile.touch ? Math.min(phoneCap, s) : s;
}

// Soft round sprite so particles stay gentle dots at any zoom level instead of
// hard squares when the close-up character camera is used.
let softDot: THREE.CanvasTexture | null = null;
function getSoftDot(): THREE.CanvasTexture {
  if (softDot) return softDot;
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  softDot = tex;
  return tex;
}

// ─── Shared pool ──────────────────────────────────────────────────────────────

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; ttl: number;
  r: number; g: number; b: number;
}

interface Pool {
  pts: Particle[];
  positions: Float32Array;
  colors: Float32Array;
}

function makePool(n: number): Pool {
  return {
    pts: Array.from({ length: n }, () => ({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, ttl: 1, r: 1, g: 1, b: 1 })),
    positions: new Float32Array(n * 3),
    colors: new Float32Array(n * 3),
  };
}

function writePool(pool: Pool): void {
  pool.pts.forEach((p, i) => {
    pool.positions[i * 3] = p.x;
    pool.positions[i * 3 + 1] = p.y;
    pool.positions[i * 3 + 2] = p.z;
    const fade = p.ttl > 0 ? Math.max(0, p.life / p.ttl) : 0;
    pool.colors[i * 3] = p.r * fade;
    pool.colors[i * 3 + 1] = p.g * fade;
    pool.colors[i * 3 + 2] = p.b * fade;
  });
}

// ─── Streak flame (module state + module functions) ───────────────────────────

let flameState: Pool | null = null;
const flame = (): Pool => (flameState ??= makePool(poolScaled(90, 40, 32)));

/** Advance + upload the monument flame; heights ride the streak level. */
function stepFlame(dt: number, level: number, geo?: THREE.BufferGeometry): void {
  const pool = flame();
  const baseY = 4; // above the fire-pit log (plaza surface y=3 + 1)
  for (const p of pool.pts) {
    p.life -= dt;
    if (p.life <= 0) {
      const spread = 0.28 + level * 0.06;
      p.x = MONUMENT.x + 0.5 + (Math.random() - 0.5) * spread;
      p.z = MONUMENT.z + 0.5 + (Math.random() - 0.5) * spread;
      p.y = baseY + Math.random() * 0.2;
      p.vx = (Math.random() - 0.5) * 0.5;
      p.vy = 0.9 + Math.random() * (0.55 + level * 0.32);
      p.vz = (Math.random() - 0.5) * 0.5;
      p.ttl = 0.55 + Math.random() * (0.35 + level * 0.16);
      p.life = p.ttl;
      const warm = Math.random();
      if (warm < 0.6) { p.r = 1; p.g = 0.62; p.b = 0.16; }
      else if (warm < 0.9) { p.r = 1; p.g = 0.42; p.b = 0.1; }
      else { p.r = 1; p.g = 0.85; p.b = 0.45; }
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
  }
  writePool(pool);
  uploadPool(pool, geo);
}

// ─── Fireworks + bursts (module state + module functions) ─────────────────────

let burstState: Pool | null = null;
let burstCursor = 0;
let nextBurstAt = 0;
const bursts = (): Pool => (burstState ??= makePool(poolScaled(260, 120, 40)));

const FIREWORK_COLORS: [number, number, number][] = [
  [1, 0.55, 0.2], [1, 0.8, 0.35], [0.55, 0.85, 1], [0.5, 1, 0.75], [1, 0.5, 0.75], [0.85, 0.65, 1],
];

function spawnBurst(x: number, y: number, z: number, count: number, speed: number, color?: [number, number, number]): void {
  const pool = bursts();
  const c = color ?? FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)];
  for (let i = 0; i < count; i += 1) {
    const p = pool.pts[burstCursor % pool.pts.length];
    burstCursor += 1;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const v = speed * (0.55 + Math.random() * 0.6);
    p.x = x; p.y = y; p.z = z;
    p.vx = Math.sin(phi) * Math.cos(theta) * v;
    p.vy = Math.cos(phi) * v + 1.4;
    p.vz = Math.sin(phi) * Math.sin(theta) * v;
    p.ttl = 1.1 + Math.random() * 0.7;
    p.life = p.ttl;
    [p.r, p.g, p.b] = c;
  }
}

/** Advance fireworks (auto-spawning over the lake while `active`) + upload. */
function stepBursts(dt: number, active: boolean, elapsed: number, geo?: THREE.BufferGeometry): void {
  if (active && elapsed > nextBurstAt) {
    nextBurstAt = elapsed + 1.8 + Math.random() * 1.6;
    spawnBurst(
      LAKE.x + (Math.random() - 0.5) * 16,
      12 + Math.random() * 5,
      LAKE.z + (Math.random() - 0.5) * 12,
      scaled(46, 20), 6.5,
    );
  }
  const pool = bursts();
  for (const p of pool.pts) {
    if (p.life <= 0) continue;
    p.life -= dt;
    p.vy -= 5.5 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
  }
  writePool(pool);
  uploadPool(pool, geo);
}

function uploadPool(pool: Pool, geo?: THREE.BufferGeometry): void {
  if (!geo) return;
  const pos = geo.getAttribute('position');
  const col = geo.getAttribute('color');
  if (pos) pos.needsUpdate = true;
  if (col) col.needsUpdate = true;
}

// ─── Components (thin render wrappers) ────────────────────────────────────────

export function StreakFlame({ level }: { level: number }) {
  const points = useRef<THREE.Points>(null);
  useFrame((_, dt) => {
    stepFlame(Math.min(dt, 0.1), level, points.current?.geometry);
  });
  return (
    <points ref={points} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[flame().positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[flame().colors, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.34} vertexColors transparent depthWrite={false} blending={THREE.AdditiveBlending} sizeAttenuation />
    </points>
  );
}

export function FireworksAndBursts({ active }: { active: boolean }) {
  const points = useRef<THREE.Points>(null);
  useFrame((state, dt) => {
    stepBursts(Math.min(dt, 0.1), active, state.clock.elapsedTime, points.current?.geometry);
  });
  return (
    <points ref={points} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[bursts().positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[bursts().colors, 3]} />
      </bufferGeometry>
      <pointsMaterial map={getSoftDot()} size={0.26} vertexColors transparent depthWrite={false} blending={THREE.AdditiveBlending} sizeAttenuation />
    </points>
  );
}

/** Fire a burst from anywhere (outside the canvas) — e.g. the HUD habit tick. */
export function worldBurst(x: number, z: number, color?: string): void {
  window.dispatchEvent(new CustomEvent('nexus:world-burst', { detail: { x, z, color } }));
}

/** Small ground-level puff at the player's feet (jump, landing, roll start). */
export function groundPuff(x: number, y: number, z: number, color: 'dust' | 'snow' | 'petal'): void {
  window.dispatchEvent(new CustomEvent('nexus:world-burst', { detail: { x, z, y, color, puff: true } }));
}

/** Golden celebration: a tier-up / expansion unlock fanfare at the plaza. */
export function celebrationBurst(): void {
  window.dispatchEvent(new CustomEvent('nexus:world-celebrate'));
}

// The window listener lives at module scope so no render value is involved.
if (typeof window !== 'undefined') {
  window.addEventListener('nexus:world-burst', (e) => {
    const detail = (e as CustomEvent<{ x?: number; z?: number; y?: number; color?: string; kind?: string; puff?: boolean }>).detail ?? {};
    const pavilion = BUILDINGS.pavilion;
    const target = detail.kind === 'hangout'
      ? { x: pavilion.x, z: pavilion.z }
      : { x: detail.x ?? MONUMENT.x, z: detail.z ?? MONUMENT.z };
    let color: [number, number, number] | undefined;
    if (detail.color === 'gold') color = [1, 0.85, 0.3];
    else if (detail.color === 'green') color = [0.5, 1, 0.7];
    else if (detail.color === 'dust') color = [0.9, 0.87, 0.8];
    else if (detail.color === 'snow') color = [0.95, 0.98, 1];
    else if (detail.color === 'petal') color = [1, 0.74, 0.86];
    else if (detail.kind === 'hangout') color = [Math.random(), 0.8, 1];
    if (detail.puff) {
      // Small low kick at the feet — takeoff, landing and roll start.
      spawnBurst(target.x, detail.y ?? 3.2, target.z, scaled(12, 6), 1.7, color ?? [0.9, 0.87, 0.8]);
      return;
    }
    spawnBurst(target.x + 0.5, 6, target.z + 0.5, scaled(36, 16), 4.2, color);
  });

  // Tier-up / expansion celebration: golden voxel rain over the whole plaza.
  window.addEventListener('nexus:world-celebrate', () => {
    for (let i = 0; i < 5; i += 1) {
      const gold: [number, number, number] = [1, 0.85, 0.35];
      spawnBurst(
        (Math.random() - 0.5) * 16,
        10 + Math.random() * 4,
        (Math.random() - 0.5) * 16,
        scaled(40, 18), 6.2, gold,
      );
    }
    spawnBurst(SPIRIT_TREE.x + 0.5, 7, SPIRIT_TREE.z + 0.5, scaled(60, 24), 5.5, [1, 0.92, 0.55]);
  });
}

// ─── Spirit-tree fireflies (orbiting glow while a room focuses together) ──────

let fireflyState: { positions: Float32Array; phases: number[] } | null = null;
const FIREFLY_COUNT = poolScaled(42, 16, 20);

function fireflies(): { positions: Float32Array; phases: number[] } {
  if (!fireflyState) {
    fireflyState = {
      positions: new Float32Array(FIREFLY_COUNT * 3),
      phases: Array.from({ length: FIREFLY_COUNT }, () => Math.random() * Math.PI * 2),
    };
  }
  return fireflyState;
}

/**
 * Advance the firefly swarm orbiting the Spirit Tree. Intensity 0 = dormant
 * (points parked inside the canopy, invisible via black additive); 1 = full
 * bloom ring rising around the tree.
 */
function stepFireflies(dt: number, intensity: number, elapsed: number, geo?: THREE.BufferGeometry): void {
  const f = fireflies();
  const cx = SPIRIT_TREE.x + 0.5;
  const cz = SPIRIT_TREE.z + 0.5;
  for (let i = 0; i < FIREFLY_COUNT; i += 1) {
    f.phases[i] += dt * (0.6 + (i % 5) * 0.12);
    const ring = 1.4 + (i % 7) * 0.35;
    const a = f.phases[i] + (i / FIREFLY_COUNT) * Math.PI * 2;
    const y = 3.2 + Math.sin(f.phases[i] * 1.3 + i) * 1.5 * intensity + (i % 4) * 0.35;
    // Dormant: tucked into the canopy heart; blooming: orbiting outward.
    f.positions[i * 3] = cx + Math.cos(a) * ring * intensity;
    f.positions[i * 3 + 1] = 4.2 + (y - 4.2) * intensity;
    f.positions[i * 3 + 2] = cz + Math.sin(a) * ring * intensity;
  }
  void elapsed;
  if (geo) {
    const attr = geo.getAttribute('position');
    if (attr) attr.needsUpdate = true;
  }
}

// ─── Sakura petals ────────────────────────────────────────────────────────────
// One THREE.Points cloud drifting over the avenues. Frozen (not removed) when
// 3D motion is reduced, so the scene keeps its blossom colour without motion.

interface PetalSeed { fall: number; drift: number; phase: number }
let petalState: { positions: Float32Array; seeds: PetalSeed[] } | null = null;
function petals(count: number): { positions: Float32Array; seeds: PetalSeed[] } {
  if (petalState && petalState.seeds.length === count) return petalState;
  const positions = new Float32Array(count * 3);
  const seeds = Array.from({ length: count }, () => ({
    fall: 0.5 + Math.random() * 0.9,
    drift: 0.25 + Math.random() * 0.55,
    phase: Math.random() * Math.PI * 2,
  }));
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (Math.random() - 0.5) * 104;
    positions[i * 3 + 1] = 4 + Math.random() * 18;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 104;
  }
  petalState = { positions, seeds };
  return petalState;
}

function stepPetals(count: number, dt: number, fallScale: number, driftScale: number, geo?: THREE.BufferGeometry): void {
  const { positions, seeds } = petals(count);
  for (let i = 0; i < count; i += 1) {
    const s = seeds[i];
    positions[i * 3 + 1] -= s.fall * fallScale * dt;
    positions[i * 3] += Math.sin(positions[i * 3 + 1] * 0.6 + s.phase) * s.drift * driftScale * dt;
    positions[i * 3 + 2] += Math.cos(positions[i * 3 + 1] * 0.4 + s.phase) * s.drift * driftScale * 0.6 * dt;
    if (positions[i * 3 + 1] < 3.1) {
      positions[i * 3 + 1] = 20 + Math.random() * 8;
      positions[i * 3] = (Math.random() - 0.5) * 104;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 104;
    }
  }
  if (geo) {
    const attr = geo.getAttribute('position');
    if (attr) attr.needsUpdate = true;
  }
}

/** Seasonal sky particles: pink petals (spring), pollen (summer), amber
 *  leaves (autumn), snow (winter). Frozen in place under reduced motion. */
export function SakuraPetals({ season }: { season: SimSeason }) {
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const motion = useEffectiveMotion();
  const paused = reduce3d || motion === 'off';
  const profile = SEASON_PALETTES[season].particles;
  const device = worldDeviceProfile();
  const phone = device.compact || device.touch;
  const count = Math.min(phone ? 36 : 999, scaled(profile.count, Math.min(60, profile.count)));
  const pool = petals(count);
  const ref = useRef<THREE.Points>(null);

  useFrame((_, rawDt) => {
    if (paused) return;
    stepPetals(count, Math.min(rawDt, 0.05), profile.fall, profile.drift, ref.current?.geometry);
  });

  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[pool.positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        key={season}
        map={getSoftDot()}
        color={profile.color}
        size={profile.size}
        transparent
        opacity={profile.opacity}
        depthWrite={false}
        sizeAttenuation
      />
    </points>
  );
}

/** Glowing sakura ripple at the click-to-walk destination. */
export function WalkMarker() {
  const walkPath = useWorldUI((s) => s.walkPath);
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const ring = useRef<THREE.Mesh>(null);
  const target = walkPath && walkPath.length > 0 ? walkPath[walkPath.length - 1] : null;
  useFrame((state) => {
    if (!ring.current || reduce3d) return;
    ring.current.scale.setScalar(1 + Math.sin(state.clock.elapsedTime * 3) * 0.12);
  });
  if (!target) return null;
  return (
    <mesh ref={ring} position={[target.x, 3.06, target.z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.55, 0.85, 24]} />
      <meshBasicMaterial color="#ff9ec4" transparent opacity={0.85} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

export function Fireflies({ intensity }: { intensity: number }) {
  const points = useRef<THREE.Points>(null);
  const mat = useRef<THREE.PointsMaterial>(null);
  const current = useRef(0);
  useFrame((state, dt) => {
    current.current += (intensity - current.current) * Math.min(1, dt * 2);
    stepFireflies(Math.min(dt, 0.1), current.current, state.clock.elapsedTime, points.current?.geometry);
    if (mat.current) {
      mat.current.opacity = current.current * 0.95;
      mat.current.size = 0.22 + Math.sin(state.clock.elapsedTime * 2.4) * 0.05 * current.current;
    }
  });
  return (
    <points ref={points} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[fireflies().positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        ref={mat}
        color="#ffe9a0"
        size={0.24}
        transparent
        opacity={0}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        sizeAttenuation
      />
    </points>
  );
}
