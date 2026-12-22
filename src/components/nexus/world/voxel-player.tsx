'use client';

// ─── Player controller ────────────────────────────────────────────────────────
// Voxel avatar physics: gravity, jump, sprint, axis-separated AABB collision
// against the block world with 1-block auto step-up, minimap auto-walk and the
// shared `playerRef`/`viewRef` exports the camera rig, minimap and multiplayer
// broadcasts read. The on-screen character is the Bedrock skin rig whose pose
// reacts to study state: seated with a glowing book while a Pomodoro focus
// runs, singing during the break hangout, walking/jumping as you move.

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { groundHeightAt, isSolidAt, type WorldGeometry } from './voxel-world';
import { PORTAL, PORTAL_RADIUS, SPAWN, WATER_LEVEL, nearestBuilding, dist2 } from './world-layout';
import { inputBus } from './input-bus';
import { playerRef, useWorldUI, viewRef } from './world-store';
import { seatById } from './seat-layout';
import { cameraRelativeMove, rigCameraYaw } from './movement';
import { groundPuff } from './voxel-effects';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import type { AvatarPose } from './CharacterRig';
import type { MoveAnimState } from '@/lib/multiplayer';
import { CharacterAvatar } from './BedrockSkinAvatar';
import { useEquippedSkin } from '@/lib/nexus/skin-catalog';
import { useIsland } from '@/lib/nexus/island-store';
import { useNexus, useUI } from '@/lib/nexus/store';

// Physics constants (units: blocks, seconds).
const GRAVITY = 24;
const JUMP_V = 8.4;
const WALK = 4.3;
const SPRINT = 6.9;
const PLAYER_HALF = 0.3;
const PLAYER_HEIGHT = 1.8;
const STEP_UP = 1.05;
const ROLL_SPEED = 10.5;
const SPRINT_ROLL_SPEED = 12.6;
const ROLL_MS = 420;
const ROLL_COOLDOWN_MS = 600;
const JUMP_BUFFER_MS = 120;
const ROLL_BUFFER_MS = 120;
const COYOTE_MS = 90;
const ACCEL = 42;
const DECEL = 34;
const AIR_ACCEL = 22;
/** Centre-of-mass height above the feet — the somersault pivots around this. */
const COM_Y = 0.95;

interface PlayerProps {
  world: WorldGeometry;
  onNearBuilding: (id: ReturnType<typeof nearestBuilding>) => void;
  onPortalWarp: () => void;
  onMoveBroadcast?: (x: number, y: number, z: number, yaw: number) => void;
  /** Live multiplayer transform — the room hook throttles to 10 Hz with a dead-band. */
  onTransformBroadcast?: (pos: { x: number; y: number; z: number }, rotY: number, animState: MoveAnimState) => void;
  realistic?: boolean;
  /** 0 day .. 1 evening/night - brightens the character key/rim lights after dusk. */
  lanternGlow?: number;
  /** Share sit/stand changes over room presence (seat id or null). */
  onSeatBroadcast?: (seatId: string | null, isSeated: boolean) => void;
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

export function VoxelPlayer({ world, onNearBuilding, onPortalWarp, onMoveBroadcast, onTransformBroadcast, realistic = false, lanternGlow = 0, onSeatBroadcast }: PlayerProps) {
  const cameraMode = useWorldUI((s) => s.camera);
  const emote = useWorldUI((s) => s.emote);
  const resetTick = useWorldUI((s) => s.resetTick);
  const fastTravel = useWorldUI((s) => s.fastTravel);
  const groupRef = useRef<THREE.Group>(null);
  const rollPivotRef = useRef<THREE.Group>(null);
  const avatarWrapRef = useRef<THREE.Group>(null);
  const lightRigRef = useRef<THREE.Group>(null);
  const lastSeatRef = useRef<string | null>(null);
  /** Horizontal velocity with smooth accel/decel; kept through jumps. */
  const hv = useRef({ x: 0, z: 0 });
  const lastGroundedAt = useRef(-Infinity);
  const rollBufferAt = useRef(-Infinity);
  const squash = useRef(1);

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
  const jumpBufferAt = useRef(-Infinity);
  const roll = useRef({ startedAt: -Infinity, activeUntil: -Infinity, readyAt: -Infinity, dirX: 0, dirZ: 0 });

  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const motion = useEffectiveMotion();
  const allowRollTilt = motion === 'full' && !reduce3d;

  const equippedSkin = useEquippedSkin();
  const keyIntensity = 5.6 + lanternGlow * 2.6;
  const rimIntensity = 4.2 + lanternGlow * 2.4;

  // Dev-only handles for automated browser checks (never in a production build).
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    const w = window as unknown as {
      __nexusWorld?: { player: typeof playerRef; view: typeof viewRef; input: typeof inputBus; teleport: (x: number, z: number) => void };
    };
    w.__nexusWorld = {
      player: playerRef,
      view: viewRef,
      input: inputBus,
      teleport: (x: number, z: number) => {
        pos.current.x = x;
        pos.current.z = z;
        pos.current.y = groundHeightAt(world, x, z) + 0.05;
        vel.current.x = 0; vel.current.y = 0; vel.current.z = 0;
        grounded.current = false;
        visualY.current = null;
      },
    };
    return () => { if (w.__nexusWorld?.player === playerRef) delete w.__nexusWorld; };
  }, [world]);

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
    ui.standUp();
    ui.setWalkPath(null);
    ui.clearFastTravel(fastTravel.tick);
    roll.current.activeUntil = performance.now();
    playerRef.rolling = false;
    playerRef.seated = false;
    playerRef.seatId = null;
    lastSeatRef.current = null;
    onSeatBroadcast?.(null, false);
  }, [fastTravel, world, onSeatBroadcast]);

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
    if (ui.buildMode || ui.camera === 'iso' || ui.openBuilding || ui.emoteOpen || ui.mapOpen || ui.focusPickerOpen) return;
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
      if (ui.buildMode || ui.openBuilding || ui.camera === 'iso' || ui.emoteOpen || ui.mapOpen || ui.focusPickerOpen || ui.settingsPanel || ui.towerOpen || useUI.getState().aiOpen) return;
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
    const ui = useWorldUI.getState();
    const walkPath = ui.walkPath;
    const seatedSeat = ui.seatedSeatId ? seatById(ui.seatedSeatId) : null;
    const frozen = ui.openBuilding !== null || ui.buildMode || ui.mapOpen || ui.focusPickerOpen || ui.settingsPanel !== null || ui.towerOpen || seatedSeat !== null || useUI.getState().aiOpen;

    // Seated on an interactive seat: hold the studying pose until the player stands.
    if (seatedSeat) {
      const wantsStand = Math.abs(inputBus.moveX) > 0.05 || Math.abs(inputBus.moveZ) > 0.05
        || Boolean(ui.walkPath && ui.walkPath.length > 0) || inputBus.jump || inputBus.roll;
      if (wantsStand) {
        inputBus.jump = false;
        inputBus.roll = false;
        ui.standUp();
        ui.setWalkPath(null);
        p.x = seatedSeat.standX;
        p.z = seatedSeat.standZ;
        p.y = seatedSeat.y;
        visualY.current = seatedSeat.y;
        faceYaw.current = seatedSeat.yaw;
        v.x = 0; v.y = 0; v.z = 0;
        grounded.current = true;
        playerRef.seated = false;
        playerRef.seatId = null;
        lastSeatRef.current = null;
        onSeatBroadcast?.(null, false);
      } else {
        p.x = seatedSeat.x;
        p.y = seatedSeat.y;
        p.z = seatedSeat.z;
        v.x = 0; v.y = 0; v.z = 0;
        hv.current.x = 0; hv.current.z = 0;
        grounded.current = true;
        lastGroundedAt.current = nowMs;
        faceYaw.current = seatedSeat.yaw;
        playerRef.x = p.x; playerRef.y = p.y; playerRef.z = p.z; playerRef.yaw = seatedSeat.yaw;
        playerRef.moving = false; playerRef.vy = 0; playerRef.rolling = false;
        playerRef.seated = true; playerRef.seatId = seatedSeat.id;
        poseRef.current = 'seated';
        if (lastSeatRef.current !== seatedSeat.id) {
          lastSeatRef.current = seatedSeat.id;
          onSeatBroadcast?.(seatedSeat.id, true);
        }
        const g = groupRef.current;
        if (g) {
          g.position.set(p.x, p.y, p.z);
          g.rotation.order = 'YXZ';
          g.rotation.y = seatedSeat.yaw;
          g.rotation.x = 0;
        }
        if (rollPivotRef.current) rollPivotRef.current.rotation.x = 0;
        if (avatarWrapRef.current) avatarWrapRef.current.scale.set(1, 1, 1);
        squash.current = 1;
        if (lightRigRef.current) lightRigRef.current.position.set(p.x, p.y, p.z);
        if (onMoveBroadcast && nowMs - lastBroadcast.current >= 100) {
          lastBroadcast.current = nowMs;
          onMoveBroadcast(p.x, p.y, p.z, seatedSeat.yaw);
        }
        onTransformBroadcast?.({ x: p.x, y: p.y, z: p.z }, seatedSeat.yaw, 'idle');
        return;
      }
    }
    if (lastSeatRef.current !== null) {
      // Standing up (E / Space / movement / UI button) always lands on the
      // safe floor cell beside the seat, never inside it or the desk.
      const prevSeat = seatById(lastSeatRef.current);
      if (prevSeat) {
        p.x = prevSeat.standX;
        p.z = prevSeat.standZ;
        p.y = prevSeat.y;
        visualY.current = prevSeat.y;
        v.x = 0; v.y = 0; v.z = 0;
        hv.current.x = 0; hv.current.z = 0;
        grounded.current = true;
        lastGroundedAt.current = nowMs;
      }
      lastSeatRef.current = null;
      onSeatBroadcast?.(null, false);
    }
    playerRef.seated = false;
    playerRef.seatId = null;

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
        ui.setWalkPath(rest.length > 0 ? rest : null);
      } else {
        autoWalking = true;
        yaw.current = Math.atan2(dx, dz);
        mz = 1;
        mx = 0;
      }
    }

    if (frozen) {
      mx = 0;
      mz = 0;
      roll.current.activeUntil = nowMs;
      playerRef.rolling = false;
    }

    // Look. In follow cam the drag orbits the camera 360° around the character
    // (character facing is independent); in first / shoulder cam it turns the
    // view. Dragging up raises the camera. Sensitivity comes from the camera
    // settings popover (0.4–2.0).
    const followCam = ui.camera === 'follow' && !ui.buildMode && !ui.openBuilding;
    const sens = ui.lookSensitivity || 1;
    if (followCam) {
      viewRef.orbitYaw -= inputBus.lookDX * 0.0042 * sens;
      viewRef.orbitPitch = THREE.MathUtils.clamp(viewRef.orbitPitch - inputBus.lookDY * 0.0034 * sens, 0.17, 1.32);
    } else if (!ui.buildMode && !ui.openBuilding) {
      yaw.current -= inputBus.lookDX * 0.0042 * sens;
      pitch.current = THREE.MathUtils.clamp(pitch.current - inputBus.lookDY * 0.0034 * sens, -0.55, 1.15);
    }
    inputBus.lookDX = 0;
    inputBus.lookDY = 0;

    // Movement is camera-relative. The follow rig orbits at azimuth
    // (yaw + orbitYaw), which matches a standard Three.js camera yaw of that
    // azimuth + π. `cameraRelativeMove` keeps D/right on screen-right at every
    // camera angle and clamps diagonals to length 1.
    const baseYaw = followCam ? yaw.current + viewRef.orbitYaw : yaw.current;
    const cameraYaw = rigCameraYaw(baseYaw);
    const baseSpeed = (inputBus.sprint ? SPRINT : WALK) * (p.y < WATER_LEVEL + 0.6 ? 0.55 : 1);
    let dirX = 0;
    let dirZ = 0;
    if (autoWalking && walkPath && walkPath[0]) {
      const target = walkPath[0];
      const adx = target.x - p.x;
      const adz = target.z - p.z;
      const al = Math.hypot(adx, adz) || 1;
      dirX = adx / al;
      dirZ = adz / al;
    } else {
      const moved = cameraRelativeMove({ moveX: mx, moveZ: mz }, cameraYaw);
      dirX = moved.x;
      dirZ = moved.z;
    }

    // Action triggers: both jump and roll buffer for 120ms, so rapid taps —
    // and a press just before landing or stepping off a ledge — still fire.
    if (inputBus.jump) {
      inputBus.jump = false;
      if (!frozen) jumpBufferAt.current = nowMs;
    }
    if (inputBus.roll) {
      inputBus.roll = false;
      if (!frozen) rollBufferAt.current = nowMs;
    }
    const r = roll.current;
    const withinCoyote = nowMs - lastGroundedAt.current <= COYOTE_MS;
    if (nowMs >= r.readyAt && nowMs - rollBufferAt.current <= ROLL_BUFFER_MS
      && (grounded.current || withinCoyote)) {
      rollBufferAt.current = -Infinity;
      let rx = dirX;
      let rz = dirZ;
      if (Math.hypot(rx, rz) < 0.05) {
        // Standing still: roll where the avatar faces (model forward is +Z).
        rx = Math.sin(faceYaw.current);
        rz = Math.cos(faceYaw.current);
      }
      const rl = Math.hypot(rx, rz) || 1;
      r.dirX = rx / rl;
      r.dirZ = rz / rl;
      r.startedAt = nowMs;
      r.activeUntil = nowMs + ROLL_MS;
      r.readyAt = nowMs + ROLL_MS + ROLL_COOLDOWN_MS;
      playerRef.rolling = true;
      playerRef.rollingSince = nowMs;
      ui.clearEmote();
      groundPuff(p.x, p.y + 0.12, p.z, 'dust');
    }
    const rolling = nowMs >= r.startedAt && nowMs < r.activeUntil;

    // Horizontal velocity with smooth acceleration / deceleration. A roll
    // carries sprint momentum into a faster forward burst; a sprint-jump keeps
    // its full horizontal speed in the air because velocity is never reset.
    const rollSpeed = inputBus.sprint ? SPRINT_ROLL_SPEED : ROLL_SPEED;
    let wantVx = 0;
    let wantVz = 0;
    if (rolling) {
      wantVx = r.dirX * rollSpeed;
      wantVz = r.dirZ * rollSpeed;
    } else {
      const dl = Math.hypot(dirX, dirZ);
      if (dl > 0.01) {
        // Analog joystick magnitude scales the target speed (walk → sprint).
        const speed = baseSpeed * Math.min(1, dl);
        wantVx = (dirX / dl) * speed;
        wantVz = (dirZ / dl) * speed;
      }
    }
    const hvRef = hv.current;
    const pushing = Math.hypot(wantVx, wantVz) > 0.01;
    const rate = rolling ? 400 : grounded.current ? (pushing ? ACCEL : DECEL) : AIR_ACCEL;
    const blend = Math.min(1, rate * dt);
    hvRef.x += (wantVx - hvRef.x) * blend;
    hvRef.z += (wantVz - hvRef.z) * blend;
    if (!pushing && Math.hypot(hvRef.x, hvRef.z) < 0.02) {
      hvRef.x = 0;
      hvRef.z = 0;
    }

    // Horizontal, axis by axis, with 1-block step-up. Blocking one axis leaves
    // the other free, so the character slides smoothly along walls, pillars,
    // torii gates and furniture instead of snagging. `walled` records that the
    // wanted move was fully blocked (auto-walk then hops instead of grinding).
    let walled = false;
    const tryAxis = (axis: 'x' | 'z', delta: number) => {
      if (delta === 0) return;
      const next = { x: p.x, y: p.y, z: p.z };
      next[axis] += delta;
      if (!aabbBlocked(world, next.x, next.y, next.z)) {
        p[axis] = next[axis];
        return;
      }
      if (grounded.current && !rolling) {
        const step = { x: next.x, y: p.y + STEP_UP, z: next.z };
        if (!aabbBlocked(world, step.x, step.y, step.z)) {
          p[axis] = next[axis];
          p.y += STEP_UP; // the visual mesh eases this jump below
          return;
        }
      }
      walled = true; // blocked — slide along the other axis only
      hvRef[axis] = 0; // stop pushing into the wall so sliding stays smooth
    };
    const beforeX = p.x;
    const beforeZ = p.z;
    tryAxis('x', hvRef.x * dt);
    tryAxis('z', hvRef.z * dt);
    // A roll that hits a wall stops at the wall instead of clipping or sliding
    // through it (tryAxis already blocks the collision axes).
    if (rolling && Math.hypot(p.x - beforeX, p.z - beforeZ) < 0.005) {
      roll.current.activeUntil = nowMs;
      playerRef.rolling = false;
    }

    // Auto-jump: auto-walk that gets walled (a 2-block ledge or a tree) hops
    // instead of grinding — the step-up solver only climbs a single block.
    if (autoWalking && grounded.current && walled && (mx !== 0 || mz !== 0)) {
      inputBus.jump = true;
    }

    // Jump: 120ms buffer + 90ms coyote time. Jumping out of a roll cancels the
    // somersault cleanly; horizontal sprint velocity is preserved in the air.
    if (nowMs - jumpBufferAt.current <= JUMP_BUFFER_MS && (grounded.current || withinCoyote)) {
      jumpBufferAt.current = -Infinity;
      if (rolling) {
        r.activeUntil = nowMs;
        playerRef.rolling = false;
      }
      v.y = JUMP_V;
      grounded.current = false;
      lastGroundedAt.current = -Infinity;
      squash.current = 1.16; // takeoff stretch
      groundPuff(p.x, p.y + 0.12, p.z, 'dust');
    }

    // Gravity + vertical collision.
    v.y -= GRAVITY * dt;
    const prevY = p.y;
    p.y += v.y * dt;
    if (v.y <= 0) {
      const support = supportBelow(world, p.x, p.z, prevY + 0.02, p.y);
      if (support !== null && p.y <= support) {
        const fallSpeed = v.y;
        p.y = support;
        v.y = 0;
        if (!grounded.current && fallSpeed < -4) {
          // Landing squash + tiny dust puff on firm landings.
          squash.current = Math.max(0.74, 1 + fallSpeed * 0.024);
          groundPuff(p.x, p.y + 0.12, p.z, 'dust');
        }
        grounded.current = true;
        lastGroundedAt.current = nowMs;
      } else {
        if (grounded.current) lastGroundedAt.current = nowMs; // coyote window starts now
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
    const rollingNow = nowMs >= roll.current.startedAt && nowMs < roll.current.activeUntil;
    const movingNow = rollingNow || autoWalking || Math.abs(mx) + Math.abs(mz) > 0.05;
    if (movingNow && Math.hypot(dirX, dirZ) > 0.01) {
      // Face the direction of travel (model forward is +Z); walking interrupts
      // an emote.
      const heading = Math.atan2(dirX, dirZ);
      let diff = heading - faceYaw.current;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      faceYaw.current += diff * Math.min(1, dt * (rollingNow ? 22 : 12));
      if (ui.emote) ui.clearEmote();
    }
    playerRef.x = p.x;
    playerRef.y = p.y;
    playerRef.z = p.z;
    playerRef.yaw = followCam ? faceYaw.current : yaw.current;
    playerRef.moving = movingNow;
    playerRef.vy = v.y;
    playerRef.rolling = rollingNow;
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
      const current = !frozen && lastNear.current !== 'none' ? (lastNear.current as ReturnType<typeof nearestBuilding>) : null;
      const near = frozen ? null : nearestBuilding(p.x, p.z, current);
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
    // The roll is a tucked 360° forward somersault around the centre of mass
    // (the pivot sits at COM_Y), not around the feet; it is skipped when
    // motion is calmed or 3D motion is reduced. Landing / takeoff squash lives
    // on the inner wrapper so shadows and lighting stay untouched.
    squash.current += (1 - squash.current) * Math.min(1, dt * 14);
    const g = groupRef.current;
    if (g) {
      const rollProgress = rollingNow
        ? Math.min(1, (nowMs - roll.current.startedAt) / ROLL_MS)
        : 0;
      g.position.set(p.x, visualY.current ?? p.y, p.z);
      g.rotation.order = 'YXZ';
      g.rotation.y = followCam ? faceYaw.current : yaw.current;
      g.rotation.x = 0;
      if (rollPivotRef.current) {
        rollPivotRef.current.rotation.x = allowRollTilt && rollingNow ? rollProgress * Math.PI * 2 : 0;
      }
      if (avatarWrapRef.current) {
        const sq = squash.current;
        avatarWrapRef.current.scale.set(1 + (1 - sq) * 0.45, sq, 1 + (1 - sq) * 0.45);
      }
    }
    if (lightRigRef.current) lightRigRef.current.position.set(p.x, visualY.current ?? p.y, p.z);

    // Multiplayer move broadcast, 10 Hz.
    if (onMoveBroadcast && nowMs - lastBroadcast.current >= 100) {
      lastBroadcast.current = nowMs;
      onMoveBroadcast(p.x, p.y, p.z, yaw.current);
    }

    // Live multiplayer transform: position, facing, and the movement state
    // (idle / walk / run / jump / roll). The room hook enforces 10 Hz + epsilon.
    {
      const avatarYaw = followCam ? faceYaw.current : yaw.current;
      let animState: MoveAnimState = 'idle';
      if (rollingNow) animState = 'roll';
      else if (!grounded.current && v.y > 1.5) animState = 'jump';
      else if (movingNow) animState = inputBus.sprint ? 'run' : 'walk';
      onTransformBroadcast?.({ x: p.x, y: p.y, z: p.z }, avatarYaw, animState);
    }
  });

  return (
    <>
      <group ref={groupRef} position={[SPAWN.x, 6, SPAWN.z]} onPointerDown={beginLongPress}>
        {/* simple blob shadow keeps the avatar grounded visually (real shadows replace it) */}
        <mesh position={[0, 0.03, 0]} rotation-x={-Math.PI / 2} visible={!realistic}>
          <planeGeometry args={[0.72, 0.72]} />
          <meshBasicMaterial color="#000000" transparent opacity={0.28} depthWrite={false} />
        </mesh>
        {/* Centre-of-mass pivot: the roll somersault spins here. */}
        <group ref={rollPivotRef} position={[0, COM_Y, 0]}>
          <group ref={avatarWrapRef} position={[0, -COM_Y, 0]}>
            {cameraMode !== 'first' && (
              <CharacterAvatar skin={equippedSkin} poseRef={poseRef} walkRef={walkPhase} emote={emote} castShadow={realistic} />
            )}
          </group>
        </group>
      </group>
      {/* Dedicated character lighting: warm key from the camera side + cool rim
          from the front so hair, shoulders and outfit trim read in dark scenes. */}
      <group ref={lightRigRef} position={[SPAWN.x, 6, SPAWN.z]}>
        {cameraMode !== 'first' && (
          <>
            <pointLight position={[0.9, 2.8, -1.8]} color="#fff0d2" intensity={keyIntensity} distance={6.5} decay={2} />
            <pointLight position={[-0.8, 2.1, 1.6]} color="#9fd6ff" intensity={rimIntensity} distance={5.5} decay={2} />
            <mesh rotation-x={-Math.PI / 2} position={[0, 0.07, 0]}>
              <ringGeometry args={[0.55, 0.7, 32]} />
              <meshBasicMaterial color="#ffd89a" transparent opacity={allowRollTilt ? 0.34 : 0.2} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
            </mesh>
          </>
        )}
      </group>
    </>
  );
}
