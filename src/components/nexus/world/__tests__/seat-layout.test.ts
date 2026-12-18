import { describe, expect, test } from 'bun:test';
import { generateWorld, findPath, groundHeightAt, isSolidAt, setActiveWorld } from '../voxel-world';
import { BUILDINGS, BUILDING_IDS, WORLD_HALF } from '../world-layout';
import { SEATS } from '../seat-layout';
import { AD_SLOTS } from '@/lib/nexus/ad-slots';
import { deriveCampusState } from '@/lib/nexus/campus-evolution';
import { buildSeed } from '@/lib/nexus/seed';

const campus = deriveCampusState(buildSeed());
const world = generateWorld(campus);
setActiveWorld(world);

describe('interactive seats inside buildings', () => {
  test('every building has two seats with a clear stand cell and a path from its door', () => {
    for (const id of BUILDING_IDS) {
      const seats = SEATS.filter((s) => s.building === id);
      expect(seats).toHaveLength(2);
      const door = BUILDINGS[id].door;
      for (const s of seats) {
        const gx = Math.round(s.standX);
        const gz = Math.round(s.standZ);
        const g = groundHeightAt(world, gx, gz);
        expect(isSolidAt(world, gx, g + 1, gz)).toBe(false);
        expect(isSolidAt(world, gx, g + 2, gz)).toBe(false);
        const path = findPath(world, door.x, door.z, s.standX, s.standZ);
        expect(path).not.toBeNull();
      }
    }
  });
});

describe('expanded sanctuary bounds and reserved ad slots', () => {
  test('outer ring road and connectors are paved and walkable', () => {
    for (const [x, z] of [[0, -59], [0, 59], [59, 0], [-59, 0], [15, -40], [-15, 40], [40, 13], [-40, -15]] as const) {
      expect(groundHeightAt(world, x, z)).toBe(2);
      expect(isSolidAt(world, x, 3, z)).toBe(false);
    }
    const spawnToRing = findPath(world, 0.5, 7, 15, -50);
    expect(spawnToRing).not.toBeNull();
  });

  test('ad slots sit inside the island, on flat dry land, clear of buildings', () => {
    expect(AD_SLOTS.length).toBeGreaterThanOrEqual(6);
    const ids = new Set(AD_SLOTS.map((s) => s.id));
    expect(ids.size).toBe(AD_SLOTS.length);
    for (const slot of AD_SLOTS) {
      const [x, y, z] = slot.position;
      expect(Math.abs(x)).toBeLessThan(WORLD_HALF);
      expect(Math.abs(z)).toBeLessThan(WORLD_HALF);
      expect(groundHeightAt(world, x, z)).toBe(2);
      expect(y).toBe(2);
      for (const id of BUILDING_IDS) {
        const b = BUILDINGS[id];
        expect(Math.hypot(x - b.x, z - b.z)).toBeGreaterThan(10);
      }
    }
  });
});
