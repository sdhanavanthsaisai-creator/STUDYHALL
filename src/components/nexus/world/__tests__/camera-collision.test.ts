import { describe, expect, test } from 'bun:test';
import {
  CAMERA_MIN_DIST, CAMERA_WALL_MARGIN, buildCameraCollider, cachedCameraPullIn, cameraBlockedAt,
  createCameraPullCache, easeCameraPull, resolveCameraPullIn,
} from '../camera-collision';
import { BUILDINGS, BUILDING_IDS, SPAWN } from '../world-layout';
import { generateWorld, type WorldGeometry } from '../voxel-world';
import { deriveCampusState } from '@/lib/nexus/campus-evolution';
import { buildSeed } from '@/lib/nexus/seed';

/** Minimal world with a few solid blocks; terrain defaults to ground height 2. */
function makeWorld(solids: [number, number, number][] = []): WorldGeometry {
  return {
    byType: new Map(),
    solids: new Set(solids.map(([x, y, z]) => `${x},${y},${z}`)),
    ground: new Map([['0,0', 2]]),
    torches: [],
    lanterns: [],
  } as unknown as WorldGeometry;
}

describe('camera collision helpers', () => {
  test('collider cells match the rendered voxel boxes (floor, not round)', () => {
    // Block at cell (10, 3, 0) covers x∈[10,11), y∈[3,4), z∈[0,1).
    const c = buildCameraCollider(makeWorld([[10, 3, 0]]));
    expect(cameraBlockedAt(c, 10.05, 3.05, 0.05)).toBe(true);
    expect(cameraBlockedAt(c, 10.95, 3.95, 0.95)).toBe(true);
    expect(cameraBlockedAt(c, 9.95, 3.5, 0.5)).toBe(false);
    expect(cameraBlockedAt(c, 11.05, 3.5, 0.5)).toBe(false);
    expect(cameraBlockedAt(c, 10.5, 4.05, 0.5)).toBe(false); // above the block
    // Terrain column: walkable surface is ground + 1 = 3.
    expect(cameraBlockedAt(c, 0.5, 2.95, 0.5)).toBe(true);
    expect(cameraBlockedAt(c, 0.5, 3.0, 0.5)).toBe(false);
  });

  test('clear line of sight keeps the full camera distance', () => {
    const c = buildCameraCollider(makeWorld());
    const factor = resolveCameraPullIn(c, 0.5, 4.5, 0.5, 0, 2.2, -4.6);
    expect(factor).toBe(1);
  });

  test('a wall pulls the camera inward along the line of sight, never upward', () => {
    // Wall cells at z = -2 (face at z = -1), 3 blocks tall above the ground.
    const c = buildCameraCollider(makeWorld([[0, 3, -2], [0, 4, -2], [0, 5, -2]]));
    const tx = 0.5, ty = 4.5, tz = 0.5;
    const ox = 0, oy = 2.2, oz = -4.6;
    const factor = resolveCameraPullIn(c, tx, ty, tz, ox, oy, oz);
    const len = Math.hypot(ox, oy, oz);
    const dist = factor * len;
    const wallEntry = 1.5 * len / 4.6; // horizontal 1.5 units to the wall face
    expect(factor).toBeGreaterThan(0);
    expect(factor).toBeLessThan(1);
    // Pull-in distance keeps the wall margin and stays out of the head.
    expect(dist).toBeLessThanOrEqual(wallEntry - CAMERA_WALL_MARGIN + 0.01);
    expect(dist).toBeGreaterThanOrEqual(CAMERA_MIN_DIST - 1e-6);
    // Camera stays on the ray and is lower than the ideal pitch height.
    const cx = tx + ox * factor, cy = ty + oy * factor, cz = tz + oz * factor;
    expect(cy).toBeLessThan(ty + oy);
    expect(cy).toBeLessThan(ty + oy * (wallEntry / len) + 1e-6);
    expect(cameraBlockedAt(c, cx, cy, cz)).toBe(false);
  });

  test('a wall closer than the minimum distance clamps at the minimum', () => {
    // Wall cell z = 1 (face at z = 1) right behind the target at z = 0.9.
    const c = buildCameraCollider(makeWorld([[0, 4, 1]]));
    const tx = 0.5, ty = 4.5, tz = 0.9;
    const ox = 0, oy = 1.0, oz = 3.0;
    const len = Math.hypot(ox, oy, oz);
    const factor = resolveCameraPullIn(c, tx, ty, tz, ox, oy, oz);
    expect(factor * len).toBeCloseTo(CAMERA_MIN_DIST, 5);
  });

  test('cached result is reused until the target or camera angle changes', () => {
    const open = buildCameraCollider(makeWorld());
    const walled = buildCameraCollider(makeWorld([[0, 3, -2], [0, 4, -2], [0, 5, -2]]));
    const cache = createCameraPullCache();
    const factorOpen = cachedCameraPullIn(open, cache, 0.5, 4.5, 0.5, 0, 2.2, -4.6);
    expect(factorOpen).toBe(1);
    // Same inputs with a blocking collider still return the cached value,
    // proving an idle camera does no new march.
    expect(cachedCameraPullIn(walled, cache, 0.5, 4.5, 0.5, 0, 2.2, -4.6)).toBe(1);
    // Moving the target invalidates the cache and re-checks.
    const fresh = cachedCameraPullIn(walled, cache, 0.5, 4.5, 0.6, 0, 2.2, -4.6);
    expect(fresh).toBeLessThan(1);
  });

  test('zoom-in is faster than zoom-out', () => {
    const dt = 1 / 60;
    const inStep = 1 - easeCameraPull(1, 0.5, 4.6, dt);
    const outStep = easeCameraPull(0.5, 1, 4.6, dt) - 0.5;
    expect(inStep).toBeGreaterThan(outStep * 2);
    // Never below the head-clear minimum factor.
    expect(easeCameraPull(0.5, 0.01, 4.6, 1)).toBeCloseTo(CAMERA_MIN_DIST / 4.6, 5);
  });

  test('real world: spawn is clear, a building wall pulls the camera in', () => {
    const world = generateWorld(deriveCampusState(buildSeed()));
    const c = buildCameraCollider(world);
    const g = 3; // plaza surface height
    const clear = resolveCameraPullIn(c, SPAWN.x, g + 1.5, SPAWN.z, 0, 2.2, -4.6);
    expect(clear).toBe(1);

    // Find a solid wall cell at head height near the guildhall with an air cell
    // two blocks outward, then aim the camera from there straight into the wall.
    const b = BUILDINGS.guildhall;
    let shot: { tx: number; tz: number; ox: number; oz: number } | null = null;
    for (let r = 1; r <= 10 && !shot; r += 1) {
      for (let dx = -r; dx <= r && !shot; dx += 1) {
        for (let dz = -r; dz <= r && !shot; dz += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const cx = b.x + dx;
          const cz = b.z + dz;
          if (!cameraBlockedAt(c, cx + 0.5, 4.5, cz + 0.5)) continue;
          // Need one clear cell next to the wall and one further out where the
          // camera starts, so the pull-in can stop before the wall face.
          if (!cameraBlockedAt(c, cx + 0.5, 4.5, cz + 1.5)
            && !cameraBlockedAt(c, cx + 0.5, 4.5, cz + 2.5)) {
            shot = { tx: cx + 0.5, tz: cz + 2.5, ox: 0, oz: -4.75 };
          } else if (!cameraBlockedAt(c, cx + 0.5, 4.5, cz - 0.5)
            && !cameraBlockedAt(c, cx + 0.5, 4.5, cz - 1.5)) {
            shot = { tx: cx + 0.5, tz: cz - 1.5, ox: 0, oz: 4.75 };
          }
        }
      }
    }
    expect(shot).not.toBeNull();
    if (!shot) return;
    const ty = 4.5;
    const oy = 1.2;
    const factor = resolveCameraPullIn(c, shot.tx, ty, shot.tz, shot.ox, oy, shot.oz);
    expect(factor).toBeLessThan(1);
    expect(factor).toBeGreaterThan(0);
    const camY = ty + oy * factor;
    expect(camY).toBeLessThan(ty + oy);
    expect(cameraBlockedAt(c, shot.tx + shot.ox * factor, camY, shot.tz + shot.oz * factor)).toBe(false);
    // Every other building also produces a valid in-range factor.
    for (const id of BUILDING_IDS) {
      const bb = BUILDINGS[id];
      const f = resolveCameraPullIn(c, bb.door.x + 0.5, 4.5, bb.door.z + 0.5, 0, 2.2, -4.6);
      expect(f).toBeGreaterThanOrEqual(CAMERA_MIN_DIST / 5.1 - 1e-6);
      expect(f).toBeLessThanOrEqual(1);
    }
  });
});
