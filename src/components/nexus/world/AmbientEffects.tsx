'use client';

// ─── Ambient weather, sky, life and focus effects ────────────────────────────
// All the small living details of the sanctuary live here:
//   sky      — shooting stars, cloud shadows, rainbow after rain, lightning
//   water    — mist over the lake, koi, faint dark reflections
//   life     — birds, butterflies, chimney / campfire smoke and sparks
//   ground   — dewdrops in the morning, footprints in snow, footstep dust
//   study    — focus aurora, glowing library door, golden hour tint, sky lanterns
//   seasonal — extra petal shower during a long streak
// Every layer uses one instanced draw call, pooled transforms (no per-frame
// allocation), fewer items on phones, and stops when motion is reduced (the
// whole component is mounted only when `animate` or motion is allowed).

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { BUILDINGS, LAKE, MONUMENT, WATER_LEVEL } from './world-layout';
import type { BuildingId } from '@/lib/nexus/campus-evolution';
import { APPROACH_GATES } from './sakura-roads';
import { playerRef } from './world-store';
import type { SimPhase, SimSeason } from '@/lib/nexus/sim-engine';
import type { WeatherPreset } from '@/lib/nexus/weather-system';
import { clickTone } from '@/lib/nexus/feedback';

const TAU = Math.PI * 2;
const WATER_Y = WATER_LEVEL + 0.03;
const GROUND_Y = 3.04;

// ─── Small helpers ───────────────────────────────────────────────────────────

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

function makeTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const TEX: Record<string, THREE.CanvasTexture | null> = {};

function softGlowTexture(): THREE.CanvasTexture | null {
  if ('glow' in TEX) return TEX.glow!;
  TEX.glow = makeTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
  return TEX.glow!;
}

function shadeTexture(): THREE.CanvasTexture | null {
  if ('shade' in TEX) return TEX.shade!;
  TEX.shade = makeTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    g.addColorStop(0, 'rgba(0,0,0,0.62)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.42)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
  return TEX.shade!;
}

function mistTexture(): THREE.CanvasTexture | null {
  if ('mist' in TEX) return TEX.mist!;
  TEX.mist = makeTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(240,246,252,0.52)');
    g.addColorStop(0.5, 'rgba(228,238,248,0.3)');
    g.addColorStop(1, 'rgba(220,232,244,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  return TEX.mist!;
}

function smokeTexture(): THREE.CanvasTexture | null {
  if ('smoke' in TEX) return TEX.smoke!;
  TEX.smoke = makeTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    g.addColorStop(0, 'rgba(198,206,214,0.62)');
    g.addColorStop(0.5, 'rgba(178,188,198,0.36)');
    g.addColorStop(1, 'rgba(160,170,182,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
  return TEX.smoke!;
}

function auroraTexture(): THREE.CanvasTexture | null {
  if ('aurora' in TEX) return TEX.aurora!;
  TEX.aurora = makeTexture(64, 64, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.62, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    ctx.globalCompositeOperation = 'destination-in';
    const h = ctx.createLinearGradient(0, 0, 64, 0);
    h.addColorStop(0, 'rgba(0,0,0,0)');
    h.addColorStop(0.25, 'rgba(0,0,0,1)');
    h.addColorStop(0.75, 'rgba(0,0,0,1)');
    h.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = h;
    ctx.fillRect(0, 0, 64, 64);
  });
  return TEX.aurora!;
}

function birdTexture(): THREE.CanvasTexture | null {
  if ('bird' in TEX) return TEX.bird!;
  TEX.bird = makeTexture(64, 32, (ctx) => {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(32, 20);
    ctx.quadraticCurveTo(22, 8, 6, 14);
    ctx.moveTo(32, 20);
    ctx.quadraticCurveTo(42, 8, 58, 14);
    ctx.stroke();
  });
  return TEX.bird!;
}

function butterflyTexture(): THREE.CanvasTexture | null {
  if ('butterfly' in TEX) return TEX.butterfly!;
  TEX.butterfly = makeTexture(32, 32, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(9, 12, 8, 10, -0.4, 0, TAU);
    ctx.ellipse(23, 12, 8, 10, 0.4, 0, TAU);
    ctx.ellipse(11, 23, 5, 6, 0.3, 0, TAU);
    ctx.ellipse(21, 23, 5, 6, -0.3, 0, TAU);
    ctx.fill();
  });
  return TEX.butterfly!;
}

function petalTexture(): THREE.CanvasTexture | null {
  if ('petal' in TEX) return TEX.petal!;
  TEX.petal = makeTexture(32, 32, (ctx) => {
    const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 14);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.85)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(16, 16, 11, 7, 0.5, 0, TAU);
    ctx.fill();
  });
  return TEX.petal!;
}

function footTexture(): THREE.CanvasTexture | null {
  if ('foot' in TEX) return TEX.foot!;
  TEX.foot = makeTexture(32, 32, (ctx) => {
    const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
    g.addColorStop(0, 'rgba(0,0,0,0.7)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
  });
  return TEX.foot!;
}

// Shared scratch objects for instanced layers (zero per-frame allocations).
const M4 = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const EUL = new THREE.Euler();
const POS = new THREE.Vector3();
const SCL = new THREE.Vector3();
const COL = new THREE.Color();
const FLAT_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));

// ─── 1. Shooting stars (starlit_night) ───────────────────────────────────────

function ShootingStars({ animate, light }: { animate: boolean; light: boolean }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const next = useRef(5);
  const age = useRef(1);
  const shot = useRef({ x: 0, y: 0, z: 0, dx: 1, dy: -0.4, life: 0.7 });

  useFrame(({ clock }, rawDt) => {
    const mesh = ref.current;
    if (!mesh || !mat.current) return;
    if (!animate) { mesh.visible = false; return; }
    const dt = Math.min(rawDt, 0.05);
    const t = clock.elapsedTime;
    const s = shot.current;
    if (age.current >= s.life) {
      mesh.visible = false;
      if (t >= next.current) {
        const r = mulberry32(Math.floor(t * 1000) + 17);
        s.x = playerRef.x + (r() * 2 - 1) * 26;
        s.y = 26 + r() * 9;
        s.z = playerRef.z - 20 - r() * 20;
        s.dx = 0.75 + r() * 0.2;
        s.dy = -0.35 - r() * 0.2;
        s.life = 0.55 + r() * 0.25;
        age.current = 0;
        next.current = t + (light ? 15 : 7) + r() * 11;
      }
      return;
    }
    age.current += dt;
    const p = age.current / s.life;
    mesh.visible = true;
    mesh.position.set(s.x + s.dx * age.current * 38, s.y + s.dy * age.current * 38, s.z);
    mat.current.opacity = Math.sin(Math.min(1, p) * Math.PI) * 0.85;
  });

  return (
    <mesh ref={ref} visible={false} frustumCulled={false} rotation-z={-0.5}>
      <planeGeometry args={[0.07, 2.8]} />
      <meshBasicMaterial
        ref={mat}
        color="#eaf2ff"
        transparent
        opacity={0}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

// ─── 2. Soft cloud shadows on sunny days ─────────────────────────────────────

interface CloudBlob { x: number; z: number; r: number; speed: number }
const CLOUD_POOLS = new Map<number, CloudBlob[]>();

function getClouds(count: number): CloudBlob[] {
  const cached = CLOUD_POOLS.get(count);
  if (cached) return cached;
  const rnd = mulberry32(2203);
  const out: CloudBlob[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push({ x: -70 + rnd() * 140, z: -50 + rnd() * 100, r: 9 + rnd() * 6, speed: 0.45 + rnd() * 0.45 });
  }
  CLOUD_POOLS.set(count, out);
  return out;
}

function stepClouds(dt: number, count: number, mesh: THREE.InstancedMesh): void {
  const blobs = getClouds(count);
  for (let i = 0; i < count; i += 1) {
    const b = blobs[i]!;
    b.x += b.speed * dt;
    if (b.x > 80) b.x = -80;
    POS.set(b.x, GROUND_Y + 0.04, b.z);
    SCL.set(b.r, b.r, 1);
    M4.compose(POS, FLAT_Q, SCL);
    mesh.setMatrixAt(i, M4);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

function CloudShadows({ preset, light, animate }: { preset: WeatherPreset; light: boolean; animate: boolean }) {
  const count = light ? 3 : 5;
  const ref = useRef<THREE.InstancedMesh>(null);
  const tex = useMemo(() => shadeTexture(), []);
  const sunny = preset === 'sakura_breeze' || preset === 'golden_sunset';

  useFrame((_, rawDt) => {
    const mesh = ref.current;
    if (!mesh) return;
    stepClouds(animate ? Math.min(rawDt, 0.05) : 0, count, mesh);
  });

  if (!sunny || !tex) return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false} renderOrder={1}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={tex} color="#132438" transparent opacity={0.5} depthWrite={false} />
    </instancedMesh>
  );
}

// ─── 3. Rainbow after rain ───────────────────────────────────────────────────

const RAINBOW_COLORS = ['#ff9a8a', '#ffc27a', '#fff09a', '#a8f0b0', '#9ec4ff'];

function Rainbow({ preset, animate }: { preset: WeatherPreset; animate: boolean }) {
  const prev = useRef<WeatherPreset>(preset);
  const until = useRef(0);
  const group = useRef<THREE.Group>(null);

  useEffect(() => {
    const before = prev.current;
    prev.current = preset;
    if (preset === 'lofi_rain') {
      until.current = 0;
      return;
    }
    if (before === 'lofi_rain' && preset !== 'winter_snow') {
      until.current = performance.now() + 24000;
    }
  }, [preset]);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const left = until.current - performance.now();
    if (left <= 0) {
      g.visible = false;
      return;
    }
    g.visible = true;
    const elapsed = 24000 - left;
    const fadeIn = Math.min(1, elapsed / 2500);
    const fadeOut = Math.min(1, left / 6000);
    const o = fadeIn * fadeOut * (animate ? 0.85 + 0.05 * Math.sin(elapsed / 900) : 0.85);
    g.children.forEach((child) => {
      const m = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
      m.opacity = o;
    });
  });

  return (
    <group ref={group} name="rainbow" position={[0, 7, -62]} visible={false}>
      {RAINBOW_COLORS.map((color, i) => (
        <mesh key={color}>
          <ringGeometry args={[27 - i * 0.62, 27.58 - i * 0.62, 48, 1, 0, Math.PI]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={0}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
    </group>
  );
}

// ─── 4. Lightning flash (lofi_rain, very rare, no sound) ─────────────────────

function Lightning({ preset, animate }: { preset: WeatherPreset; animate: boolean }) {
  const ref = useRef<THREE.DirectionalLight>(null);
  const overlay = useRef<THREE.Mesh>(null);
  const overlayMat = useRef<THREE.MeshBasicMaterial>(null);
  const next = useRef(10);
  const flashAge = useRef(99);
  const { camera } = useThree();

  // Soft screen flash: a camera-attached additive quad, no post-processing pass.
  useEffect(() => {
    const mesh = overlay.current;
    if (!mesh) return;
    mesh.position.set(0, 0, -0.5);
    camera.add(mesh);
    return () => { camera.remove(mesh); };
  }, [camera]);

  useFrame(({ clock }, rawDt) => {
    const l = ref.current;
    if (!l) return;
    if (!animate || preset !== 'lofi_rain') {
      l.intensity = 0;
      if (overlay.current) overlay.current.visible = false;
      return;
    }
    const dt = Math.min(rawDt, 0.05);
    const t = clock.elapsedTime;
    if (flashAge.current < 0.45) flashAge.current += dt;
    if (flashAge.current >= 0.45 && t >= next.current) {
      const r = mulberry32(Math.floor(t * 1000) + 41);
      flashAge.current = 0;
      next.current = t + 16 + r() * 24;
    }
    const a = flashAge.current;
    let k = 0;
    if (a < 0.06) k = 1;
    else if (a < 0.12) k = 0.2;
    else if (a < 0.21) k = 0.75;
    else if (a < 0.36) k = 0.15;
    l.intensity = k * 4.2;
    const mesh = overlay.current;
    const mat = overlayMat.current;
    if (mesh && mat) {
      mesh.visible = k > 0.01;
      mat.opacity = k * 0.16;
      const cam = camera as THREE.PerspectiveCamera;
      const h = Math.tan(THREE.MathUtils.degToRad((cam.fov || 50) / 2)) * 0.5;
      mesh.scale.set(h * (cam.aspect || 1.7) * 2.2, h * 2.2, 1);
    }
  });

  if (preset !== 'lofi_rain') return null;
  return (
    <>
      <directionalLight ref={ref} position={[26, 48, -12]} color="#d9e6ff" intensity={0} />
      <mesh ref={overlay} visible={false} renderOrder={999} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          ref={overlayMat}
          color="#e6efff"
          transparent
          opacity={0}
          depthTest={false}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </mesh>
    </>
  );
}

// ─── 5. Mist low over the lake ───────────────────────────────────────────────

interface MistPuff { x: number; z: number; y: number; sx: number; sz: number; ph: number }
const MIST_POOLS = new Map<number, MistPuff[]>();

function getMist(count: number): MistPuff[] {
  const cached = MIST_POOLS.get(count);
  if (cached) return cached;
  const rnd = mulberry32(3307);
  const out: MistPuff[] = [];
  for (let i = 0; i < count; i += 1) {
    const ang = rnd() * TAU;
    const r = Math.sqrt(rnd()) * 10.5;
    out.push({
      x: LAKE.x + Math.cos(ang) * r,
      z: LAKE.z + Math.sin(ang) * r,
      y: WATER_LEVEL + 0.55 + rnd() * 1.2,
      sx: 5.5 + rnd() * 4.5,
      sz: 5.5 + rnd() * 4.5,
      ph: rnd() * TAU,
    });
  }
  MIST_POOLS.set(count, out);
  return out;
}

function stepMist(t: number, dt: number, animate: boolean, count: number, mesh: THREE.InstancedMesh): void {
  const puffs = getMist(count);
  for (let i = 0; i < count; i += 1) {
    const p = puffs[i]!;
    if (animate) {
      p.x += Math.sin(t * 0.09 + p.ph) * dt * 0.42;
      p.z += Math.cos(t * 0.07 + p.ph * 1.3) * dt * 0.3;
    }
    const grow = 1 + 0.08 * Math.sin(t * 0.3 + p.ph);
    POS.set(p.x, p.y + Math.sin(t * 0.22 + p.ph) * 0.12, p.z);
    SCL.set(p.sx * grow, p.sz * grow, 1);
    M4.compose(POS, FLAT_Q, SCL);
    mesh.setMatrixAt(i, M4);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

function MistOverLake({ preset, light, animate }: { preset: WeatherPreset; light: boolean; animate: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const tex = useMemo(() => mistTexture(), []);
  const strength = preset === 'misty_morning' ? 1 : preset === 'lofi_rain' ? 0.38 : preset === 'winter_snow' ? 0.32 : 0;
  const count = light ? 4 : 8;

  useFrame(({ clock }, rawDt) => {
    const mesh = ref.current;
    if (!mesh) return;
    stepMist(clock.elapsedTime, animate ? Math.min(rawDt, 0.05) : 0, animate, count, mesh);
    if (mat.current) {
      mat.current.opacity = strength * (0.5 + 0.06 * Math.sin(clock.elapsedTime * 0.35));
    }
  });

  if (strength <= 0 || !tex) return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false} renderOrder={4}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial ref={mat} map={tex} color="#eef5fb" transparent opacity={0.3} depthWrite={false} toneMapped={false} />
    </instancedMesh>
  );
}

// ─── 6. Koi circling in the lake ─────────────────────────────────────────────

interface KoiFish { r: number; speed: number; dir: number; off: number; ph: number; color: number }
const KOI_POOLS = new Map<number, KoiFish[]>();
const KOI_COLORS = [0xff8a3c, 0xffe9d2, 0xe5532c, 0xffb066];

function getKoi(count: number): KoiFish[] {
  const cached = KOI_POOLS.get(count);
  if (cached) return cached;
  const rnd = mulberry32(4421);
  const out: KoiFish[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push({
      r: 2.2 + rnd() * 4.8,
      speed: 0.28 + rnd() * 0.3,
      dir: rnd() > 0.35 ? 1 : -1,
      off: rnd() * TAU,
      ph: rnd() * TAU,
      color: KOI_COLORS[i % KOI_COLORS.length]!,
    });
  }
  KOI_POOLS.set(count, out);
  return out;
}

function stepKoi(t: number, count: number, mesh: THREE.InstancedMesh): void {
  const fish = getKoi(count);
  for (let i = 0; i < count; i += 1) {
    const f = fish[i]!;
    const a = f.off + t * f.speed * f.dir;
    POS.set(LAKE.x + Math.cos(a) * f.r, WATER_Y - 0.02 + Math.sin(t * 2 + f.ph) * 0.025, LAKE.z + Math.sin(a) * f.r);
    EUL.set(0, -(a + f.dir * Math.PI / 2), Math.sin(t * 3 + f.ph) * 0.12);
    Q.setFromEuler(EUL);
    SCL.set(1, 1, 1);
    M4.compose(POS, Q, SCL);
    mesh.setMatrixAt(i, M4);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

function Koi({ light, animate }: { light: boolean; animate: boolean }) {
  const count = light ? 4 : 6;
  const ref = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const fish = getKoi(count);
    for (let i = 0; i < count; i += 1) mesh.setColorAt(i, COL.setHex(fish[i]!.color));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [count]);

  useFrame(({ clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    stepKoi(animate ? clock.elapsedTime : 0, count, mesh);
  });

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false} renderOrder={3}>
      <boxGeometry args={[0.58, 0.11, 0.2]} />
      <meshBasicMaterial color="#ffffff" transparent opacity={0.9} toneMapped={false} />
    </instancedMesh>
  );
}

// ─── 7. Faint mirrored shapes on the lake ────────────────────────────────────

interface LakeMark { x: number; z: number; w: number; d: number; rot: number; color: string; opacity: number; additive: boolean }
const LAKE_MARKS: LakeMark[] = (() => {
  const rnd = mulberry32(5519);
  const out: LakeMark[] = [];
  // Dark tree / pavilion silhouettes near the far shore.
  for (let i = 0; i < 5; i += 1) {
    const ang = -0.4 + (i / 5) * 2.4;
    const r = 5.6 + rnd() * 1.6;
    out.push({
      x: LAKE.x + Math.cos(ang) * r,
      z: LAKE.z + Math.sin(ang) * r,
      w: 0.9 + rnd() * 0.7,
      d: 2.4 + rnd() * 1.6,
      rot: ang + Math.PI / 2,
      color: '#12253b',
      opacity: 0.24,
      additive: false,
    });
  }
  // Warm pavilion lantern streak on the shore side facing the pavilion.
  const dx = BUILDINGS.pavilion.x - LAKE.x;
  const dz = BUILDINGS.pavilion.z - LAKE.z;
  const len = Math.hypot(dx, dz) || 1;
  out.push({
    x: LAKE.x + (dx / len) * 6.4,
    z: LAKE.z + (dz / len) * 6.4,
    w: 1.1,
    d: 3.6,
    rot: Math.atan2(dz, dx) + Math.PI / 2,
    color: '#ffc27a',
    opacity: 0.22,
    additive: true,
  });
  return out;
})();

function LakeReflections({ animate }: { animate: boolean }) {
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const g = group.current;
    if (!g) return;
    g.position.x = animate ? Math.sin(clock.elapsedTime * 0.45) * 0.14 : 0;
  });
  return (
    <group ref={group} name="lake-reflections">
      {LAKE_MARKS.map((m, i) => (
        <mesh key={i} position={[m.x, WATER_Y + 0.025 + i * 0.001, m.z]} rotation={[-Math.PI / 2, 0, m.rot]} renderOrder={3}>
          <planeGeometry args={[m.w, m.d]} />
          <meshBasicMaterial
            color={m.color}
            transparent
            opacity={m.opacity}
            depthWrite={false}
            blending={m.additive ? THREE.AdditiveBlending : THREE.NormalBlending}
            toneMapped={false}
          />
        </mesh>
      ))}
    </group>
  );
}

// ─── 8. Birds crossing the sky in the morning and evening ────────────────────

interface BirdDef { y: number; z: number; speed: number; dir: number; off: number; ph: number; size: number }
const BIRD_DEFS: BirdDef[] = [
  { y: 21, z: -22, speed: 4.2, dir: 1, off: 0, ph: 0.2, size: 1.1 },
  { y: 23.5, z: -30, speed: 4.6, dir: 1, off: 22, ph: 1.4, size: 1.25 },
  { y: 19.5, z: -12, speed: 3.8, dir: -1, off: 48, ph: 2.6, size: 0.95 },
  { y: 25, z: 6, speed: 4.4, dir: 1, off: 88, ph: 3.7, size: 1.2 },
  { y: 22, z: 18, speed: 4.0, dir: -1, off: 20, ph: 4.9, size: 1.05 },
  { y: 26, z: -40, speed: 4.8, dir: 1, off: 65, ph: 5.5, size: 1.3 },
];

function stepBirds(t: number, animate: boolean, count: number, mesh: THREE.InstancedMesh, camQ: THREE.Quaternion): void {
  for (let i = 0; i < count; i += 1) {
    const b = BIRD_DEFS[i % BIRD_DEFS.length]!;
    const span = 150;
    const travelled = ((b.off + (animate ? t * b.speed : 0)) % span);
    const x = (b.dir > 0 ? travelled : span - travelled) - span / 2;
    const flap = 0.4 + Math.abs(Math.sin(t * 6.5 + b.ph)) * (animate ? 0.8 : 0.35);
    POS.set(x, b.y + Math.sin(t * 0.7 + b.ph) * 0.5, b.z);
    SCL.set(b.size, b.size * flap, b.size);
    M4.compose(POS, camQ, SCL);
    mesh.setMatrixAt(i, M4);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

function Birds({ phase, light, animate }: { phase: SimPhase; light: boolean; animate: boolean }) {
  const count = light ? 3 : 6;
  const ref = useRef<THREE.InstancedMesh>(null);
  const tex = useMemo(() => birdTexture(), []);
  const active = phase === 'morning' || phase === 'evening';

  useFrame(({ clock, camera }) => {
    const mesh = ref.current;
    if (!mesh) return;
    stepBirds(clock.elapsedTime, animate, count, mesh, camera.quaternion);
  });

  if (!active || !tex) return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
      <planeGeometry args={[2.4, 1.1]} />
      <meshBasicMaterial map={tex} color="#1b2430" transparent opacity={0.82} alphaTest={0.08} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
    </instancedMesh>
  );
}

// ─── 9. Butterflies in daytime near the Sakura Garden and flowers ────────────

interface ButterflyDef { cx: number; cz: number; r: number; ph: number; speed: number; lift: number }
const BUTTERFLY_SPOTS = [
  { x: -40, z: 22, r: 6.5 },
  { x: -10, z: 10, r: 3.4 },
  { x: 11, z: 15, r: 3.8 },
  { x: -14, z: -8, r: 3.6 },
];
const BUTTERFLY_POOLS = new Map<number, ButterflyDef[]>();
const BUTTERFLY_COLORS = [0xffb8d0, 0xffe58a, 0xb9c8ff, 0xffc59a, 0xd9b8ff];

function getButterflies(count: number): ButterflyDef[] {
  const cached = BUTTERFLY_POOLS.get(count);
  if (cached) return cached;
  const rnd = mulberry32(6631);
  const out: ButterflyDef[] = [];
  for (let i = 0; i < count; i += 1) {
    const spot = BUTTERFLY_SPOTS[i % BUTTERFLY_SPOTS.length]!;
    out.push({
      cx: spot.x + (rnd() * 2 - 1) * 2.4,
      cz: spot.z + (rnd() * 2 - 1) * 2.4,
      r: rnd() * Math.min(spot.r, 3.2),
      ph: rnd() * TAU,
      speed: 0.35 + rnd() * 0.4,
      lift: 0.4 + rnd() * 0.7,
    });
  }
  BUTTERFLY_POOLS.set(count, out);
  return out;
}

function stepButterflies(t: number, animate: boolean, count: number, mesh: THREE.InstancedMesh, camQ: THREE.Quaternion): void {
  const list = getButterflies(count);
  for (let i = 0; i < count; i += 1) {
    const b = list[i]!;
    const tt = animate ? t : 0;
    POS.set(
      b.cx + Math.cos(tt * b.speed + b.ph) * b.r + Math.sin(tt * 2.1 + b.ph) * 0.35,
      3.35 + b.lift + Math.sin(tt * 1.9 + b.ph) * 0.4,
      b.cz + Math.sin(tt * b.speed * 0.85 + b.ph) * b.r + Math.cos(tt * 1.7 + b.ph) * 0.35,
    );
    const flap = 0.35 + Math.abs(Math.sin(tt * 11 + b.ph)) * 0.75;
    SCL.set(0.3 * flap, 0.3, 0.3);
    M4.compose(POS, camQ, SCL);
    mesh.setMatrixAt(i, M4);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

function Butterflies({ phase, season, light, animate }: { phase: SimPhase; season: SimSeason; light: boolean; animate: boolean }) {
  const count = light ? 8 : 20;
  const ref = useRef<THREE.InstancedMesh>(null);
  const tex = useMemo(() => butterflyTexture(), []);
  const active = phase !== 'night' && season !== 'winter';

  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    for (let i = 0; i < count; i += 1) mesh.setColorAt(i, COL.setHex(BUTTERFLY_COLORS[i % BUTTERFLY_COLORS.length]!));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [count]);

  useFrame(({ clock, camera }) => {
    const mesh = ref.current;
    if (!mesh) return;
    stepButterflies(clock.elapsedTime, animate, count, mesh, camera.quaternion);
  });

  if (!active || !tex) return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={tex} color="#ffffff" transparent opacity={0.92} alphaTest={0.12} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
    </instancedMesh>
  );
}

// ─── 10. Warm torii gate glow at night or in breaks ──────────────────────────

const TORII_POSITIONS: Float32Array = (() => {
  const arr = new Float32Array(APPROACH_GATES.length * 3);
  APPROACH_GATES.forEach((g, i) => {
    arr[i * 3] = g.x;
    arr[i * 3 + 1] = 4.6;
    arr[i * 3 + 2] = g.z;
  });
  return arr;
})();

function ToriiGlow({ lanternGlow, breakActive, animate }: { lanternGlow: number; breakActive: boolean; animate: boolean }) {
  const mat = useRef<THREE.PointsMaterial>(null);
  const tex = useMemo(() => softGlowTexture(), []);
  const level = Math.max(lanternGlow * 0.9, breakActive ? 0.55 : 0);

  useFrame(({ clock }) => {
    if (!mat.current) return;
    const pulse = animate ? 0.9 + 0.1 * Math.sin(clock.elapsedTime * 1.5) : 1;
    mat.current.opacity = Math.min(0.75, level * 0.62) * pulse;
  });

  if (level < 0.08 || !tex) return null;
  return (
    <points position={[0, 0, 0]} frustumCulled={false} renderOrder={2}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[TORII_POSITIONS, 3]} />
      </bufferGeometry>
      <pointsMaterial
        ref={mat}
        map={tex}
        color="#ffb85e"
        size={4.6}
        transparent
        opacity={level * 0.5}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        sizeAttenuation
        toneMapped={false}
      />
    </points>
  );
}

// ─── 11. Chimney smoke and campfire sparks ───────────────────────────────────

interface SmokeDef { x0: number; z0: number; y0: number; rise: number; ttl: number; drift: number; ph: number; age: number; size: number }
const SMOKE_POOLS = new Map<number, SmokeDef[]>();
const SMOKE_SOURCES = [
  { x: BUILDINGS.tower.x, y: BUILDINGS.tower.ground + BUILDINGS.tower.h + 1.2, z: BUILDINGS.tower.z, rise: 4.2, size: 0.85 },
  { x: BUILDINGS.workshop.x, y: BUILDINGS.workshop.ground + BUILDINGS.workshop.h + 1.1, z: BUILDINGS.workshop.z, rise: 3.4, size: 0.65 },
  { x: MONUMENT.x, y: 4.2, z: MONUMENT.z, rise: 3.0, size: 0.55 },
];

function getSmoke(count: number): SmokeDef[] {
  const cached = SMOKE_POOLS.get(count);
  if (cached) return cached;
  const rnd = mulberry32(7717);
  const out: SmokeDef[] = [];
  for (let i = 0; i < count; i += 1) {
    const src = SMOKE_SOURCES[i % 2 === 0 ? 0 : i % 3 === 0 ? 1 : 2]!;
    out.push({
      x0: src.x + (rnd() * 2 - 1) * 0.7,
      z0: src.z + (rnd() * 2 - 1) * 0.7,
      y0: src.y,
      rise: src.rise,
      ttl: 4.2 + rnd() * 1.4,
      drift: 0.5 + rnd() * 0.8,
      ph: rnd() * TAU,
      age: rnd() * 5,
      size: src.size * (0.5 + rnd() * 0.4),
    });
  }
  SMOKE_POOLS.set(count, out);
  return out;
}

function respawnSmoke(s: SmokeDef, rnd: () => number): void {
  const src = SMOKE_SOURCES[rnd() < 0.45 ? 0 : rnd() < 0.6 ? 1 : 2]!;
  s.x0 = src.x + (rnd() * 2 - 1) * 0.7;
  s.z0 = src.z + (rnd() * 2 - 1) * 0.7;
  s.y0 = src.y;
  s.rise = src.rise;
  s.ttl = 4.2 + rnd() * 1.4;
  s.drift = 0.5 + rnd() * 0.8;
  s.ph = rnd() * TAU;
  s.size = src.size * (0.5 + rnd() * 0.4);
  s.age = 0;
}

function stepSmoke(dt: number, animate: boolean, t: number, count: number, mesh: THREE.InstancedMesh, camQ: THREE.Quaternion): void {
  const list = getSmoke(count);
  const rnd = mulberry32(Math.floor(t * 13) + 3);
  for (let i = 0; i < count; i += 1) {
    const s = list[i]!;
    if (animate) s.age += dt;
    if (s.age >= s.ttl) respawnSmoke(s, rnd);
    const p = Math.min(1, s.age / s.ttl);
    POS.set(
      s.x0 + s.drift * p * 3.2 + Math.sin(t * 0.8 + s.ph) * 0.25 * p,
      s.y0 + p * s.rise,
      s.z0 + Math.sin(t * 0.6 + s.ph) * 0.35 * p,
    );
    const grow = s.size * (0.5 + p * 1.6);
    const shrink = p > 0.82 ? Math.max(0, (1 - p) / 0.18) : 1;
    SCL.set(grow * shrink, grow * shrink, 1);
    M4.compose(POS, camQ, SCL);
    mesh.setMatrixAt(i, M4);
    const shade = 0.75 + 0.2 * Math.sin(s.ph);
    mesh.setColorAt(i, COL.setRGB(shade, shade * 1.02, shade * 1.06));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

interface SparkDef { x: number; z: number; vx: number; vz: number; vy: number; ttl: number; age: number; ph: number }
const SPARK_POOLS = new Map<number, SparkDef[]>();

function getSparks(count: number): SparkDef[] {
  const cached = SPARK_POOLS.get(count);
  if (cached) return cached;
  const rnd = mulberry32(8821);
  const out: SparkDef[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push({
      x: (rnd() * 2 - 1) * 0.5,
      z: (rnd() * 2 - 1) * 0.5,
      vx: (rnd() * 2 - 1) * 0.5,
      vz: (rnd() * 2 - 1) * 0.5,
      vy: 1.1 + rnd() * 0.9,
      ttl: 0.65 + rnd() * 0.5,
      age: rnd() * 1.2,
      ph: rnd() * TAU,
    });
  }
  SPARK_POOLS.set(count, out);
  return out;
}

function respawnSpark(s: SparkDef, rnd: () => number): void {
  s.x = (rnd() * 2 - 1) * 0.55;
  s.z = (rnd() * 2 - 1) * 0.55;
  s.vx = (rnd() * 2 - 1) * 0.55;
  s.vz = (rnd() * 2 - 1) * 0.55;
  s.vy = 1.1 + rnd() * 0.9;
  s.ttl = 0.65 + rnd() * 0.5;
  s.age = 0;
}

function stepSparks(dt: number, animate: boolean, t: number, count: number, mesh: THREE.InstancedMesh, camQ: THREE.Quaternion): void {
  const list = getSparks(count);
  const rnd = mulberry32(Math.floor(t * 11) + 9);
  for (let i = 0; i < count; i += 1) {
    const s = list[i]!;
    if (animate) s.age += dt;
    if (s.age >= s.ttl) respawnSpark(s, rnd);
    const p = Math.min(1, s.age / s.ttl);
    POS.set(
      MONUMENT.x + s.x + s.vx * s.age + Math.sin(t * 5 + s.ph) * 0.12,
      3.85 + s.vy * s.age - 0.55 * s.age * s.age,
      MONUMENT.z + s.z + s.vz * s.age,
    );
    const size = 0.22 * (1 - p * 0.6);
    SCL.set(size, size, size);
    M4.compose(POS, camQ, SCL);
    mesh.setMatrixAt(i, M4);
    COL.setRGB(1, 0.72 - p * 0.35, 0.32 - p * 0.25).multiplyScalar((1 - p) * 1.4);
    mesh.setColorAt(i, COL);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function SmokeAndSparks({ light, animate, breakActive }: { light: boolean; animate: boolean; breakActive: boolean }) {
  const smokeCount = light ? 8 : 16;
  const sparkCount = light ? 5 : 10;
  const smokeRef = useRef<THREE.InstancedMesh>(null);
  const sparkRef = useRef<THREE.InstancedMesh>(null);
  const smokeTex = useMemo(() => smokeTexture(), []);
  const glowTex = useMemo(() => softGlowTexture(), []);

  useFrame(({ clock, camera }, rawDt) => {
    const dt = animate ? Math.min(rawDt, 0.05) : 0;
    const t = clock.elapsedTime;
    if (smokeRef.current) stepSmoke(dt, animate, t, smokeCount, smokeRef.current, camera.quaternion);
    if (sparkRef.current) stepSparks(dt, animate, t, sparkCount, sparkRef.current, camera.quaternion);
  });

  if (!smokeTex) return null;
  return (
    <group name="smoke-sparks">
      <instancedMesh ref={smokeRef} args={[undefined, undefined, smokeCount]} frustumCulled={false} renderOrder={3}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={smokeTex} color="#ffffff" transparent opacity={0.55} depthWrite={false} toneMapped={false} />
      </instancedMesh>
      {breakActive && glowTex && (
        <instancedMesh ref={sparkRef} args={[undefined, undefined, sparkCount]} frustumCulled={false} renderOrder={4}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial map={glowTex} color="#ffffff" transparent opacity={1} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </instancedMesh>
      )}
    </group>
  );
}

// ─── 12. Morning dew sparkle on the grass ────────────────────────────────────

interface DewDef { ox: number; oz: number; y: number; age: number; ttl: number; ph: number }
const DEW_POOLS = new Map<number, DewDef[]>();

function getDew(count: number): DewDef[] {
  const cached = DEW_POOLS.get(count);
  if (cached) return cached;
  const rnd = mulberry32(9931);
  const out: DewDef[] = [];
  for (let i = 0; i < count; i += 1) {
    const ang = rnd() * TAU;
    const r = 1.5 + rnd() * 7.5;
    out.push({ ox: Math.cos(ang) * r, oz: Math.sin(ang) * r, y: 3.32 + rnd() * 0.25, age: rnd() * 2.4, ttl: 1.6 + rnd() * 1.4, ph: rnd() * TAU });
  }
  DEW_POOLS.set(count, out);
  return out;
}

function respawnDew(d: DewDef, rnd: () => number): void {
  const ang = rnd() * TAU;
  const r = 1.5 + rnd() * 8.5;
  d.ox = Math.cos(ang) * r;
  d.oz = Math.sin(ang) * r;
  d.y = 3.32 + rnd() * 0.25;
  d.age = 0;
  d.ttl = 1.6 + rnd() * 1.4;
  d.ph = rnd() * TAU;
}

function stepDew(dt: number, animate: boolean, t: number, count: number, mesh: THREE.InstancedMesh): void {
  const list = getDew(count);
  const rnd = mulberry32(Math.floor(t * 9) + 23);
  for (let i = 0; i < count; i += 1) {
    const d = list[i]!;
    if (animate) d.age += dt;
    if (d.age >= d.ttl) respawnDew(d, rnd);
    const p = Math.min(1, d.age / d.ttl);
    const twinkle = Math.sin(p * Math.PI);
    POS.set(playerRef.x + d.ox, d.y, playerRef.z + d.oz);
    const size = 0.06 + twinkle * 0.1;
    SCL.set(size, size, 1);
    M4.compose(POS, FLAT_Q, SCL);
    mesh.setMatrixAt(i, M4);
    COL.setRGB(0.75 * twinkle, 0.9 * twinkle, 1.0 * twinkle);
    mesh.setColorAt(i, COL);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function DewSparkles({ phase, light, animate }: { phase: SimPhase; light: boolean; animate: boolean }) {
  const count = light ? 9 : 24;
  const ref = useRef<THREE.InstancedMesh>(null);
  useFrame(({ clock }, rawDt) => {
    const mesh = ref.current;
    if (!mesh) return;
    stepDew(animate ? Math.min(rawDt, 0.05) : 0, animate, clock.elapsedTime, count, mesh);
  });
  if (phase !== 'morning') return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false} renderOrder={2}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial color="#ffffff" transparent opacity={0.9} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </instancedMesh>
  );
}

// ─── 13. Footstep dust and snow footprints ───────────────────────────────────

interface PrintDef { x: number; z: number; yaw: number; age: number; ttl: number }
interface DustDef { x: number; z: number; age: number; ttl: number; yaw: number }
const PRINTS = new Map<number, PrintDef[]>();
const DUSTS = new Map<number, DustDef[]>();

function getPrints(count: number): PrintDef[] {
  const cached = PRINTS.get(count);
  if (cached) return cached;
  const out: PrintDef[] = Array.from({ length: count }, () => ({ x: 0, z: 0, yaw: 0, age: 99, ttl: 7 }));
  PRINTS.set(count, out);
  return out;
}

function getDusts(count: number): DustDef[] {
  const cached = DUSTS.get(count);
  if (cached) return cached;
  const out: DustDef[] = Array.from({ length: count }, () => ({ x: 0, z: 0, age: 99, ttl: 0.45, yaw: 0 }));
  DUSTS.set(count, out);
  return out;
}

function Footsteps({ preset, light, animate }: { preset: WeatherPreset; light: boolean; animate: boolean }) {
  const printCount = light ? 14 : 28;
  const dustCount = light ? 6 : 10;
  const printsRef = useRef<THREE.InstancedMesh>(null);
  const dustRef = useRef<THREE.InstancedMesh>(null);
  const printIdx = useRef(0);
  const dustIdx = useRef(0);
  const acc = useRef(0);
  const footTex = useMemo(() => footTexture(), []);
  const glowTex = useMemo(() => softGlowTexture(), []);

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const t = clock.elapsedTime;
    const snow = preset === 'winter_snow';
    const prints = getPrints(printCount);
    const dust = getDusts(dustCount);

    if (animate && playerRef.moving) {
      acc.current += dt;
      if (acc.current >= 0.26) {
        acc.current = 0;
        if (snow) {
          const p = prints[printIdx.current % printCount]!;
          printIdx.current += 1;
          p.x = playerRef.x; p.z = playerRef.z; p.yaw = playerRef.yaw + Math.PI; p.age = 0; p.ttl = 7;
        } else {
          const d = dust[dustIdx.current % dustCount]!;
          dustIdx.current += 1;
          d.x = playerRef.x; d.z = playerRef.z; d.age = 0; d.ttl = 0.45; d.yaw = playerRef.yaw;
        }
      }
    } else {
      acc.current = 0.2;
    }

    // Snow prints: dark oval marks that fade out.
    const pm = printsRef.current;
    if (pm) {
      for (let i = 0; i < printCount; i += 1) {
        const p = prints[i]!;
        if (animate && p.age < 99) p.age += dt;
        const alive = snow && p.age < p.ttl;
        const fade = alive ? Math.min(1, (p.ttl - p.age) / 1.2) : 0;
        POS.set(p.x, GROUND_Y + 0.005, p.z);
        EUL.set(0, p.yaw, 0);
        Q.setFromEuler(EUL);
        SCL.set(0.34 * fade, 0.46 * fade, 1);
        // Compose flat + yaw: use flat quaternion multiplied by yaw.
        Q.multiply(FLAT_Q);
        M4.compose(POS, Q, SCL);
        pm.setMatrixAt(i, M4);
      }
      pm.instanceMatrix.needsUpdate = true;
    }

    // Walking dust puffs on non-snow days.
    const dm = dustRef.current;
    if (dm) {
      for (let i = 0; i < dustCount; i += 1) {
        const d = dust[i]!;
        if (animate && d.age < 99) d.age += dt;
        const alive = !snow && d.age < d.ttl;
        const p = alive ? d.age / d.ttl : 1;
        const fade = alive ? (1 - p) * 0.5 : 0;
        POS.set(d.x, GROUND_Y + 0.01, d.z);
        const s = 0.14 + p * 0.3;
        SCL.set(s, s, 1);
        M4.compose(POS, FLAT_Q, SCL);
        dm.setMatrixAt(i, M4);
        COL.setRGB(0.82 * fade, 0.8 * fade, 0.74 * fade);
        dm.setColorAt(i, COL);
      }
      dm.instanceMatrix.needsUpdate = true;
      if (dm.instanceColor) dm.instanceColor.needsUpdate = true;
    }
  });

  if (!footTex || !glowTex) return null;
  return (
    <group name="footsteps">
      <instancedMesh ref={printsRef} args={[undefined, undefined, printCount]} frustumCulled={false} renderOrder={1}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={footTex} color="#1c2a3e" transparent opacity={0.5} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={dustRef} args={[undefined, undefined, dustCount]} frustumCulled={false} renderOrder={2}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={glowTex} color="#ffffff" transparent opacity={0.8} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

// ─── 14. Focus aurora while a focus timer runs ───────────────────────────────

function FocusAurora({ focusActive, streak, light, animate }: {
  focusActive: boolean; streak: number; light: boolean; animate: boolean;
}) {
  const count = light ? 2 : 3;
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const tex = useMemo(() => auroraTexture(), []);
  const intensity = 0.55 + Math.min(1, streak / 14) * 0.75;

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    for (let i = 0; i < count; i += 1) {
      const mesh = refs.current[i];
      if (!mesh) continue;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = intensity * (animate ? 0.1 + 0.03 * Math.sin(t * 0.6 + i * 1.7) : 0.1);
      mesh.position.x = -20 + i * 20 + (animate ? Math.sin(t * 0.22 + i * 1.3) * 4 : 0);
    }
  });

  if (!focusActive || !tex) return null;
  return (
    <group name="focus-aurora">
      {Array.from({ length: count }, (_, i) => (
        <mesh
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          position={[-20 + i * 20, 29 + i * 2.2, -60 - i * 3]}
        >
          <planeGeometry args={[64, 8]} />
          <meshBasicMaterial
            map={tex}
            color={i === 0 ? '#7dffc4' : i === 1 ? '#7fd8ff' : '#c99bff'}
            transparent
            opacity={0}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
    </group>
  );
}

// ─── 15. Sky lanterns rising over the pavilion in breaks ─────────────────────

interface SkyLanternDef { x0: number; z0: number; age: number; ttl: number; ph: number; drift: number; speed: number }
const SKY_LANTERN_POOLS = new Map<number, SkyLanternDef[]>();

function getSkyLanterns(count: number): SkyLanternDef[] {
  const cached = SKY_LANTERN_POOLS.get(count);
  if (cached) return cached;
  const rnd = mulberry32(1117);
  const out: SkyLanternDef[] = [];
  for (let i = 0; i < count; i += 1) {
    const ang = rnd() * TAU;
    const r = 3 + rnd() * 8;
    out.push({
      x0: BUILDINGS.pavilion.x + Math.cos(ang) * r,
      z0: BUILDINGS.pavilion.z + Math.sin(ang) * r,
      age: rnd() * 20,
      ttl: 18 + rnd() * 6,
      ph: rnd() * TAU,
      drift: (rnd() * 2 - 1) * 6,
      speed: 19 + rnd() * 6,
    });
  }
  SKY_LANTERN_POOLS.set(count, out);
  return out;
}

function respawnSkyLantern(s: SkyLanternDef, rnd: () => number): void {
  const ang = rnd() * TAU;
  const r = 3 + rnd() * 8;
  s.x0 = BUILDINGS.pavilion.x + Math.cos(ang) * r;
  s.z0 = BUILDINGS.pavilion.z + Math.sin(ang) * r;
  s.age = 0;
  s.ttl = 18 + rnd() * 6;
  s.ph = rnd() * TAU;
  s.drift = (rnd() * 2 - 1) * 6;
  s.speed = 19 + rnd() * 6;
}

function stepSkyLanterns(dt: number, animate: boolean, t: number, count: number, mesh: THREE.InstancedMesh): void {
  const list = getSkyLanterns(count);
  const rnd = mulberry32(Math.floor(t * 7) + 31);
  for (let i = 0; i < count; i += 1) {
    const s = list[i]!;
    if (animate) s.age += dt;
    if (s.age >= s.ttl) respawnSkyLantern(s, rnd);
    const p = Math.min(1, s.age / s.ttl);
    POS.set(
      s.x0 + s.drift * p + (animate ? Math.sin(t * 0.3 + s.ph) * 1.4 : 0),
      7.5 + p * s.speed,
      s.z0 + (animate ? Math.cos(t * 0.24 + s.ph) * 1.1 : 0),
    );
    const fade = Math.min(1, p / 0.08) * Math.min(1, (1 - p) / 0.15);
    const size = 0.34 + 0.05 * Math.sin(t * 2 + s.ph);
    SCL.set(size, size * 1.15, size);
    Q.identity();
    M4.compose(POS, Q, SCL);
    mesh.setMatrixAt(i, M4);
    COL.setRGB(1.0 * fade, 0.7 * fade, 0.38 * fade);
    mesh.setColorAt(i, COL);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function SkyLanterns({ breakActive, light, animate }: { breakActive: boolean; light: boolean; animate: boolean }) {
  const count = light ? 5 : 10;
  const ref = useRef<THREE.InstancedMesh>(null);
  useFrame(({ clock }, rawDt) => {
    const mesh = ref.current;
    if (!mesh) return;
    stepSkyLanterns(animate ? Math.min(rawDt, 0.05) : 0, animate, clock.elapsedTime, count, mesh);
  });
  if (!breakActive) return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false} renderOrder={4}>
      <sphereGeometry args={[1, 8, 6]} />
      <meshBasicMaterial color="#ffffff" transparent opacity={0.95} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </instancedMesh>
  );
}

// ─── 16. Warm library glow at the study building during focus ────────────────

function LibraryGlow({ focusActive, nearBuilding, animate }: {
  focusActive: boolean; nearBuilding: BuildingId | null; animate: boolean;
}) {
  const mat = useRef<THREE.PointsMaterial>(null);
  const lightRef = useRef<THREE.PointLight>(null);
  const tex = useMemo(() => softGlowTexture(), []);
  const pos = useMemo(() => new Float32Array([0, 0, 0]), []);

  useFrame(({ clock }) => {
    const pulse = animate ? 0.85 + 0.15 * Math.sin(clock.elapsedTime * 1.8) : 1;
    if (mat.current) mat.current.opacity = 0.5 * pulse;
    if (lightRef.current) lightRef.current.intensity = 2.4 * pulse;
  });

  if (!focusActive || !nearBuilding || !tex) return null;
  const b = BUILDINGS[nearBuilding];
  return (
    <group name="library-glow">
      <points position={[b.door.x, 5.0, b.door.z]} frustumCulled={false} renderOrder={3}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[pos, 3]} />
        </bufferGeometry>
        <pointsMaterial
          ref={mat}
          map={tex}
          color="#ffb45c"
          size={7.5}
          transparent
          opacity={0.5}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          sizeAttenuation
          toneMapped={false}
        />
      </points>
      <pointLight position={[b.door.x, 4.4, b.door.z]} color="#ffb45c" intensity={2.4} distance={13} decay={2} ref={lightRef} />
    </group>
  );
}

// ─── 17. Warm golden hour sweep when a focus block finishes ──────────────────

function GoldenHour({ focusActive, pressSounds }: { focusActive: boolean; pressSounds: boolean }) {
  const prev = useRef(focusActive);
  const startedAt = useRef(-1);
  const lightRef = useRef<THREE.DirectionalLight>(null);

  useEffect(() => {
    if (prev.current && !focusActive) {
      startedAt.current = performance.now();
      if (pressSounds) clickTone('success');
    }
    prev.current = focusActive;
  }, [focusActive, pressSounds]);

  useFrame(() => {
    const l = lightRef.current;
    if (!l) return;
    if (startedAt.current < 0) { l.intensity = 0; return; }
    const e = (performance.now() - startedAt.current) / 1000;
    if (e >= 9) { startedAt.current = -1; l.intensity = 0; return; }
    const rise = Math.min(1, e / 1.2);
    const fall = e > 3 ? Math.max(0, 1 - (e - 3) / 6) : 1;
    l.intensity = 1.9 * rise * fall;
  });

  return <directionalLight ref={lightRef} position={[18, 12, 8]} color="#ffb066" intensity={0} />;
}

// ─── 18. Seasonal party petal shower for long streaks ────────────────────────

interface PartyPetal { x: number; z: number; y0: number; vy: number; ph: number; spin: number; age: number; ttl: number }
const PARTY_POOLS = new Map<number, PartyPetal[]>();

function getPartyPetals(count: number): PartyPetal[] {
  const cached = PARTY_POOLS.get(count);
  if (cached) return cached;
  const rnd = mulberry32(1213);
  const out: PartyPetal[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push({
      x: (rnd() * 2 - 1) * 14,
      z: (rnd() * 2 - 1) * 14,
      y0: 9 + rnd() * 5,
      vy: 1.5 + rnd() * 1.1,
      ph: rnd() * TAU,
      spin: 1.2 + rnd() * 2.2,
      age: rnd() * 6,
      ttl: 5.5 + rnd() * 1.5,
    });
  }
  PARTY_POOLS.set(count, out);
  return out;
}

function respawnPartyPetal(p: PartyPetal, rnd: () => number): void {
  p.x = (rnd() * 2 - 1) * 14;
  p.z = (rnd() * 2 - 1) * 14;
  p.y0 = 9 + rnd() * 5;
  p.vy = 1.5 + rnd() * 1.1;
  p.ph = rnd() * TAU;
  p.spin = 1.2 + rnd() * 2.2;
  p.age = 0;
  p.ttl = 5.5 + rnd() * 1.5;
}

function stepPartyPetals(dt: number, t: number, count: number, mesh: THREE.InstancedMesh): void {
  const list = getPartyPetals(count);
  const rnd = mulberry32(Math.floor(t * 5) + 37);
  for (let i = 0; i < count; i += 1) {
    const p = list[i]!;
    p.age += dt;
    if (p.age >= p.ttl) respawnPartyPetal(p, rnd);
    const k = Math.min(1, p.age / p.ttl);
    POS.set(
      p.x + Math.sin(t * 1.3 + p.ph) * 1.8,
      p.y0 - k * (p.y0 - 3.2),
      p.z + Math.cos(t * 1.1 + p.ph) * 1.4,
    );
    EUL.set(t * p.spin + p.ph, t * p.spin * 0.7 + p.ph, Math.sin(t * 2 + p.ph) * 0.8);
    Q.setFromEuler(EUL);
    SCL.set(0.24, 0.24, 0.24);
    M4.compose(POS, Q, SCL);
    mesh.setMatrixAt(i, M4);
    const pink = 0.85 + 0.15 * Math.sin(p.ph);
    mesh.setColorAt(i, COL.setRGB(1, pink, pink + 0.08));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function PetalShower({ light, animate }: { light: boolean; animate: boolean }) {
  const count = light ? 26 : 80;
  const ref = useRef<THREE.InstancedMesh>(null);
  const endAt = useRef(0);
  const tex = useMemo(() => petalTexture(), []);
  useFrame(({ clock }, rawDt) => {
    const mesh = ref.current;
    if (!mesh) return;
    const now = performance.now();
    if (endAt.current === 0) endAt.current = now + 9000;
    if (now > endAt.current) { mesh.visible = false; return; }
    mesh.visible = true;
    if (!animate) return;
    stepPartyPetals(Math.min(rawDt, 0.05), clock.elapsedTime, count, mesh);
  });
  if (!tex) return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, Math.max(1, count)]} frustumCulled={false}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={tex} color="#ffffff" transparent opacity={0.92} alphaTest={0.08} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
    </instancedMesh>
  );
}

function SeasonalParty({ streak, season, light, animate }: {
  streak: number; season: SimSeason; light: boolean; animate: boolean;
}) {
  // Shows for a few seconds on world entry when the study streak is long.
  if (streak < 7 || !animate || season === 'winter') return null;
  return <PetalShower light={light} animate={animate} />;
}

// ─── Root export ─────────────────────────────────────────────────────────────

export interface AmbientEffectsProps {
  preset: WeatherPreset;
  phase: SimPhase;
  season: SimSeason;
  light: boolean;
  animate: boolean;
  lanternGlow: number;
  breakActive: boolean;
  focusActive: boolean;
  streak: number;
  pressSounds: boolean;
  nearBuilding: BuildingId | null;
}

export default function AmbientEffects({
  preset, phase, season, light, animate, lanternGlow, breakActive, focusActive, streak, pressSounds, nearBuilding,
}: AmbientEffectsProps) {
  return (
    <group name="ambient-effects">
      <ShootingStars animate={animate} light={light} />
      <CloudShadows preset={preset} light={light} animate={animate} />
      <Rainbow preset={preset} animate={animate} />
      <Lightning preset={preset} animate={animate} />
      <MistOverLake preset={preset} light={light} animate={animate} />
      <Koi light={light} animate={animate} />
      <LakeReflections animate={animate} />
      <Birds phase={phase} light={light} animate={animate} />
      <Butterflies phase={phase} season={season} light={light} animate={animate} />
      <ToriiGlow lanternGlow={lanternGlow} breakActive={breakActive} animate={animate} />
      <SmokeAndSparks light={light} animate={animate} breakActive={breakActive} />
      <DewSparkles phase={phase} light={light} animate={animate} />
      <Footsteps preset={preset} light={light} animate={animate} />
      <FocusAurora focusActive={focusActive} streak={streak} light={light} animate={animate} />
      <SkyLanterns breakActive={breakActive} light={light} animate={animate} />
      <LibraryGlow focusActive={focusActive} nearBuilding={nearBuilding} animate={animate} />
      <GoldenHour focusActive={focusActive} pressSounds={pressSounds} />
      <SeasonalParty streak={streak} season={season} light={light} animate={animate} />
    </group>
  );
}
