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

import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { isSolidAt, type WorldGeometry } from './voxel-world';
import { BUILDINGS } from './world-layout';
import { inputBus } from './input-bus';
import { playerRef, useWorldUI, viewRef, type CameraMode } from './world-store';
import { useNexus } from '@/lib/nexus/store';

const FOV: Record<CameraMode, number> = { follow: 62, first: 68, ots: 52, iso: 46, orbit: 50 };

/** March from the look target toward the wanted camera spot; stop before solid. */
function pushIn(world: WorldGeometry, tx: number, ty: number, tz: number, dx: number, dy: number, dz: number): THREE.Vector3 {
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.001) return new THREE.Vector3(tx + dx, ty + dy, tz + dz);
  const steps = Math.min(24, Math.max(4, Math.round(len / 0.4)));
  let lastOk = new THREE.Vector3(tx, ty, tz);
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const x = tx + dx * t;
    const y = ty + dy * t;
    const z = tz + dz * t;
    if (isSolidAt(world, x, y, z)) break;
    lastOk = new THREE.Vector3(x, y, z);
  }
  // Never sit INSIDE a wall: fall back to the target itself if fully blocked.
  return lastOk;
}

export function CameraRig({ world }: { world: WorldGeometry }) {
  const { camera } = useThree();
  const mode = useWorldUI((s) => s.camera);
  const openBuilding = useWorldUI((s) => s.openBuilding);
  const reduce3d = useNexus((s) => s.settings.reduce3d);

  const pos = useRef(new THREE.Vector3(4, 8, 14));
  const look = useRef(new THREE.Vector3(0, 3, 0));
  const orbitAngle = useRef(0.6);
  const isoDist = useRef(34);
  const orbitDist = useRef(8.5);
  const bobPhase = useRef(0);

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

    // Wheel zoom (iso + orbit).
    const wheel = inputBus.wheelDelta;
    if (wheel !== 0) {
      isoDist.current = THREE.MathUtils.clamp(isoDist.current + wheel * 0.02, 22, 64);
      orbitDist.current = THREE.MathUtils.clamp(orbitDist.current + wheel * 0.006, 5, 18);
      inputBus.wheelDelta = 0;
    }

    const focus = { x: p.x, y: p.y, z: p.z };
    let wantPos: THREE.Vector3;
    let wantLook: THREE.Vector3;
    let damping = 8;
    const ease = 1 - Math.exp(-damping * dt);

    if (openBuilding) {
      // ── Interior / station framing: glide to frame the door + lectern. ──
      const b = BUILDINGS[openBuilding];
      const dx = b.x - b.door.x;
      const dz = b.z - b.door.z;
      const len = Math.hypot(dx, dz) || 1;
      // Stand off to the side of the doorway, looking in at the station.
      wantPos = new THREE.Vector3(
        b.door.x + (dx / len) * 1.2 + (dz / len) * 2.6,
        b.ground + 2.9,
        b.door.z + (dz / len) * 1.2 - (dx / len) * 2.6,
      );
      wantLook = new THREE.Vector3(b.x, b.ground + 1.6, b.z);
      damping = 3;
    } else if (mode === 'first') {
      // ── First person: eye level + head-bob (disabled with reduce3d). ──
      bobPhase.current = p.moving ? bobPhase.current + dt * 11 : bobPhase.current * 0.9;
      const bob = !reduce3d && p.moving ? Math.sin(bobPhase.current) * 0.05 : 0;
      wantPos = new THREE.Vector3(p.x, p.y + 1.62 + bob, p.z);
      wantLook = new THREE.Vector3(
        p.x - Math.sin(yaw) * Math.cos(pitch) * 4,
        p.y + 1.62 + bob + Math.sin(pitch) * 4,
        p.z - Math.cos(yaw) * Math.cos(pitch) * 4,
      );
      damping = 30; // essentially locked to the head
    } else if (mode === 'ots') {
      // ── Over-the-shoulder: tight, offset right so the outfit reads. ──
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const back = 3.1;
      const dy = 2.05 + Math.sin(pitch) * 2.2;
      const raw = new THREE.Vector3(
        focus.x - Math.sin(yaw) * back * Math.cos(pitch) + rx * 0.95,
        focus.y + dy,
        focus.z - Math.cos(yaw) * back * Math.cos(pitch) + rz * 0.95,
      );
      wantPos = pushIn(world, focus.x, focus.y + 1.5, focus.z, raw.x - focus.x, raw.y - (focus.y + 1.5), raw.z - (focus.z));
      wantLook = new THREE.Vector3(focus.x + rx * 0.25, focus.y + 1.5, focus.z + rz * 0.25);
      damping = 10;
    } else if (mode === 'iso') {
      // ── Isometric diorama: high 45° overview, wheel zoom, click-to-walk. ──
      const d = isoDist.current;
      wantPos = new THREE.Vector3(focus.x + d * 0.52, focus.y + d, focus.z + d * 0.52);
      wantLook = new THREE.Vector3(focus.x, focus.y + 1, focus.z);
      damping = 4;
    } else if (mode === 'orbit') {
      // ── Cinematic orbit / photo mode: slow circle, HUD hides itself. ──
      if (!reduce3d) orbitAngle.current += dt * 0.22;
      const near = useWorldUI.getState().nearBuilding;
      const target = near ? BUILDINGS[near] : null;
      const cx = target ? target.x : focus.x;
      const cz = target ? target.z : focus.z;
      const cy = target ? target.ground + 2 : focus.y + 1.1;
      const r = orbitDist.current * (target ? 1.5 : 1);
      wantPos = new THREE.Vector3(cx + Math.sin(orbitAngle.current) * r, cy + r * 0.52, cz + Math.cos(orbitAngle.current) * r);
      wantLook = new THREE.Vector3(cx, cy, cz);
      damping = 6;
    } else {
      // ── Third-person follow (default). ──
      const dist = 6.4;
      const dy = 2.4 + Math.sin(pitch) * dist;
      const dx = -Math.sin(yaw) * Math.cos(pitch) * dist;
      const dz = -Math.cos(yaw) * Math.cos(pitch) * dist;
      const ty = focus.y + 1.35;
      const pushed = pushIn(world, focus.x, ty, focus.z, dx, dy - 1.35 + 1.0, dz);
      // Keep the camera above the terrain even after push-in.
      pushed.y = Math.max(pushed.y, focus.y + 1.2);
      wantPos = pushed;
      wantLook = new THREE.Vector3(focus.x, ty, focus.z);
      damping = 8;
    }

    const k = 1 - Math.exp(-damping * dt);
    pos.current.lerp(wantPos, k);
    look.current.lerp(wantLook, Math.min(1, k * 1.4));
    cam.position.copy(pos.current);

    if (mode === 'first' && !openBuilding) {
      // Locked head rotation in first person (position still eases for the bob).
      cam.rotation.set(pitch, yaw + Math.PI, 0, 'YXZ');
      if (viewmodel.current) viewmodel.current.visible = true;
    } else {
      cam.lookAt(look.current);
      if (viewmodel.current) viewmodel.current.visible = false;
    }

    // FOV eases per mode.
    const wantFov = FOV[openBuilding ? 'ots' : mode];
    if (Math.abs(cam.fov - wantFov) > 0.1) {
      cam.fov = cam.fov + (wantFov - cam.fov) * Math.min(1, dt * 6);
      cam.updateProjectionMatrix();
    }
  });

  return null;
}
