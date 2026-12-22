// ─── Campus layout — one map, three renderers ─────────────────────────────────
// The voxel world, the minimap and the 2.5D isometric fallback all read these
// constants, so a building can never appear in two places at once. Coordinates
// are world blocks: +x east, +z south, origin at the spawn plaza centre.
//
// Sakura Sanctuary plan (153 × 153 island, [-76, 76]):
//   • a flat plateau out to ±66 with calm coast beyond;
//   • one wide central plaza (25 × 25) with four 5-block avenues;
//   • an outer 5-block ring road with four connectors and open perimeter lawns;
//   • four 3-block branch walkways to the courtyard shrines;
//   • every shrine sits alone with at least 8 open blocks of lawn around it;
//   • ordered cherry-blossom rows frame each avenue, set back 2 blocks from
//     the dark curb (curb → 2-block lawn strip → trunk).

import type { BuildingId } from '@/lib/nexus/campus-evolution';

export const WORLD_HALF = 76; // island spans -76..76 (153 × 153 blocks)
/** Flat sanctuary plateau half-size; gentle coast falls away beyond it. */
export const FLAT_BOUND = 66;
/** Water surface height (block units). Lake floors sit at surface y=1, shores at y=2. */
export const WATER_LEVEL = 1.25;

export interface BuildingLayout {
  id: BuildingId;
  /** Centre of the footprint, in world blocks. */
  x: number;
  z: number;
  /** Footprint in blocks (w × d). */
  w: number;
  d: number;
  /** Height of the main structure in blocks (tier 1 base height). */
  h: number;
  /** Ground height under the building (terrain is flattened to this). */
  ground: number;
  /** Door / lectern position — where interaction triggers and auto-walk lands. */
  door: { x: number; z: number };
  /** Prompt copy for the HUD. */
  prompt: string;
  /** Minimap & signage glyph (single character). */
  glyph: string;
}

// Every shrine has ground = 2 and a door that lands exactly on its approach
// road, so walking from the plaza to any door never needs a jump.
export const BUILDINGS: Record<BuildingId, BuildingLayout> = {
  tower: {
    id: 'tower', x: 0, z: -46, w: 7, d: 7, h: 12, ground: 2,
    door: { x: 0, z: -42 },
    prompt: 'Pomodoro Clock Tower', glyph: 'T',
  },
  observatory: {
    id: 'observatory', x: 26, z: -30, w: 10, d: 10, h: 8, ground: 2,
    door: { x: 26, z: -24 },
    prompt: 'Analytics Observatory', glyph: 'A',
  },
  sanctum: {
    id: 'sanctum', x: -24, z: -30, w: 10, d: 9, h: 7, ground: 2,
    door: { x: -24, z: -25 },
    prompt: 'AI Coach Sanctum', glyph: 'S',
  },
  guildhall: {
    id: 'guildhall', x: 46, z: 0, w: 11, d: 9, h: 7, ground: 2,
    door: { x: 40, z: 0 },
    prompt: 'Schedule Guildhall', glyph: 'G',
  },
  workshop: {
    id: 'workshop', x: -46, z: 0, w: 9, d: 9, h: 6, ground: 2,
    door: { x: -41, z: 0 },
    prompt: 'Tasks & Habits Workshop', glyph: 'W',
  },
  vault: {
    id: 'vault', x: 0, z: 46, w: 9, d: 8, h: 6, ground: 2,
    door: { x: 0, z: 41 },
    prompt: 'Notes Vault', glyph: 'V',
  },
  pavilion: {
    id: 'pavilion', x: 26, z: 30, w: 11, d: 10, h: 5, ground: 2,
    door: { x: 26, z: 24 },
    prompt: 'Break Hangout Pavilion', glyph: 'P',
  },
  boutique: {
    id: 'boutique', x: -26, z: 14, w: 6, d: 6, h: 6, ground: 2,
    door: { x: -22, z: 14 },
    prompt: 'Style Boutique', glyph: 'B',
  },
};

export const BUILDING_IDS = Object.keys(BUILDINGS) as BuildingId[];

/** Spawn plaza: flat paved square centred on the origin (25 × 25). */
export const PLAZA_HALF = 12;
/** Streak monument fire-pit, south side of the plaza. */
export const MONUMENT = { x: 6, z: 5 };
/** Easter-egg trophy pedestal, west side of the plaza. */
export const PEDESTAL = { x: -6, z: 5 };
/** Quick-warp portal pad back to App Mode, on the plaza's north lawn. */
export const PORTAL = { x: 10, z: -15 };
/** Player spawn point — far enough from the portal pad to not warp instantly. */
export const SPAWN = { x: 0.5, z: 7 };
/** The SE lagoon the pavilion sits beside (also where fireworks launch). */
export const LAKE = { x: 45, z: 38, radius: 9 };
/** Campus Spirit Tree — blooms (fireflies + lanterns) when a room focuses together. */
export const SPIRIT_TREE = { x: 7, z: -7 };
/** Big blossom cherry tree in the spawn plaza, mirroring the Spirit Tree. */
export const PLAZA_CHERRY = { x: -7, z: -7 };
/** Expansion: Sakura Study Garden (5h total focus). */
export const SAKURA_GARDEN = { x: -40, z: 22, radius: 7 };
/** Expansion: Sky-Observatory Bridge (15h) — floating arc to a star platform. */
export const SKY_BRIDGE = { from: { x: 34, z: -38 }, to: { x: 48, z: -48 }, y: 12, platformY: 15 };
/** Expansion: Starlight Amphitheater (30h) — stage + rising seat arcs. */
export const AMPHITHEATER = { x: -44, z: -26, radius: 6 };

/** Building topic access: enter the prompt at 5.0 m from the door, leave at 5.6 m. */
export const PROXIMITY_RADIUS = 5.0;
export const PROXIMITY_EXIT_RADIUS = 5.6;
/** Legacy name kept for callers that only need the enter radius. */
export const INTERACT_RADIUS = PROXIMITY_RADIUS;
/** Standing on the portal pad for this long triggers the warp. */
export const PORTAL_RADIUS = 1.6;

export function dist2(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

/**
 * The single closest building door the player is near (null when out of range).
 * Hysteresis: enter at <= 5.0 m from the door anchor, keep the current building
 * until 5.6 m, then leave. This stops prompt flicker on the edge.
 */
export function nearestBuilding(x: number, z: number, current: BuildingId | null = null): BuildingId | null {
  let best: BuildingId | null = null;
  let bestD = Infinity;
  for (const id of BUILDING_IDS) {
    const b = BUILDINGS[id];
    const d = Math.hypot(x - b.door.x, z - b.door.z); // horizontal XZ distance
    if (d < bestD) { bestD = d; best = id; }
  }
  if (best && bestD <= PROXIMITY_RADIUS) return best;
  if (current) {
    const cur = BUILDINGS[current];
    if (Math.hypot(x - cur.door.x, z - cur.door.z) < PROXIMITY_EXIT_RADIUS) return current;
  }
  return null;
}

// ─── Road network ─────────────────────────────────────────────────────────────
// Rectangles are inclusive block columns. Avenues are 5 wide, branch walkways
// 3 wide. The world generator paves these columns, flags their border as dark
// curb, and keeps every prop off them.

export interface RoadRect {
  kind: 'avenue' | 'branch';
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export const ROADS: RoadRect[] = [
  // Main avenues — straight from the plaza to the four gate shrines.
  { kind: 'avenue', x0: -2, x1: 2, z0: -42, z1: -12 }, // north → Clock Tower
  { kind: 'avenue', x0: -2, x1: 2, z0: 12, z1: 41 }, // south → Notes Vault
  { kind: 'avenue', x0: 12, x1: 40, z0: -2, z1: 2 }, // east → Guildhall
  { kind: 'avenue', x0: -40, x1: -12, z0: -2, z1: 2 }, // west → Workshop
  // Branch walkways — 3 wide, straight to each courtyard door.
  { kind: 'branch', x0: 25, x1: 27, z0: -24, z1: -2 }, // observatory
  { kind: 'branch', x0: 25, x1: 27, z0: 2, z1: 24 }, // pavilion
  { kind: 'branch', x0: -25, x1: -23, z0: -25, z1: -2 }, // sanctum
  { kind: 'branch', x0: -22, x1: -12, z0: 12, z1: 14 }, // boutique
];

export function inPlaza(x: number, z: number): boolean {
  return Math.abs(x) <= PLAZA_HALF && Math.abs(z) <= PLAZA_HALF;
}

export function inRoad(x: number, z: number): boolean {
  for (const r of ROADS) {
    if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return true;
  }
  return false;
}

/** Road or plaza surface (light paving). */
export function isPaved(x: number, z: number): boolean {
  return inPlaza(x, z) || inRoad(x, z);
}

/** A grass column touching a road edge — drawn as clean dark curb stone. */
export function isCurb(x: number, z: number): boolean {
  if (isPaved(x, z)) return false;
  return inRoad(x + 1, z) || inRoad(x - 1, z) || inRoad(x, z + 1) || inRoad(x, z - 1);
}

/** Ordered sakura tree trunks along the avenue sides (set back 2 from curb). */
export function sakuraRowPositions(): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  const tryAdd = (x: number, z: number) => {
    if (isCurb(x, z) || isPaved(x, z) || insideBuildingPad(x, z)) return;
    const lakeD = Math.hypot(x - LAKE.x, z - LAKE.z);
    if (lakeD < LAKE.radius + 1.5) return;
    if (Math.max(Math.abs(x), Math.abs(z)) > FLAT_BOUND - 2) return;
    const lakeOk = Math.hypot(x - SAKURA_GARDEN.x, z - SAKURA_GARDEN.z) > SAKURA_GARDEN.radius + 1;
    if (!lakeOk) return;
    if (Math.hypot(x - SPIRIT_TREE.x, z - SPIRIT_TREE.z) < 5) return;
    if (Math.hypot(x - PORTAL.x, z - PORTAL.z) < 4) return;
    out.push({ x, z });
  };
  // North and south avenues: rows at x = ±6, every 5 blocks.
  for (let z = -38; z <= 38; z += 5) {
    if (Math.abs(z) <= PLAZA_HALF + 1) continue;
    tryAdd(6, z);
    tryAdd(-6, z);
  }
  // East and west avenues: rows at z = ±6, every 5 blocks (clear of branches).
  for (let x = -38; x <= 38; x += 5) {
    if (Math.abs(x) <= PLAZA_HALF + 1) continue;
    tryAdd(x, 6);
    tryAdd(x, -6);
  }
  return out;
}

/** Aligned stone lanterns beside the avenues and branch junctions. */
export function lanternPositions(): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  const tryAdd = (x: number, z: number) => {
    if (isPaved(x, z) || isCurb(x, z) || insideBuildingPad(x, z)) return;
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.radius + 1.5) return;
    if (Math.hypot(x - SPIRIT_TREE.x, z - SPIRIT_TREE.z) < 5) return;
    if (Math.hypot(x - PORTAL.x, z - PORTAL.z) < 4) return;
    if (Math.max(Math.abs(x), Math.abs(z)) > FLAT_BOUND - 2) return;
    out.push({ x, z });
  };
  // Avenue edges, aligned in symmetric pairs on the lawn strip beside the curb.
  for (const d of [-34, -22, 22, 34]) {
    tryAdd(4, d);
    tryAdd(-4, d);
  }
  for (const d of [-34, -22, 22, 34, 46, 54]) {
    tryAdd(d, 4);
    tryAdd(d, -4);
  }
  return out;
}

// ─── Deterministic terrain ────────────────────────────────────────────────────
// Hash-based value noise: identical on every device, no seed storage needed.

function hash2(x: number, z: number): number {
  let h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  h = h - Math.floor(h);
  return h;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = smooth(x - xi);
  const zf = smooth(z - zi);
  const a = hash2(xi, zi);
  const b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1);
  const d = hash2(xi + 1, zi + 1);
  return a + (b - a) * xf + (c - a) * zf + (a - b - c + d) * xf * zf;
}

/**
 * Coastline terrain only. The sanctuary itself is a flat plateau handled by
 * the world generator, so every road, plaza and shrine sits at the same level.
 */
export function terrainHeight(x: number, z: number): number {
  const r = Math.sqrt(x * x + z * z);
  const falloff = Math.max(0, Math.min(1, (WORLD_HALF - r) / 8));
  const n = valueNoise(x * 0.06 + 3, z * 0.06 + 7); // 0..1
  // Zero at the rim (open sea), full meadow height on land.
  return Math.max(0.4, (0.9 + n * 2.4) * falloff + falloff * 0.6);
}

/** Rounded column height used by physics and meshing (integers, min 1). */
export function columnHeight(x: number, z: number): number {
  return Math.max(1, Math.round(terrainHeight(x, z)));
}

/** True when the column is inside a building pad (flattened, no trees).
 *  Sized for the largest (Imperial, 12×12) shrine footprint plus a 3-block pad. */
export function insideBuildingPad(x: number, z: number): boolean {
  for (const id of BUILDING_IDS) {
    const b = BUILDINGS[id];
    if (Math.abs(x - b.x) <= 9 && Math.abs(z - b.z) <= 9) return true;
  }
  return false;
}
