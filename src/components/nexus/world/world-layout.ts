// ─── Campus layout — one map, three renderers ─────────────────────────────────
// The voxel world, the minimap and the 2.5D isometric fallback all read these
// constants, so a building can never appear in two places at once. Coordinates
// are world blocks: +x east, +z south, origin at the spawn plaza centre. The
// island spans [-40, 40] on both axes (an 80×80 grid).

import type { BuildingId } from '@/lib/nexus/campus-evolution';

export const WORLD_HALF = 40; // island spans -40..40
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

export const BUILDINGS: Record<BuildingId, BuildingLayout> = {
  tower: {
    id: 'tower', x: 0, z: -5, w: 7, d: 7, h: 12, ground: 2,
    door: { x: 0, z: -1 },
    prompt: 'Pomodoro Clock Tower', glyph: 'T',
  },
  observatory: {
    id: 'observatory', x: 22, z: -22, w: 9, d: 9, h: 8, ground: 4,
    door: { x: 22, z: -16.5 },
    prompt: 'Analytics Observatory', glyph: 'A',
  },
  sanctum: {
    id: 'sanctum', x: -22, z: -22, w: 9, d: 8, h: 7, ground: 3,
    door: { x: -22, z: -17 },
    prompt: 'AI Coach Sanctum', glyph: 'S',
  },
  guildhall: {
    id: 'guildhall', x: 26, z: 2, w: 10, d: 8, h: 7, ground: 2,
    door: { x: 20.5, z: 2 },
    prompt: 'Schedule Guildhall', glyph: 'G',
  },
  workshop: {
    id: 'workshop', x: -26, z: 2, w: 9, d: 9, h: 6, ground: 2,
    door: { x: -20.5, z: 2 },
    prompt: 'Tasks & Habits Workshop', glyph: 'W',
  },
  vault: {
    id: 'vault', x: -20, z: 20, w: 8, d: 8, h: 6, ground: 2,
    door: { x: -20, z: 15.5 },
    prompt: 'Notes Vault', glyph: 'V',
  },
  pavilion: {
    id: 'pavilion', x: 20, z: 20, w: 11, d: 10, h: 5, ground: 1,
    door: { x: 20, z: 14.5 },
    prompt: 'Break Hangout Pavilion', glyph: 'P',
  },
  boutique: {
    id: 'boutique', x: -7, z: 0, w: 5, d: 5, h: 6, ground: 2,
    door: { x: -4, z: 0 },
    prompt: 'Style Boutique', glyph: 'B',
  },
};

export const BUILDING_IDS = Object.keys(BUILDINGS) as BuildingId[];

/** Spawn plaza: flat cobble square centred on the origin. */
export const PLAZA_HALF = 9;
/** Streak monument fire-pit, south side of the plaza. */
export const MONUMENT = { x: 5, z: 4 };
/** Easter-egg trophy pedestal, west side of the plaza. */
export const PEDESTAL = { x: -5, z: 4 };
/** Quick-warp portal pad back to App Mode, south of the plaza (outside it). */
export const PORTAL = { x: 0, z: 11 };
/** Player spawn point — far enough from the portal pad to not warp instantly. */
export const SPAWN = { x: 0.5, z: 5.5 };
/** The SE lake the pavilion sits beside (also where fireworks launch). */
export const LAKE = { x: 30, z: 30, radius: 14 };
/** Campus Spirit Tree — blooms (fireflies + lanterns) when a room focuses together. */
export const SPIRIT_TREE = { x: 6, z: -6 };
/** Expansion: Sakura Study Garden (5h total focus). */
export const SAKURA_GARDEN = { x: -12, z: 12, radius: 6 };
/** Expansion: Sky-Observatory Bridge (15h) — floating arc to a star platform. */
export const SKY_BRIDGE = { from: { x: 17, z: -24 }, to: { x: 4, z: -31 }, y: 12, platformY: 15 };
/** Expansion: Starlight Amphitheater (30h) — stage + rising seat arcs. */
export const AMPHITHEATER = { x: 0, z: -20, radius: 6 };

/** Within this many blocks of a door the interact prompt appears. */
export const INTERACT_RADIUS = 3.2;
/** Standing on the portal pad for this long triggers the warp. */
export const PORTAL_RADIUS = 1.6;

export function dist2(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

/** The building whose door the player is nearest to (null beyond radius). */
export function nearestBuilding(x: number, z: number): BuildingId | null {
  let best: BuildingId | null = null;
  let bestD = INTERACT_RADIUS * INTERACT_RADIUS;
  for (const id of BUILDING_IDS) {
    const b = BUILDINGS[id];
    const d = dist2(x, z, b.door.x, b.door.z);
    if (d < bestD) { bestD = d; best = id; }
  }
  return best;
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
 * Terrain height (noise + features) at a column. Island shape: falls off toward
 * the ring, a gentle hill under the NE observatory, and a basin carved for the
 * SE lake. Flattening of pads and the plaza happens in the world generator's
 * `effectiveHeight`, which blends these values smoothly.
 */
export function terrainHeight(x: number, z: number): number {
  const r = Math.sqrt(x * x + z * z);
  // Island falloff: full land to 34, gone by 40.
  const falloff = Math.max(0, Math.min(1, (40 - r) / 9));
  const n = valueNoise(x * 0.08 + 3, z * 0.08 + 7); // 0..1
  let h = 1.4 + n * 2.6 * falloff + falloff * 0.8;

  // NE hill — the observatory sits above the campus.
  const neD = dist2(x, z, 22, -22);
  if (neD < 400) h += (1 - Math.sqrt(neD) / 20) * 2.2;

  // NW rise for the sanctum.
  const nwD = dist2(x, z, -22, -22);
  if (nwD < 289) h += (1 - Math.sqrt(nwD) / 17) * 1.2;

  // SE lake basin.
  const lakeD = Math.sqrt(dist2(x, z, LAKE.x, LAKE.z));
  if (lakeD < LAKE.radius) h -= (1 - lakeD / LAKE.radius) * 3.2;

  return Math.max(0.4, h);
}

/** Rounded column height used by physics and meshing (integers, min 1). */
export function columnHeight(x: number, z: number): number {
  return Math.max(1, Math.round(terrainHeight(x, z)));
}

/** True when the column is inside a building pad (flattened, no trees). */
export function insideBuildingPad(x: number, z: number): boolean {
  for (const id of BUILDING_IDS) {
    const b = BUILDINGS[id];
    const pad = 3;
    if (Math.abs(x - b.x) <= b.w / 2 + pad && Math.abs(z - b.z) <= b.d / 2 + pad) return true;
  }
  return false;
}
