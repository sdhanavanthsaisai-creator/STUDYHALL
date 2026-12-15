import { describe, expect, test } from 'bun:test';
import { generateWorld, findPath, groundHeightAt, isSolidAt, setActiveWorld } from '../voxel-world';
import { BUILDINGS, BUILDING_IDS, ROADS, SPAWN, WORLD_HALF, isPaved, sakuraRowPositions } from '../world-layout';
import { APPROACH_GATES, TOPIC_PLAQUES } from '../sakura-roads';
import { deriveCampusState } from '@/lib/nexus/campus-evolution';
import { buildSeed } from '@/lib/nexus/seed';
import {
  DECORATIONS, SHRINE_SIZES, TERRACES, buildingFootprint, validateDecoration,
} from '@/lib/nexus/sanctuary-expansion';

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

describe('vast sakura sanctuary layout', () => {
  test('every pair of shrines has at least 8 open blocks between footprints', () => {
    for (let i = 0; i < BUILDING_IDS.length; i += 1) {
      for (let j = i + 1; j < BUILDING_IDS.length; j += 1) {
        const a = BUILDINGS[BUILDING_IDS[i]];
        const b = BUILDINGS[BUILDING_IDS[j]];
        const gapX = Math.abs(a.x - b.x) - (a.w + b.w) / 2;
        const gapZ = Math.abs(a.z - b.z) - (a.d + b.d) / 2;
        expect(Math.max(gapX, gapZ)).toBeGreaterThanOrEqual(8);
      }
    }
  });

  test('every road cell is flat light paving with clear headroom', () => {
    const paving = new Set((world.byType.get('paving') ?? []).map((b) => `${b.x},${b.y},${b.z}`));
    const threshold = new Set((world.byType.get('darkplanks') ?? []).map((b) => `${b.x},${b.y},${b.z}`));
    const curb = new Set((world.byType.get('curb') ?? []).map((b) => `${b.x},${b.y},${b.z}`));
    for (const r of ROADS) {
      for (let x = r.x0; x <= r.x1; x += 1) {
        for (let z = r.z0; z <= r.z1; z += 1) {
          expect(groundHeightAt(world, x, z)).toBe(2);
          // Paving everywhere; a shrine door may add its own dark threshold.
          expect(paving.has(`${x},2,${z}`) || threshold.has(`${x},2,${z}`)).toBe(true);
          expect(curb.has(`${x},2,${z}`)).toBe(false);
          expect(isSolidAt(world, x, 3, z)).toBe(false);
          expect(isSolidAt(world, x, 4, z)).toBe(false);
        }
      }
    }
  });

  test('sakura rows sit in ordered lanes, clear of the road surface', () => {
    const rows = sakuraRowPositions();
    expect(rows.length).toBeGreaterThan(20);
    for (const p of rows) {
      expect(isPaved(p.x, p.z)).toBe(false);
      // Trunk block (log) is present and solid at walking height.
      expect(world.solids.has(`${p.x},3,${p.z}`) || world.solids.has(`${p.x},4,${p.z}`)).toBe(true);
    }
    const northRow = rows.filter((p) => p.z < -14 && p.x === 6).map((p) => p.z).sort((a, b) => a - b);
    for (let i = 1; i < northRow.length; i += 1) {
      expect(northRow[i] - northRow[i - 1]).toBe(5);
    }
  });

  test('every shrine has an approach torii with a topic plaque', () => {
    expect(APPROACH_GATES.length).toBe(BUILDING_IDS.length);
    for (const gate of APPROACH_GATES) {
      expect(TOPIC_PLAQUES[gate.building].length).toBeGreaterThan(2);
      expect(isPaved(gate.x, gate.z)).toBe(true); // the gate frames a real road
      // Pillars stand clear of the walkable road surface.
      const px = gate.alongX ? gate.x : gate.x + gate.pillarOffset;
      const pz = gate.alongX ? gate.z + gate.pillarOffset : gate.z;
      expect(isPaved(px, pz)).toBe(false);
    }
  });
});

describe('shrine size upgrades & land expansion', () => {
  test('size tiers grow the footprint while the door stays on its road', () => {
    for (const id of BUILDING_IDS) {
      let previous = 0;
      for (let tier = 1; tier <= 4; tier += 1) {
        const fp = buildingFootprint(id, tier);
        expect(fp.w).toBe(SHRINE_SIZES[tier as 1 | 2 | 3 | 4].side);
        expect(fp.w).toBeGreaterThan(previous);
        previous = fp.w;
        const b = BUILDINGS[id];
        const doorOnEdge =
          (b.door.x > fp.x1 && b.door.x === fp.x1 + 1) ||
          (b.door.x < fp.x0 && b.door.x === fp.x0 - 1) ||
          (b.door.z > fp.z1 && b.door.z === fp.z1 + 1) ||
          (b.door.z < fp.z0 && b.door.z === fp.z0 - 1);
        expect(doorOnEdge).toBe(true);
      }
    }
  });

  test('the Imperial footprint still fits the flat plateau', () => {
    for (const id of BUILDING_IDS) {
      const fp = buildingFootprint(id, 4);
      expect(Math.max(Math.abs(fp.x0), Math.abs(fp.x1), Math.abs(fp.z0), Math.abs(fp.z1))).toBeLessThanOrEqual(54);
    }
  });

  test('five terraces start with only the courtyard unlocked', () => {
    expect(TERRACES.length).toBe(5);
    expect(TERRACES[0].id).toBe('courtyard');
    expect(TERRACES[0].costCoins).toBe(0);
    for (const t of TERRACES.slice(1)) {
      expect(t.costCoins).toBeGreaterThan(0);
      expect(t.atHours).toBeGreaterThan(0);
    }
  });

  test('placement validation rejects roads, locked land and overlaps', () => {
    const occupied = [{ x0: 20, x1: 24, z0: 10, z1: 14 }];
    // On the north avenue: never buildable.
    expect(validateDecoration('sakura_grove', 0, -20, 0, ['courtyard'], []).ok).toBe(false);
    // Locked east terrace.
    expect(validateDecoration('sakura_grove', 20, 14, 0, ['courtyard'], []).ok).toBe(false);
    // Unlocked east terrace, clear lawn.
    expect(validateDecoration('sakura_grove', 20, 14, 0, ['courtyard', 'east'], []).ok).toBe(true);
    // Overlaps an existing object.
    expect(validateDecoration('sakura_grove', 22, 12, 0, ['courtyard', 'east'], occupied).ok).toBe(false);
    // Every decoration type has a real footprint.
    for (const d of Object.values(DECORATIONS)) {
      expect(d.w).toBeGreaterThan(0);
      expect(d.d).toBeGreaterThan(0);
    }
  });
});
