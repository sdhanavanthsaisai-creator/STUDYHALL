'use client';

// ─── Shared 3D character stage canvas ─────────────────────────────────────────
// Used by the Profile showcase and the AI companion. It wraps the existing
// CharacterAvatar rigs (anime + Bedrock .mcpack skin) with a small turntable,
// a glowing study scroll and lightweight sparkle/confetti accents. Lazy-loaded
// by its callers through next/dynamic so app pages do not ship Three.js upfront.

import { useEffect, useRef, type MutableRefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { AvatarConfig } from '@/lib/nexus/wardrobe-catalog';
import { CharacterAvatar, type AvatarSkin } from './BedrockSkinAvatar';
import type { CompanionMood } from './CharacterRig';

export interface CharacterStageCanvasProps {
  config: AvatarConfig;
  skin?: AvatarSkin | null;
  emote?: { id: string; start: number } | null;
  companionMood?: CompanionMood | null;
  rotationRef?: MutableRefObject<number>;
  /** Camera height and distance can be tightened for compact cards. */
  cameraZ?: number;
  lookY?: number;
}

function StageAim({ y }: { y: number }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    camera.lookAt(0, y, 0);
  }, [camera, y]);
  return null;
}

function ScrollAndSparkles({ mood }: { mood: CompanionMood }) {
  const scroll = useRef<THREE.Group>(null);
  const sparkles = useRef<THREE.Group>(null);
  const showing = mood === 'thinking' || mood === 'talking';
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (scroll.current) {
      scroll.current.position.y = 1.08 + Math.sin(t * 1.8) * 0.025;
      scroll.current.rotation.z = Math.sin(t * 1.2) * 0.035;
    }
    if (sparkles.current) {
      sparkles.current.rotation.y = t * 0.6;
      sparkles.current.position.y = 1.28 + Math.sin(t * 2.2) * 0.06;
    }
  });
  if (!showing) return null;
  return (
    <>
      <group ref={scroll} position={[-0.28, 1.08, 0.34]} rotation={[0.18, 0.35, -0.18]}>
        <mesh>
          <boxGeometry args={[0.42, 0.36, 0.035]} />
          <meshBasicMaterial color="#ffe7a6" toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.18, 0]}>
          <cylinderGeometry args={[0.045, 0.045, 0.46, 8]} />
          <meshStandardMaterial color="#b9782d" metalness={0.5} roughness={0.4} />
        </mesh>
        <mesh position={[0, -0.18, 0]}>
          <cylinderGeometry args={[0.045, 0.045, 0.46, 8]} />
          <meshStandardMaterial color="#b9782d" metalness={0.5} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.05, 0.025]}>
          <planeGeometry args={[0.27, 0.035]} />
          <meshBasicMaterial color="#567fa8" toneMapped={false} />
        </mesh>
        <mesh position={[0, -0.04, 0.025]}>
          <planeGeometry args={[0.2, 0.03]} />
          <meshBasicMaterial color="#7da4c9" toneMapped={false} />
        </mesh>
        <mesh position={[0.02, -0.12, 0.025]}>
          <planeGeometry args={[0.16, 0.03]} />
          <meshBasicMaterial color="#7da4c9" toneMapped={false} />
        </mesh>
      </group>
      <group ref={sparkles} position={[-0.28, 1.28, 0.34]}>
        {Array.from({ length: 10 }, (_, i) => {
          const a = (i / 10) * Math.PI * 2;
          const r = 0.35 + (i % 3) * 0.11;
          return (
            <mesh key={i} position={[Math.cos(a) * r, Math.sin(a * 2) * 0.22, Math.sin(a) * r]}>
              <octahedronGeometry args={[0.04, 0]} />
              <meshBasicMaterial color={i % 2 ? '#9bf7ff' : '#ffe7a6'} transparent opacity={0.85} toneMapped={false} />
            </mesh>
          );
        })}
      </group>
    </>
  );
}

function CelebrationBurst() {
  const group = useRef<THREE.Group>(null);
  const colors = ['#ffd86b', '#ff9ecb', '#9bf7ff', '#c9a2ff'];
  useFrame((state) => {
    const g = group.current;
    if (!g) return;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < g.children.length; i += 1) {
      const child = g.children[i]!;
      const phase = (t * 1.15 + i * 0.27) % 1.9;
      child.position.y = 2.25 - phase;
      child.position.x = Math.sin(t * 2.2 + i * 1.3) * (0.55 + (i % 3) * 0.22);
      child.position.z = Math.cos(t * 1.7 + i * 0.9) * 0.4;
      child.rotation.x = t * 2 + i;
      child.rotation.z = t * 2.6 + i * 0.5;
    }
  });
  return (
    <group ref={group}>
      {Array.from({ length: 18 }, (_, i) => (
        <mesh key={i} position={[0, 2.2, 0]}>
          <boxGeometry args={[0.07, 0.12, 0.015]} />
          <meshBasicMaterial color={colors[i % colors.length]} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

function StageRig({
  config, skin, emote, companionMood, rotationRef,
}: {
  config: AvatarConfig; skin?: AvatarSkin | null;
  emote?: { id: string; start: number } | null;
  companionMood?: CompanionMood | null;
  rotationRef?: MutableRefObject<number>;
}) {
  const group = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    const g = group.current;
    if (!g || !rotationRef) return;
    g.rotation.y += (rotationRef.current - g.rotation.y) * Math.min(1, dt * 9);
  });
  return (
    <group ref={group} position={[0, -1.0, 0]}>
      <CharacterAvatar config={config} skin={skin} pose="idle" emote={emote} companionMood={companionMood} />
      {companionMood && companionMood !== 'idle' && <ScrollAndSparkles mood={companionMood} />}
      {companionMood === 'celebrating' && <CelebrationBurst />}
    </group>
  );
}

export default function CharacterStageCanvas({
  config, skin, emote, companionMood, rotationRef, cameraZ = 4.4, lookY = 0.22,
}: CharacterStageCanvasProps) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ fov: 32, position: [0, 0.35, cameraZ] }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      style={{ touchAction: 'none' }}
    >
      <StageAim y={lookY} />
      <ambientLight intensity={0.95} />
      <hemisphereLight args={['#fff4df', '#3c4a66', 0.7]} />
      <directionalLight position={[3, 5, 4]} intensity={1.15} />
      <directionalLight position={[-3, 2, -2]} intensity={0.35} color="#9db8ff" />
      <StageRig
        config={config}
        skin={skin}
        emote={emote}
        companionMood={companionMood}
        rotationRef={rotationRef}
      />
    </Canvas>
  );
}
