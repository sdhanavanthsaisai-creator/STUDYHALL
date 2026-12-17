'use client';

// ─── Weather particles ────────────────────────────────────────────────────────
// Four lightweight instanced fields that follow the player so the weather is
// always visible: angled rain streaks, soft snow, sunny sakura drift and warm
// fireflies. Counts scale down on phones, every transform update is pooled
// (zero per-frame allocations), and everything is disposed on unmount.

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { weatherParticleCount, type WeatherPreset } from '@/lib/nexus/weather-system';
import { worldDeviceProfile } from './device-profile';
import { useNexus } from '@/lib/nexus/store';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { playerRef } from './world-store';

type FieldKind = 'rain' | 'snow' | 'sakura' | 'fireflies';

export function WeatherParticles({ preset }: { preset: WeatherPreset }) {
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const motion = useEffectiveMotion();
  const light = useMemo(() => {
    const d = worldDeviceProfile();
    return d.compact || d.touch;
  }, []);

  if (reduce3d || motion === 'off') return null;
  if (preset === 'lofi_rain') return <WeatherField key="rain" kind="rain" light={light} />;
  if (preset === 'winter_snow') return <WeatherField key="snow" kind="snow" light={light} />;
  if (preset === 'starlit_night') return <WeatherField key="fireflies" kind="fireflies" light={light} />;
  if (preset === 'sakura_breeze') return <WeatherField key="sakura" kind="sakura" light={light} />;
  return null;
}

const PRESET_FOR: Record<FieldKind, WeatherPreset> = {
  rain: 'lofi_rain',
  snow: 'winter_snow',
  sakura: 'sakura_breeze',
  fireflies: 'starlit_night',
};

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

// Mutable particle pools live at module scope (outside React), keyed by field
// kind + device count, so useFrame can update them without touching hook values.
interface WeatherPool {
  ox: Float32Array;
  y: Float32Array;
  oz: Float32Array;
  speed: Float32Array;
  phase: Float32Array;
  size: Float32Array;
}
const WEATHER_POOLS = new Map<string, WeatherPool>();
function getWeatherPool(kind: FieldKind, count: number): WeatherPool {
  const key = `${kind}:${count}`;
  const cached = WEATHER_POOLS.get(key);
  if (cached) return cached;
  const rnd = mulberry32(kind === 'rain' ? 101 : kind === 'snow' ? 202 : kind === 'sakura' ? 303 : 404);
  const pool: WeatherPool = {
    ox: new Float32Array(count),
    y: new Float32Array(count),
    oz: new Float32Array(count),
    speed: new Float32Array(count),
    phase: new Float32Array(count),
    size: new Float32Array(count),
  };
  for (let i = 0; i < count; i += 1) {
    if (kind === 'fireflies') {
      pool.ox[i] = (rnd() * 2 - 1) * 42;
      pool.oz[i] = (rnd() * 2 - 1) * 42;
    } else {
      pool.ox[i] = (rnd() * 2 - 1) * 26;
      pool.oz[i] = (rnd() * 2 - 1) * 26;
    }
    if (kind === 'rain') {
      pool.y[i] = 3 + rnd() * 18;
      pool.speed[i] = 21 + rnd() * 9;
      pool.size[i] = 1;
    } else if (kind === 'snow') {
      pool.y[i] = 3.1 + rnd() * 13;
      pool.speed[i] = 1.3 + rnd() * 1.5;
      pool.size[i] = 0.75 + rnd() * 0.6;
    } else if (kind === 'sakura') {
      pool.y[i] = 3.4 + rnd() * 12;
      pool.speed[i] = 0.75 + rnd() * 0.85;
      pool.size[i] = 0.8 + rnd() * 0.7;
    } else {
      pool.y[i] = 3.5 + rnd() * 5.5;
      pool.speed[i] = 0.45 + rnd() * 0.7;
      pool.size[i] = 0.65 + rnd() * 0.7;
    }
    pool.phase[i] = rnd() * Math.PI * 2;
  }
  WEATHER_POOLS.set(key, pool);
  return pool;
}

// Module-scope scratch transforms: stepWeatherField runs inside useFrame with
// zero per-frame allocations and never touches a hook value.
const WF_M = new THREE.Matrix4();
const WF_Q = new THREE.Quaternion();
const WF_E = new THREE.Euler();
const WF_POS = new THREE.Vector3();
const WF_SCALE = new THREE.Vector3();

function stepWeatherField(kind: FieldKind, count: number, dt: number, t: number, mesh: THREE.InstancedMesh): void {
  const { ox, y, oz, speed, phase, size } = getWeatherPool(kind, count);
  const px = playerRef.x;
  const pz = playerRef.z;
  for (let i = 0; i < count; i += 1) {
    let x: number;
    let yy: number;
    let z: number;
    if (kind === 'rain') {
      let ax = ox[i]! + 1.5 * dt;
      if (ax > 26) ax -= 52;
      ox[i] = ax;
      let ay = y[i]! - speed[i]! * dt;
      if (ay < 3) ay += 18;
      y[i] = ay;
      x = px + ax;
      yy = ay;
      z = pz + oz[i]!;
      WF_E.set(0, 0, 0.16);
      WF_Q.setFromEuler(WF_E);
      WF_SCALE.set(1, 1, 1);
    } else if (kind === 'snow') {
      let ax = ox[i]! + dt * 0.55;
      if (ax > 26) ax -= 52;
      ox[i] = ax;
      let ay = y[i]! - speed[i]! * dt;
      if (ay < 3.05) ay += 13;
      y[i] = ay;
      x = px + ax + Math.sin(t * 0.7 + phase[i]!) * 0.8;
      yy = ay;
      z = pz + oz[i]! + Math.cos(t * 0.5 + phase[i]!) * 0.5;
      WF_E.set(0, t * 0.4 + phase[i]!, 0);
      WF_Q.setFromEuler(WF_E);
      const s = size[i]!;
      WF_SCALE.set(s, s, s);
    } else if (kind === 'sakura') {
      let ax = ox[i]! + dt * 1.25;
      if (ax > 26) ax -= 52;
      ox[i] = ax;
      let ay = y[i]! - speed[i]! * dt;
      if (ay < 3.15) ay += 12;
      y[i] = ay;
      x = px + ax + Math.sin(t * 1.1 + phase[i]!) * 0.9;
      yy = ay;
      z = pz + oz[i]! + Math.cos(t * 0.8 + phase[i]!) * 0.7;
      WF_E.set(1.05, t * 0.9 + phase[i]!, 0.55);
      WF_Q.setFromEuler(WF_E);
      const s = size[i]!;
      WF_SCALE.set(s, s, s);
    } else {
      // Fireflies drift around the player with a gentle orbit and pulse.
      let ax = ox[i]!;
      const dx = ax - px;
      if (dx > 25) ax -= 50;
      else if (dx < -25) ax += 50;
      ox[i] = ax;
      let az = oz[i]!;
      const dz = az - pz;
      if (dz > 25) az -= 50;
      else if (dz < -25) az += 50;
      oz[i] = az;
      const sp = speed[i]!;
      const ph = phase[i]!;
      x = ax + Math.sin(t * sp + ph) * 1.7;
      z = az + Math.cos(t * sp * 0.8 + ph) * 1.7;
      yy = y[i]! + Math.sin(t * sp * 1.6 + ph) * 0.65;
      WF_Q.identity();
      const pulse = 0.68 + 0.42 * (0.5 + 0.5 * Math.sin(t * 2.6 + ph));
      WF_SCALE.setScalar(size[i]! * pulse);
    }
    WF_POS.set(x, yy, z);
    WF_M.compose(WF_POS, WF_Q, WF_SCALE);
    mesh.setMatrixAt(i, WF_M);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

function WeatherField({ kind, light }: { kind: FieldKind; light: boolean }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const count = weatherParticleCount(PRESET_FOR[kind], light);

  // Upload + explicit dispose of the per-field GPU resources.
  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return () => {
      mesh.geometry.dispose();
      const mat = mesh.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
    };
  }, []);

  useFrame((state, rawDt) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    stepWeatherField(kind, count, Math.min(rawDt, 0.05), state.clock.elapsedTime, mesh);
  });

  if (kind === 'rain') {
    return (
      <instancedMesh ref={meshRef} args={[undefined, undefined, count]} frustumCulled={false}>
        <boxGeometry args={[0.035, 0.9, 0.035]} />
        <meshBasicMaterial color="#b6ccff" transparent opacity={0.42} depthWrite={false} toneMapped={false} fog={false} />
      </instancedMesh>
    );
  }
  if (kind === 'snow') {
    return (
      <instancedMesh ref={meshRef} args={[undefined, undefined, count]} frustumCulled={false}>
        <boxGeometry args={[0.11, 0.11, 0.11]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.86} depthWrite={false} toneMapped={false} />
      </instancedMesh>
    );
  }
  if (kind === 'sakura') {
    return (
      <instancedMesh ref={meshRef} args={[undefined, undefined, count]} frustumCulled={false}>
        <planeGeometry args={[0.17, 0.11]} />
        <meshBasicMaterial color="#ffc0d8" side={THREE.DoubleSide} transparent opacity={0.9} depthWrite={false} toneMapped={false} />
      </instancedMesh>
    );
  }
  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]} frustumCulled={false}>
      <sphereGeometry args={[0.08, 5, 4]} />
      <meshBasicMaterial
        color="#ffe08a"
        transparent
        opacity={0.95}
        depthWrite={false}
        toneMapped={false}
        blending={THREE.AdditiveBlending}
        fog={false}
      />
    </instancedMesh>
  );
}
