import { describe, expect, test } from 'bun:test';
import { generateWorld, findPath, groundHeightAt, isSolidAt, setActiveWorld } from '../voxel-world';
import { BUILDINGS, BUILDING_IDS, SPAWN, WORLD_HALF } from '../world-layout';
import { deriveCampusState } from '@/lib/nexus/campus-evolution';
import { buildSeed } from '@/lib/nexus/seed';

// The world generator is browser-free (pure TS): generation runs headless
// with no canvas involved.
const campus = deriveCampusState(buildSeed());
const world = generateWorld(campus);
setActiveWorld(world);

describe('voxel world generation', () => {
  test('the island has a full heightmap', () => {
    let columns = 0;
    for (let x = -WORLD_HALF; x <= WORLD_HALF; x += 1) {
      for (let z = -WORLD_HALF; z <= WORLD_HALF; z += 1) {
        if (groundHeightAt(world, x, z) >= 0) columns += 1;
      }
    }
    expect(columns).toBe((WORLD_HALF * 2 + 1) ** 2);
  });

  test('the spawn plaza is flat and clear', () => {
    const g = groundHeightAt(world, SPAWN.x, SPAWN.z);
    expect(g).toBe(2); // plaza surface
    expect(isSolidAt(world, SPAWN.x, g + 1, SPAWN.z)).toBe(false);
    expect(isSolidAt(world, SPAWN.x, g + 2, SPAWN.z)).toBe(false);
  });

  test('every building door has headroom (is enterable)', () => {
    for (const id of BUILDING_IDS) {
      const b = BUILDINGS[id];
      const g = groundHeightAt(world, b.door.x, b.door.z);
      expect(isSolidAt(world, b.door.x, g + 1, b.door.z)).toBe(false);
      expect(isSolidAt(world, b.door.x, g + 2, b.door.z)).toBe(false);
    }
  });
});

describe('click-to-walk pathfinding', () => {
  test('a route exists from spawn to every building door', () => {
    for (const id of BUILDING_IDS) {
      const b = BUILDINGS[id];
      const path = findPath(world, SPAWN.x, SPAWN.z, b.door.x, b.door.z);
      expect(path).not.toBeNull();
      expect(path!.length).toBeGreaterThan(0);
      const last = path![path!.length - 1];
      expect(Math.abs(last.x - b.door.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(last.z - b.door.z)).toBeLessThanOrEqual(1);
    }
  });

  test('every waypoint is a walkable cell with headroom', () => {
    for (const id of BUILDING_IDS) {
      const b = BUILDINGS[id];
      const path = findPath(world, SPAWN.x, SPAWN.z, b.door.x, b.door.z)!;
      for (const wp of path) {
        const g = groundHeightAt(world, wp.x, wp.z);
        expect(g).toBeGreaterThanOrEqual(1); // dry land, not the lake floor
        expect(isSolidAt(world, wp.x, g + 1, wp.z)).toBe(false); // headroom
        expect(isSolidAt(world, wp.x, g + 2, wp.z)).toBe(false);
      }
    }
  });

  test('each route segment runs straight between its turn points', () => {
    for (const id of BUILDING_IDS) {
      const b = BUILDINGS[id];
      const path = findPath(world, SPAWN.x, SPAWN.z, b.door.x, b.door.z)!;
      for (let i = 1; i < path.length; i += 1) {
        const dx = path[i].x - path[i - 1].x;
        const dz = path[i].z - path[i - 1].z;
        // Collinear with one of the 8 directions: |dx| and |dz| uniform along
        // the segment (sign constant, one may be zero).
        expect(Math.abs(dx) === Math.abs(dz) || dx === 0 || dz === 0).toBe(true);
      }
    }
  });

  test('routes stay inside the island', () => {
    const path = findPath(world, SPAWN.x, SPAWN.z, BUILDINGS.pavilion.door.x, BUILDINGS.pavilion.door.z)!;
    for (const wp of path) {
      expect(Math.abs(wp.x)).toBeLessThanOrEqual(WORLD_HALF);
      expect(Math.abs(wp.z)).toBeLessThanOrEqual(WORLD_HALF);
    }
  });

  test('waypoints are simplified (long straights collapse)', () => {
    const path = findPath(world, 0, 8, BUILDINGS.guildhall.door.x, BUILDINGS.guildhall.door.z)!;
    const straightDistance = Math.hypot(BUILDINGS.guildhall.door.x, BUILDINGS.guildhall.door.z - 8);
    expect(path.length).toBeLessThan(straightDistance);
  });

  test('unreachable goals fall back to null (caller walks straight)', () => {
    expect(findPath(world, SPAWN.x, SPAWN.z, 500, 500)).toBeNull();
  });
});
