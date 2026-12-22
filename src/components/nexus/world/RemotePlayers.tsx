'use client';

// ─── Remote players in the Sanctuary (Supabase Realtime) ──────────────────────
// Every remote player in the live room renders with the shared Bedrock skin
// rig. Network updates land at 10 Hz in a mutable Map (`targets`) — this file
// lerps position and shortest-angle rotation inside useFrame and never
// re-renders per frame. Emotes arrive as React state and play at once.
// Nameplates are canvas sprites (no DOM inside the canvas).

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { MoveAnimState, RemotePlayer, RemoteTarget } from '@/lib/multiplayer';
import type { WorldGeometry } from './voxel-world';
import { groundHeightAt } from './voxel-world';
import { CharacterAvatar } from './BedrockSkinAvatar';
import type { AvatarPose } from './CharacterRig';
import { defaultSkinId } from '@/lib/nexus/wardrobe-catalog';
import { bundledToAvatarSkin, bundledSkinById } from '@/lib/nexus/skin-catalog';

const ROLL_MS = 420;

function nameplateTexture(name: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(10,12,16,0.78)';
  ctx.beginPath();
  ctx.roundRect(6, 12, 244, 40, 14);
  ctx.fill();
  ctx.fillStyle = '#f1f4fa';
  ctx.font = '600 22px Inter, "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = name.length > 18 ? `${name.slice(0, 17)}…` : name;
  ctx.fillText(label, 128, 33);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function poseForAnim(anim: MoveAnimState): AvatarPose {
  if (anim === 'walk' || anim === 'run' || anim === 'roll') return 'walking';
  if (anim === 'jump') return 'jump';
  return 'idle';
}

function RemoteAvatar({
  player,
  targets,
  world,
  realistic = false,
}: {
  player: RemotePlayer;
  targets: Map<string, RemoteTarget>;
  world: WorldGeometry;
  realistic?: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const tilt = useRef<THREE.Group>(null);
  const current = useRef<{ x: number; y: number; z: number; rotY: number } | null>(null);
  const rollStartedAt = useRef(-1);
  const poseRef = useRef<AvatarPose>('idle');
  const walkRef = useRef(0);
  const lastAnim = useRef<MoveAnimState>('idle');

  // Only bundled catalog skin ids ever arrive over the wire; anything else
  // falls back to the default bundled skin.
  const skin = useMemo(
    () => bundledToAvatarSkin(bundledSkinById(player.skinId ?? defaultSkinId())),
    [player.skinId],
  );

  const tex = useMemo(() => nameplateTexture(player.name), [player.name]);
  useEffect(() => () => tex.dispose(), [tex]);

  useFrame((_, rawDt) => {
    const g = group.current;
    if (!g) return;
    const target = targets.get(player.id);
    if (!target) return;
    const dt = Math.min(rawDt, 0.1);

    if (!current.current) {
      // First sight: start at the target so the avatar does not fly in.
      current.current = { x: target.x, y: target.y, z: target.z, rotY: target.rotY };
    }
    const cur = current.current!;

    // Frame-rate independent exponential smoothing toward the latest 10 Hz
    // target — never a snap.
    const posK = 1 - Math.exp(-12 * dt);
    const rotK = 1 - Math.exp(-14 * dt);
    cur.x += (target.x - cur.x) * posK;
    cur.y += (target.y - cur.y) * posK;
    cur.z += (target.z - cur.z) * posK;
    let d = target.rotY - cur.rotY;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    cur.rotY += d * rotK;

    const floorY = groundHeightAt(world, cur.x, cur.z) + 1;
    g.position.set(cur.x, Math.max(cur.y, floorY), cur.z);
    g.rotation.y = cur.rotY;

    // Movement pose + walk cycle from the broadcast anim state.
    const anim = target.animState;
    if (anim !== lastAnim.current) {
      lastAnim.current = anim;
      if (anim !== 'roll') rollStartedAt.current = -1;
    }
    poseRef.current = poseForAnim(anim);
    if (anim === 'walk') walkRef.current += dt * 9;
    else if (anim === 'run' || anim === 'roll') walkRef.current += dt * 13;
    else walkRef.current *= 0.8;

    // Roll: a tucked forward somersault around the centre of mass.
    if (tilt.current) {
      if (anim === 'roll') {
        if (rollStartedAt.current < 0) rollStartedAt.current = performance.now();
        const p = Math.min(1, (performance.now() - rollStartedAt.current) / ROLL_MS);
        tilt.current.rotation.x = p * Math.PI * 2;
      } else {
        tilt.current.rotation.x = 0;
      }
    }
  });

  return (
    <group ref={group}>
      <group ref={tilt} position={[0, 0.95, 0]}>
        <group position={[0, -0.95, 0]}>
          <CharacterAvatar
            skin={skin}
            poseRef={poseRef}
            walkRef={walkRef}
            emote={player.emote}
            castShadow={realistic}
          />
        </group>
      </group>
      <sprite position={[0, 2.3, 0]} scale={[2.4, 0.6, 1]}>
        <spriteMaterial map={tex} transparent depthTest={false} toneMapped={false} />
      </sprite>
    </group>
  );
}

export function RemotePlayers({
  players,
  targets,
  world,
  realistic = false,
}: {
  players: RemotePlayer[];
  targets: Map<string, RemoteTarget>;
  world: WorldGeometry;
  realistic?: boolean;
}) {
  if (players.length === 0) return null;
  return (
    <>
      {players.map((p) => (
        <RemoteAvatar key={p.id} player={p} targets={targets} world={world} realistic={realistic} />
      ))}
    </>
  );
}

export default RemotePlayers;
