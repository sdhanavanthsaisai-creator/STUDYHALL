'use client';

// ─── Player controller ────────────────────────────────────────────────────────
// Voxel avatar physics: gravity, jump, sprint, axis-separated AABB collision
// against the block world with 1-block auto step-up, minimap auto-walk and the
// shared `playerRef`/`viewRef` exports the camera rig, minimap and multiplayer
// broadcasts read. The on-screen character is the stylized anime rig whose pose
// reacts to study state: seated with a glowing book while a Pomodoro focus
// runs, singing during the break hangout, walking/jumping as you move.

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { groundHeightAt, isSolidAt, type WorldGeometry } from './voxel-world';
import { PORTAL, PORTAL_RADIUS, SPAWN, WATER_LEVEL, nearestBuilding, dist2 } from './world-layout';
import { inputBus } from './input-bus';
import { playerRef, useWorldUI, viewRef } from './world-store';
import type { AvatarPose } from './AnimeAvatar';
import { CharacterAvatar } from './BedrockSkinAvatar';
import { useEquippedSkin } from '@/lib/nexus/skin-catalog';
import { useIsland } from '@/lib/nexus/island-store';
import { resolveAvatarConfig } from '@/lib/nexus/wardrobe-catalog';
import { useNexus } from '@/lib/nexus/store';

// Physics constants (units: blocks, seconds).
const GRAVITY = 24;
const JUMP_V = 8.4;
const WALK = 4.3;
const SPRINT = 6.9;
const PLAYER_HALF = 0.3;
const PLAYER_HEIGHT = 1.8;
const STEP_UP = 1.05;

interface PlayerProps {
  world: WorldGeometry;
  onNearBuilding: (id: ReturnType<typeof nearestBuilding>) => void;
  onPortalWarp: () => void;
  onMoveBroadcast?: (x: number, y: number, z: number, yaw: number) => void;
  realistic?: boolean;
}

/** Does the player AABB at feet position (px,py,pz) overlap any solid block? */
function aabbBlocked(world: WorldGeometry, px: number, py: number, pz: number): boolean {
  const x0 = Math.floor(px - PLAYER_HALF);
  const x1 = Math.floor(px + PLAYER_HALF - 0.001);
  const z0 = Math.floor(pz - PLAYER_HALF);
  const z1 = Math.floor(pz + PLAYER_HALF - 0.001);
  const y0 = Math.floor(py + 0.06);
  const y1 = Math.floor(py + PLAYER_HEIGHT - 0.06);
  for (let x = x0; x <= x1; x += 1) {
    for (let z = z0; z <= z1; z += 1) {
      for (let y = y0; y <= y1; y += 1) {
        if (isSolidAt(world, x, y, z)) return true;
      }
    }
  }
  return false;
}

/** Highest solid top at or below `fromY` for the player's column footprint. */
function supportBelow(world: WorldGeometry, px: number, pz: number, fromY: number, toY: number): number | null {
  const x0 = Math.floor(px - PLAYER_HALF);
  const x1 = Math.floor(px + PLAYER_HALF - 0.001);
  const z0 = Math.floor(pz - PLAYER_HALF);
  const z1 = Math.floor(pz + PLAYER_HALF - 0.001);
  let best: number | null = null;
  const yTop = Math.floor(fromY - 0.001);
  const yBottom = Math.floor(toY - 0.001);
  for (let x = x0; x <= x1; x += 1) {
    for (let z = z0; z <= z1; z += 1) {
      for (let y = yTop; y >= yBottom; y -= 1) {
        if (isSolidAt(world, x, y, z)) {
          if (best === null || y + 1 > best) best = y + 1;
          break; // highest solid in this column within the swept range
        }
      }
    }
  }
  return best;
}

// ─── Controller ───────────────────────────────────────────────────────────────

export function VoxelPlayer({ world, onNearBuilding, onPortalWarp, onMoveBroadcast, realistic = false }: PlayerProps) {
  const cameraMode = useWorldUI((s) => s.camera);
  const emote = useWorldUI((s) => s.emote);
  const resetTick = useWorldUI((s) => s.resetTick);
  const fastTravel = useWorldUI((s) => s.fastTravel);
  const groupRef = useRef<THREE.Group>(null);

  const pos = useRef({ x: SPAWN.x, y: 6, z: SPAWN.z });
  const vel = useRef({ x: 0, y: 0, z: 0 });
  const yaw = useRef(Math.PI); // facing north (toward the tower) at spawn
  const faceYaw = useRef(Math.PI); // visible character facing (follows movement)
  const pitch = useRef(0.18);
  const grounded = useRef(false);
  const walkPhase = useRef(0);
  const poseRef = useRef<AvatarPose>('idle');
  const lastBroadcast = useRef(0);
  const lastNear = useRef<string | null>(null);
  const visualY = useRef<number | null>(null);

  const wardrobeEquipped = useNexus((s) => s.wardrobe.equipped);
  const avatarConfig = useMemo(() => resolveAvatarConfig(wardrobeEquipped), [wardrobeEquipped]);
  const equippedSkin = useEquippedSkin();

  // Initial drop onto the plaza surface.
  useEffect(() => {
    const g = groundHeightAt(world, pos.current.x, pos.current.z) + 1;
    if (pos.current.y < g) pos.current.y = g + 0.1;
    playerRef.x = pos.current.x;
    playerRef.y = pos.current.y;
    playerRef.z = pos.current.z;
    playerRef.yaw = yaw.current;
  }, [world]);

  // Fast Travel from the Sanctuary Map: land at the shrine entrance, clear
  // momentum and consume the one-shot request so it never fires twice.
  useEffect(() => {
    if (!fastTravel) return;
    const g = groundHeightAt(world, fastTravel.x, fastTravel.z) + 1;
    pos.current.x = fastTravel.x;
    pos.current.y = g + 0.1;
    pos.current.z = fastTravel.z;
    vel.current.x = 0;
    vel.current.y = 0;
    vel.current.z = 0;
    grounded.current = false;
    visualY.current = pos.current.y;
    faceYaw.current = yaw.current;
    playerRef.x = pos.current.x;
    playerRef.y = pos.current.y;
    playerRef.z = pos.current.z;
    playerRef.yaw = yaw.current;
    playerRef.moving = false;
    const ui = useWorldUI.getState();
    ui.setWalkPath(null);
    ui.clearFastTravel(fastTravel.tick);
  }, [fastTravel, world]);

  // Reset View / Center on Character: snap the orbit behind the character.
  useEffect(() => {
    if (resetTick === 0) return;
    yaw.current = faceYaw.current;
    viewRef.yaw = yaw.current;
    viewRef.orbitYaw = 0;
    viewRef.orbitPitch = 0.24;
    pitch.current = 0.18;
    viewRef.pitch = 0.18;
  }, [resetTick]);

  // Long-press (420ms) on the character opens the radial emote wheel on phones.
  // Any drag over 10px cancels it so camera orbit still feels natural.
  const pressRef = useRef<{
    id: number; timer: number; x: number; y: number;
    move: (ev: PointerEvent) => void; up: () => void; other: (ev: PointerEvent) => void;
  } | null>(null);
  const cancelLongPress = () => {
    const p = pressRef.current;
    if (!p) return;
    window.clearTimeout(p.timer);
    window.removeEventListener('pointermove', p.move);
    window.removeEventListener('pointerup', p.up);
    window.removeEventListener('pointercancel', p.up);
    window.removeEventListener('pointerdown', p.other);
    pressRef.current = null;
  };
  const beginLongPress = (e: ThreeEvent<PointerEvent>) => {
    const ui = useWorldUI.getState();
    // Only the first touch can start a press: a second finger landing on the
    // character must not restart it while a pinch or twist is in progress.
    if (!e.nativeEvent.isPrimary) return;
    // The Sim map (Diorama) and Build Mode own their gestures: taps and two-finger
    // holds must never open the emote wheel there.
    if (ui.buildMode || ui.camera === 'iso' || ui.openBuilding || ui.emoteOpen || ui.mapOpen) return;
    const x = e.clientX;
    const y = e.clientY;
    const startId = e.nativeEvent.pointerId;
    // A second finger on the character cancels the press and must not restart it.
    if (pressRef.current && pressRef.current.id !== startId) {
      cancelLongPress();
      return;
    }
    cancelLongPress();
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - x, ev.clientY - y) > 10) cancelLongPress();
    };
    const up = () => cancelLongPress();
    // A second finger anywhere cancels the press so pinch / twist stays clean.
    const other = (ev: PointerEvent) => {
      if (ev.pointerId !== startId) cancelLongPress();
    };
    const timer = window.setTimeout(() => {
      if (useNexus.getState().settings.haptics && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(16);
      }
      useWorldUI.getState().setEmoteOpen(true);
      cancelLongPress();
    }, 420);
    pressRef.current = { id: startId, timer, x, y, move, up, other };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('pointerdown', other);
  };
  useEffect(() => () => {
    const p = pressRef.current;
    if (p) {
      window.clearTimeout(p.timer);
      window.removeEventListener('pointermove', p.move);
      window.removeEventListener('pointerup', p.up);
      window.removeEventListener('pointercancel', p.up);
      window.removeEventListener('pointerdown', p.other);
      pressRef.current = null;
    }
  }, []);

  // Keyboard → input bus (mouse/touch look handled on the canvas element).
  useEffect(() => {
    const keys = new Set<string>();
    const apply = () => {
      const up = keys.has('w') || keys.has('arrowup');
      const down = keys.has('s') || keys.has('arrowdown');
      const left = keys.has('a') || keys.has('arrowleft');
      const right = keys.has('d') || keys.has('arrowright');
      inputBus.moveZ = (up ? 1 : 0) - (down ? 1 : 0);
      inputBus.moveX = (right ? 1 : 0) - (left ? 1 : 0);
      inputBus.sprint = keys.has('shift');
    };
    const isTyping = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    };
    const onDown = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      // Build Mode, interior overlays and the iso Sim map own the keyboard: no walking.
      const ui = useWorldUI.getState();
      if (ui.buildMode || ui.openBuilding || ui.camera === 'iso' || ui.emoteOpen || ui.mapOpen) return;
      const k = e.key.toLowerCase();
      if (k === ' ') {
        e.preventDefault();
        inputBus.jump = true;
      }
      keys.add(k);
      apply();
    };
    const onUp = (e: KeyboardEvent) => {
      keys.delete(e.key.toLowerCase());
      apply();
    };
    const onBlur = () => { keys.clear(); apply(); };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
      keys.clear();
    };
  }, []);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20); // clamp after a tab stall
    const p = pos.current;
    const v = vel.current;
    const nowMs = performance.now();
    const walkPath = useWorldUI.getState().walkPath;
    const frozen = useWorldUI.getState().openBuilding !== null || useWorldUI.getState().buildMode || useWorldUI.getState().mapOpen;

    // Auto-walk (minimap click): follow the A* waypoints, popping each on
    // arrival; the last pop clears the route and hands control back.
    let mx = inputBus.moveX;
    let mz = inputBus.moveZ;
    let autoWalking = false;
    if (walkPath && walkPath.length > 0 && !frozen) {
      const target = walkPath[0];
      const dx = target.x - p.x;
      const dz = target.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 1.4) {
        const rest = walkPath.slice(1);
        useWorldUI.getState().setWalkPath(rest.length > 0 ? rest : null);
      } else {
        autoWalking = true;
        yaw.current = Math.atan2(dx, dz);
        mz = 1;
        mx = 0;
      }
    }

    if (frozen) { mx = 0; mz = 0; }

    // Look. In follow cam the drag orbits the camera 360° around the character
    // (character facing is independent); in first / shoulder cam it turns the
    // view. Dragging up raises the camera.
    const ui = useWorldUI.getState();
    const followCam = ui.camera === 'follow' && !ui.buildMode && !ui.openBuilding;
    if (followCam) {
      viewRef.orbitYaw -= inputBus.lookDX * 0.0042;
      viewRef.orbitPitch = THREE.MathUtils.clamp(viewRef.orbitPitch - inputBus.lookDY * 0.0034, 0.17, 1.32);
    } else if (!ui.buildMode && !ui.openBuilding) {
      yaw.current -= inputBus.lookDX * 0.0042;
      pitch.current = THREE.MathUtils.clamp(pitch.current - inputBus.lookDY * 0.0034, -0.55, 1.15);
    }
    inputBus.lookDX = 0;
    inputBus.lookDY = 0;

    // Movement is camera-relative: W walks away from the camera even after orbiting.
    const speed = (inputBus.sprint ? SPRINT : WALK) * (p.y < WATER_LEVEL + 0.6 ? 0.55 : 1);
    const len = Math.hypot(mx, mz) || 1;
    const moveYaw = followCam ? yaw.current + viewRef.orbitYaw : yaw.current;
    const sin = Math.sin(moveYaw);
    const cos = Math.cos(moveYaw);
    const dirX = ((mx / len) * cos + (mz / len) * sin) * speed;
    const dirZ = ((mz / len) * cos - (mx / len) * sin) * speed;

    // Horizontal, axis by axis, with 1-block step-up. `walled` records that
    // the wanted move was fully blocked (auto-walk then hops instead of
    // grinding) — a plain flag keeps the compiler's memoization happy.
    let walled = false;
    const tryAxis = (axis: 'x' | 'z', delta: number) => {
      if (delta === 0) return;
      const next = { x: p.x, y: p.y, z: p.z };
      next[axis] += delta;
      if (!aabbBlocked(world, next.x, next.y, next.z)) {
        p[axis] = next[axis];
        return;
      }
      if (grounded.current) {
        const step = { x: next.x, y: p.y + STEP_UP, z: next.z };
        if (!aabbBlocked(world, step.x, step.y, step.z)) {
          p[axis] = next[axis];
          p.y += STEP_UP; // the visual mesh eases this jump below
          return;
        }
      }
      walled = true; // blocked — slide along the other axis only
    };
    tryAxis('x', dirX * dt);
    tryAxis('z', dirZ * dt);

    // Auto-jump: auto-walk that gets walled (a 2-block ledge or a tree) hops
    // instead of grinding — the step-up solver only climbs a single block.
    if (autoWalking && grounded.current && walled && (mx !== 0 || mz !== 0)) {
      inputBus.jump = true;
    }

    // Jump.
    if (inputBus.jump && grounded.current) {
      v.y = JUMP_V;
      grounded.current = false;
    }
    inputBus.jump = false;

    // Gravity + vertical collision.
    v.y -= GRAVITY * dt;
    const prevY = p.y;
    p.y += v.y * dt;
    if (v.y <= 0) {
      const support = supportBelow(world, p.x, p.z, prevY + 0.02, p.y);
      if (support !== null && p.y <= support) {
        p.y = support;
        v.y = 0;
        grounded.current = true;
      } else {
        grounded.current = false;
      }
    } else if (aabbBlocked(world, p.x, p.y, p.z)) {
      // Head bump.
      p.y = prevY;
      v.y = 0;
    }
    // Never fall out of the world.
    if (p.y < -8) {
      p.x = SPAWN.x;
      p.z = SPAWN.z;
      p.y = groundHeightAt(world, SPAWN.x, SPAWN.z) + 2;
      v.y = 0;
    }

    // Shared refs for the camera rig / minimap / HUD.
    const movingNow = Math.abs(mx) + Math.abs(mz) > 0.05;
    if (movingNow) {
      // Face the direction of travel; walking interrupts an emote.
      const heading = moveYaw + Math.atan2(mx, mz);
      let diff = heading - faceYaw.current;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      faceYaw.current += diff * Math.min(1, dt * 12);
      if (ui.emote) ui.clearEmote();
    }
    playerRef.x = p.x;
    playerRef.y = p.y;
    playerRef.z = p.z;
    playerRef.yaw = followCam ? faceYaw.current : yaw.current;
    playerRef.moving = movingNow;
    playerRef.vy = v.y;
    viewRef.yaw = yaw.current;
    viewRef.pitch = pitch.current;
    if (movingNow) walkPhase.current += dt * (inputBus.sprint ? 13 : 9);
    else walkPhase.current *= 0.8;

    // Pose: study state drives the anime rig (read once per frame, no render).
    {
      const pomo = useIsland.getState().pomo;
      const hangoutOpen = useWorldUI.getState().hangoutOpen;
      let next: AvatarPose = 'idle';
      if (movingNow) next = 'walking';
      else if (!grounded.current && v.y > 2.5) next = 'jump';
      else if (pomo.phase === 'focus') next = 'studying';
      else if ((pomo.phase === 'break' || pomo.phase === 'longBreak') && hangoutOpen) next = 'singing';
      poseRef.current = next;
    }

    // Smooth the visual step-up.
    visualY.current = visualY.current == null ? p.y : THREE.MathUtils.lerp(visualY.current, p.y, Math.min(1, dt * 16));
    if (Math.abs(visualY.current - p.y) > 2) visualY.current = p.y;

    // Proximity prompts + portal warp.
    {
      const near = frozen ? null : nearestBuilding(p.x, p.z);
      const nearKey = near ?? 'none';
      if (nearKey !== lastNear.current) {
        lastNear.current = nearKey;
        onNearBuilding(near);
      }
      if (!frozen && dist2(p.x, p.z, PORTAL.x, PORTAL.z) < PORTAL_RADIUS * PORTAL_RADIUS) {
        onPortalWarp();
      }
    }

    // Drive the avatar group directly (no React re-render at 60fps).
    const g = groupRef.current;
    if (g) {
      g.position.set(p.x, visualY.current ?? p.y, p.z);
      g.rotation.y = followCam ? faceYaw.current : yaw.current;
    }

    // Multiplayer move broadcast, 10 Hz.
    if (onMoveBroadcast && nowMs - lastBroadcast.current >= 100) {
      lastBroadcast.current = nowMs;
      onMoveBroadcast(p.x, p.y, p.z, yaw.current);
    }
  });

  return (
    <group ref={groupRef} position={[SPAWN.x, 6, SPAWN.z]} onPointerDown={beginLongPress}>
      {cameraMode !== 'first' && (
        <CharacterAvatar config={avatarConfig} skin={equippedSkin} poseRef={poseRef} walkRef={walkPhase} emote={emote} castShadow={realistic} />
      )}
      {/* simple blob shadow keeps the avatar grounded visually (real shadows replace it) */}
      <mesh position={[0, 0.03, 0]} rotation-x={-Math.PI / 2} visible={!realistic}>
        <planeGeometry args={[0.72, 0.72]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.28} depthWrite={false} />
      </mesh>
    </group>
  );
}
