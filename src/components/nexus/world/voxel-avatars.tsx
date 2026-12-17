'use client';

// ─── Remote peers in the campus ───────────────────────────────────────────────
// Smoothly interpolated stylized anime avatars for everyone in the study room,
// each wearing their broadcast wardrobe (character, outfit, hair, color,
// accessory) and showing their live study pose. Canvas-sprite nameplates
// ("Dhanavanth • Focusing") keep labels crisp with zero DOM inside the canvas.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { WorldPresence } from '@/lib/nexus/world-multiplayer';
import type { WorldGeometry } from './voxel-world';
import { groundHeightAt } from './voxel-world';
import { CharacterAvatar } from './BedrockSkinAvatar';
import type { AvatarPose } from './AnimeAvatar';
import { sanitizeAvatarConfig } from '@/lib/nexus/wardrobe-catalog';
import { bundledToAvatarSkin, bundledSkinById } from '@/lib/nexus/skin-catalog';

const STATUS_COLORS: Record<WorldPresence['status'], string> = {
  focusing: '#ffc46b',
  break: '#7cffb2',
  exploring: '#dfe9ff',
  in_building: '#c9a2ff',
  building: '#9be7c4',
};

const STATUS_LABELS: Record<WorldPresence['status'], string> = {
  focusing: 'Focusing',
  break: 'On Break',
  exploring: 'Exploring',
  in_building: 'In a Building',
  building: 'Building',
};

function nameplateTexture(name: string, status: WorldPresence['status']): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(10,12,16,0.78)';
  ctx.beginPath();
  ctx.roundRect(4, 8, 248, 48, 14);
  ctx.fill();
  ctx.fillStyle = STATUS_COLORS[status];
  ctx.beginPath();
  ctx.arc(26, 32, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f1f4fa';
  ctx.font = '600 22px Inter, "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const label = `${name} · ${STATUS_LABELS[status]}`;
  ctx.fillText(label.length > 26 ? `${label.slice(0, 25)}…` : label, 42, 33);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function RemoteAvatar({ peer, world, realistic = false }: { peer: WorldPresence; world: WorldGeometry; realistic?: boolean }) {
  const group = useRef<THREE.Group>(null);
  const sprite = useRef<THREE.Sprite>(null);
  const current = useRef({ x: peer.x ?? 0, y: peer.y ?? 3, z: peer.z ?? 0 });
  const poseRef = useRef<AvatarPose>('idle');
  const walkRef = useRef(0);
  const movedRecently = useRef(0);
  // Peer emote: start a fresh local timer whenever presence announces a new id.
  const [emote, setEmote] = useState<{ id: string; start: number } | null>(null);
  useEffect(() => {
    if (!peer.activeEmote) return;
    const id = peer.activeEmote;
    const timer = window.setTimeout(() => setEmote({ id, start: performance.now() }), 0);
    return () => window.clearTimeout(timer);
  }, [peer.activeEmote, peer.user_id]);

  const tex = useMemo(() => nameplateTexture(peer.display_name, peer.status), [peer.display_name, peer.status]);
  useEffect(() => () => tex.dispose(), [tex]);

  // Cosmetics arrive sanitized from presence; clamp again for the renderer.
  const config = useMemo(
    () => sanitizeAvatarConfig({
      character: peer.characterId as never,
      outfit: peer.outfitId as never,
      hair: peer.hairId as never,
      hairColor: peer.hairColorId as never,
      accessory: peer.accessoryId as never,
    }),
    [peer.characterId, peer.outfitId, peer.hairId, peer.hairColorId, peer.accessoryId],
  );

  // Peers only ever broadcast bundled catalog skin ids — anything else
  // (custom imports) falls back to their procedural avatar.
  const skin = useMemo(() => bundledToAvatarSkin(bundledSkinById(peer.skinId)), [peer.skinId]);

  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    // Lerp toward the last broadcast position; snap on first sight.
    const target = { x: peer.x ?? current.current.x, y: peer.y ?? current.current.y, z: peer.z ?? current.current.z };
    const before = { ...current.current };
    const k = Math.min(1, dt * 8);
    current.current.x += (target.x - current.current.x) * k;
    current.current.y += (target.y - current.current.y) * k;
    current.current.z += (target.z - current.current.z) * k;
    const groundY = groundHeightAt(world, current.current.x, current.current.z) + 1;
    const y = Math.max(current.current.y, groundY);
    g.position.set(current.current.x, y, current.current.z);
    if (peer.yaw != null) g.rotation.y = peer.yaw;
    if (sprite.current) sprite.current.position.set(0, 2.35, 0);

    // Pose: broadcast pose wins; local movement detection adds walking.
    const speed = Math.hypot(current.current.x - before.x, current.current.z - before.z) / Math.max(dt, 0.001);
    const moving = speed > 0.7;
    if (moving) movedRecently.current = 0.4;
    else movedRecently.current = Math.max(0, movedRecently.current - dt);

    let pose: AvatarPose = peer.pose === 'studying' ? 'studying'
      : peer.pose === 'singing' ? 'singing'
      : 'idle';
    if (moving || movedRecently.current > 0) pose = 'walking';
    else if (pose === 'idle' && peer.status === 'focusing') pose = 'studying';
    poseRef.current = pose;

    if (pose === 'walking') walkRef.current += dt * 9;
    else walkRef.current *= 0.8;
  });

  return (
    <group ref={group}>
      <CharacterAvatar config={config} skin={skin} poseRef={poseRef} walkRef={walkRef} emote={emote} castShadow={realistic} />
      <sprite ref={sprite} position={[0, 2.35, 0]} scale={[2.6, 0.65, 1]}>
        <spriteMaterial map={tex} transparent depthTest={false} />
      </sprite>
    </group>
  );
}

export function RemoteAvatars({ peers, world, realistic = false }: { peers: WorldPresence[]; world: WorldGeometry; realistic?: boolean }) {
  return (
    <>
      {peers
        .filter((p) => p.user_id !== 'self' && p.x != null)
        .map((p) => <RemoteAvatar key={p.user_id} peer={p} world={world} realistic={realistic} />)}
    </>
  );
}
