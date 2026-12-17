'use client';

// ─── Building showcase ornaments ──────────────────────────────────────────────
// Lv.2+ shrines get a floating crest badge, and the Settings Shrine gains
// animated clockwork gears (Lv.3), holographic astrolabe rings (Lv.4) and an
// aurora crystal (Lv.5). Animation stops under reduced motion / reduce3d.

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useNexus } from '@/lib/nexus/store';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { BUILDING_IDS } from './world-layout';
import { BUILDINGS } from './world-layout';

function crestTexture(level: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 96);
  ctx.fillStyle = 'rgba(10,12,20,0.86)';
  ctx.beginPath();
  ctx.roundRect(10, 10, 236, 76, 24);
  ctx.fill();
  ctx.strokeStyle = level >= 5 ? '#ffe08a' : level >= 3 ? '#6fd6e8' : '#e8c37a';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#fff6d8';
  ctx.font = '800 46px Inter, "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`Lv. ${level}`, 128, 52);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Floating Lv. X crests over every upgraded shrine (Lv.2+). */
export function BuildingLevelCrests() {
  const buildingLevels = useNexus((s) => s.buildingLevels);
  const textures = useMemo(() => {
    const map = new Map<number, THREE.CanvasTexture>();
    for (const level of [2, 3, 4, 5]) map.set(level, crestTexture(level));
    return map;
  }, []);
  useEffect(() => () => { textures.forEach((t) => t.dispose()); }, [textures]);
  return (
    <>
      {BUILDING_IDS.map((id) => {
        const level = Math.min(5, Math.max(1, Math.round(buildingLevels?.[id] ?? 1)));
        if (level < 2) return null;
        const b = BUILDINGS[id];
        const tex = textures.get(level)!;
        return (
          <sprite
            key={`${id}-${level}`}
            position={[b.x, b.ground + b.h + 5.2 + (level - 1) * 0.32, b.z]}
            scale={[2.7, 1.02, 1]}
            renderOrder={7}
          >
            <spriteMaterial map={tex} transparent depthWrite={false} depthTest={false} toneMapped={false} />
          </sprite>
        );
      })}
    </>
  );
}

function Gear({ x, y, z, color, radius, dir, animate }: {
  x: number; y: number; z: number; color: string; radius: number; dir: number; animate: boolean;
}) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (animate && ref.current) ref.current.rotation.z += dt * 0.9 * dir;
  });
  const teeth = useMemo(() => Array.from({ length: 8 }, (_, i) => (i / 8) * Math.PI * 2), []);
  return (
    <group ref={ref} position={[x, y, z]}>
      <mesh>
        <torusGeometry args={[radius, 0.13, 8, 20]} />
        <meshStandardMaterial color={color} metalness={0.7} roughness={0.3} />
      </mesh>
      {teeth.map((a, i) => (
        <mesh key={i} position={[Math.cos(a) * (radius + 0.2), Math.sin(a) * (radius + 0.2), 0]} rotation={[0, 0, a]}>
          <boxGeometry args={[0.3, 0.18, 0.16]} />
          <meshStandardMaterial color={color} metalness={0.7} roughness={0.35} />
        </mesh>
      ))}
    </group>
  );
}

function HaloRing({ y, tilt, color, animate }: { y: number; tilt: number; color: string; animate: boolean }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    if (animate && ref.current) ref.current.rotation.z += dt * 0.35;
  });
  return (
    <mesh ref={ref} position={[0, y, 0]} rotation={[tilt, 0.25, 0]}>
      <torusGeometry args={[2.15, 0.09, 8, 36]} />
      <meshBasicMaterial color={color} transparent opacity={0.78} toneMapped={false} />
    </mesh>
  );
}

/** Settings Shrine animated crown: gears, holographic rings, aurora crystal. */
export function SettingsShrineOrnaments() {
  const level = useNexus((s) => Math.min(5, Math.max(1, Math.round(s.buildingLevels?.boutique ?? 1))));
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const motion = useEffectiveMotion();
  const animate = !reduce3d && motion === 'full';
  const b = BUILDINGS.boutique;
  const crystal = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!animate || !crystal.current) return;
    crystal.current.rotation.y = state.clock.elapsedTime * 0.5;
    crystal.current.position.y = 3.2 + Math.sin(state.clock.elapsedTime * 1.4) * 0.18;
  });
  const baseY = b.ground + b.h + 5.2;
  return (
    <group position={[b.x, baseY, b.z]}>
      {level >= 3 && (
        <>
          <Gear x={-1.7} y={0.2} z={0.5} color="#c9903f" radius={0.85} dir={1} animate={animate} />
          <Gear x={1.7} y={0.65} z={0.5} color="#ffd86b" radius={0.65} dir={-1} animate={animate} />
        </>
      )}
      {level >= 4 && (
        <>
          <HaloRing y={1.6} tilt={Math.PI / 3} color="#8fe9ff" animate={animate} />
          <HaloRing y={2.0} tilt={-Math.PI / 3} color="#ffd86b" animate={animate} />
        </>
      )}
      {level >= 5 && (
        <>
          <mesh ref={crystal} position={[0, 3.2, 0]}>
            <octahedronGeometry args={[0.7, 0]} />
            <meshBasicMaterial color="#9bf7ff" transparent opacity={0.9} toneMapped={false} />
          </mesh>
          <pointLight position={[0, 3.2, 0]} color="#8fe9ff" intensity={1.5} distance={12} />
        </>
      )}
    </group>
  );
}
