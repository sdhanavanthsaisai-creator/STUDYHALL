// ─── Sakura Sanctuary expansion data ──────────────────────────────────────────
// Pure rules for shrine size upgrades, unlockable land terraces, placeable
// decorations and placement validation. Shared by the 3D world generator, the
// Build Mode ghost and the HUD, so every renderer agrees on what fits.

import type { BuildingId } from '@/lib/nexus/campus-evolution';
import {
  BUILDINGS, BUILDING_IDS, FLAT_BOUND, LAKE, inRoad, inPlaza, isPaved,
} from '@/components/nexus/world/world-layout';

// ─── Shrine size tiers ────────────────────────────────────────────────────────

export type ShrineTier = 1 | 2 | 3 | 4;

export interface ShrineSize {
  tier: ShrineTier;
  /** Footprint side in blocks. */
  side: number;
  name: string;
  blurb: string;
  /** Focus Coins needed to buy this size upgrade. */
  costCoins: number;
  /** Spirit Timber needed to buy this size upgrade. */
  costTimber: number;
}

export const SHRINE_SIZES: Record<ShrineTier, ShrineSize> = {
  1: { tier: 1, side: 6, name: 'Compact Wooden Chapel', blurb: 'Single cedar roof, one torii gate, a small altar screen.', costCoins: 0, costTimber: 0 },
  2: { tier: 2, side: 8, name: 'Expanded Vermilion Shrine', blurb: 'Wider veranda, twin stone lanterns, a bigger study hall.', costCoins: 300, costTimber: 2 },
  3: { tier: 3, side: 10, name: 'Grand Two-Tier Temple', blurb: 'Layered ceramic eaves, koi border, inner scroll racks.', costCoins: 700, costTimber: 5 },
  4: { tier: 4, side: 12, name: 'Imperial Golden Pagoda', blurb: 'Three-tier pagoda spire, gold finials and a sakura ring.', costCoins: 1400, costTimber: 9 },
};

export function clampTier(value: number): ShrineTier {
  const n = Math.round(Number.isFinite(value) ? value : 1);
  return Math.min(4, Math.max(1, n)) as ShrineTier;
}

/** Next size tier and its price, or null when already at Imperial. */
export function nextShrineSize(current: number): { tier: ShrineTier; size: ShrineSize; cost: number; timber: number } | null {
  const tier = clampTier(current);
  if (tier >= 4) return null;
  const next = (tier + 1) as ShrineTier;
  return {
    tier: next,
    size: SHRINE_SIZES[next],
    cost: SHRINE_SIZES[next].costCoins,
    timber: SHRINE_SIZES[next].costTimber,
  };
}

export interface Footprint {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  w: number;
  d: number;
}

/**
 * Footprint for a shrine at a size tier. The door face stays anchored where
 * the layout puts it (so every approach road still meets the doorway); the
 * building grows away from the road and wider across it.
 */
export function buildingFootprint(id: BuildingId, tier: number): Footprint {
  const b = BUILDINGS[id];
  const side = SHRINE_SIZES[clampTier(tier)].side;
  const dx = b.door.x - b.x;
  const dz = b.door.z - b.z;
  const doorAlongX = Math.abs(dx) >= Math.abs(dz);
  const half = Math.floor(side / 2);
  let x0: number;
  let x1: number;
  let z0: number;
  let z1: number;
  if (doorAlongX) {
    // Door on east/west face.
    if (dx >= 0) { x1 = Math.round(b.door.x) - 1; x0 = x1 - side + 1; }
    else { x0 = Math.round(b.door.x) + 1; x1 = x0 + side - 1; }
    z0 = Math.round(b.z) - half;
    z1 = z0 + side - 1;
  } else {
    // Door on north/south face.
    if (dz >= 0) { z1 = Math.round(b.door.z) - 1; z0 = z1 - side + 1; }
    else { z0 = Math.round(b.door.z) + 1; z1 = z0 + side - 1; }
    x0 = Math.round(b.x) - half;
    x1 = x0 + side - 1;
  }
  return { x0, x1, z0, z1, w: x1 - x0 + 1, d: z1 - z0 + 1 };
}

// ─── Land terraces ────────────────────────────────────────────────────────────

export type TerraceId = 'courtyard' | 'east' | 'west' | 'south' | 'north';

export interface TerraceDef {
  id: TerraceId;
  name: string;
  blurb: string;
  costCoins: number;
  /** Spirit Timber needed to buy the plot. */
  costTimber: number;
  /** Lifetime focus hours needed before it can be bought. */
  atHours: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Set-piece spot shown when the terrace is unlocked. */
  spot: { x: number; z: number };
}

export const TERRACES: TerraceDef[] = [
  { id: 'courtyard', name: 'Central Sakura Courtyard', blurb: 'Your starter plaza, avenues and first shrines.', costCoins: 0, costTimber: 0, atHours: 0, x0: -16, x1: 16, z0: -16, z1: 16, spot: { x: 0, z: 0 } },
  { id: 'east', name: 'East Analytics Terrace', blurb: 'Open lawn beside the Observatory and Guildhall.', costCoins: 250, costTimber: 2, atHours: 2, x0: 16, x1: 56, z0: -56, z1: 56, spot: { x: 20, z: 14 } },
  { id: 'west', name: 'West Library Bamboo Grove', blurb: 'Quiet lawn by the Workshop and Style Boutique.', costCoins: 300, costTimber: 3, atHours: 4, x0: -56, x1: -16, z0: -56, z1: 56, spot: { x: -18, z: 22 } },
  { id: 'south', name: 'South Lakeside Amphitheater', blurb: 'Lakeside lawns near the Break Pavilion.', costCoins: 350, costTimber: 4, atHours: 6, x0: -16, x1: 16, z0: 16, z1: 56, spot: { x: 14, z: 24 } },
  { id: 'north', name: 'North Sky-Ridge Summit', blurb: 'The northern ridge behind the Clock Tower.', costCoins: 400, costTimber: 5, atHours: 8, x0: -16, x1: 16, z0: -56, z1: -16, spot: { x: -14, z: -22 } },
];

export const TERRACE_BY_ID: Record<TerraceId, TerraceDef> = TERRACES.reduce(
  (acc, t) => ({ ...acc, [t.id]: t }), {} as Record<TerraceId, TerraceDef>,
);

export function terraceAt(x: number, z: number): TerraceDef | null {
  for (const t of TERRACES) {
    if (x >= t.x0 && x <= t.x1 && z >= t.z0 && z <= t.z1) return t;
  }
  return null;
}

// ─── Placeable decorations ────────────────────────────────────────────────────

export type DecorationType =
  | 'sakura_grove' | 'lantern_pair' | 'koi_pond' | 'zen_garden'
  | 'ema_wall' | 'tea_gazebo' | 'torii_gate';

export interface DecorationDef {
  type: DecorationType;
  name: string;
  blurb: string;
  /** Footprint at rotation 0 (w along x, d along z). */
  w: number;
  d: number;
}

export const DECORATIONS: Record<DecorationType, DecorationDef> = {
  sakura_grove: { type: 'sakura_grove', name: 'Sakura Grove', blurb: 'Three blooming cherry trees.', w: 5, d: 5 },
  lantern_pair: { type: 'lantern_pair', name: 'Lantern Pair', blurb: 'Twin stone tōrō lanterns.', w: 3, d: 1 },
  koi_pond: { type: 'koi_pond', name: 'Koi Pond', blurb: 'A clear little stone-rimmed pond.', w: 4, d: 4 },
  zen_garden: { type: 'zen_garden', name: 'Zen Rock Garden', blurb: 'Raked sand and quiet stones.', w: 4, d: 4 },
  ema_wall: { type: 'ema_wall', name: 'Ema Wish Wall', blurb: 'Wooden wish plaques for your goals.', w: 4, d: 1 },
  tea_gazebo: { type: 'tea_gazebo', name: 'Tea Gazebo', blurb: 'Open pavilion with a warm lantern.', w: 5, d: 5 },
  torii_gate: { type: 'torii_gate', name: 'Torii Gate', blurb: 'Vermilion gate with a gold crest.', w: 5, d: 1 },
};

export const DECORATION_LIST: DecorationDef[] = Object.values(DECORATIONS);

export interface DecorationPlacement {
  id: string;
  type: DecorationType;
  /** Snapped centre cell, world blocks. */
  x: number;
  z: number;
  rotation: 0 | 1 | 2 | 3;
}

/** Footprint after rotation (odd rotations swap axes). */
export function rotatedSize(type: DecorationType, rotation: number): { w: number; d: number } {
  const def = DECORATIONS[type];
  return rotation % 2 === 0 ? { w: def.w, d: def.d } : { w: def.d, d: def.w };
}

export interface RectBlock { x0: number; x1: number; z0: number; z1: number; kind?: string }

export interface PlacementCheck {
  ok: boolean;
  reason: string;
}

/**
 * Validate a decoration footprint against unlocked terraces, roads, water and
 * already-occupied rectangles (shrine footprints, other decorations).
 */
export function validateDecoration(
  type: DecorationType,
  x: number,
  z: number,
  rotation: number,
  unlockedTerraces: string[],
  occupied: RectBlock[],
  /** When moving a placed prop, pass its id so it does not block itself. */
  ignoreId?: string,
): PlacementCheck {
  const { w, d } = rotatedSize(type, rotation);
  const cx = Math.round(x);
  const cz = Math.round(z);
  const halfW = Math.floor((w - 1) / 2);
  const halfD = Math.floor((d - 1) / 2);
  const x0 = cx - halfW;
  const x1 = x0 + w - 1;
  const z0 = cz - halfD;
  const z1 = z0 + d - 1;

  if (Math.max(Math.abs(x0), Math.abs(x1), Math.abs(z0), Math.abs(z1)) > FLAT_BOUND - 2) {
    return { ok: false, reason: 'Outside the island.' };
  }
  // Doorways first, so the feedback names the real problem.
  for (const id of BUILDING_IDS) {
    const door = BUILDINGS[id].door;
    if (x0 <= door.x + 1 && x1 >= door.x - 1 && z0 <= door.z + 1 && z1 >= door.z - 1) {
      return { ok: false, reason: 'Blocks a doorway.' };
    }
  }
  for (let xx = x0; xx <= x1; xx += 1) {
    for (let zz = z0; zz <= z1; zz += 1) {
      if (isPaved(xx, zz) || inPlaza(xx, zz) || inRoad(xx, zz)) {
        return { ok: false, reason: 'Blocked path.' };
      }
      const lakeD = Math.hypot(xx - LAKE.x, zz - LAKE.z);
      if (lakeD < LAKE.radius + 1) return { ok: false, reason: 'Too close to the water.' };
      const plot = terraceAt(xx, zz);
      if (!plot || !unlockedTerraces.includes(plot.id)) {
        return { ok: false, reason: 'Locked plot.' };
      }
    }
  }
  for (const o of occupied) {
    if (ignoreId && o.kind === ignoreId) continue;
    if (x0 <= o.x1 + 1 && x1 >= o.x0 - 1 && z0 <= o.z1 + 1 && z1 >= o.z0 - 1) {
      return { ok: false, reason: 'Overlaps another shrine or prop.' };
    }
  }
  return { ok: true, reason: '' };
}

/** Footprint rectangle for a placed decoration (same rule the world builder uses). */
export function decorationRect(
  d: Pick<DecorationPlacement, 'type' | 'x' | 'z' | 'rotation'>,
): RectBlock {
  const { w, d: depth } = rotatedSize(d.type, d.rotation);
  const halfW = Math.floor((w - 1) / 2);
  const halfD = Math.floor((depth - 1) / 2);
  const x0 = Math.round(d.x) - halfW;
  const z0 = Math.round(d.z) - halfD;
  return { x0, x1: x0 + w - 1, z0, z1: z0 + depth - 1 };
}

/** The placed decoration under a snapped ground cell (latest placed wins). */
export function findDecorationAt(
  decorations: DecorationPlacement[],
  x: number,
  z: number,
): DecorationPlacement | null {
  const cx = Math.round(x);
  const cz = Math.round(z);
  for (let i = decorations.length - 1; i >= 0; i -= 1) {
    const d = decorations[i]!;
    const r = decorationRect(d);
    if (cx >= r.x0 && cx <= r.x1 && cz >= r.z0 && cz <= r.z1) return d;
  }
  return null;
}

/** Rectangles every shrine currently occupies (max growth footprint + pad). */
export function shrineFootprints(tiers: Partial<Record<BuildingId, number>> = {}): RectBlock[] {
  return BUILDING_IDS.map((id) => {
    const tier = clampTier(Math.max(tiers[id] ?? 1, 1));
    const f = buildingFootprint(id, tier);
    return { x0: f.x0 - 1, x1: f.x1 + 1, z0: f.z0 - 1, z1: f.z1 + 1, kind: id };
  });
}

/** Occupied rectangles: shrine footprints + placed decorations. */
export function occupiedRectangles(
  tiers: Partial<Record<BuildingId, number>>,
  decorations: DecorationPlacement[],
): RectBlock[] {
  const out = shrineFootprints(tiers);
  for (const d of decorations) {
    out.push({ ...decorationRect(d), kind: d.id });
  }
  return out;
}

export { isPaved };
