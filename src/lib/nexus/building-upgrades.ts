// ─── Universal building upgrade rules ─────────────────────────────────────────
// Every shrine supports five study-earned levels: Focus Coins + Spirit Timber
// buy each step, and the voxel generator renders the matching architecture.
// Pure data + healing helpers, shared by the synced store, the campus UI and the
// world generator.

import type { BuildingId } from './campus-evolution';

export const BUILDING_LEVEL_MAX = 5;
export type BuildingLevel = 1 | 2 | 3 | 4 | 5;

export interface BuildingLevelDef {
  level: BuildingLevel;
  name: string;
  blurb: string;
  costCoins: number;
  costTimber: number;
  /** Footprint side in blocks at this level. */
  side: number;
}

export interface BuildingUpgradeDef {
  id: BuildingId;
  name: string;
  levels: BuildingLevelDef[];
}

const COSTS: Record<BuildingLevel, { coins: number; timber: number; side: number }> = {
  1: { coins: 0, timber: 0, side: 6 },
  2: { coins: 180, timber: 1, side: 8 },
  3: { coins: 420, timber: 3, side: 10 },
  4: { coins: 850, timber: 6, side: 12 },
  5: { coins: 1500, timber: 10, side: 12 },
};

function def(id: BuildingId, name: string, levels: [string, string][]): BuildingUpgradeDef {
  return {
    id,
    name,
    levels: levels.map(([levelName, blurb], i) => {
      const level = (i + 1) as BuildingLevel;
      const cost = COSTS[level];
      return { level, name: levelName, blurb, costCoins: cost.coins, costTimber: cost.timber, side: cost.side };
    }),
  };
}

export const BUILDING_UPGRADES: Record<BuildingId, BuildingUpgradeDef> = {
  observatory: def('observatory', 'Analytics Shrine', [
    ['Timber Observatory Shed', 'A cedar shed with one honest telescope on the ridge.'],
    ['Stone Lens Atelier', 'Cut stone walls, twin lanterns and a glass chart window.'],
    ['Copper Chart Spire', 'Copper eaves, gilded chart racks and a glowing lens dome.'],
    ['Celestial Data Temple', 'Floating crystal charts orbit a wide star-gazing terrace.'],
    ['Grand Astral Archive', 'A golden spire and aurora crystal crown your analytics sanctuary.'],
  ]),
  sanctum: def('sanctum', 'AI Coach Sanctum', [
    ['Cedar Oracle Hut', 'Cedar beams, a small lectern and a single reading lantern.'],
    ['Stone Scholar Hall', 'Stone shelves, twin lanterns and a glass study window.'],
    ['Golden Tome Spire', 'Gilded book terraces and a warm beacon over the oracle desk.'],
    ['Crystal Oracle Temple', 'A crystal lectern glows under layered floating eaves.'],
    ['Imperial Mentor Observatory', 'Golden spire and aurora crystal shelter the master mentor.'],
  ]),
  guildhall: def('guildhall', 'Timetable Guildhall', [
    ['Cedar Plan Hall', 'Timber walls and a chalkboard under a simple roof.'],
    ['Stone Schedule Hall', 'Stone arches and twin lanterns frame the weekly grid.'],
    ['Brass Chronometer Spire', 'Brass eaves and gold finials mark every period.'],
    ['Celestial Clock Temple', 'Crystal hands float above the great schedule terrace.'],
    ['Imperial Time Observatory', 'A golden spire and aurora crystal keep perfect campus time.'],
  ]),
  workshop: def('workshop', 'Tasks & Habits Shrine', [
    ['Timber Forge Shed', 'One anvil, cedar posts and a small workbench.'],
    ['Stone Habit Forge', 'Stone walls and twin lanterns guard the daily streak forge.'],
    ['Golden Anvil Spire', 'Gold-trimmed eaves and a bright emerald forge beacon.'],
    ['Crystal Habit Temple', 'Floating crystal tools orbit the forge terrace.'],
    ['Imperial Master Forge', 'A golden spire and aurora crystal crown the habit sanctuary.'],
  ]),
  vault: def('vault', 'Notes Vault', [
    ['Pine Scroll Chest', 'A cedar chest for loose notes and a reading lantern.'],
    ['Stone Archive Hall', 'Stone shelves and twin lanterns keep every page dry.'],
    ['Gilded Stacks Spire', 'Gilded shelves and gold eaves rise above the reading room.'],
    ['Crystal Memory Temple', 'Crystal stacks float around the archive terrace.'],
    ['Imperial Knowledge Vault', 'A golden spire and aurora crystal illuminate every note.'],
  ]),
  boutique: def('boutique', 'Settings Shrine', [
    ['Cozy Cedar Control Pavilion', 'Cozy cedar pavilion with a stone lantern and warm control desk.'],
    ['Reinforced Stone & Vermilion Atelier', 'Reinforced stone hall, vermilion pillars and a glowing status crystal.'],
    ['Clockwork Sanctuary Hall', 'Clockwork hall with rotating brass and gold roof gears and twin lanterns.'],
    ['Celestial Astrolabe Temple', 'Floating holographic rings circle the roof inside a sakura border.'],
    ['Grand Imperial Master Observatory', 'Golden spire, aurora crystal and unlocked sanctuary ambiance presets.'],
  ]),
  pavilion: def('pavilion', 'Break Pavilion', [
    ['Cedar Campfire Pavilion', 'Cedar posts, a campfire and a few log seats.'],
    ['Stone Lantern Pavilion', 'Stone ring, twin lanterns and a wide break stage.'],
    ['Golden Lantern Spire', 'Gold eaves and bright lanterns welcome every break.'],
    ['Crystal Firework Temple', 'Crystal pylons and floating rings glow over the lake.'],
    ['Imperial Starlight Pavilion', 'A golden spire and aurora crystal crown the break sanctuary.'],
  ]),
  tower: def('tower', 'Focus Clock Tower', [
    ['Timber Clock Frame', 'Cedar beams hold a stubborn plaza bell.'],
    ['Stone Clock Tower', 'Stone shoulders keep the plaza clock honest.'],
    ['Emerald Gear Spire', 'Emerald gears and gold trim ring the hour.'],
    ['Crystal Beacon Tower', 'A crystal beacon hums above the square.'],
    ['Imperial Time Observatory', 'A golden spire and aurora crystal crown the campus clock.'],
  ]),
};

export const UPGRADE_BUILDING_IDS: BuildingId[] = [
  'observatory', 'sanctum', 'guildhall', 'workshop', 'vault', 'boutique', 'pavilion', 'tower',
];

export function clampBuildingLevel(value: unknown): BuildingLevel {
  const n = Math.round(Number.isFinite(Number(value)) ? Number(value) : 1);
  return Math.min(BUILDING_LEVEL_MAX, Math.max(1, n)) as BuildingLevel;
}

export function buildingLevelDef(id: BuildingId, level: unknown): BuildingLevelDef {
  const lv = clampBuildingLevel(level);
  return BUILDING_UPGRADES[id].levels[lv - 1]!;
}

export function buildingLevelName(id: BuildingId, level: unknown): string {
  return buildingLevelDef(id, level).name;
}

export function buildingUpgradeName(id: BuildingId): string {
  return BUILDING_UPGRADES[id].name;
}

export interface NextBuildingLevel {
  level: BuildingLevel;
  def: BuildingLevelDef;
  costCoins: number;
  costTimber: number;
}

export function nextBuildingLevel(id: BuildingId, current: unknown): NextBuildingLevel | null {
  const lv = clampBuildingLevel(current);
  if (lv >= BUILDING_LEVEL_MAX) return null;
  const level = (lv + 1) as BuildingLevel;
  const d = buildingLevelDef(id, level);
  return { level, def: d, costCoins: d.costCoins, costTimber: d.costTimber };
}

/** Heal any stored / cloud / imported value onto all eight buildings, Lv.1–5. */
export function withBuildingLevels(raw: unknown): Record<BuildingId, number> {
  const src = raw && typeof raw === 'object' ? raw as Partial<Record<BuildingId, unknown>> : {};
  const out = {} as Record<BuildingId, number>;
  for (const id of UPGRADE_BUILDING_IDS) out[id] = clampBuildingLevel(src[id]);
  return out;
}

export function buildingLevelsSum(levels: Record<BuildingId, number> | Partial<Record<BuildingId, number>>): number {
  return UPGRADE_BUILDING_IDS.reduce((sum, id) => sum + clampBuildingLevel(levels[id]), 0);
}

export function buildingLevelsMaxed(levels: Record<BuildingId, number> | Partial<Record<BuildingId, number>>): boolean {
  return UPGRADE_BUILDING_IDS.every((id) => clampBuildingLevel(levels[id]) >= BUILDING_LEVEL_MAX);
}
