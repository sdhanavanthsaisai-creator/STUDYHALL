// ─── Voxel world generation ───────────────────────────────────────────────────
// Pure TypeScript: turns campus tiers + deterministic terrain into a flat block
// list and a solid-block index. No React, no renderer — VoxelCampus just meshes
// whatever this produces. Regeneration only happens when a tier signature
// changes, so a running campus costs zero rebuilds.

import type { BuildingId, CampusState } from '@/lib/nexus/campus-evolution';
import {
  AMPHITHEATER, BUILDINGS, BUILDING_IDS, LAKE, MONUMENT, PEDESTAL, PLAZA_HALF, PORTAL,
  SAKURA_GARDEN, SKY_BRIDGE, WATER_LEVEL, WORLD_HALF, insideBuildingPad, terrainHeight,
} from './world-layout';
import type { VoxelTextureId } from './voxel-textures';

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
 * Final column height: noise terrain, then building pads and the plaza
 * flattened with a 3-column blend so no walkable cliff appears. Result is the
 * block index of the column's top block (surface = value + 1).
 */
function effectiveHeight(x: number, z: number): number {
  const noise = terrainHeight(x, z);
  // Building pads: exact ground inside the footprint (+1), blending out over 3.
  for (const id of BUILDING_IDS) {
    const b = BUILDINGS[id];
    const dx = Math.max(Math.abs(x - b.x) - b.w / 2, 0);
    const dz = Math.max(Math.abs(z - b.z) - b.d / 2, 0);
    const outside = Math.max(dx, dz);
    if (outside <= 1) return b.ground;
    if (outside <= 4) {
      const t = (outside - 1) / 3;
      return Math.round(b.ground + (noise - b.ground) * t);
    }
  }
  // Spawn plaza: exact 2 inside (plus the portal apron), blending out over 4.
  const m = Math.max(Math.abs(x), Math.abs(z));
  const portalApron = Math.abs(x - PORTAL.x) <= 2 && Math.abs(z - PORTAL.z) <= 2;
  if (m <= PLAZA_HALF || portalApron) return 2;
  if (m <= PLAZA_HALF + 4) {
    const t = (m - PLAZA_HALF) / 4;
    return Math.round(2 + (noise - 2) * t);
  }
  return Math.max(0, Math.round(noise));
}

// ─── Building generators ──────────────────────────────────────────────────────

interface FrameSpec { wall: VoxelTextureId; trim: VoxelTextureId; glow: VoxelTextureId }

function frameFor(tier: number): FrameSpec {
  switch (tier) {
    case 1: return { wall: 'planks', trim: 'darkplanks', glow: 'lantern' };
    case 2: return { wall: 'cobble', trim: 'planks', glow: 'glass' };
    case 3: return { wall: 'cobble', trim: 'gold', glow: 'emerald' };
    default: return { wall: 'stone', trim: 'crystal', glow: 'crystal' };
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
  const x0 = b.x - Math.floor(b.w / 2);
  const x1 = b.x + Math.floor(b.w / 2);
  const z0 = b.z - Math.floor(b.d / 2);
  const z1 = b.z + Math.floor(b.d / 2);
  const y0 = b.ground; // pad height — the first air block above is y0+1
  const wallH = b.h - 2;
  const top = y0 + wallH;

  // Which face does the door sit on? (door point is outside, nearest face.)
  const doorEast = b.door.x > b.x + b.w / 2 - 1;
  const doorWest = b.door.x < b.x - b.w / 2 + 1;
  const doorSouth = b.door.z > b.z + b.d / 2 - 1;
  const doorNorth = b.door.z < b.z - b.d / 2 + 1;

  const isDoorCol = (x: number, z: number): boolean => {
    const onEast = x === x1 && doorEast && Math.abs(z - b.z) <= 1;
    const onWest = x === x0 && doorWest && Math.abs(z - b.z) <= 1;
    const onSouth = z === z1 && doorSouth && Math.abs(x - b.x) <= 1;
    const onNorth = z === z0 && doorNorth && Math.abs(x - b.x) <= 1;
    return onEast || onWest || onSouth || onNorth;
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
  const dx = doorEast ? x1 + 1 : doorWest ? x0 - 1 : b.x;
  const dz = doorSouth ? z1 + 1 : doorNorth ? z0 - 1 : b.z;
  carveTop.add(groundKey(dx, dz));
  push(list, solids, 'darkplanks', dx, y0, dz);
  push(list, solids, 'planks', dx, y0 + 3, dz, false); // banner board
  push(list, solids, bannerFor(id), dx, y0 + 4, dz, false);
  lanterns.push({ x: dx, y: y0 + 3, z: dz });

  // Stepped roof: two shrinking rings of planks/trim.
  for (let step = 0; step < 2; step += 1) {
    const rx0 = x0 + step; const rx1 = x1 - step;
    const rz0 = z0 + step; const rz1 = z1 - step;
    const y = top + 1 + step;
    for (let x = rx0; x <= rx1; x += 1) {
      for (let z = rz0; z <= rz1; z += 1) {
        const edge = x === rx0 || x === rx1 || z === rz0 || z === rz1;
        if (step === 0 || edge) push(list, solids, step === 1 ? frame.trim : 'planks', x, y, z);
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

  // Beacon crown for tier 4 / lantern for lower tiers.
  push(list, solids, tier >= 4 ? 'crystal' : frame.glow, b.x, top + 4, b.z, false);
  if (tier >= 4) lanterns.push({ x: b.x, y: top + 4, z: b.z });

  // Per-building flavour blocks.
  switch (id) {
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
  const x0 = b.x - 5; const x1 = b.x + 5;
  const z0 = b.z - 4; const z1 = b.z + 4;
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
  // Campfire at the centre of the deck.
  push(list, solids, 'stone', b.x, y0, b.z, false);
  push(list, solids, 'stone', b.x + 1, y0, b.z, false);
  push(list, solids, 'stone', b.x - 1, y0, b.z, false);
  push(list, solids, 'stone', b.x, y0, b.z + 1, false);
  push(list, solids, 'stone', b.x, y0, b.z - 1, false);
  push(list, solids, 'log_side', b.x, y0 + 1, b.z, false);
  lanterns.push({ x: b.x, y: y0 + 1, z: b.z });
  // Log seats.
  for (const [sx, sz] of [[-3, 2], [3, 2], [-3, -2], [3, -2]] as const) {
    push(list, solids, 'log_side', b.x + sx, y0 + 1, b.z + sz);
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

// ─── The master generator ─────────────────────────────────────────────────────

export function generateWorld(campus: CampusState): WorldGeometry {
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
  for (const id of BUILDING_IDS) {
    if (id === 'pavilion') buildPavilion(campus.buildings[id].tier, byType, solids, lanterns, carveTop);
    else buildBuilding(id, campus.buildings[id].tier, byType, solids, lanterns, carveTop);
  }

  // 1b. Milestone expansions — same rule: carved decks register before terrain.
  const expansionOn = (id: string) => campus.expansions.some((e) => e.id === id && e.unlocked);
  if (expansionOn('sakura')) buildSakuraGarden(byType, solids, lanterns, carveTop);
  if (expansionOn('skybridge')) buildSkyBridge(byType, solids, lanterns);
  if (expansionOn('amphitheater')) buildAmphitheater(byType, solids, lanterns, carveTop);
  const inGardenZone = (x: number, z: number) => Math.hypot(x - SAKURA_GARDEN.x, z - SAKURA_GARDEN.z) < SAKURA_GARDEN.radius + 2;
  const inAmphiZone = (x: number, z: number) => Math.hypot(x - AMPHITHEATER.x, z - AMPHITHEATER.z) < AMPHITHEATER.radius + 2;

  // 2. Terrain shell — top block + side fill only where neighbours are lower.
  for (let x = -WORLD_HALF; x <= WORLD_HALF; x += 1) {
    for (let z = -WORLD_HALF; z <= WORLD_HALF; z += 1) {
      const h = effectiveHeight(x, z);
      ground.set(groundKey(x, z), h);
      const underwater = h < WATER_LEVEL + 0.5;
      const nearLake = Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.radius + 3;
      const inPlaza = Math.abs(x) <= PLAZA_HALF && Math.abs(z) <= PLAZA_HALF;
      const onPath = pathColumns.has(groundKey(x, z));

      let topT: VoxelTextureId;
      if (inPlaza || onPath) topT = 'cobble';
      else if (underwater || nearLake && h <= WATER_LEVEL + 1.5) topT = 'sand';
      else if (h > 4.5) topT = 'stone';
      else topT = 'grass_top';
      if (!carveTop.has(groundKey(x, z))) add(topT, x, h, z);

      // Side fill down to the lowest neighbour - 1 (keeps instance counts sane).
      let minNeighbor = Infinity;
      for (const [nx, nz] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]] as const) {
        minNeighbor = Math.min(minNeighbor, effectiveHeight(nx, nz));
      }
      const sideBottom = Math.max(0, Math.floor(minNeighbor) - 1);
      for (let y = h - 1; y >= sideBottom; y -= 1) {
        add(y > h - 3 && !underwater ? 'dirt' : 'stone', x, y, z);
      }

      // 2. Scatter: trees on open grass, torches along plaza paths. Unlocked
      //      expansion grounds stay clear so cherry trees own the view.
      const inExpansion = expansionOn('sakura') && inGardenZone(x, z)
        ? true
        : expansionOn('amphitheater') && inAmphiZone(x, z);
      if (!insideBuildingPad(x, z) && !inPlaza && !underwater && !onPath && topT === 'grass_top' && !inExpansion) {
        const r = hash2(x * 3.7, z * 5.1);
        if (r > 0.986) {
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
        } else if (r < 0.006 && Math.abs(x) + Math.abs(z) > PLAZA_HALF + 2) {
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

// ─── Paths (module-level: computed once, used by terrain + minimap) ──────────

/** Cobble path columns from the plaza edge to each building door (L-shaped). */
function buildPathSet(): Set<string> {
  const set = new Set<string>();
  for (const id of BUILDING_IDS) {
    const b = BUILDINGS[id];
    let cx = Math.round(b.door.x);
    let cz = Math.round(b.door.z);
    // L-shaped walk to the plaza edge: z first, then x.
    while (Math.abs(cz) > PLAZA_HALF) {
      cz -= Math.sign(cz) || 1;
      set.add(groundKey(cx, cz));
    }
    while (Math.abs(cx) > PLAZA_HALF) {
      cx -= Math.sign(cx) || 1;
      set.add(groundKey(cx, cz));
    }
  }
  return set;
}

export const pathColumns = buildPathSet();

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

  const id = (x: number, z: number) => `${x},${z}`;
  const open = new Map<string, { x: number; z: number; f: number }>();
  const gScore = new Map<string, number>();
  const cameFrom = new Map<string, string>();
  const h = (x: number, z: number) => Math.hypot(x - goalClamped.x, z - goalClamped.z);

  const startId = id(start.x, start.z);
  gScore.set(startId, 0);
  open.set(startId, { x: start.x, z: start.z, f: h(start.x, start.z) });

  let guard = 0;
  while (open.size > 0 && guard < 20000) {
    guard += 1;
    // Pop the lowest-f node (grid is small; a linear scan is fine).
    let bestId = '';
    let best = Infinity;
    let bestNode = { x: 0, z: 0, f: 0 };
    open.forEach((node, nid) => {
      if (node.f < best) { best = node.f; bestId = nid; bestNode = node; }
    });
    open.delete(bestId);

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
          open.set(nid, { x: nx, z: nz, f: nextG + h(nx, nz) });
        }
      }
    }
  }
  return null;
}
