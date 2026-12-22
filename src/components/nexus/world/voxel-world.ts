// ─── Voxel world generation ───────────────────────────────────────────────────
// Pure TypeScript: turns campus tiers + deterministic terrain into a flat block
// list and a solid-block index. No React, no renderer — VoxelCampus just meshes
// whatever this produces. Regeneration only happens when a tier signature
// changes, so a running campus costs zero rebuilds.

import type { BuildingId, CampusState } from '@/lib/nexus/campus-evolution';
import {
  AMPHITHEATER, BUILDINGS, BUILDING_IDS, FLAT_BOUND, LAKE, MONUMENT, PEDESTAL, PLAZA_CHERRY, PLAZA_HALF, PORTAL,
  SAKURA_GARDEN, SKY_BRIDGE, WATER_LEVEL, WORLD_HALF, insideBuildingPad, inRoad,
  isCurb, isPaved, lanternPositions, sakuraRowPositions, terrainHeight,
} from './world-layout';
import type { VoxelTextureId } from './voxel-textures';
import {
  DECORATIONS, TERRACES, buildingFootprint, rotatedSize,
  type DecorationPlacement,
} from '@/lib/nexus/sanctuary-expansion';
import { APPROACH_GATES, BENCH_SPOTS, CROSSROAD_LANTERNS } from './sakura-roads';

export interface VoxelBlock {
  t: VoxelTextureId;
  x: number; y: number; z: number;
}

export interface WorldGeometry {
  /** Every visible block (terrain shell + buildings + props), grouped by type. */
  byType: Map<VoxelTextureId, VoxelBlock[]>;
  /** "x,y,z" → true, for the collision solver. Terrain is implicit (heightmap). */
  solids: Set<string>;
  /** Terrain top surface height per column (key "x,z") — the walkable ground. */
  ground: Map<string, number>;
  /** Trees, for the renderer's decorative pass (they never collide). */
  torches: { x: number; y: number; z: number }[];
  lanterns: { x: number; y: number; z: number }[];
}

const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
const groundKey = (x: number, z: number) => `${x},${z}`;

/** Deterministic 0..1 hash used for scatter decisions (trees, torches, sand). */
function hash2(x: number, z: number): number {
  const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

// ─── Terrain ──────────────────────────────────────────────────────────────────

/**
 * Final column height. The sanctuary plateau (|x|,|z| ≤ FLAT_BOUND) is one
 * calm level (ground 2), carved only by the SE lagoon. The coast falls gently
 * to the sea beyond it so every road, plaza and shrine shares one plane and
 * there are no cliffs to jump. Result is the block index of the column's top
 * block (surface = value + 1).
 */
function effectiveHeight(x: number, z: number): number {
  const lakeD = Math.hypot(x - LAKE.x, z - LAKE.z);
  if (lakeD < LAKE.radius) {
    // Lagoon basin: shore at 2, shallows at 1, deep centre at 0.
    return Math.max(0, Math.round(2 - (1 - lakeD / LAKE.radius) * 3.4));
  }
  const m = Math.max(Math.abs(x), Math.abs(z));
  if (m <= FLAT_BOUND) return 2;
  const noise = terrainHeight(x, z);
  const t = Math.min(1, (m - FLAT_BOUND) / (WORLD_HALF - FLAT_BOUND));
  return Math.max(0, Math.round(2 + (noise - 2) * t));
}

/** True when a lawn cell sits close (within `margin`) of any branch/avenue. */
function nearRoad(x: number, z: number, margin: number): boolean {
  for (let dx = -margin; dx <= margin; dx += 1) {
    for (let dz = -margin; dz <= margin; dz += 1) {
      if (inRoad(x + dx, z + dz)) return true;
    }
  }
  return false;
}

// ─── Building generators ──────────────────────────────────────────────────────

interface FrameSpec { wall: VoxelTextureId; trim: VoxelTextureId; glow: VoxelTextureId }

function frameFor(tier: number): FrameSpec {
  switch (tier) {
    case 1: return { wall: 'planks', trim: 'darkplanks', glow: 'lantern' };
    case 2: return { wall: 'cobble', trim: 'planks', glow: 'glass' };
    case 3: return { wall: 'cobble', trim: 'gold', glow: 'emerald' };
    case 4: return { wall: 'stone', trim: 'crystal', glow: 'crystal' };
    default: return { wall: 'stone', trim: 'gold', glow: 'crystal' };
  }
}

function push(list: VoxelBlock[], solids: Set<string>, t: VoxelTextureId, x: number, y: number, z: number, solid = true): void {
  list.push({ t, x, y, z });
  if (solid) solids.add(key(x, y, z));
}

/**
 * A hollow box building: walls with window band, a 2-high door alcove facing
 * its door point, a stepped roof, corner posts, lantern studs and a colour
 * banner over the door. Interiors stay minimal — modules open as overlays.
 */
function buildBuilding(
  id: BuildingId,
  tier: number,
  byType: Map<VoxelTextureId, VoxelBlock[]>,
  solids: Set<string>,
  lanterns: { x: number; y: number; z: number }[],
  carveTop: Set<string>,
): void {
  const b = BUILDINGS[id];
  const frame = frameFor(tier);
  const list: VoxelBlock[] = [];
  // Footprint grows with the shrine size tier (6 → 12 blocks), anchored so
  // the door column always stays on its approach road.
  const fp = buildingFootprint(id, tier);
  const { x0, x1, z0, z1 } = fp;
  const y0 = b.ground; // pad height — the first air block above is y0+1
  const wallH = b.h - 2;
  const top = y0 + wallH;

  // Which face does the door sit on? City walls use the grown footprint.
  const doorEast = b.door.x > x1;
  const doorWest = b.door.x < x0;
  const doorSouth = b.door.z > z1;
  const doorNorth = b.door.z < z0;
  const dx = doorEast ? x1 + 1 : doorWest ? x0 - 1 : Math.round(b.door.x);
  const dz = doorSouth ? z1 + 1 : doorNorth ? z0 - 1 : Math.round(b.door.z);

  const isDoorCol = (x: number, z: number): boolean => {
    if (doorEast) return x === x1 && Math.abs(z - dz) <= 1;
    if (doorWest) return x === x0 && Math.abs(z - dz) <= 1;
    if (doorSouth) return z === z1 && Math.abs(x - dx) <= 1;
    if (doorNorth) return z === z0 && Math.abs(x - dx) <= 1;
    return false;
  };

  // Walls (hollow ring), with the middle band as windows on non-door faces.
  for (let x = x0; x <= x1; x += 1) {
    for (let z = z0; z <= z1; z += 1) {
      const edge = x === x0 || x === x1 || z === z0 || z === z1;
      if (!edge) continue;
      const corner = (x === x0 || x === x1) && (z === z0 || z === z1);
      for (let y = y0 + 1; y <= top; y += 1) {
        const rel = (y - y0) / wallH;
        const windowBand = rel > 0.35 && rel < 0.62 && !corner;
        const door = isDoorCol(x, z) && y <= y0 + 2;
        let t: VoxelTextureId = frame.wall;
        if (corner) t = frame.trim;
        else if (door) continue; // doorway stays open (alcove floor added below)
        else if (windowBand && tier >= 2) t = 'glass';
        push(list, solids, t, x, y, z);
      }
    }
  }

  // Door alcove: a floor slab set into the pad surface (flush with the
  // approach), a lantern stud and a colour banner signpost beside the door.
  carveTop.add(groundKey(dx, dz));
  push(list, solids, 'darkplanks', dx, y0, dz);
  push(list, solids, 'planks', dx, y0 + 3, dz, false); // banner board
  push(list, solids, bannerFor(id), dx, y0 + 4, dz, false);
  lanterns.push({ x: dx, y: y0 + 3, z: dz });

  // Tier 2+ dual stone lanterns flank the doorway (visual only, never solid).
  if (tier >= 2) {
    const lx = doorEast || doorWest ? dx : dx - 3;
    const lx2 = doorEast || doorWest ? dx : dx + 3;
    const lz = doorEast || doorWest ? dz - 3 : dz;
    const lz2 = doorEast || doorWest ? dz + 3 : dz;
    for (const [px, pz] of [[lx, lz], [lx2, lz2]] as const) {
      push(list, solids, 'stone', px, y0 + 1, pz, false);
      push(list, solids, 'lantern', px, y0 + 2, pz, false);
    }
  }

  // Stepped roof: 1 tier for a chapel up to 4 tiers for a Lv.5 masterwork.
  const roofSteps = tier >= 5 ? 4 : tier >= 4 ? 3 : tier >= 2 ? 2 : 1;
  for (let step = 0; step < roofSteps; step += 1) {
    const rx0 = x0 + step; const rx1 = x1 - step;
    const rz0 = z0 + step; const rz1 = z1 - step;
    const y = top + 1 + step;
    for (let x = rx0; x <= rx1; x += 1) {
      for (let z = rz0; z <= rz1; z += 1) {
        push(list, solids, step === 0 ? 'planks' : frame.trim, x, y, z);
      }
    }
  }

  // Grand temple (tier 3+): a wide ceramic eave ring overhangs the walls.
  if (tier >= 3) {
    for (let x = x0 - 1; x <= x1 + 1; x += 1) {
      for (let z = z0 - 1; z <= z1 + 1; z += 1) {
        const ring = x === x0 - 1 || x === x1 + 1 || z === z0 - 1 || z === z1 + 1;
        const overDoor = doorSouth && z === z1 + 1 && Math.abs(x - dx) <= 1;
        if (ring && !overDoor) push(list, solids, frame.trim, x, top + 1, z, false);
      }
    }
  }

  // Stage 1 construction dressing: scaffolding poles hugging the corners and a
  // cross beam, so a fresh campus reads as a work-in-progress foundation.
  if (tier === 1) {
    const poles: [number, number][] = [
      [x0 - 1, z0 - 1], [x1 + 1, z0 - 1], [x0 - 1, z1 + 1], [x1 + 1, z1 + 1],
    ];
    for (const [sx, sz] of poles) {
      for (let y = y0 + 1; y <= top + 2; y += 1) push(list, solids, 'log_side', sx, y, sz);
      push(list, solids, 'planks', sx, top + 3, sz, false);
    }
  }

  // Beacon crown for tier 4+ / lantern for lower tiers.
  push(list, solids, tier >= 4 ? 'crystal' : frame.glow, b.x, top + 4, b.z, false);
  if (tier >= 4) lanterns.push({ x: b.x, y: top + 4, z: b.z });

  // Lv.5 masterwork crown: golden spire, floating crystals and an aurora core.
  if (tier >= 5) {
    for (let y = top + 5; y <= top + 8; y += 1) push(list, solids, 'gold', b.x, y, b.z, false);
    push(list, solids, 'crystal', b.x, top + 9, b.z, false);
    push(list, solids, 'emerald', b.x, top + 10, b.z, false);
    lanterns.push({ x: b.x, y: top + 9, z: b.z });
    for (const [ox, oz] of [[-3, 0], [3, 0], [0, -3], [0, 3]] as const) {
      push(list, solids, 'crystal', b.x + ox, top + 5, b.z + oz, false);
      push(list, solids, 'gold', b.x + ox, top + 6, b.z + oz, false);
    }
  }

  // Per-building flavour blocks.
  switch (id) {
    case 'boutique': {
      // Settings Shrine evolution — each level adds a clearly different crown.
      const sideGate = doorEast || doorWest;
      // Lv.1: stone lantern beside the cedar porch.
      const lx1 = sideGate ? dx : dx - 2;
      const lz1 = sideGate ? dz - 2 : dz;
      push(list, solids, 'stone', lx1, y0 + 1, lz1, false);
      push(list, solids, 'lantern', lx1, y0 + 2, lz1, false);
      // Lv.2: reinforced stone & vermilion door pillars + glowing status crystal.
      if (tier >= 2) {
        for (const y of [y0 + 1, y0 + 2, y0 + 3]) {
          if (sideGate) {
            push(list, solids, 'crimson', dx, y, dz - 2, false);
            push(list, solids, 'crimson', dx, y, dz + 2, false);
          } else {
            push(list, solids, 'crimson', dx - 2, y, dz, false);
            push(list, solids, 'crimson', dx + 2, y, dz, false);
          }
        }
        push(list, solids, 'crystal', dx, y0 + 6, dz, false);
        lanterns.push({ x: dx, y: y0 + 6, z: dz });
      }
      // Lv.3: clockwork brass & gold roof gears + twin lanterns.
      if (tier >= 3) {
        for (const [ox, oz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]] as const) {
          push(list, solids, 'copper', b.x + ox, top + 2, b.z + oz, false);
          push(list, solids, 'gold', b.x + ox, top + 3, b.z + oz, false);
        }
        push(list, solids, 'gold', b.x, top + 3, b.z + 3, false);
        push(list, solids, 'copper', b.x, top + 3, b.z - 3, false);
        lanterns.push({ x: b.x - 3, y: top + 3, z: b.z });
        lanterns.push({ x: b.x + 3, y: top + 3, z: b.z });
      }
      // Lv.4: celestial astrolabe rings + sakura border.
      if (tier >= 4) {
        for (const [ox, oz] of [[-4, 0], [4, 0], [0, -4], [0, 4]] as const) {
          push(list, solids, 'crystal', b.x + ox, top + 4, b.z + oz, false);
          push(list, solids, 'glass', b.x + ox, top + 5, b.z + oz, false);
        }
        for (const [ox, oz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]] as const) {
          push(list, solids, 'sakura', b.x + ox, y0 + 1, b.z + oz, false);
        }
      }
      break;
    }
    case 'sanctum':
      // Interior bookshelf walls ring the Oracle lectern.
      for (let x = x0 + 2; x <= x1 - 2; x += 2) {
        push(list, solids, 'bookshelf', x, y0 + 1, z0 + 1);
        push(list, solids, 'bookshelf', x, y0 + 2, z0 + 1);
      }
      push(list, solids, 'copper', b.x, y0 + 1, z0 + 2); // the Oracle lectern
      break;
    case 'observatory':
      // Copper telescope mast + glass crown.
      for (let y = top + 3; y <= top + 5; y += 1) push(list, solids, 'copper', b.x, y, b.z);
      push(list, solids, 'glass', b.x, top + 6, b.z, false);
      break;
    case 'workshop':
      // Anvils (dark plinth + stone top) flanking the door.
      push(list, solids, 'darkplanks', x0 + 2, y0 + 1, z0 + 2);
      push(list, solids, 'stone', x0 + 2, y0 + 2, z0 + 2);
      push(list, solids, 'darkplanks', x1 - 2, y0 + 1, z0 + 2);
      push(list, solids, 'stone', x1 - 2, y0 + 2, z0 + 2);
      break;
    case 'guildhall':
      // Clock face studs on the wall facing the plaza.
      push(list, solids, 'gold', b.x - 1, y0 + 4, doorNorth ? z0 : z1, false);
      push(list, solids, 'gold', b.x + 1, y0 + 4, doorNorth ? z0 : z1, false);
      push(list, solids, 'gold', b.x, y0 + 4, doorNorth ? z0 : z1, false);
      break;
    case 'vault':
      // Gold trim chest line above the door.
      push(list, solids, 'gold', dx, y0 + 1, dz, false);
      break;
    case 'pavilion':
      // Open-air stage: no walls (handled below), a campfire + log seats.
      break;
    default:
      break;
  }

  for (const blk of list) {
    const arr = byType.get(blk.t);
    if (arr) arr.push(blk); else byType.set(blk.t, [blk]);
  }
}

function bannerFor(id: BuildingId): VoxelTextureId {
  switch (id) {
    case 'observatory': return 'banner_a';
    case 'sanctum': return 'banner_s';
    case 'guildhall': return 'banner_g';
    case 'workshop': return 'banner_w';
    case 'vault': return 'banner_v';
    case 'pavilion': return 'banner_p';
    case 'boutique': return 'banner_b';
    default: return 'planks';
  }
}

/** The pavilion is deliberately open: stage deck, posts, roof, campfire ring. */
function buildPavilion(tier: number, byType: Map<VoxelTextureId, VoxelBlock[]>, solids: Set<string>, lanterns: { x: number; y: number; z: number }[], carveTop: Set<string>): void {
  const b = BUILDINGS.pavilion;
  const frame = frameFor(tier);
  const list: VoxelBlock[] = [];
  const fp = buildingFootprint('pavilion', tier);
  const { x0, x1, z0, z1 } = fp;
  const y0 = b.ground;

  // Stage deck — replaces the pad's terrain top block (flush with the shore).
  for (let x = x0; x <= x1; x += 1) {
    for (let z = z0; z <= z1; z += 1) {
      carveTop.add(groundKey(x, z));
      push(list, solids, (x + z) % 2 === 0 ? 'planks' : 'darkplanks', x, y0, z);
    }
  }
  // Corner posts + roof ring.
  for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) {
    for (let y = y0 + 1; y <= y0 + 4; y += 1) push(list, solids, 'log_side', px, y, pz);
    push(list, solids, frame.trim, px, y0 + 5, pz, false);
    lanterns.push({ x: px, y: y0 + 5, z: pz });
  }
  for (let x = x0 + 1; x <= x1 - 1; x += 1) {
    push(list, solids, 'planks', x, y0 + 5, z0, false);
    push(list, solids, 'planks', x, y0 + 5, z1, false);
  }
  // Lv.4–5 pavilion crown: crystal rings and a golden spire.
  if (tier >= 4) {
    for (const [ox, oz] of [[-3, 0], [3, 0], [0, -3], [0, 3]] as const) {
      push(list, solids, 'crystal', b.x + ox, y0 + 6, Math.round((z0 + z1) / 2) + oz, false);
    }
  }
  if (tier >= 5) {
    const czCrown = Math.round((z0 + z1) / 2);
    for (let y = y0 + 6; y <= y0 + 9; y += 1) push(list, solids, 'gold', b.x, y, czCrown, false);
    push(list, solids, 'crystal', b.x, y0 + 10, czCrown, false);
    lanterns.push({ x: b.x, y: y0 + 10, z: czCrown });
  }
  // Campfire at the centre of the deck.
  const cz = Math.round((z0 + z1) / 2);
  push(list, solids, 'stone', b.x, y0, cz, false);
  push(list, solids, 'stone', b.x + 1, y0, cz, false);
  push(list, solids, 'stone', b.x - 1, y0, cz, false);
  push(list, solids, 'stone', b.x, y0, cz + 1, false);
  push(list, solids, 'stone', b.x, y0, cz - 1, false);
  push(list, solids, 'log_side', b.x, y0 + 1, cz, false);
  lanterns.push({ x: b.x, y: y0 + 1, z: cz });
  // Log seats.
  for (const [sx, sz] of [[-2, 2], [2, 2], [-2, -2], [2, -2]] as const) {
    push(list, solids, 'log_side', b.x + sx, y0 + 1, cz + sz);
  }

  for (const blk of list) {
    const arr = byType.get(blk.t);
    if (arr) arr.push(blk); else byType.set(blk.t, [blk]);
  }
}

// ─── Milestone expansion areas ───────────────────────────────────────────────
// Each wing only generates once the user's cumulative focus hours unlock it;
// the world-cache signature in VoxelCampus includes the unlock flags.

/** Cherry tree: 3-block trunk + a rounded pink canopy. */
function buildCherryTree(
  x: number, z: number, baseY: number,
  byType: Map<VoxelTextureId, VoxelBlock[]>, solids: Set<string>,
): void {
  const add = (t: VoxelTextureId, bx: number, by: number, bz: number, solid = true) => {
    const arr = byType.get(t);
    if (arr) arr.push({ t, x: bx, y: by, z: bz }); else byType.set(t, [{ t, x: bx, y: by, z: bz }]);
    if (solid) solids.add(`${bx},${by},${bz}`);
  };
  for (let y = 1; y <= 3; y += 1) add('log_side', x, baseY + y, z);
  for (let lx = -2; lx <= 2; lx += 1) {
    for (let lz = -2; lz <= 2; lz += 1) {
      for (let ly = 0; ly <= 1; ly += 1) {
        if (Math.abs(lx) + Math.abs(lz) + ly > 3) continue;
        if (lx === 0 && lz === 0 && ly === 0) continue;
        add('sakura', x + lx, baseY + 3 + ly, z + lz, false);
      }
    }
  }
  add('sakura', x, baseY + 5, z, false);
}

function buildSakuraGarden(
  byType: Map<VoxelTextureId, VoxelBlock[]>, solids: Set<string>,
  lanterns: { x: number; y: number; z: number }[], carveTop: Set<string>,
): void {
  const g = SAKURA_GARDEN;
  const add = (t: VoxelTextureId, x: number, y: number, z: number, solid = false) => {
    const arr = byType.get(t);
    if (arr) arr.push({ t, x, y, z }); else byType.set(t, [{ t, x, y, z }]);
    if (solid) solids.add(`${x},${y},${z}`);
  };
  // Paved clearing (carved flush with the terrain top).
  for (let dx = -3; dx <= 3; dx += 1) {
    for (let dz = -3; dz <= 3; dz += 1) {
      if (Math.hypot(dx, dz) > 3.2) continue;
      const x = g.x + dx;
      const z = g.z + dz;
      carveTop.add(`${x},${z}`);
      add('cobble', x, effectiveHeight(x, z), z);
    }
  }
  // Cherry ring + lantern studs.
  for (let i = 0; i < 6; i += 1) {
    const ang = (i / 6) * Math.PI * 2;
    const tx = g.x + Math.round(Math.cos(ang) * 5);
    const tz = g.z + Math.round(Math.sin(ang) * 5);
    buildCherryTree(tx, tz, effectiveHeight(tx, tz), byType, solids);
  }
  for (let i = 0; i < 4; i += 1) {
    const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const lx = g.x + Math.round(Math.cos(ang) * 2.5);
    const lz = g.z + Math.round(Math.sin(ang) * 2.5);
    add('lantern', lx, effectiveHeight(lx, lz) + 1, lz);
    lanterns.push({ x: lx, y: effectiveHeight(lx, lz) + 1, z: lz });
  }
  // Reading logs.
  add('log_side', g.x - 1, effectiveHeight(g.x - 1, g.z) + 1, g.z, true);
  add('log_side', g.x + 1, effectiveHeight(g.x + 1, g.z) + 1, g.z, true);
}

function buildSkyBridge(
  byType: Map<VoxelTextureId, VoxelBlock[]>, solids: Set<string>,
  lanterns: { x: number; y: number; z: number }[],
): void {
  const add = (t: VoxelTextureId, x: number, y: number, z: number, solid = true) => {
    const arr = byType.get(t);
    if (arr) arr.push({ t, x, y, z }); else byType.set(t, [{ t, x, y, z }]);
    if (solid) solids.add(`${x},${y},${z}`);
  };
  const { from, to, y: y0, platformY } = SKY_BRIDGE;
  const steps = 14;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = Math.round(from.x + (to.x - from.x) * t);
    const z = Math.round(from.z + (to.z - from.z) * t);
    const y = Math.round(y0 + (platformY - y0) * t);
    // Two-wide deck, perpendicular to the walk direction.
    const px = Math.sign(to.z - from.z);
    add('planks', x, y, z);
    add('planks', x + Math.abs(px), y, z + (px === 0 ? 1 : 0));
    if (i % 3 === 0) {
      add('glass', x, y + 1, z, false);
      add('glass', x + Math.abs(px), y + 1, z + (px === 0 ? 1 : 0), false);
    }
    if (i % 4 === 2) add('crystal', x, y - 1, z, false); // floating keel crystal
  }
  // Star platform at the far end.
  const { x: cx, z: cz } = to;
  for (let dx = -2; dx <= 2; dx += 1) {
    for (let dz = -2; dz <= 2; dz += 1) {
      if (Math.abs(dx) + Math.abs(dz) > 3) continue;
      add('planks', cx + dx, platformY, cz + dz);
    }
  }
  add('crystal', cx, platformY + 3, cz, false);
  add('crystal', cx, platformY + 4, cz, false);
  for (const [ox, oz] of [[2, 0], [-2, 0], [0, 2], [0, -2]] as const) {
    add('lantern', cx + ox, platformY + 1, cz + oz, false);
    lanterns.push({ x: cx + ox, y: platformY + 1, z: cz + oz });
  }
}

function buildAmphitheater(
  byType: Map<VoxelTextureId, VoxelBlock[]>, solids: Set<string>,
  lanterns: { x: number; y: number; z: number }[], carveTop: Set<string>,
): void {
  const a = AMPHITHEATER;
  const add = (t: VoxelTextureId, x: number, y: number, z: number, solid = false) => {
    const arr = byType.get(t);
    if (arr) arr.push({ t, x, y, z }); else byType.set(t, [{ t, x, y, z }]);
    if (solid) solids.add(`${x},${y},${z}`);
  };
  // Stage deck (flush) + back wall facing north.
  for (let dx = -2; dx <= 2; dx += 1) {
    for (let dz = -1; dz <= 1; dz += 1) {
      const x = a.x + dx;
      const z = a.z + dz;
      carveTop.add(`${x},${z}`);
      add('darkplanks', x, effectiveHeight(x, z), z);
    }
  }
  const wallZ = a.z - 2;
  const wallBase = effectiveHeight(a.x, wallZ);
  for (let dx = -2; dx <= 2; dx += 1) {
    for (let y = 1; y <= 3; y += 1) add('stone', a.x + dx, wallBase + y, wallZ, true);
    add('gold', a.x + dx, wallBase + 4, wallZ);
  }
  // Rising seat arcs on the south side (log stools on terrain).
  for (const [r, lift] of [[4, 0], [5, 1]] as const) {
    for (let i = -2; i <= 2; i += 1) {
      const x = a.x + i;
      const z = a.z + r;
      add('log_side', x, effectiveHeight(x, z) + 1 + lift, z, true);
    }
  }
  // Floating starlight crown.
  add('crystal', a.x, wallBase + 6, a.z, false);
  add('crystal', a.x - 2, wallBase + 5, a.z, false);
  add('crystal', a.x + 2, wallBase + 5, a.z, false);
  lanterns.push({ x: a.x - 3, y: wallBase + 2, z: a.z }, { x: a.x + 3, y: wallBase + 2, z: a.z });
}

// ─── Sanctuary dressing: ordered sakura rows, torii gates, stone lanterns ────
// Everything here is deterministic, aligned and kept off the roads, so the
// avenues stay clean and sightlines stay open.

function buildSanctuaryDressing(
  byType: Map<VoxelTextureId, VoxelBlock[]>,
  solids: Set<string>,
  lanterns: { x: number; y: number; z: number }[],
): void {
  const add = (t: VoxelTextureId, x: number, y: number, z: number, solid = false) => {
    const arr = byType.get(t);
    if (arr) arr.push({ t, x, y, z }); else byType.set(t, [{ t, x, y, z }]);
    if (solid) solids.add(`${x},${y},${z}`);
  };

  // 0. Keep a small clearing around every approach gate, bench and crossroads
  //    lantern so the ordered tree rows never clip the torii or the seats.
  const clearings = APPROACH_GATES.map((g) => ({ x: g.x, z: g.z }));
  const nearClearing = (x: number, z: number) =>
    clearings.some((c) => Math.abs(c.x - x) <= 2 && Math.abs(c.z - z) <= 2);

  // 0b. Big plaza cherry tree: the canopy is a rendered mesh (voxel-scene);
  //     only its trunk footprint is solid so the player walks around it.
  for (let y = 3; y <= 5; y += 1) solids.add(`${PLAZA_CHERRY.x},${y},${PLAZA_CHERRY.z}`);

  // 1. Ordered cherry-blossom alleys along the avenues, 2 blocks off the curb.
  for (const p of sakuraRowPositions()) {
    if (nearClearing(p.x, p.z)) continue;
    buildCherryTree(p.x, p.z, effectiveHeight(p.x, p.z), byType, solids);
  }

  // 2. Stone lanterns in symmetric pairs beside the avenues.
  for (const p of lanternPositions()) {
    const base = effectiveHeight(p.x, p.z);
    add('stone', p.x, base + 1, p.z, true);
    add('lantern', p.x, base + 2, p.z, false);
    add('stone', p.x, base + 3, p.z, false);
    lanterns.push({ x: p.x, y: base + 2, z: p.z });
  }

  // 3. Vermilion torii gates mark the four avenue mouths at the plaza.
  const gates: { alongX: boolean; at: number }[] = [
    { alongX: true, at: -13 }, { alongX: true, at: 13 },
    { alongX: false, at: 13 }, { alongX: false, at: -13 },
  ];
  for (const gate of gates) {
    const y0 = 2; // plateau top block; the walk surface is y = 3
    if (gate.alongX) {
      const z = gate.at;
      for (const sx of [-4, 4]) {
        for (let y = y0 + 1; y <= y0 + 5; y += 1) {
          add('crimson', sx, y, z, y <= y0 + 2);
        }
      }
      for (let x = -5; x <= 5; x += 1) add('crimson', x, y0 + 6, z, false); // top lintel
      for (let x = -4; x <= 4; x += 1) add('crimson', x, y0 + 4, z, false); // tie beam
      add('gold', 0, y0 + 7, z, false); // gilded crest
    } else {
      const x = gate.at;
      for (const sz of [-4, 4]) {
        for (let y = y0 + 1; y <= y0 + 5; y += 1) {
          add('crimson', x, y, sz, y <= y0 + 2);
        }
      }
      for (let z = -5; z <= 5; z += 1) add('crimson', x, y0 + 6, z, false);
      for (let z = -4; z <= 4; z += 1) add('crimson', x, y0 + 4, z, false);
      add('gold', x, y0 + 7, 0, false);
    }
  }

  // 4. One vermilion approach torii per shrine, framing its walkway.
  for (const gate of APPROACH_GATES) {
    const base = effectiveHeight(gate.x, gate.z);
    const pillar = gate.pillarOffset;
    const lintel = gate.lintelOffset;
    if (gate.alongX) {
      for (const sz of [-pillar, pillar]) {
        for (let y = base + 1; y <= base + 5; y += 1) add('crimson', gate.x, y, gate.z + sz, y <= base + 2);
      }
      for (let z = -lintel; z <= lintel; z += 1) add('crimson', gate.x, base + 6, gate.z + z, false);
      for (let z = -(pillar - 1); z <= pillar - 1; z += 1) add('crimson', gate.x, base + 4, gate.z + z, false);
      add('gold', gate.x, base + 7, gate.z, false);
    } else {
      for (const sx of [-pillar, pillar]) {
        for (let y = base + 1; y <= base + 5; y += 1) add('crimson', gate.x + sx, y, gate.z, y <= base + 2);
      }
      for (let x = -lintel; x <= lintel; x += 1) add('crimson', gate.x + x, base + 6, gate.z, false);
      for (let x = -(pillar - 1); x <= pillar - 1; x += 1) add('crimson', gate.x + x, base + 4, gate.z, false);
      add('gold', gate.x, base + 7, gate.z, false);
    }
  }

  // 5. Resting benches and crossroads lanterns at the plaza mouths.
  for (const p of BENCH_SPOTS) {
    if (solids.has(key(p.x, 3, p.z))) continue;
    add('planks', p.x, 3, p.z, true);
    add('planks', p.x + 1, 3, p.z, true);
    add('log_side', p.x, 4, p.z, false);
    add('log_side', p.x + 1, 4, p.z, false);
  }
  for (const p of CROSSROAD_LANTERNS) {
    if (solids.has(key(p.x, 3, p.z))) continue;
    add('stone', p.x, 3, p.z, true);
    add('lantern', p.x, 4, p.z, false);
    add('stone', p.x, 5, p.z, false);
    lanterns.push({ x: p.x, y: 4, z: p.z });
  }
}

// ─── Player-built decorations & unlocked terraces ─────────────────────────────

function buildDecorations(
  placements: DecorationPlacement[],
  byType: Map<VoxelTextureId, VoxelBlock[]>,
  solids: Set<string>,
  lanterns: { x: number; y: number; z: number }[],
  carveTop: Set<string>,
): void {
  const add = (t: VoxelTextureId, x: number, y: number, z: number, solid = false) => {
    const arr = byType.get(t);
    if (arr) arr.push({ t, x, y, z }); else byType.set(t, [{ t, x, y, z }]);
    if (solid) solids.add(key(x, y, z));
  };
  for (const p of placements) {
    const def = DECORATIONS[p.type];
    if (!def) continue;
    const { w, d } = rotatedSize(p.type, p.rotation);
    const x0 = p.x - Math.floor((w - 1) / 2);
    const z0 = p.z - Math.floor((d - 1) / 2);
    const x1 = x0 + w - 1;
    const z1 = z0 + d - 1;
    const y = 2; // plateau top block; walk surface is y = 3
    switch (p.type) {
      case 'sakura_grove':
        for (const [sx, sz] of [[x0 + 1, z0 + 1], [x1 - 1, z1 - 1], [p.x, p.z]] as const) {
          buildCherryTree(sx, sz, effectiveHeight(sx, sz), byType, solids);
        }
        break;
      case 'lantern_pair':
        for (const sx of [x0, x1]) {
          add('stone', sx, y + 1, p.z, true);
          add('lantern', sx, y + 2, p.z, false);
          add('stone', sx, y + 3, p.z, false);
          lanterns.push({ x: sx, y: y + 2, z: p.z });
        }
        break;
      case 'koi_pond':
        for (let x = x0; x <= x1; x += 1) {
          for (let z = z0; z <= z1; z += 1) {
            carveTop.add(groundKey(x, z));
            const rim = x === x0 || x === x1 || z === z0 || z === z1;
            add(rim ? 'curb' : 'water', x, y, z, false);
          }
        }
        break;
      case 'zen_garden':
        for (let x = x0; x <= x1; x += 1) {
          for (let z = z0; z <= z1; z += 1) {
            carveTop.add(groundKey(x, z));
            add('sand', x, y, z, false);
          }
        }
        for (const [sx, sz] of [[x0 + 1, z0 + 1], [x1 - 1, z1 - 1], [p.x, z1 - 1]] as const) {
          add('cobble', sx, y + 1, sz, true);
        }
        break;
      case 'ema_wall':
        for (const sx of [x0, x1]) {
          for (let yy = y + 1; yy <= y + 3; yy += 1) add('log_side', sx, yy, p.z, true);
        }
        for (let x = x0; x <= x1; x += 1) {
          add('planks', x, y + 3, p.z, false);
          add('gold', x, y + 4, p.z, false);
        }
        break;
      case 'tea_gazebo':
        for (let x = x0; x <= x1; x += 1) {
          for (let z = z0; z <= z1; z += 1) {
            carveTop.add(groundKey(x, z));
            add((x + z) % 2 === 0 ? 'planks' : 'darkplanks', x, y, z, false);
          }
        }
        for (const [sx, sz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) {
          for (let yy = y + 1; yy <= y + 3; yy += 1) add('log_side', sx, yy, sz, true);
        }
        for (let x = x0; x <= x1; x += 1) {
          for (let z = z0; z <= z1; z += 1) {
            if (x === x0 || x === x1 || z === z0 || z === z1) add('planks', x, y + 4, z, false);
          }
        }
        add('lantern', p.x, y + 2, p.z, false);
        lanterns.push({ x: p.x, y: y + 2, z: p.z });
        break;
      case 'torii_gate':
        if (p.rotation % 2 === 0) {
          for (const sx of [x0, x1]) {
            for (let yy = y + 1; yy <= y + 5; yy += 1) add('crimson', sx, yy, p.z, yy <= y + 2);
          }
          for (let x = x0 - 1; x <= x1 + 1; x += 1) add('crimson', x, y + 6, p.z, false);
          for (let x = x0; x <= x1; x += 1) add('crimson', x, y + 4, p.z, false);
          add('gold', p.x, y + 7, p.z, false);
        } else {
          for (const sz of [z0, z1]) {
            for (let yy = y + 1; yy <= y + 5; yy += 1) add('crimson', p.x, yy, sz, yy <= y + 2);
          }
          for (let z = z0 - 1; z <= z1 + 1; z += 1) add('crimson', p.x, y + 6, z, false);
          for (let z = z0; z <= z1; z += 1) add('crimson', p.x, y + 4, z, false);
          add('gold', p.x, y + 7, p.z, false);
        }
        break;
      default:
        break;
    }
  }
}

/** A small stone landing, torii, lantern pair and cherry tree per unlocked terrace. */
function buildTerraceSetPieces(
  unlocked: string[],
  byType: Map<VoxelTextureId, VoxelBlock[]>,
  solids: Set<string>,
  lanterns: { x: number; y: number; z: number }[],
  carveTop: Set<string>,
): void {
  const add = (t: VoxelTextureId, x: number, y: number, z: number, solid = false) => {
    const arr = byType.get(t);
    if (arr) arr.push({ t, x, y, z }); else byType.set(t, [{ t, x, y, z }]);
    if (solid) solids.add(key(x, y, z));
  };
  for (const t of TERRACES) {
    if (t.id === 'courtyard' || !unlocked.includes(t.id)) continue;
    const { x, z } = t.spot;
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        carveTop.add(groundKey(x + dx, z + dz));
        add('paving', x + dx, 2, z + dz, false);
      }
    }
    for (const sx of [-2, 2]) {
      for (let y = 3; y <= 7; y += 1) add('crimson', x + sx, y, z, y <= 4);
    }
    for (let dx = -3; dx <= 3; dx += 1) add('crimson', x + dx, 8, z, false);
    for (let dx = -2; dx <= 2; dx += 1) add('crimson', x + dx, 6, z, false);
    add('gold', x, 9, z, false);
    for (const sx of [-4, 4]) {
      add('stone', x + sx, 3, z, true);
      add('lantern', x + sx, 4, z, false);
      lanterns.push({ x: x + sx, y: 4, z });
    }
    buildCherryTree(x - 5, z + 4, effectiveHeight(x - 5, z + 4), byType, solids);
  }
}

// ─── The master generator ─────────────────────────────────────────────────────

export interface WorldLayoutOptions {
  /** Synced Lv.1–5 building levels (the architecture's source of truth). */
  buildingLevels?: Partial<Record<BuildingId, number>>;
  /** Legacy alias for buildingLevels (kept for older callers/tests). */
  purchasedTiers?: Partial<Record<BuildingId, number>>;
  /** Player-placed decorations from the sanctuary store. */
  decorations?: DecorationPlacement[];
  /** Unlocked land terrace ids. */
  unlockedTerraces?: string[];
}

export function generateWorld(campus: CampusState, options: WorldLayoutOptions = {}): WorldGeometry {
  const byType = new Map<VoxelTextureId, VoxelBlock[]>();
  const solids = new Set<string>();
  const ground = new Map<string, number>();
  const torches: { x: number; y: number; z: number }[] = [];
  const lanterns: { x: number; y: number; z: number }[] = [];
  /** Columns whose terrain top block is replaced by a building block (decks, alcoves). */
  const carveTop = new Set<string>();
  const add = (t: VoxelTextureId, x: number, y: number, z: number) => {
    const arr = byType.get(t);
    if (arr) arr.push({ t, x, y, z }); else byType.set(t, [{ t, x, y, z }]);
  };

  // 1. Buildings first — they register carved columns (decks, door alcoves)
  //    whose terrain top block they replace, so terrain must emit after.
  const tierFor = (id: BuildingId) => Math.min(
    5,
    Math.max(1, Math.round(options.buildingLevels?.[id] ?? options.purchasedTiers?.[id] ?? 1)),
  );
  for (const id of BUILDING_IDS) {
    if (id === 'pavilion') buildPavilion(tierFor(id), byType, solids, lanterns, carveTop);
    else buildBuilding(id, tierFor(id), byType, solids, lanterns, carveTop);
  }

  // 1b. Milestone expansions — same rule: carved decks register before terrain.
  const expansionOn = (id: string) => campus.expansions.some((e) => e.id === id && e.unlocked);
  if (expansionOn('sakura')) buildSakuraGarden(byType, solids, lanterns, carveTop);
  if (expansionOn('skybridge')) buildSkyBridge(byType, solids, lanterns);
  if (expansionOn('amphitheater')) buildAmphitheater(byType, solids, lanterns, carveTop);
  // 1c. Ordered sakura rows, torii gates, plaques, benches and lanterns.
  buildSanctuaryDressing(byType, solids, lanterns);
  // 1d. Player-built decorations and unlocked land terraces.
  buildDecorations(options.decorations ?? [], byType, solids, lanterns, carveTop);
  buildTerraceSetPieces(options.unlockedTerraces ?? [], byType, solids, lanterns, carveTop);
  const inGardenZone = (x: number, z: number) => Math.hypot(x - SAKURA_GARDEN.x, z - SAKURA_GARDEN.z) < SAKURA_GARDEN.radius + 2;
  const inAmphiZone = (x: number, z: number) => Math.hypot(x - AMPHITHEATER.x, z - AMPHITHEATER.z) < AMPHITHEATER.radius + 2;

  // 2. Terrain shell — top block + side fill only where neighbours are lower.
  for (let x = -WORLD_HALF; x <= WORLD_HALF; x += 1) {
    for (let z = -WORLD_HALF; z <= WORLD_HALF; z += 1) {
      const h = effectiveHeight(x, z);
      ground.set(groundKey(x, z), h);
      const underwater = h < WATER_LEVEL + 0.5;
      const nearLake = Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.radius + 3;
      const pavedCell = isPaved(x, z);
      const curbCell = isCurb(x, z);

      let topT: VoxelTextureId;
      if (pavedCell) topT = 'paving';
      else if (curbCell) topT = 'curb';
      else if (underwater || (nearLake && h <= WATER_LEVEL + 1.5)) topT = 'sand';
      else if (h > 4.5) topT = 'stone';
      else topT = 'grass_top';
      if (!carveTop.has(groundKey(x, z))) add(topT, x, h, z);

      // Side fill only where a neighbour really drops away: the flat plateau
      // needs no hidden sub-layer, which keeps the instance count low.
      let minNeighbor = Infinity;
      for (const [nx, nz] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]] as const) {
        minNeighbor = Math.min(minNeighbor, effectiveHeight(nx, nz));
      }
      for (let y = h - 1; y >= minNeighbor + 1; y -= 1) {
        add(y > h - 3 && !underwater ? 'dirt' : 'stone', x, y, z);
      }

      // 2. Sparse wild trees on open lawn, small torches clear of the roads.
      //    Unlocked expansion grounds stay clear so cherry trees own the view.
      const inExpansion = expansionOn('sakura') && inGardenZone(x, z)
        ? true
        : expansionOn('amphitheater') && inAmphiZone(x, z);
      if (!insideBuildingPad(x, z) && !pavedCell && !curbCell && !underwater && !nearLake && topT === 'grass_top' && !inExpansion && !nearRoad(x, z, 3)) {
        const r = hash2(x * 3.7, z * 5.1);
        if (r > 0.991) {
          const th = 4 + Math.floor(hash2(x, z) * 2);
          for (let y = 1; y <= th; y += 1) {
            add('log_side', x, h + y, z);
            solids.add(key(x, h + y, z));
          }
          for (let lx = -2; lx <= 2; lx += 1) {
            for (let lz = -2; lz <= 2; lz += 1) {
              for (let ly = 0; ly <= 2; ly += 1) {
                const dist = Math.abs(lx) + Math.abs(lz) + ly;
                if (dist > 3) continue;
                if (lx === 0 && lz === 0 && ly === 0) continue;
                add('leaves', x + lx, h + th + ly - 1, z + lz);
              }
            }
          }
        } else if (r < 0.004 && Math.abs(x) + Math.abs(z) > PLAZA_HALF + 6) {
          torches.push({ x, y: h + 1, z });
        }
      }
    }
  }

  // 3. Streak monument: stone ring + fire-pit; flame is particles, not blocks.
  const m = MONUMENT;
  const mGround = ground.get(groundKey(m.x, m.z)) ?? 2;
  for (let a = 0; a < 8; a += 1) {
    const ang = (a / 8) * Math.PI * 2;
    const px = m.x + Math.round(Math.cos(ang) * 2);
    const pz = m.z + Math.round(Math.sin(ang) * 2);
    add('cobble', px, mGround + 1, pz);
    solids.add(key(px, mGround + 1, pz));
    if (a % 2 === 0) {
      add('lantern', px, mGround + 2, pz);
      lanterns.push({ x: px, y: mGround + 2, z: pz });
    }
  }
  add('log_side', m.x, mGround + 1, m.z); // the fire-pit centre log

  // 4. Trophy pedestal: one gold plinth per discovered easter egg (max 8).
  const p = PEDESTAL;
  const pGround = ground.get(groundKey(p.x, p.z)) ?? 2;
  campus.trophies.slice(0, 8).forEach((_, i) => {
    const px = p.x + (i % 4) * 2 - 3;
    const pz = p.z + Math.floor(i / 4) * 2;
    add('stone', px, pGround + 1, pz);
    add('gold', px, pGround + 2, pz);
    solids.add(key(px, pGround + 1, pz));
    solids.add(key(px, pGround + 2, pz));
  });

  // 5. Quick-warp portal pad — glowing blocks sitting one above the plaza
  //    surface (the plaza top block occupies y=2, surface is y=3).
  add('portal', PORTAL.x, 3, PORTAL.z);
  for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
    add('portal', PORTAL.x + ox, 3, PORTAL.z + oz);
  }

  return { byType, solids, ground, torches, lanterns };
}

/** Height query for the physics solver — pads & plaza included. */
export function groundHeightAt(world: WorldGeometry, x: number, z: number): number {
  return world.ground.get(groundKey(Math.round(x), Math.round(z))) ?? 2;
}

/** Solid test for the physics solver. Terrain is the implicit heightmap. */
export function isSolidAt(world: WorldGeometry, x: number, y: number, z: number): boolean {
  const ground = groundHeightAt(world, x, z);
  if (y <= ground) return true; // at/below the terrain surface column
  return world.solids.has(key(Math.round(x), Math.round(y), Math.round(z)));
}

// ─── Active world (for renderers outside the canvas: minimap, fallback) ────

let activeWorldCache: WorldGeometry | null = null;

/** Called by the canvas once the world exists; read by the minimap for A*. */
export function setActiveWorld(w: WorldGeometry): void {
  activeWorldCache = w;
}

export function getActiveWorld(): WorldGeometry | null {
  return activeWorldCache;
}

// ─── Click-to-walk pathfinding (A* on the block grid) ───────────────────────

/** A cell is walkable when there is head room above its surface and it is dry. */
function walkable(world: WorldGeometry, x: number, z: number): boolean {
  const g = groundHeightAt(world, x, z);
  if (g <= 0) return false; // lake floor — keep the route on land
  return !isSolidAt(world, x, g + 1, z) && !isSolidAt(world, x, g + 2, z);
}

/** A step is allowed when it climbs at most one block and stays walkable. */
function stepOk(world: WorldGeometry, x0: number, z0: number, x1: number, z1: number): boolean {
  if (!walkable(world, x1, z1)) return false;
  const g0 = groundHeightAt(world, x0, z0);
  const g1 = groundHeightAt(world, x1, z1);
  if (Math.abs(g1 - g0) > 1) return false;
  if (x1 !== x0 && z1 !== z0) {
    // No corner cutting: both straights must be clear too.
    return stepOk(world, x0, z0, x1, z0) && stepOk(world, x0, z0, x0, z1);
  }
  return true;
}

const PATH_OCTILE = Math.SQRT2;

/**
 * A* from (sx, sz) to (tx, tz) on the block grid, hugging terrain the avatar
 * can actually walk (≤1-block steps, dry land, no walls or trees). Returns
 * simplified waypoints (collinear runs merged); null when unreachable — the
 * caller then falls back to a straight walk.
 */
export function findPath(
  world: WorldGeometry,
  sx: number, sz: number,
  tx: number, tz: number,
): { x: number; z: number }[] | null {
  const start = { x: Math.round(sx), z: Math.round(sz) };
  const goal = { x: Math.round(tx), z: Math.round(tz) };
  if (Math.abs(start.x) > WORLD_HALF || Math.abs(start.z) > WORLD_HALF) return null;
  const goalClamped = {
    x: Math.max(-WORLD_HALF, Math.min(WORLD_HALF, goal.x)),
    z: Math.max(-WORLD_HALF, Math.min(WORLD_HALF, goal.z)),
  };
  // A water or walled goal can never be reached — bail out before searching.
  if (!walkable(world, goalClamped.x, goalClamped.z)) return null;

  type HeapNode = { x: number; z: number; g: number; f: number; id: string };
  const heap: HeapNode[] = [];
  const push = (n: HeapNode) => {
    heap.push(n);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].f <= heap[i].f) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = (): HeapNode | undefined => {
    if (heap.length === 0) return undefined;
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l].f < heap[m].f) m = l;
        if (r < heap.length && heap[r].f < heap[m].f) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m], heap[i]];
        i = m;
      }
    }
    return top;
  };

  const id = (x: number, z: number) => `${x},${z}`;
  const gScore = new Map<string, number>();
  const cameFrom = new Map<string, string>();
  const h = (x: number, z: number) => Math.hypot(x - goalClamped.x, z - goalClamped.z);

  const startId = id(start.x, start.z);
  gScore.set(startId, 0);
  push({ x: start.x, z: start.z, g: 0, f: h(start.x, start.z), id: startId });

  let guard = 0;
  while (heap.length > 0 && guard < 60000) {
    guard += 1;
    // Pop the lowest-f node (binary heap — stays fast on the 129×129 grid).
    const bestNode = pop();
    if (!bestNode) break;
    const bestId = bestNode.id;
    if (bestNode.g > (gScore.get(bestId) ?? Infinity)) continue; // stale entry

    if (bestNode.x === goalClamped.x && bestNode.z === goalClamped.z) {
      // Reconstruct the cell route, then keep only the turn points: every
      // segment between consecutive waypoints then retraces a straight run of
      // the actual route — no corner cutting, no cliff hopping.
      const cells: { x: number; z: number }[] = [];
      let cur: string | undefined = bestId;
      while (cur) {
        const [cx, cz] = cur.split(',').map(Number);
        cells.unshift({ x: cx, z: cz });
        cur = cameFrom.get(cur);
      }
      const out: { x: number; z: number }[] = [];
      let refDx = 0;
      let refDz = 0;
      for (let i = 1; i < cells.length; i += 1) {
        const dx = Math.sign(cells[i].x - cells[i - 1].x);
        const dz = Math.sign(cells[i].z - cells[i - 1].z);
        if (dx !== refDx || dz !== refDz) {
          if (i > 1) out.push(cells[i - 1]); // the cell where the route turns
          refDx = dx;
          refDz = dz;
        }
      }
      out.push({ x: goalClamped.x, z: goalClamped.z });
      return out;
    }

    const curG = gScore.get(bestId) ?? 0;
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        if (dx === 0 && dz === 0) continue;
        const nx = bestNode.x + dx;
        const nz = bestNode.z + dz;
        if (Math.abs(nx) > WORLD_HALF || Math.abs(nz) > WORLD_HALF) continue;
        if (!stepOk(world, bestNode.x, bestNode.z, nx, nz)) continue;
        const nid = id(nx, nz);
        const step = (dx !== 0 && dz !== 0) ? PATH_OCTILE : 1;
        // Mild penalty for climbing keeps routes on the nicer ground.
        const climb = Math.abs(groundHeightAt(world, nx, nz) - groundHeightAt(world, bestNode.x, bestNode.z));
        const nextG = curG + step + climb * 0.6;
        if (nextG < (gScore.get(nid) ?? Infinity)) {
          gScore.set(nid, nextG);
          cameFrom.set(nid, bestId);
          push({ x: nx, z: nz, g: nextG, f: nextG + h(nx, nz), id: nid });
        }
      }
    }
  }
  return null;
}
