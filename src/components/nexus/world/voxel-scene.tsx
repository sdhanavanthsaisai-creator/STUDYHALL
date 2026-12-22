'use client';

// ─── Voxel scene: meshing, sky, water, billboards ─────────────────────────────
// Everything static-ish in the campus. Blocks render as one InstancedMesh per
// texture id (≈15 draw calls for the whole island), so a laptop GPU barely
// notices the world. Dynamic pieces (player, peers, particles) live elsewhere.

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { seasonVoxelTexture, voxelTexture, type VoxelSeason, type VoxelTextureId } from './voxel-textures';
import type { SimPhase } from '@/lib/nexus/sim-engine';
import { LANTERN_DAY_COLOR, LANTERN_NIGHT_COLOR, SEASON_PALETTES, skyColorFor } from './island-look';
import type { VoxelBlock, WorldGeometry } from './voxel-world';
import { BUILDINGS, MONUMENT, PLAZA_CHERRY, PORTAL, SPIRIT_TREE, WATER_LEVEL, WORLD_HALF } from './world-layout';
import { APPROACH_GATES } from './sakura-roads';
import { useIsland, pomoRemainingMs } from '@/lib/nexus/island-store';
import { useNexus } from '@/lib/nexus/store';
import { pad2 } from '@/lib/nexus/utils';
import { pickLanternLights, type WorldShaderPreset } from './shader-preset';
import type { WeatherDef } from '@/lib/nexus/weather-system';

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
/** Paved surfaces that turn darker and shinier while it rains. */
const WET_BLOCKS = new Set<VoxelTextureId>(['paving', 'cobble', 'curb']);

// Shared wind clock for the gentle sway on grass tips and tree canopies.
export const windUniform = { value: 0 };

export function WindClock({ animate }: { animate: boolean }) {
  useFrame(({ clock }) => {
    windUniform.value = animate ? clock.elapsedTime : 0;
  });
  return null;
}

/** Lean the top vertices of each block a little, in a slow wind wave. */
function applyWind<T extends THREE.MeshLambertMaterial | THREE.MeshStandardMaterial>(mat: T, strength: number): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = 'uniform float uWindTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float windPhase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.29;
      #else
        float windPhase = 0.0;
      #endif
      float windTop = smoothstep(-0.15, 0.5, position.y);
      transformed.x += sin(uWindTime * 1.7 + windPhase) * ${strength.toFixed(3)} * windTop;
      transformed.z += cos(uWindTime * 1.3 + windPhase * 1.4) * ${(strength * 0.6).toFixed(3)} * windTop;`,
    );
  };
  mat.customProgramCacheKey = () => `wind-${strength}`;
  return mat;
}

function materialFor(
  t: VoxelTextureId,
  season: VoxelSeason,
  lanternGlow: number,
  realistic: boolean,
  highDetail: boolean,
  wet = 0,
  wind = false,
): THREE.Material {
  const wetness = wet > 0 && WET_BLOCKS.has(t) ? Math.min(1, wet) : 0;
  if (t === 'lantern') {
    // Lanterns sit dim and warm by day, then shine bright at evening and night.
    const color = new THREE.Color(LANTERN_DAY_COLOR).lerp(new THREE.Color(LANTERN_NIGHT_COLOR), lanternGlow);
    return new THREE.MeshBasicMaterial({ map: voxelTexture('lantern'), color, toneMapped: false });
  }
  if (t === 'glass') {
    const map = voxelTexture('glass');
    if (realistic && highDetail) {
      return new THREE.MeshStandardMaterial({ map, transparent: true, opacity: 0.6, depthWrite: false, roughness: 0.15, metalness: 0.15 });
    }
    return new THREE.MeshLambertMaterial({ map, transparent: true, opacity: 0.62, depthWrite: false });
  }
  const map = SEASONAL_BLOCKS.has(t) ? seasonVoxelTexture(t, season) : voxelTexture(t);
  if (t === 'leaves' || t === 'sakura') {
    const mat = new THREE.MeshLambertMaterial({ map, transparent: true, alphaTest: 0.45 });
    return wind ? applyWind(mat, t === 'sakura' ? 0.075 : 0.055) : mat;
  }
  if (GLOW_TYPES.has(t)) {
    // Unlit "emissive" blocks: portal pads, tier-3/4 accents.
    const emissiveGlow = realistic && (t === 'portal' || t === 'crystal');
    return new THREE.MeshBasicMaterial({ map, toneMapped: !emissiveGlow });
  }
  if (realistic && highDetail) {
    // Desktop Realistic keeps textures crisp while adding sun/moon highlights.
    const mat = new THREE.MeshStandardMaterial({
      map,
      roughness: 0.88 - 0.5 * wetness,
      metalness: 0.02 + 0.08 * wetness,
    });
    if (wetness > 0) mat.color.multiplyScalar(1 - 0.26 * wetness);
    return wind && t === 'grass_top' ? applyWind(mat, 0.04) : mat;
  }
  const lambert = new THREE.MeshLambertMaterial({ map });
  if (wetness > 0) lambert.color.multiplyScalar(1 - 0.24 * wetness);
  return wind && t === 'grass_top' ? applyWind(lambert, 0.04) : lambert;
}

export function BlockField({ blocks, tex, season, lanternGlow, realistic = false, highDetail = false, wet = 0, wind = false }: {
  blocks: VoxelBlock[]; tex: VoxelTextureId; season: VoxelSeason; lanternGlow: number;
  realistic?: boolean; highDetail?: boolean; wet?: number; wind?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const material = useMemo(
    () => materialFor(tex, season, lanternGlow, realistic, highDetail, wet, wind),
    [tex, season, lanternGlow, realistic, highDetail, wet, wind],
  );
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
    <instancedMesh
      key={count}
      ref={ref}
      args={[undefined, undefined, count]}
      frustumCulled={false}
      castShadow={realistic && tex !== 'glass' && tex !== 'lantern'}
      receiveShadow={realistic}
    >
      <boxGeometry args={[1, 1, 1]} />
      <primitive object={material} attach="material" />
    </instancedMesh>
  );
}

/** Small decorative cubes (torch flames) at half scale. */
export function TorchField({ points, lanternGlow, realistic = false }: {
  points: { x: number; y: number; z: number }[]; lanternGlow: number; realistic?: boolean;
}) {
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
    <instancedMesh key={count} ref={ref} args={[undefined, undefined, count]} frustumCulled={false} castShadow={realistic} receiveShadow={realistic}>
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
export function LanternGlow({ lanterns, torches, glow, realistic = false }: {
  lanterns: { x: number; y: number; z: number }[];
  torches: { x: number; y: number; z: number }[];
  glow: number;
  realistic?: boolean;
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
    mat.current.opacity = glow * (realistic ? 1.12 : 0.85) * pulse;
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
        color={realistic ? '#ffc57a' : '#ffd48a'}
        size={realistic ? 4.4 : 3.6}
        sizeAttenuation
        transparent
        opacity={glow * (realistic ? 1.12 : 0.85)}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </points>
  );
}

/** All static blocks of the world, batched by texture. */
export function WorldBlocks({ world, season, lanternGlow, realistic = false, highDetail = false, wet = 0, wind = false }: {
  world: WorldGeometry; season: VoxelSeason; lanternGlow: number;
  realistic?: boolean; highDetail?: boolean; wet?: number; wind?: boolean;
}) {
  const fields = useMemo(() => {
    const out: { tex: VoxelTextureId; blocks: VoxelBlock[] }[] = [];
    world.byType.forEach((blocks, tex) => out.push({ tex, blocks }));
    return out;
  }, [world]);
  return (
    <>
      {fields.map((f) => (
        <BlockField key={f.tex} tex={f.tex} blocks={f.blocks} season={season} lanternGlow={lanternGlow} realistic={realistic} highDetail={highDetail} wet={wet} wind={wind} />
      ))}
      <TorchField points={world.torches} lanternGlow={lanternGlow} realistic={realistic} />
      <LanternGlow lanterns={world.lanterns} torches={world.torches} glow={lanternGlow} realistic={realistic} />
    </>
  );
}

// ─── Water ────────────────────────────────────────────────────────────────────

export function Water({ realistic = false, animate = true, energy = 0.5 }: { realistic?: boolean; animate?: boolean; energy?: number }) {
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const standardMat = useRef<THREE.MeshStandardMaterial>(null);
  const e = Math.max(0.08, Math.min(1, energy));
  useFrame((_, dt) => {
    if (animate) {
      const tex = getWaterTexture();
      // Stronger wind moves the water texture faster and rolls the shimmer more.
      tex.offset.y += dt * (0.012 + 0.085 * e);
      tex.offset.x += Math.sin(performance.now() / (6200 - 2600 * e)) * dt * (0.005 + 0.014 * e);
    }
    const wave = animate ? Math.sin((performance.now() * (0.0004 + 0.00018 * e))) * (0.025 + 0.075 * e) : 0;
    if (mat.current) mat.current.opacity = 0.52 + wave;
    if (standardMat.current) standardMat.current.opacity = 0.58 + wave * 0.7;
  });
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, WATER_LEVEL + 0.02, 0]} receiveShadow={realistic}>
      <planeGeometry args={[WORLD_HALF * 2 + 24, WORLD_HALF * 2 + 24]} />
      {realistic ? (
        <meshStandardMaterial
          ref={standardMat}
          map={getWaterTexture()}
          color="#b6dcf2"
          transparent
          opacity={0.58}
          roughness={0.18}
          metalness={0.22}
          depthWrite={false}
        />
      ) : (
        <meshBasicMaterial ref={mat} map={getWaterTexture()} transparent opacity={0.55} depthWrite={false} />
      )}
    </mesh>
  );
}

// ─── Sky, sun and phase lighting ──────────────────────────────────────────────

export type CampusPhase = 'idle' | 'focus' | 'break' | 'longBreak';

const DAY_SKY = new THREE.Color('#8fc3ea');
const NIGHT_SKY = new THREE.Color('#0b1322');
const BREAK_SKY = new THREE.Color('#3d2431');
const STAR_GEO_POINTS = 240;

const SKY_TOP_BLUE = new THREE.Color('#1f5f9f');
const SKY_HORIZON_WARM = new THREE.Color('#ffe2c2');
const SKY_TOP_TMP = new THREE.Color();
const SKY_HORIZON_TMP = new THREE.Color();
const SKY_SUN_DIR = new THREE.Vector3();
// Shared per-frame scratch colours for the weather blend (zero allocations).
const WX_TOP = new THREE.Color();
const WX_HORIZON = new THREE.Color();
const WX_SUN = new THREE.Color();
const WX_HEMI_SKY = new THREE.Color();
const WX_HEMI_GROUND = new THREE.Color();
const WX_SCRATCH = new THREE.Color();

const SKY_DOME_VERTEX = `
  varying vec3 vSkyDir;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vSkyDir = world.xyz - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const SKY_DOME_FRAGMENT = `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uGlow;
  varying vec3 vSkyDir;
  void main() {
    vec3 dir = normalize(vSkyDir);
    float h = clamp(dir.y, 0.0, 1.0);
    vec3 col = mix(uHorizon, uTop, pow(h, 0.55));
    float sun = max(dot(dir, normalize(uSunDir)), 0.0);
    col += uSunColor * (pow(sun, 180.0) * 1.3 + pow(sun, 8.0) * 0.22 * uGlow);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function CampusSky({ phase, season, simPhase, shader = 'classic', shadowMapSize = 0, fogNear = 48, fogFar = 95, weather = null }: {
  phase: CampusPhase; season: VoxelSeason; simPhase: SimPhase;
  shader?: WorldShaderPreset; shadowMapSize?: number; fogNear?: number; fogFar?: number;
  /** Active Auto / Custom weather; null keeps the plain seasonal palette. */
  weather?: WeatherDef | null;
}) {
  const dir = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const stars = useRef<THREE.Points>(null);
  const fog = useRef<THREE.Fog>(null);
  const skyMat = useRef<THREE.ShaderMaterial>(null);
  const scene = useThree((s) => s.scene);
  const realistic = shader === 'realistic';
  // Smoothly damped atmosphere state: every target change eases in over ~1s.
  const blend = useRef({
    top: new THREE.Color('#1f5f9f'),
    horizon: new THREE.Color('#8fc3ea'),
    sun: new THREE.Color('#fff4e0'),
    hemiSky: new THREE.Color('#d8ecff'),
    hemiGround: new THREE.Color('#5a6a44'),
    sunScale: 1,
    hemiScale: 1,
    fogNear,
    fogFar,
    starAlpha: 0,
    glow: 0.55,
  }).current;
  const domeUniforms = useRef({
    uTop: { value: new THREE.Color('#3f74ad') },
    uHorizon: { value: new THREE.Color('#8fc3ea') },
    uSunColor: { value: new THREE.Color('#fff4e0') },
    uSunDir: { value: new THREE.Vector3(0.35, 0.8, 0.4) },
    uGlow: { value: 0.55 },
  }).current;

  // Release the shadow map on preset switch / unmount so toggling the shader
  // never leaves a stale GPU texture behind.
  useEffect(() => {
    const shadow = dir.current?.shadow;
    if (!shadow) return;
    if (shadow.map) {
      shadow.map.dispose();
      shadow.map = null;
    }
    if (realistic && shadowMapSize > 0) {
      shadow.mapSize.set(shadowMapSize, shadowMapSize);
    }
    return () => {
      if (shadow.map) {
        shadow.map.dispose();
        shadow.map = null;
      }
    };
  }, [realistic, shadowMapSize]);

  const starPositions = useMemo(() => {
    const arr = new Float32Array(STAR_GEO_POINTS * 3);
    for (let i = 0; i < STAR_GEO_POINTS; i += 1) {
      // Upper hemisphere at radius 90 (inside the far plane, outside the fog band start).
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.45;
      const r = 112;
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

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt || 0.016, 0.1);
    const k = 1 - Math.exp(-dt * 2.2);
    // Sun arc follows the local clock; evening drops it low and warm.
    const now = new Date();
    const hour = now.getHours() + now.getMinutes() / 60;
    const ang = isBreak ? 0.22
      : isEvening ? 0.26
      : isNight ? 1.15
      : THREE.MathUtils.clamp(((hour - 6) / 12) * Math.PI, 0.22, Math.PI - 0.22);
    const baseDir = isBreak ? 0.95
      : isNight ? 0.52
      : isEvening ? 1.05
      : season === 'winter' ? 1.42
      : season === 'autumn' ? 1.3
      : 1.35;
    const baseHemi = isBreak ? 0.62 : isNight ? 0.48 : isEvening ? 0.64 : 0.82;
    const baseStars = isBreak ? 0.4 : isNight ? 0.9 : isEvening ? 0.35 : 0;
    const baseSunHex = isBreak ? '#ffb066'
      : isNight ? '#a8c2ff'
      : isEvening ? (season === 'winter' ? '#ffc2a8' : '#ffb36b')
      : season === 'autumn' ? '#ffd9a0'
      : season === 'winter' ? '#eef4ff'
      : '#fff4e0';

    // 1) Base season/phase palette.
    if (realistic) {
      WX_TOP.set(skyHex).lerp(SKY_TOP_BLUE, isNight ? 0.25 : isBreak ? 0.35 : 0.42);
      WX_HORIZON.set(skyHex).lerp(SKY_HORIZON_WARM, isNight ? 0.12 : isBreak ? 0.35 : 0.42);
    } else {
      WX_TOP.set(skyHex);
      WX_HORIZON.set(skyHex);
    }
    WX_SUN.set(baseSunHex);
    WX_HEMI_SKY.set(palette.ambient.sky);
    WX_HEMI_GROUND.set(palette.ambient.ground);
    let sunScale = 1;
    let hemiScale = 1;
    let fogNearTarget = fogNear;
    let fogFarTarget = fogFar;
    let starTarget = baseStars;
    let glowTarget = isBreak ? 0.7 : isNight ? 0.3 : isEvening ? 1.1 : 0.6;

    // 2) Weather overlay targets (sky, fog, sun/moon, ambient, stars, lantern mood).
    if (weather) {
      WX_HORIZON.lerp(WX_SCRATCH.set(weather.sky), 0.78);
      WX_TOP.lerp(WX_SCRATCH.set(weather.skyTop), realistic ? 0.72 : 0);
      WX_SUN.set(weather.sun);
      WX_HEMI_SKY.set(weather.hemiSky);
      WX_HEMI_GROUND.set(weather.hemiGround);
      sunScale = weather.sunScale;
      hemiScale = weather.hemiScale;
      fogNearTarget = fogNear * weather.fogNearScale;
      fogFarTarget = fogFar * weather.fogFarScale;
      starTarget = Math.max(starTarget, weather.stars);
      glowTarget = weather.glow;
    }

    // 3) Ease every value toward its target — a weather switch is a smooth fade.
    blend.top.lerp(WX_TOP, k);
    blend.horizon.lerp(WX_HORIZON, k);
    blend.sun.lerp(WX_SUN, k);
    blend.hemiSky.lerp(WX_HEMI_SKY, k);
    blend.hemiGround.lerp(WX_HEMI_GROUND, k);
    blend.sunScale += (sunScale - blend.sunScale) * k;
    blend.hemiScale += (hemiScale - blend.hemiScale) * k;
    blend.fogNear += (fogNearTarget - blend.fogNear) * k;
    blend.fogFar += (fogFarTarget - blend.fogFar) * k;
    blend.starAlpha += (starTarget - blend.starAlpha) * k;
    blend.glow += (glowTarget - blend.glow) * k;

    if (dir.current) {
      dir.current.position.set(Math.cos(ang) * 60, Math.max(6, Math.sin(ang) * 70), 24);
      dir.current.intensity = baseDir * (realistic ? (isNight ? 1.28 : 1.34) : 1) * blend.sunScale;
      dir.current.color.copy(blend.sun);
    }
    if (hemi.current) {
      hemi.current.color.copy(blend.hemiSky);
      hemi.current.groundColor.copy(blend.hemiGround);
      hemi.current.intensity = baseHemi * (realistic ? 0.86 : 1) * blend.hemiScale;
    }
    if (stars.current) {
      stars.current.visible = blend.starAlpha > 0.02;
      (stars.current.material as THREE.PointsMaterial).opacity = blend.starAlpha;
    }
    if (fog.current) {
      fog.current.color.copy(blend.horizon);
      fog.current.near = blend.fogNear;
      fog.current.far = blend.fogFar;
    }
    if (scene.background instanceof THREE.Color) scene.background.copy(blend.horizon);
    if (skyMat.current) {
      const u = skyMat.current.uniforms;
      (u.uTop!.value as THREE.Color).copy(realistic ? blend.top : blend.horizon);
      (u.uHorizon!.value as THREE.Color).copy(blend.horizon);
      if (dir.current) {
        (u.uSunColor!.value as THREE.Color).copy(blend.sun);
        SKY_SUN_DIR.copy(dir.current.position).normalize();
        (u.uSunDir!.value as THREE.Vector3).copy(SKY_SUN_DIR);
      }
      u.uGlow!.value = blend.glow;
    }
  });

  return (
    <>
      {/* Declarative scene background + fog — season + sim-phase palette. */}
      <color attach="background" args={[skyHex]} />
      <fog ref={fog} attach="fog" args={[skyHex, fogNear, fogFar]} />
      {realistic && (
        <mesh renderOrder={-1} frustumCulled={false}>
          <sphereGeometry args={[160, 24, 16]} />
          <shaderMaterial
            ref={skyMat}
            uniforms={domeUniforms}
            vertexShader={SKY_DOME_VERTEX}
            fragmentShader={SKY_DOME_FRAGMENT}
            side={THREE.BackSide}
            depthWrite={false}
            fog={false}
          />
        </mesh>
      )}
      <hemisphereLight ref={hemi} args={[palette.ambient.sky, palette.ambient.ground, 0.75]} />
      <directionalLight
        ref={dir}
        position={[40, 60, 24]}
        intensity={1.2}
        castShadow={realistic}
        shadow-mapSize-width={shadowMapSize || 512}
        shadow-mapSize-height={shadowMapSize || 512}
        shadow-camera-near={1}
        shadow-camera-far={180}
        shadow-camera-left={-60}
        shadow-camera-right={60}
        shadow-camera-top={60}
        shadow-camera-bottom={-60}
        shadow-bias={-0.0005}
        shadow-normalBias={0.05}
      />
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

// ─── Winter snow caps: crisp snow caps on every exposed top surface ──────────

const SNOW_SKIP = new Set<VoxelTextureId>(['water', 'glass', 'portal']);

/**
 * Thin white snow slabs resting on top of every block that has open air above
 * it: roofs, torii beams, lanterns, tree canopies and raised terrain. One
 * instanced draw call; counts are capped per device so phones stay smooth.
 */
export function SnowCaps({ world, active, realistic = false }: {
  world: WorldGeometry; active: boolean; realistic?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const caps = useMemo(() => {
    const out: { x: number; y: number; z: number }[] = [];
    const occupied = new Set<number>();
    const key = (x: number, y: number, z: number) => ((x + 128) * 512 + (y + 128)) * 512 + (z + 128);
    world.byType.forEach((blocks) => {
      for (const b of blocks) occupied.add(key(b.x, b.y, b.z));
    });
    world.byType.forEach((blocks, tex) => {
      if (SNOW_SKIP.has(tex)) return;
      for (const b of blocks) {
        if (b.y < 3) continue;
        if (occupied.has(key(b.x, b.y + 1, b.z))) continue; // covered by another block
        // Low winter grass is already white through the seasonal texture.
        if (tex === 'grass_top' || tex === 'grass_side') continue;
        out.push({ x: b.x, y: b.y, z: b.z });
      }
    });
    return out;
  }, [world]);
  // One instance per exposed top block: every roof, torii beam, lantern and
  // canopy gets a cap. No sampling, so no surface is left sparse.
  const count = Math.max(1, caps.length);

  useEffect(() => {
    const mesh = ref.current;
    if (!mesh || !active) return;
    const m = new THREE.Matrix4();
    caps.forEach((s, i) => {
      m.makeScale(1, 0.14, 1);
      m.setPosition(s.x + 0.5, s.y + 1.07, s.z + 0.5);
      mesh.setMatrixAt(i, m);
    });
    mesh.count = caps.length;
    mesh.instanceMatrix.needsUpdate = true;
  }, [caps, active]);

  if (!active || caps.length === 0) return null;
  return (
    <instancedMesh
      key={count}
      ref={ref}
      args={[undefined, undefined, count]}
      frustumCulled={false}
      receiveShadow={realistic}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshLambertMaterial color="#f4f9ff" />
    </instancedMesh>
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

// ─── Key point lights (budget: 4 classic / 6 realistic) ──────────────────────

export function CampusLights({ flameLevel, lanternGlow = 0, shader = 'classic', lanterns = [], lanternLightCount = 0, animate = true }: {
  flameLevel: number; lanternGlow?: number; shader?: WorldShaderPreset;
  lanterns?: { x: number; y: number; z: number }[]; lanternLightCount?: number; animate?: boolean;
}) {
  const fire = useRef<THREE.PointLight>(null);
  const pavilionLight = useRef<THREE.PointLight>(null);
  const accentRefs = useRef<(THREE.PointLight | null)[]>([]);
  const pavilion = BUILDINGS.pavilion;
  const accent = useMemo(
    () => (shader === 'realistic' ? pickLanternLights(lanterns, lanternLightCount) : []),
    [shader, lanterns, lanternLightCount],
  );
  useFrame((state) => {
    if (fire.current) fire.current.intensity = 8 + Math.sin(state.clock.elapsedTime * 9) * 2 + flameLevel * 1.6 + lanternGlow * 2;
    if (pavilionLight.current) pavilionLight.current.intensity = 8 + lanternGlow * 7;
    if (accent.length > 0) {
      const t = state.clock.elapsedTime;
      accentRefs.current.forEach((light, i) => {
        if (!light) return;
        const flicker = animate ? 1 + Math.sin(t * 5.4 + i * 2.3) * 0.06 : 1;
        light.intensity = (2.6 + lanternGlow * 14) * flicker;
      });
    }
  });
  return (
    <>
      <pointLight ref={fire} position={[MONUMENT.x, 3.8, MONUMENT.z]} color="#ff9a3d" intensity={10} distance={16} decay={2} />
      <pointLight position={[PORTAL.x, 4.6, PORTAL.z]} color="#22d3a5" intensity={6} distance={12} decay={2} />
      <pointLight ref={pavilionLight} position={[pavilion.x, pavilion.ground + 3, pavilion.z]} color="#ffb066" intensity={7} distance={18} decay={2} />
      {accent.map((p, i) => (
        <pointLight
          key={`lantern-light-${i}-${p.x}-${p.y}-${p.z}`}
          ref={(el) => { accentRefs.current[i] = el; }}
          position={[p.x + 0.5, p.y + 0.6, p.z + 0.5]}
          color="#ffb466"
          intensity={2.4}
          distance={15}
          decay={2}
        />
      ))}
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
export function SpiritTree({ bloom, season, lanternGlow = 0, realistic = false }: { bloom: boolean; season: VoxelSeason; lanternGlow?: number; realistic?: boolean }) {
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
      <mesh position={[0, 1.4, 0]} castShadow={realistic} receiveShadow={realistic}>
        <cylinderGeometry args={[0.28, 0.42, 2.8, 8]} />
        <meshLambertMaterial color="#6a4c2c" />
      </mesh>
      {/* branches */}
      <mesh position={[0.5, 2.5, 0.1]} rotation={[0, 0, -0.7]} castShadow={realistic} receiveShadow={realistic}>
        <cylinderGeometry args={[0.09, 0.14, 1.4, 6]} />
        <meshLambertMaterial color="#6a4c2c" />
      </mesh>
      <mesh position={[-0.45, 2.7, -0.15]} rotation={[0, 0, 0.75]} castShadow={realistic} receiveShadow={realistic}>
        <cylinderGeometry args={[0.09, 0.14, 1.3, 6]} />
        <meshLambertMaterial color="#6a4c2c" />
      </mesh>
      {/* canopy of three leaf clusters */}
      <group ref={canopy} position={[0, 3.9, 0]}>
        <mesh castShadow={realistic} receiveShadow={realistic}>
          <icosahedronGeometry args={[1.25, 1]} />
          <meshLambertMaterial color="#4a8c3b" flatShading />
        </mesh>
        <mesh position={[0.85, -0.25, 0.3]} castShadow={realistic} receiveShadow={realistic}>
          <icosahedronGeometry args={[0.85, 1]} />
          <meshLambertMaterial color="#41823a" flatShading />
        </mesh>
        <mesh position={[-0.8, -0.15, -0.35]} castShadow={realistic} receiveShadow={realistic}>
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

// ─── Plaza Cherry Tree — a big pink blossom tree in the spawn plaza ──────────

const CHERRY_BLOSSOM = ['#ffc4de', '#ffa0c8', '#ffd9ea', '#ff86b8', '#ffb5d5'] as const;
const CHERRY_CLUSTERS: { p: [number, number, number]; r: number; c: number }[] = [
  { p: [0, 6.1, 0], r: 2.35, c: 0 },
  { p: [1.8, 5.5, 0.6], r: 1.65, c: 1 },
  { p: [-1.7, 5.6, -0.4], r: 1.7, c: 2 },
  { p: [0.35, 5.45, 1.8], r: 1.5, c: 3 },
  { p: [-0.25, 5.55, -1.8], r: 1.55, c: 4 },
  { p: [0.85, 7.45, -0.5], r: 1.35, c: 1 },
  { p: [-0.95, 7.15, 0.7], r: 1.3, c: 2 },
];

/**
 * Showpiece sakura tree on the spawn plaza (opposite the Spirit Tree). It stays
 * blossom-pink in every season, sways gently while motion is allowed, and gets
 * soft white snow caps in winter_snow. No extra point light: the phone budget
 * stays flat and the hanging studs carry the warmth.
 */
export function PlazaCherryTree({ animate = true, lanternGlow = 0, snow = false }: {
  animate?: boolean; lanternGlow?: number; snow?: boolean;
}) {
  const canopy = useRef<THREE.Group>(null);
  const studs = useRef<THREE.Group>(null);
  const { x, z } = PLAZA_CHERRY;

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (canopy.current && animate) {
      canopy.current.rotation.z = Math.sin(t * 0.65) * 0.026;
      canopy.current.rotation.x = Math.cos(t * 0.5) * 0.014;
    }
    if (studs.current) {
      const pulse = animate ? 0.85 + Math.sin(t * 2.2) * 0.15 : 1;
      studs.current.children.forEach((child) => {
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
        if (mat) mat.opacity = Math.min(1, 0.32 + lanternGlow * 0.62 * pulse);
      });
    }
  });

  return (
    <group position={[x + 0.5, 2, z + 0.5]} name="plaza-cherry">
      {/* trunk + roots */}
      <mesh position={[0, 0.22, 0]} castShadow={false} receiveShadow>
        <cylinderGeometry args={[0.95, 1.12, 0.44, 9]} />
        <meshLambertMaterial color="#5d4128" flatShading />
      </mesh>
      <mesh position={[0, 2.45, 0]} castShadow={false} receiveShadow>
        <cylinderGeometry args={[0.42, 0.78, 4.9, 9]} />
        <meshLambertMaterial color="#6a4c2c" flatShading />
      </mesh>
      {/* two spreading branches */}
      <mesh position={[0.72, 4.35, 0.2]} rotation={[0.1, 0, -0.72]}>
        <cylinderGeometry args={[0.15, 0.3, 2.4, 7]} />
        <meshLambertMaterial color="#6a4c2c" flatShading />
      </mesh>
      <mesh position={[-0.68, 4.5, -0.18]} rotation={[-0.08, 0, 0.76]}>
        <cylinderGeometry args={[0.14, 0.28, 2.3, 7]} />
        <meshLambertMaterial color="#6a4c2c" flatShading />
      </mesh>
      {/* blossom canopy */}
      <group ref={canopy}>
        {CHERRY_CLUSTERS.map((c, i) => (
          <mesh key={i} position={c.p} receiveShadow>
            <icosahedronGeometry args={[c.r, 1]} />
            <meshLambertMaterial color={CHERRY_BLOSSOM[c.c]} flatShading />
          </mesh>
        ))}
        {snow && (
          <group position={[0, 1.25, 0]}>
            <mesh position={[0, 0, 0]}>
              <icosahedronGeometry args={[1.45, 1]} />
              <meshLambertMaterial color="#f3f8ff" flatShading />
            </mesh>
            <mesh position={[1.85, -0.55, 0.6]}>
              <icosahedronGeometry args={[1.0, 1]} />
              <meshLambertMaterial color="#e8f1fb" flatShading />
            </mesh>
            <mesh position={[-1.75, -0.5, -0.35]}>
              <icosahedronGeometry args={[1.05, 1]} />
              <meshLambertMaterial color="#eef5fd" flatShading />
            </mesh>
          </group>
        )}
      </group>
      {/* warm hanging studs */}
      <group ref={studs}>
        {[[1.35, 4.6, 0.7], [-1.3, 4.8, -0.5], [0.3, 4.45, -1.35], [-0.55, 4.55, 1.25]].map(([lx, ly, lz], i) => (
          <mesh key={i} position={[lx, ly, lz]}>
            <boxGeometry args={[0.2, 0.26, 0.2]} />
            <meshBasicMaterial color="#ffd58a" transparent opacity={0.45} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
}
