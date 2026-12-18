'use client';

// ─── Build Mode ghost + placement + move ──────────────────────────────────────
// An invisible ground plane catches the pointer; a translucent box follows the
// snapped grid cell and turns emerald when the spot is valid, ruby when not.
// A tap places the armed decoration, OR picks up an already placed decoration
// under the pointer so the next valid tap moves it (same id, type and count).

import { useEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { clickTone } from '@/lib/nexus/feedback';
import { haptics } from '@/lib/nexus/haptics';
import {
  findDecorationAt, occupiedRectangles, rotatedSize, validateDecoration,
} from '@/lib/nexus/sanctuary-expansion';
import { useSanctuary } from '@/lib/nexus/sanctuary-store';
import { useNexus } from '@/lib/nexus/store';
import { useWorldUI } from './world-store';

const GROUND_Y = 3;

export function BuildGhost() {
  const buildMode = useWorldUI((s) => s.buildMode);
  const type = useWorldUI((s) => s.buildItem);
  const movingId = useWorldUI((s) => s.movingDecorationId);
  const rotation = useWorldUI((s) => s.buildRotation);
  const purchasedTiers = useNexus((s) => s.buildingLevels);
  const unlockedTerraces = useSanctuary((s) => s.unlockedTerraces);
  const decorations = useSanctuary((s) => s.decorations);
  const addDecoration = useSanctuary((s) => s.addDecoration);
  const moveDecoration = useSanctuary((s) => s.moveDecoration);

  const moving = movingId ? decorations.find((d) => d.id === movingId) ?? null : null;
  const activeType = moving ? moving.type : type;

  const { camera, gl } = useThree();
  const mesh = useRef<THREE.Mesh>(null);
  const material = useRef<THREE.MeshBasicMaterial>(null);
  const cursor = useRef({ x: 0, z: 0, valid: false });
  const down = useRef<{ x: number; y: number } | null>(null);

  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -GROUND_Y), []);
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const ndc = useMemo(() => new THREE.Vector2(), []);
  const hit = useMemo(() => new THREE.Vector3(), []);
  const occupied = useMemo(
    () => occupiedRectangles(purchasedTiers, decorations),
    [purchasedTiers, decorations],
  );
  const size = activeType ? rotatedSize(activeType, rotation) : { w: 1, d: 1 };

  const pick = (clientX: number, clientY: number): { x: number; z: number } | null => {
    const rect = gl.domElement.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    if (!raycaster.ray.intersectPlane(plane, hit)) return null;
    return { x: Math.round(hit.x), z: Math.round(hit.z) };
  };

  // Track the real pointer so the ghost follows it (R3F pointer state updates
  // only over the canvas; this also covers touch).
  useEffect(() => {
    if (!buildMode) return;
    const ignoreId = moving?.id;
    const onMove = (e: PointerEvent) => {
      if (!activeType) return;
      const p = pick(e.clientX, e.clientY);
      if (!p) return;
      cursor.current.x = p.x;
      cursor.current.z = p.z;
      const check = validateDecoration(activeType, p.x, p.z, rotation, unlockedTerraces, occupied, ignoreId);
      cursor.current.valid = check.ok;
      useWorldUI.getState().setBuildHint(check.ok ? '' : check.reason);
      if (mesh.current) {
        mesh.current.position.set(p.x, GROUND_Y + 0.25, p.z);
        mesh.current.scale.set(size.w, 0.5, size.d);
      }
      if (material.current) material.current.color.set(check.ok ? '#34d399' : '#fb7185');
    };
    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('[data-hud], button, a, input, textarea')) return;
      down.current = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      const start = down.current;
      down.current = null;
      if (!start) return;
      if ((e.target as HTMLElement | null)?.closest?.('[data-hud], button, a, input, textarea')) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) return; // a drag, not a tap
      const p = pick(e.clientX, e.clientY);
      if (!p) return;
      const ui = useWorldUI.getState();
      const movingNow = ignoreId ? decorations.find((d) => d.id === ignoreId) ?? null : null;

      // 1. A picked-up decoration is being moved: drop it on a valid cell.
      if (movingNow) {
        const check = validateDecoration(movingNow.type, p.x, p.z, rotation, unlockedTerraces, occupied, movingNow.id);
        if (!check.ok) {
          ui.setBuildHint(check.reason);
          return;
        }
        moveDecoration(movingNow.id, p.x, p.z, rotation);
        ui.cancelMoveDecoration();
        ui.setBuildHint('');
        haptics.block();
        clickTone('success');
        window.dispatchEvent(new CustomEvent('nexus:world-burst', {
          detail: { x: p.x, z: p.z, kind: 'blossom' },
        }));
        return;
      }

      // 2. Tap on an already placed decoration picks it up (with its rotation).
      const picked = findDecorationAt(decorations, p.x, p.z);
      if (picked) {
        ui.beginMoveDecoration(picked.id, picked.rotation);
        haptics.tap();
        clickTone('wood');
        return;
      }

      // 3. Otherwise place the armed item, if any.
      if (!type) {
        ui.setBuildHint('');
        return;
      }
      const check = validateDecoration(type, p.x, p.z, rotation, unlockedTerraces, occupied);
      if (!check.ok) {
        ui.setBuildHint(check.reason);
        return;
      }
      addDecoration(type, p.x, p.z, rotation);
      ui.setBuildHint('');
      haptics.block();
      clickTone('success');
      window.dispatchEvent(new CustomEvent('nexus:world-burst', {
        detail: { x: p.x, z: p.z, kind: 'blossom' },
      }));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
    };
  }, [buildMode, activeType, rotation, moving, type, decorations, unlockedTerraces, occupied, addDecoration, moveDecoration, size.w, size.d]);

  if (!buildMode) return null;

  return (
    <>
      <gridHelper args={[120, 120, '#9be7c4', '#5f7f6d']} position={[0, GROUND_Y + 0.02, 0]} />
      {activeType && (
        <mesh ref={mesh} position={[0, GROUND_Y + 0.25, 0]} renderOrder={3}>
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial ref={material} color="#34d399" transparent opacity={0.42} depthWrite={false} />
        </mesh>
      )}
    </>
  );
}
