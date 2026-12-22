'use client';

// ─── Multi-angle cinema camera rig ─────────────────────────────────────────────
// Five damped camera modes (C cycles, V flips first/third, P jumps to photo
// mode) plus interior framing when a building overlay opens:
//   • follow — spring-damped third-person chase with terrain push-in
//   • first  — eye-level with optional head-bob + a lantern viewmodel
//   • ots    — over-the-shoulder anime focus framing (offset right)
//   • iso    — high 45° diorama overview with wheel zoom
//   • orbit  — cinematic slow orbit (photo mode) around player or building
// Every mode eases position AND look-target, so switching never snaps.
// respects reduce3d: head-bob and slow orbits are disabled there.

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { WorldGeometry } from './voxel-world';
import {
  buildCameraCollider, cachedCameraPullIn, createCameraPullCache, easeCameraPull,
  type CameraPullCache,
} from './camera-collision';
import { BUILDINGS } from './world-layout';
import { inputBus } from './input-bus';
import { playerRef, useWorldUI, viewRef, type CameraMode } from './world-store';
import { useNexus } from '@/lib/nexus/store';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';

const FOV: Record<CameraMode, number> = { follow: 60, first: 68, ots: 52, iso: 46, orbit: 50 };

/** Third-person zoom bounds and the closer default distance. */
const FOLLOW_DEFAULT = 4.6;
const FOLLOW_MIN = 1.6;
const FOLLOW_MAX = 12;
const ORBIT_DEFAULT = 7.0;
const ORBIT_MIN = 4;
const ORBIT_MAX = 14;

/** Height above the feet for the follow/third-person look target (head/shoulder). */
const FOLLOW_LOOK_HEIGHT = 1.5;
/** Height above the feet for the over-the-shoulder look target. */
const OTS_LOOK_HEIGHT = 1.55;

// Scratch vectors reused by every camera mode — no per-frame allocations.
// useFrame runs synchronously, so one shared set is safe for the single rig.
const WANT_POS = new THREE.Vector3();
const WANT_LOOK = new THREE.Vector3();

export function CameraRig({ world }: { world: WorldGeometry }) {
  const { camera } = useThree();
  // Packed-grid collider built once per world: camera checks never raycast
  // scene meshes and never allocate during a frame.
  const collider = useMemo(() => buildCameraCollider(world), [world]);
  const mode = useWorldUI((s) => s.camera);
  const cameraPreset = useWorldUI((s) => s.cameraPreset);
  const openBuilding = useWorldUI((s) => s.openBuilding);
  const buildMode = useWorldUI((s) => s.buildMode);
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const motion = useEffectiveMotion();

  const pos = useRef(new THREE.Vector3(4, 8, 14));
  const look = useRef(new THREE.Vector3(0, 3, 0));
  const orbitAngle = useRef(0.6);
  const followDist = useRef(FOLLOW_DEFAULT);
  const orbitDist = useRef(ORBIT_DEFAULT);
  // Collision pull-in: cached march result + smoothed factor per mode.
  const pullCache = useRef<CameraPullCache>(createCameraPullCache());
  const followPull = useRef(1);
  const otsPull = useRef(1);
  const bobPhase = useRef(0);
  // Free-panning Sim map state (Build Mode + iso overview): pan, zoom, 360° yaw.
  const map = useRef({ x: 0, z: 0, dist: 30, yaw: Math.PI });
  const mapReady = useRef(false);
  const mapKeys = useRef<Set<string>>(new Set());
  const resetTick = useWorldUI((s) => s.resetTick);

  // Dev-only handle for automated browser checks (never in a production build).
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    const w = window as unknown as {
      __nexusCamera?: {
        followDist: { current: number };
        pos: typeof pos;
        look: typeof look;
      };
    };
    w.__nexusCamera = { followDist, pos, look };
    return () => {
      if (w.__nexusCamera?.followDist === followDist) delete w.__nexusCamera;
    };
  }, []);

  // Reset View / Center on Character: snap zoom + map back to the player.
  useEffect(() => {
    if (resetTick === 0) return;
    followDist.current = FOLLOW_DEFAULT;
    orbitDist.current = ORBIT_DEFAULT;
    followPull.current = 1;
    otsPull.current = 1;
    map.current.x = playerRef.x;
    map.current.z = playerRef.z;
    map.current.dist = 30;
    map.current.yaw = viewRef.yaw;
  }, [resetTick]);

  // Re-center the free map when Build Mode or iso overview starts.
  useEffect(() => {
    if (!buildMode && mode !== 'iso') {
      mapReady.current = false;
      return;
    }
    map.current.x = playerRef.x;
    map.current.z = playerRef.z;
    map.current.dist = 30;
    map.current.yaw = viewRef.yaw;
    mapReady.current = true;
  }, [buildMode, mode]);

  // Leaving a collision-aware mode restores its full distance for next time.
  useEffect(() => {
    if (mode !== 'follow') followPull.current = 1;
    if (mode !== 'ots') otsPull.current = 1;
  }, [mode]);

  // Map pan/rotate keys (WASD / arrows pan, Q/E rotate). Player ignores them in iso.
  useEffect(() => {
    const isTyping = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const ui = useWorldUI.getState();
      if (!ui.buildMode && ui.camera !== 'iso') return;
      mapKeys.current.add(e.key.toLowerCase());
    };
    const up = (e: KeyboardEvent) => { mapKeys.current.delete(e.key.toLowerCase()); };
    const blur = () => { mapKeys.current.clear(); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);

  // Lantern viewmodel, parented to the camera for first-person.
  const viewmodel = useRef<THREE.Group>(null);
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const group = new THREE.Group();

    const lantern = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.12, 0.09),
      new THREE.MeshBasicMaterial({ color: '#ffcf7d' }),
    );
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.03, 0.12),
      new THREE.MeshLambertMaterial({ color: '#3a3a40' }),
    );
    cap.position.y = 0.08;
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.24, 0.04),
      new THREE.MeshLambertMaterial({ color: '#2e3b52' }),
    );
    arm.position.set(0.02, 0.14, 0.05);
    group.add(lantern, cap, arm);
    group.position.set(0.34, -0.3, -0.62);
    cam.add(group);
    viewmodel.current = group;
    return () => {
      cam.remove(group);
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      viewmodel.current = null;
    };
  }, [camera]);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20);
    // `state.camera` (a frame-callback parameter, not a hook value) is the
    // compiler-sanctioned handle for the fov easing below.
    const cam = state.camera as THREE.PerspectiveCamera;
    const p = playerRef;
    const yaw = viewRef.yaw;
    const pitch = viewRef.pitch;

    const mapMode = (buildMode || mode === 'iso') && !openBuilding;
    const wheel = inputBus.wheelDelta;
    const pinch = inputBus.pinchDelta;
    const twist = inputBus.twistDelta;
    inputBus.wheelDelta = 0;
    inputBus.pinchDelta = 0;
    inputBus.twistDelta = 0;
    if (mapMode) {
      map.current.dist = THREE.MathUtils.clamp(map.current.dist + wheel * 0.025 + pinch * 0.035, 10, 80);
      map.current.yaw -= inputBus.mapRotateDX * 0.008 + twist;
      inputBus.mapRotateDX = 0;
    } else {
      if (wheel !== 0 || pinch !== 0) {
        followDist.current = THREE.MathUtils.clamp(followDist.current + wheel * 0.008 + pinch * 0.012, FOLLOW_MIN, FOLLOW_MAX);
        orbitDist.current = THREE.MathUtils.clamp(orbitDist.current + wheel * 0.006, ORBIT_MIN, ORBIT_MAX);
      }
      viewRef.orbitYaw -= twist;
      inputBus.mapDX = 0;
      inputBus.mapDY = 0;
      inputBus.mapRotateDX = 0;
    }

    let damping = 8;

    if (mapMode) {
      // ── Build Mode / Sim overview: free pan, 360° rotate, zoom 10–80. ──
      const m = map.current;
      if (!mapReady.current) {
        m.x = p.x; m.z = p.z; m.dist = 30; m.yaw = yaw; mapReady.current = true;
      }
      const keys = mapKeys.current;
      const fwdKey = ((keys.has('w') || keys.has('arrowup')) ? 1 : 0) - ((keys.has('s') || keys.has('arrowdown')) ? 1 : 0);
      const strafeKey = ((keys.has('d') || keys.has('arrowright')) ? 1 : 0) - ((keys.has('a') || keys.has('arrowleft')) ? 1 : 0);
      m.yaw += (((keys.has('q') ? 1 : 0) - (keys.has('e') ? 1 : 0))) * dt * 1.7;
      const fwdX = -Math.sin(m.yaw);
      const fwdZ = -Math.cos(m.yaw);
      const rightX = Math.cos(m.yaw);
      const rightZ = -Math.sin(m.yaw);
      const panSpeed = THREE.MathUtils.clamp(m.dist * 0.55, 8, 34) * dt;
      m.x += (fwdX * fwdKey + rightX * strafeKey) * panSpeed;
      m.z += (fwdZ * fwdKey + rightZ * strafeKey) * panSpeed;
      const dragK = m.dist * 0.0014;
      m.x -= (rightX * inputBus.mapDX - fwdX * inputBus.mapDY) * dragK;
      m.z -= (rightZ * inputBus.mapDX - fwdZ * inputBus.mapDY) * dragK;
      inputBus.mapDX = 0;
      inputBus.mapDY = 0;
      m.x = THREE.MathUtils.clamp(m.x, -60, 60);
      m.z = THREE.MathUtils.clamp(m.z, -60, 60);
      const polar = (buildMode ? 55 : 52) * (Math.PI / 180);
      const horiz = Math.cos(polar) * m.dist;
      const vert = Math.sin(polar) * m.dist;
      WANT_POS.set(m.x + Math.sin(m.yaw) * horiz, p.y + vert, m.z + Math.cos(m.yaw) * horiz);
      WANT_LOOK.set(m.x, p.y + 1, m.z);
      damping = 5;
    } else if (openBuilding) {
      // ── Interior / station framing: glide to frame the door + lectern. ──
      const b = BUILDINGS[openBuilding];
      const dx = b.x - b.door.x;
      const dz = b.z - b.door.z;
      const len = Math.hypot(dx, dz) || 1;
      // Stand off to the side of the doorway, looking in at the station.
      WANT_POS.set(
        b.door.x + (dx / len) * 1.2 + (dz / len) * 2.6,
        b.ground + 2.9,
        b.door.z + (dz / len) * 1.2 - (dx / len) * 2.6,
      );
      WANT_LOOK.set(b.x, b.ground + 1.6, b.z);
      damping = 3;
    } else if (mode === 'first') {
      // ── First person: eye level + head-bob (disabled with reduce3d). ──
      bobPhase.current = p.moving ? bobPhase.current + dt * 11 : bobPhase.current * 0.9;
      const bob = !reduce3d && p.moving ? Math.sin(bobPhase.current) * 0.05 : 0;
      WANT_POS.set(p.x, p.y + 1.62 + bob, p.z);
      WANT_LOOK.set(
        p.x - Math.sin(yaw) * Math.cos(pitch) * 4,
        p.y + 1.62 + bob + Math.sin(pitch) * 4,
        p.z - Math.cos(yaw) * Math.cos(pitch) * 4,
      );
      damping = 30; // essentially locked to the head
    } else if (mode === 'ots') {
      // ── Over-the-shoulder: tight, offset right so the outfit reads. ──
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const back = 2.5;
      const tx = p.x;
      const ty = p.y + OTS_LOOK_HEIGHT;
      const tz = p.z;
      // Offset from the look target; collision pulls along this line only.
      const ox = -Math.sin(yaw) * back * Math.cos(pitch) + rx * 0.72;
      const oy = 1.85 + Math.sin(pitch) * 2.0 - OTS_LOOK_HEIGHT;
      const oz = -Math.cos(yaw) * back * Math.cos(pitch) + rz * 0.72;
      const targetPull = cachedCameraPullIn(collider, pullCache.current, tx, ty, tz, ox, oy, oz);
      otsPull.current = easeCameraPull(otsPull.current, targetPull, Math.hypot(ox, oy, oz), dt);
      WANT_POS.set(tx + ox * otsPull.current, ty + oy * otsPull.current, tz + oz * otsPull.current);
      WANT_LOOK.set(tx + rx * 0.2, ty, tz + rz * 0.2);
      damping = 10;
    } else if (mode === 'orbit') {
      // ── Cinematic orbit / photo mode: slow circle, HUD hides itself. ──
      if (!reduce3d) orbitAngle.current += dt * 0.22;
      const near = useWorldUI.getState().nearBuilding;
      const target = near ? BUILDINGS[near] : null;
      const cx = target ? target.x : p.x;
      const cz = target ? target.z : p.z;
      const cy = target ? target.ground + 2 : p.y + 1.1;
      const r = orbitDist.current * (target ? 1.5 : 1);
      WANT_POS.set(cx + Math.sin(orbitAngle.current) * r, cy + r * 0.52, cz + Math.cos(orbitAngle.current) * r);
      WANT_LOOK.set(cx, cy, cz);
      damping = 6;
    } else {
      // ── Third-person follow: full 360° orbit, polar 10°–75° (15°–80° from
      //    vertical), default distance 4.6 with wheel / pinch zoom 1.6–12. ──
      const presetDist = cameraPreset === 'wide' ? followDist.current + 3.4
        : cameraPreset === 'close' ? Math.max(FOLLOW_MIN, followDist.current - 1.9)
        : followDist.current;
      const dist = presetDist;
      const elev = THREE.MathUtils.clamp(viewRef.orbitPitch, 0.17, 1.32);
      const az = yaw + viewRef.orbitYaw;
      const ox = -Math.sin(az) * Math.cos(elev) * dist;
      const oz = -Math.cos(az) * Math.cos(elev) * dist;
      const oy = Math.sin(elev) * dist + 0.95;
      // Aim at shoulder/head height. The camera always stays on the line from
      // this target along the pitch-defined offset, so a blocking wall only
      // pulls it inward toward the player — collision can never lift it above
      // the pitch/elevation height.
      const tx = p.x;
      const ty = p.y + FOLLOW_LOOK_HEIGHT;
      const tz = p.z;
      const targetPull = cachedCameraPullIn(collider, pullCache.current, tx, ty, tz, ox, oy, oz);
      const len = Math.hypot(ox, oy, oz);
      followPull.current = easeCameraPull(followPull.current, targetPull, len, dt);
      WANT_POS.set(
        tx + ox * followPull.current,
        ty + oy * followPull.current,
        tz + oz * followPull.current,
      );
      // Terrain safety net (cannot raise the camera above the pitch height).
      const floorY = p.y + 0.35;
      if (WANT_POS.y < floorY) WANT_POS.y = floorY;
      WANT_LOOK.set(tx, ty, tz);
      // Fast pull-in when a wall blocks to stop clipping; smooth ease back out.
      const curDist = Math.hypot(pos.current.x - tx, pos.current.y - ty, pos.current.z - tz);
      const zoomingIn = targetPull < 1 && len * followPull.current < curDist - 0.02;
      damping = zoomingIn ? 24 : 9;
    }

    const k = 1 - Math.exp(-damping * dt);
    pos.current.lerp(WANT_POS, k);
    look.current.lerp(WANT_LOOK, Math.min(1, k * 1.4));
    cam.position.copy(pos.current);

    if (mode === 'first' && !openBuilding && !buildMode) {
      // Locked head rotation in first person (position still eases for the bob).
      cam.rotation.set(pitch, yaw + Math.PI, 0, 'YXZ');
      if (viewmodel.current) viewmodel.current.visible = true;
    } else {
      cam.lookAt(look.current);
      if (viewmodel.current) viewmodel.current.visible = false;
    }

    // FOV eases per mode. A small speed kick sells the roll/dash, but only
    // when full motion is allowed (calm / reduce3d keeps a fixed lens).
    const rollKick = !reduce3d && motion === 'full' && playerRef.rolling
      && mode === 'follow' && !openBuilding && !buildMode ? 4.5 : 0;
    // Narrow portrait phones get a slightly wider lens so the closer camera
    // still frames the whole character with the path ahead visible.
    const narrow = state.size.width / Math.max(1, state.size.height) < 0.85;
    const narrowKick = narrow && mode === 'follow' && !buildMode && !openBuilding ? 9 : 0;
    const wantFov = FOV[buildMode ? 'iso' : openBuilding ? 'ots' : mode] + rollKick + narrowKick;
    if (Math.abs(cam.fov - wantFov) > 0.1) {
      cam.fov = cam.fov + (wantFov - cam.fov) * Math.min(1, dt * 6);
      cam.updateProjectionMatrix();
    }
  });

  return null;
}
