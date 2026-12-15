'use client';

// ─── Voxel scene: meshing, sky, water, billboards ─────────────────────────────
// Everything static-ish in the campus. Blocks render as one InstancedMesh per
// texture id (≈15 draw calls for the whole island), so a laptop GPU barely
// notices the world. Dynamic pieces (player, peers, particles) live elsewhere.

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { seasonVoxelTexture, voxelTexture, type VoxelSeason, type VoxelTextureId } from './voxel-textures';
import type { SimPhase } from '@/lib/nexus/sim-engine';
import { LANTERN_DAY_COLOR, LANTERN_NIGHT_COLOR, SEASON_PALETTES, skyColorFor } from './island-look';
import type { VoxelBlock, WorldGeometry } from './voxel-world';
import { BUILDINGS, MONUMENT, PORTAL, SPIRIT_TREE, WATER_LEVEL, WORLD_HALF } from './world-layout';
import { APPROACH_GATES } from './sakura-roads';
import { useIsland, pomoRemainingMs } from '@/lib/nexus/island-store';
import { useNexus } from '@/lib/nexus/store';
import { pad2 } from '@/lib/nexus/utils';

const GLOW_TYPES = new Set<VoxelTextureId>(['lantern', 'crystal', 'portal', 'gold', 'emerald', 'copper']);

// Mutable render resources live at module scope: the React Compiler treats
// anything returned by a hook as frozen, while these singletons are animated
// every frame by design (one water plane, one clock billboard per canvas).

let waterTexture: THREE.CanvasTexture | null = null;
function getWaterTexture(): THREE.CanvasTexture {
  if (waterTexture) return waterTexture;
  const t = voxelTexture('water');
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(24, 24);
  waterTexture = t;
  return t;
}

// ─── One instanced draw call per block type ───────────────────────────────────

const SEASONAL_BLOCKS = new Set<VoxelTextureId>(['leaves', 'sakura', 'grass_top', 'grass_side']);

function materialFor(t: VoxelTextureId, season: VoxelSeason, lanternGlow: number): THREE.Material {
  if (t === 'lantern') {
    // Lanterns sit dim and warm by day, then shine bright at evening and night.
    const color = new THREE.Color(LANTERN_DAY_COLOR).lerp(new THREE.Color(LANTERN_NIGHT_COLOR), lanternGlow);
    return new THREE.MeshBasicMaterial({ map: voxelTexture('lantern'), color, toneMapped: false });
  }
  if (t === 'glass') {
    return new THREE.MeshLambertMaterial({ map: voxelTexture('glass'), transparent: true, opacity: 0.62, depthWrite: false });
  }
  const map = SEASONAL_BLOCKS.has(t) ? seasonVoxelTexture(t, season) : voxelTexture(t);
  if (t === 'leaves' || t === 'sakura') {
    return new THREE.MeshLambertMaterial({ map, transparent: true, alphaTest: 0.45 });
  }
  if (GLOW_TYPES.has(t)) {
    // Unlit "emissive" blocks: portal pads, tier-3/4 accents.
    return new THREE.MeshBasicMaterial({ map });
  }
  return new THREE.MeshLambertMaterial({ map });
}

export function BlockField({ blocks, tex, season, lanternGlow }: { blocks: VoxelBlock[]; tex: VoxelTextureId; season: VoxelSeason; lanternGlow: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const material = useMemo(() => materialFor(tex, season, lanternGlow), [tex, season, lanternGlow]);
  const count = Math.max(1, blocks.length);

  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    blocks.forEach((b, i) => {
      m.makeTranslation(b.x + 0.5, b.y + 0.5, b.z + 0.5);
      mesh.setMatrixAt(i, m);
    });
    mesh.count = blocks.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [blocks]);

  useEffect(() => () => material.dispose(), [material]);

  return (
    <instancedMesh key={count} ref={ref} args={[undefined, undefined, count]} frustumCulled={false} castShadow={false} receiveShadow={false}>
      <boxGeometry args={[1, 1, 1]} />
      <primitive object={material} attach="material" />
    </instancedMesh>
  );
}

/** Small decorative cubes (torch flames) at half scale. */
export function TorchField({ points, lanternGlow }: { points: { x: number; y: number; z: number }[]; lanternGlow: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const count = Math.max(1, points.length);
  const color = useMemo(
    () => new THREE.Color('#b39262').lerp(new THREE.Color('#ffe2a4'), lanternGlow),
    [lanternGlow],
  );
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    points.forEach((p, i) => {
      m.makeScale(0.4, 0.4, 0.4);
      m.setPosition(p.x + 0.5, p.y + 0.45, p.z + 0.5);
      mesh.setMatrixAt(i, m);
    });
    mesh.count = points.length;
    mesh.instanceMatrix.needsUpdate = true;
  }, [points]);
  return (
    <instancedMesh key={count} ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial map={voxelTexture('lantern')} color={color} toneMapped={false} />
    </instancedMesh>
  );
}

// Soft additive halo sprite for lit lanterns and torches (no new point lights).
let glowTexture: THREE.CanvasTexture | null = null;
function getGlowTexture(): THREE.CanvasTexture {
  if (glowTexture) return glowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,226,164,1)');
  grad.addColorStop(0.35, 'rgba(255,192,112,0.55)');
  grad.addColorStop(1, 'rgba(255,168,80,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  glowTexture = tex;
  return tex;
}

/** Warm point-cloud halos over every lantern and torch; fades in at dusk. */
export function LanternGlow({ lanterns, torches, glow }: {
  lanterns: { x: number; y: number; z: number }[];
  torches: { x: number; y: number; z: number }[];
  glow: number;
}) {
  const mat = useRef<THREE.PointsMaterial>(null);
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const count = lanterns.length + torches.length;
  const positions = useMemo(() => {
    const arr = new Float32Array(Math.max(1, count) * 3);
    let i = 0;
    for (const p of [...lanterns, ...torches]) {
      arr[i * 3] = p.x + 0.5;
      arr[i * 3 + 1] = p.y + 0.55;
      arr[i * 3 + 2] = p.z + 0.5;
      i += 1;
    }
    return arr;
  }, [lanterns, torches, count]);

  useFrame((state) => {
    if (!mat.current) return;
    const pulse = reduce3d ? 1 : 0.88 + Math.sin(state.clock.elapsedTime * 2.2) * 0.12;
    mat.current.opacity = glow * 0.85 * pulse;
  });

  if (count === 0) return null;
  return (
    <points frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        ref={mat}
        map={getGlowTexture()}
        color="#ffd48a"
        size={3.6}
        sizeAttenuation
        transparent
        opacity={glow * 0.85}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </points>
  );
}

/** All static blocks of the world, batched by texture. */
export function WorldBlocks({ world, season, lanternGlow }: { world: WorldGeometry; season: VoxelSeason; lanternGlow: number }) {
  const fields = useMemo(() => {
    const out: { tex: VoxelTextureId; blocks: VoxelBlock[] }[] = [];
    world.byType.forEach((blocks, tex) => out.push({ tex, blocks }));
    return out;
  }, [world]);
  return (
    <>
      {fields.map((f) => (
        <BlockField key={f.tex} tex={f.tex} blocks={f.blocks} season={season} lanternGlow={lanternGlow} />
      ))}
      <TorchField points={world.torches} lanternGlow={lanternGlow} />
      <LanternGlow lanterns={world.lanterns} torches={world.torches} glow={lanternGlow} />
    </>
  );
}

// ─── Water ────────────────────────────────────────────────────────────────────

export function Water() {
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame((_, dt) => {
    const tex = getWaterTexture();
    tex.offset.y += dt * 0.015;
    tex.offset.x += Math.sin(performance.now() / 6000) * dt * 0.006;
    if (mat.current) mat.current.opacity = 0.52 + Math.sin(performance.now() / 2400) * 0.05;
  });
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, WATER_LEVEL + 0.02, 0]}>
      <planeGeometry args={[WORLD_HALF * 2 + 24, WORLD_HALF * 2 + 24]} />
      <meshBasicMaterial ref={mat} map={getWaterTexture()} transparent opacity={0.55} depthWrite={false} />
    </mesh>
  );
}

// ─── Sky, sun and phase lighting ──────────────────────────────────────────────

export type CampusPhase = 'idle' | 'focus' | 'break' | 'longBreak';

const DAY_SKY = new THREE.Color('#8fc3ea');
const NIGHT_SKY = new THREE.Color('#0b1322');
const BREAK_SKY = new THREE.Color('#3d2431');
const STAR_GEO_POINTS = 240;

export function CampusSky({ phase, season, simPhase }: { phase: CampusPhase; season: VoxelSeason; simPhase: SimPhase }) {
  const dir = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const stars = useRef<THREE.Points>(null);

  const starPositions = useMemo(() => {
    const arr = new Float32Array(STAR_GEO_POINTS * 3);
    for (let i = 0; i < STAR_GEO_POINTS; i += 1) {
      // Upper hemisphere at radius 90 (inside the far plane, outside the fog band start).
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.45;
      const r = 90;
      arr[i * 3] = Math.cos(theta) * Math.sin(phi + 0.05) * r;
      arr[i * 3 + 1] = Math.cos(phi) * r * 0.9 + 12;
      arr[i * 3 + 2] = Math.sin(theta) * Math.sin(phi + 0.05) * r;
    }
    return arr;
  }, []);

  const isBreak = phase === 'break' || phase === 'longBreak';
  const isEvening = simPhase === 'evening';
  const isNight = simPhase === 'night';
  const palette = SEASON_PALETTES[season];
  const skyHex = skyColorFor(season, simPhase, isBreak);

  useFrame(() => {
    // Sun arc follows the local clock; evening drops it low and warm.
    const now = new Date();
    const hour = now.getHours() + now.getMinutes() / 60;
    const ang = isBreak ? 0.22
      : isEvening ? 0.26
      : isNight ? 1.15
      : THREE.MathUtils.clamp(((hour - 6) / 12) * Math.PI, 0.22, Math.PI - 0.22);
    if (dir.current) {
      dir.current.position.set(Math.cos(ang) * 60, Math.max(6, Math.sin(ang) * 70), 24);
      dir.current.intensity = isBreak ? 0.85
        : isNight ? 0.3
        : isEvening ? 0.95
        : season === 'winter' ? 1.32
        : season === 'autumn' ? 1.2
        : 1.25;
      dir.current.color.set(
        isBreak ? '#ffb066'
          : isNight ? '#8fb0ff'
          : isEvening ? (season === 'winter' ? '#ffc2a8' : '#ffb36b')
          : season === 'autumn' ? '#ffd9a0'
          : season === 'winter' ? '#eef4ff'
          : '#fff4e0',
      );
    }
    if (hemi.current) {
      hemi.current.color.set(palette.ambient.sky);
      hemi.current.groundColor.set(palette.ambient.ground);
      hemi.current.intensity = isBreak ? 0.55 : isNight ? 0.34 : isEvening ? 0.58 : 0.78;
    }
    if (stars.current) {
      stars.current.visible = isNight || isEvening || isBreak;
      (stars.current.material as THREE.PointsMaterial).opacity = isBreak ? 0.4 : isNight ? 0.9 : 0.35;
    }
  });

  return (
    <>
      {/* Declarative scene background + fog — season + sim-phase palette. */}
      <color attach="background" args={[skyHex]} />
      <fog attach="fog" args={[skyHex, 48, 95]} />
      <hemisphereLight ref={hemi} args={[palette.ambient.sky, palette.ambient.ground, 0.75]} />
      <directionalLight ref={dir} position={[40, 60, 24]} intensity={1.2} />
      <points ref={stars}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[starPositions, 3]} />
        </bufferGeometry>
        <pointsMaterial color="#dfe9ff" size={0.7} sizeAttenuation transparent opacity={0.9} depthWrite={false} />
      </points>
    </>
  );
}

// ─── Pomodoro clock billboard on the tower ────────────────────────────────────

/** Module singleton: the billboard canvas is redrawn every second by design. */
let clockBoard: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture } | null = null;
function getClockBoard() {
  if (clockBoard) return clockBoard;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  clockBoard = { canvas, ctx: ctx!, tex };
  return clockBoard;
}

export function ClockBillboard() {
  const pomo = useIsland((s) => s.pomo);
  const board = getClockBoard();
  const lastText = useRef('');

  useEffect(() => {
    const draw = () => {
      const { ctx, tex } = getClockBoard();
      const now = Date.now();
      const remaining = pomoRemainingMs(pomo, now);
      const phaseLabel = pomo.phase === 'focus' ? 'FOCUS'
        : pomo.phase === 'longBreak' ? 'LONG BREAK'
        : pomo.phase === 'break' ? '5-MIN BREAK' : 'READY';
      const mm = Math.floor(remaining / 60000);
      const ss = Math.floor((remaining % 60000) / 1000);
      const text = `${pad2(mm)}:${pad2(ss)}`;
      const sig = `${text}|${phaseLabel}`;
      if (sig === lastText.current) return;
      lastText.current = sig;

      ctx.fillStyle = '#0c0f14';
      ctx.fillRect(0, 0, 256, 128);
      ctx.strokeStyle = pomo.phase === 'focus' ? '#7cffb2' : pomo.phase === 'idle' ? '#8a93a6' : '#ffc46b';
      ctx.lineWidth = 6;
      ctx.strokeRect(6, 6, 244, 116);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#eef4ff';
      ctx.font = '700 56px ui-monospace, "IBM Plex Mono", Menlo, monospace';
      ctx.fillText(text, 128, 56);
      ctx.fillStyle = pomo.phase === 'focus' ? '#7cffb2' : '#ffc46b';
      ctx.font = '600 22px ui-monospace, "IBM Plex Mono", Menlo, monospace';
      ctx.fillText(phaseLabel, 128, 100);
      tex.needsUpdate = true;
    };
    draw();
    const id = window.setInterval(draw, 500);
    return () => window.clearInterval(id);
  }, [pomo]);

  const tower = BUILDINGS.tower;
  const zFace = tower.z + Math.floor(tower.d / 2) + 1.06; // outer south wall face
  return (
    <group position={[tower.x, tower.ground + 6.5, zFace]}>
      <mesh>
        <planeGeometry args={[4.2, 2.1]} />
        <meshBasicMaterial map={board.tex} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0, -0.06]}>
        <planeGeometry args={[4.6, 2.5]} />
        <meshLambertMaterial color="#2a2d33" />
      </mesh>
    </group>
  );
}

// ─── Exterior topic plaques above every approach torii ───────────────────────

const plaqueTextures = new Map<string, THREE.CanvasTexture>();
function plaqueTexture(label: string): THREE.CanvasTexture {
  const cached = plaqueTextures.get(label);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#3a2418');
  grad.addColorStop(1, '#1d120c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#e8c37a';
  ctx.lineWidth = 6;
  ctx.strokeRect(7, 7, 498, 114);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '700 46px Georgia, "Times New Roman", serif';
  ctx.fillText(label, 256, 66, 470);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  plaqueTextures.set(label, tex);
  return tex;
}

/** Wooden topic plaque floating above each shrine's approach torii. */
export function ShrinePlaques() {
  const plaques = useMemo(
    () => APPROACH_GATES.map((g) => ({ ...g, tex: plaqueTexture(g.topic) })),
    [],
  );
  return (
    <>
      {plaques.map((g) => (
        <sprite key={g.building} position={[g.x, 10.7, g.z]} scale={[7.4, 1.85, 1]}>
          <spriteMaterial map={g.tex} transparent depthWrite={false} toneMapped={false} />
        </sprite>
      ))}
    </>
  );
}

// ─── Floating analytics hologram above the observatory ────────────────────────

export function AnalyticsHologram({ bars }: { bars: number[] }) {
  const group = useRef<THREE.Group>(null);
  const obs = BUILDINGS.observatory;
  const max = Math.max(1, ...bars);
  useFrame((state) => {
    if (!group.current) return;
    group.current.position.y = obs.ground + obs.h + 2.2 + Math.sin(state.clock.elapsedTime * 0.8) * 0.18;
    group.current.rotation.y = state.clock.elapsedTime * 0.15;
  });
  return (
    <group ref={group} position={[obs.x, obs.ground + obs.h + 2.2, obs.z]}>
      {bars.map((v, i) => {
        const h = Math.max(0.12, (v / max) * 2.6);
        const x = (i - (bars.length - 1) / 2) * 0.8;
        return (
          <mesh key={i} position={[x, h / 2, 0]}>
            <boxGeometry args={[0.55, h, 0.55]} />
            <meshBasicMaterial color={i === bars.length - 1 ? '#7cffb2' : '#7fc4ff'} transparent opacity={0.55} />
          </mesh>
        );
      })}
    </group>
  );
}

// ─── Key point lights (budget: 4) ─────────────────────────────────────────────

export function CampusLights({ flameLevel, lanternGlow = 0 }: { flameLevel: number; lanternGlow?: number }) {
  const fire = useRef<THREE.PointLight>(null);
  const pavilionLight = useRef<THREE.PointLight>(null);
  const pavilion = BUILDINGS.pavilion;
  useFrame((state) => {
    if (fire.current) fire.current.intensity = 8 + Math.sin(state.clock.elapsedTime * 9) * 2 + flameLevel * 1.6 + lanternGlow * 2;
    if (pavilionLight.current) pavilionLight.current.intensity = 7 + lanternGlow * 5;
  });
  return (
    <>
      <pointLight ref={fire} position={[MONUMENT.x, 3.8, MONUMENT.z]} color="#ff9a3d" intensity={10} distance={16} decay={2} />
      <pointLight position={[PORTAL.x, 4.6, PORTAL.z]} color="#22d3a5" intensity={6} distance={12} decay={2} />
      <pointLight ref={pavilionLight} position={[pavilion.x, pavilion.ground + 3, pavilion.z]} color="#ffb066" intensity={7} distance={18} decay={2} />
    </>
  );
}

// ─── Campus Spirit Tree — blooms when a room focuses together ─────────────────

const CANOPY_TMP = new THREE.Color('#4a8c3b');
const CANOPY_BLOOM = new THREE.Color('#f2a2c4');
const LANTERN_DAY_TMP = new THREE.Color(LANTERN_DAY_COLOR);
const LANTERN_NIGHT_TMP = new THREE.Color(LANTERN_NIGHT_COLOR);

/**
 * The plaza's living tree. Solo it dozes green; while two or more room
 * members focus together the canopy blushes sakura-pink, lanterns light and
 * the firefly swarm rises (see voxel-effects). The group-focus multiplier on
 * Focus Coins rides the same condition.
 */
export function SpiritTree({ bloom, season, lanternGlow = 0 }: { bloom: boolean; season: VoxelSeason; lanternGlow?: number }) {
  const canopy = useRef<THREE.Group>(null);
  const glow = useRef<THREE.PointLight>(null);
  const studs = useRef<THREE.Group>(null);
  const bloomAmount = useRef(0);
  const canopyBase = SEASON_PALETTES[season].canopy;

  useFrame((state, dt) => {
    bloomAmount.current += ((bloom ? 1 : 0) - bloomAmount.current) * Math.min(1, dt * 1.4);
    const b = bloomAmount.current;
    if (canopy.current) {
      canopy.current.rotation.z = Math.sin(state.clock.elapsedTime * 0.7) * 0.02 * (0.4 + b);
      canopy.current.scale.setScalar(1 + b * 0.12 + Math.sin(state.clock.elapsedTime * 1.6) * 0.02 * b);
      canopy.current.children.forEach((child, i) => {
        const mat = (child as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
        if (!mat || !mat.color) return;
        // Season drives the resting canopy; group focus still blushes it pink.
        CANOPY_TMP.set(canopyBase).multiplyScalar(1 - i * 0.05);
        mat.color.copy(CANOPY_TMP).lerp(CANOPY_BLOOM, Math.max(0, b * 1.15 - i * 0.08));
      });
    }
    const pulse = 0.85 + Math.sin(state.clock.elapsedTime * 2.4) * 0.15;
    if (glow.current) glow.current.intensity = 1 + lanternGlow * 5 * pulse + b * 9 + Math.sin(state.clock.elapsedTime * 2.6) * b * 2;
    if (studs.current) {
      studs.current.children.forEach((child) => {
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
        if (!mat) return;
        mat.opacity = Math.min(1, 0.35 + lanternGlow * 0.6 * pulse + b * 0.25);
        mat.color.copy(LANTERN_DAY_TMP).lerp(LANTERN_NIGHT_TMP, Math.min(1, lanternGlow * pulse + b * 0.6));
      });
    }
  });

  const { x, z } = SPIRIT_TREE;
  return (
    <group position={[x + 0.5, 2, z + 0.5]}>
      {/* trunk */}
      <mesh position={[0, 1.4, 0]}>
        <cylinderGeometry args={[0.28, 0.42, 2.8, 8]} />
        <meshLambertMaterial color="#6a4c2c" />
      </mesh>
      {/* branches */}
      <mesh position={[0.5, 2.5, 0.1]} rotation={[0, 0, -0.7]}>
        <cylinderGeometry args={[0.09, 0.14, 1.4, 6]} />
        <meshLambertMaterial color="#6a4c2c" />
      </mesh>
      <mesh position={[-0.45, 2.7, -0.15]} rotation={[0, 0, 0.75]}>
        <cylinderGeometry args={[0.09, 0.14, 1.3, 6]} />
        <meshLambertMaterial color="#6a4c2c" />
      </mesh>
      {/* canopy of three leaf clusters */}
      <group ref={canopy} position={[0, 3.9, 0]}>
        <mesh>
          <icosahedronGeometry args={[1.25, 1]} />
          <meshLambertMaterial color="#4a8c3b" flatShading />
        </mesh>
        <mesh position={[0.85, -0.25, 0.3]}>
          <icosahedronGeometry args={[0.85, 1]} />
          <meshLambertMaterial color="#41823a" flatShading />
        </mesh>
        <mesh position={[-0.8, -0.15, -0.35]}>
          <icosahedronGeometry args={[0.8, 1]} />
          <meshLambertMaterial color="#54a044" flatShading />
        </mesh>
      </group>
      {/* hanging lantern studs — lit at evening/night and while blooming */}
      <group ref={studs}>
        {[[0.9, 2.2, 0.5], [-0.9, 2.4, -0.4], [0.2, 2.0, -0.95]].map(([lx, ly, lz], i) => (
          <mesh key={i} position={[lx, ly, lz]}>
            <boxGeometry args={[0.22, 0.28, 0.22]} />
            <meshBasicMaterial color="#ffcf7d" transparent opacity={0.4} toneMapped={false} />
          </mesh>
        ))}
      </group>
      <pointLight ref={glow} position={[0, 4.2, 0]} color="#ffd9a0" intensity={2} distance={14} decay={2} />
    </group>
  );
}
