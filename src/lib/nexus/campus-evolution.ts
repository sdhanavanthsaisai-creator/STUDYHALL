// ─── Living campus evolution ──────────────────────────────────────────────────
// A pure, deterministic selector that maps real study telemetry (focus hours,
// completed tasks, habit ticks, streak days, discovered secrets) onto voxel
// campus state: building tiers, monument flame level, hologram bar heights and
// trophy pedestals. No React, no Three.js, no side effects — the 3D layer and
// the 2.5D fallback both read this so the two renderings can never disagree.

import type { NexusData, Task } from './types';
import type { UserPersona } from './onboarding/types';
import { computeStreak, dayTotalMinutes, sum } from './utils';
import { EGG_DEFS } from './easter-eggs';

/** Every interactive structure on the island. Ids are stable across renders. */
export type BuildingId =
  | 'tower'       // Spawn Plaza — central Pomodoro clock tower
  | 'observatory' // NE hill — Analytics & AI Study Plan Optimizer
  | 'sanctum'     // NW — AI Coach enchanted library
  | 'guildhall'   // E — Timetable & Schedule
  | 'workshop'    // W — Tasks & Habits forge
  | 'vault'       // SW — Notes & Flashcards archive
  | 'pavilion'    // SE lakeside — Break hangout amphitheater
  | 'boutique';   // Plaza west — Style Boutique (wardrobe & Focus Coins)

/** T1 timber shack → T4 crystal beacon. */
export type BuildingTier = 1 | 2 | 3 | 4;

/** The four visible architectural stages every building constructs through. */
export const STAGE_NAMES: Record<BuildingTier, string> = {
  1: 'Timber Foundation & Scaffolding',
  2: 'Stone & Lantern Hall',
  3: 'Glass & Copper Spire',
  4: 'Floating Crystal & Aurora Monument',
};

export interface BuildingTierInfo {
  tier: BuildingTier;
  /** How far into the current tier, 0..1 — drives lantern count & scaffold glow. */
  progress: number;
  /** Distance to the next tier, in the unit the threshold uses (hours or tasks). */
  nextAt: number;
  nextUnit: 'hours' | 'tasks' | 'streak days' | 'items';
}

export interface CampusBuildingState extends BuildingTierInfo {
  id: BuildingId;
  /** Display name used by the HUD proximity prompt and the minimap tooltip. */
  name: string;
  /** One-line flavor that changes with the tier. */
  blurb: string;
  /** The visible architectural stage this tier renders as. */
  stageName: string;
}

export interface CampusExpansionState {
  id: CampusExpansionId;
  name: string;
  blurb: string;
  /** Cumulative focus hours needed before the wing physically appears. */
  atHours: number;
  unlocked: boolean;
}

export interface CampusState {
  buildings: Record<BuildingId, CampusBuildingState>;
  /** 0..6 — how tall the spawn-plaza streak flame burns. */
  streakFlameLevel: number;
  /** Lanterns ringing the plaza; 2 base + one per 3-day streak band. */
  lanternCount: number;
  /** Holographic observatory bars: last 7 days of focused hours, oldest first. */
  analyticsBars: number[];
  /** Discovered easter-egg trophies on the pedestal near the tower. */
  trophies: { id: string; title: string; icon: string }[];
  /** Persona-adaptive copy + emphasis for the guided sign near spawn. */
  persona: {
    id: UserPersona | 'generic';
    greeting: string;
    spotlight: BuildingId;
  };
  /** Milestone-unlocked campus wings (sakura garden, sky bridge, amphitheater). */
  expansions: CampusExpansionState[];
  /** Aggregate telemetry the tiers were computed from. */
  totals: { focusHours: number; tasksDone: number; streakDays: number; bestStreak: number };
}

// ─── Tier thresholds ──────────────────────────────────────────────────────────
// Hours are cumulative focused hours from sessions + daily logs (double-counting
// is impossible in practice: logs are the rollup of sessions). Task counts are
// lifetime completed tasks. Streak thresholds ride computeStreak's best run.
interface Threshold { t1: number; t2: number; t3: number; unit: BuildingTierInfo['nextUnit'] }

const THRESHOLDS: Record<BuildingId, Threshold> = {
  tower:       { t1: 0,   t2: 10,  t3: 40,  unit: 'hours' },
  observatory: { t1: 0,   t2: 6,   t3: 25,  unit: 'hours' },
  sanctum:     { t1: 0,   t2: 2,   t3: 12,  unit: 'hours' },
  guildhall:   { t1: 0,   t2: 4,   t3: 20,  unit: 'hours' },
  workshop:    { t1: 0,   t2: 3,   t3: 15,  unit: 'tasks' },
  vault:       { t1: 0,   t2: 1,   t3: 8,   unit: 'hours' },
  pavilion:    { t1: 0,   t2: 5,   t3: 20,  unit: 'hours' },
  // The boutique grows with the wardrobe itself: owned items are its bricks.
  boutique:    { t1: 0,   t2: 3,   t3: 12,  unit: 'items' },
};

const BUILDING_META: Record<BuildingId, { name: string; blurbs: Record<BuildingTier, string> }> = {
  tower: {
    name: 'Pomodoro Clock Tower',
    blurbs: {
      1: 'A timber frame and a stubborn bell.',
      2: 'Stone shoulders keep the plaza clock honest.',
      3: 'Emerald gears — the bell rings for you.',
      4: 'A crystal beacon hums over the square.',
    },
  },
  observatory: {
    name: 'Analytics Observatory',
    blurbs: {
      1: 'A woodshed with one honest telescope.',
      2: 'Glass lenses grind your week into focus.',
      3: 'Gilded charts orbit the lantern dome.',
      4: 'Crystal arrays project your whole story.',
    },
  },
  sanctum: {
    name: 'AI Coach Sanctum',
    blurbs: {
      1: 'Candle stubs and a borrowed oracle.',
      2: 'Bookshelves whisper, the Scholar listens.',
      3: 'Golden tomes argue quietly at night.',
      4: 'The Oracle lectern burns cold and clear.',
    },
  },
  guildhall: {
    name: 'Schedule Guildhall',
    blurbs: {
      1: 'A chalkboard nailed to a pine plank.',
      2: 'Redstone relays keep the periods straight.',
      3: 'Brass chronometers chime each block.',
      4: 'The great chronometer never drifts.',
    },
  },
  workshop: {
    name: 'Tasks & Habits Workshop',
    blurbs: {
      1: 'One anvil, one hammer, big plans.',
      2: 'Stone forge — habits cool into steel.',
      3: 'Golden anvils strike on schedule.',
      4: 'A crystal forge never lets a habit slip.',
    },
  },
  vault: {
    name: 'Notes Vault',
    blurbs: {
      1: 'A pine chest for loose pages.',
      2: 'Stone shelves keep the ink dry.',
      3: 'Gilded stacks spiral to the roof.',
      4: 'Crystal stacks hum with every note.',
    },
  },
  pavilion: {
    name: 'Break Hangout Pavilion',
    blurbs: {
      1: 'A campfire and a few stumps.',
      2: 'Lanterns strung across the stage.',
      3: 'Golden lanterns rise on break nights.',
      4: 'Crystal fireworks answer the bell.',
    },
  },
  boutique: {
    name: 'Style Boutique',
    blurbs: {
      1: 'A tailor cart, a mirror, big dreams.',
      2: 'Stone fitting rooms and a lantern sign.',
      3: 'Gilded racks of thread and silk.',
      4: 'A crystal atelier — every outfit in reach.',
    },
  },
};

const tierFor = (value: number, { t1, t2, t3 }: Threshold): BuildingTierInfo => {
  // Four visible construction stages: Stage 1 (timber + scaffolding) up to
  // t2, Stage 2 (stone hall) to the midpoint, Stage 3 (glass & copper spire)
  // to t3, Stage 4 (floating crystal) beyond. Stage 1 is genuinely reachable —
  // a fresh campus reads as a building site that grows with real study.
  const mid = t2 + (t3 - t2) / 2;
  if (value >= t3) {
    return { tier: 4, progress: 1, nextAt: t3, nextUnit: 'hours' };
  }
  if (value >= mid) {
    const span = Math.max(1, t3 - mid);
    return { tier: 3, progress: (value - mid) / span, nextAt: t3, nextUnit: 'hours' };
  }
  if (value >= t2) {
    const span = Math.max(1, mid - t2);
    return { tier: 2, progress: (value - t2) / span, nextAt: mid, nextUnit: 'hours' };
  }
  const span = Math.max(1, t2 - t1);
  return { tier: 1, progress: (value - t1) / span, nextAt: t2, nextUnit: 'hours' };
};

// ─── Persona-adaptive layout ──────────────────────────────────────────────────
// The guided sign at spawn greets each persona differently and spotlights the
// building their plan most depends on. Everything else stays in place, so
// muscle memory built in one persona still works in another.
const PERSONA_RULES: Record<UserPersona | 'generic', { greeting: string; spotlight: BuildingId }> = {
  school:        { greeting: 'Keep the streak alive — the anvil is warm.', spotlight: 'workshop' },
  competitive:   { greeting: 'Rank is a habit. The Observatory awaits.', spotlight: 'observatory' },
  college:       { greeting: 'Semester by semester — check the Guildhall grid.', spotlight: 'guildhall' },
  postgraduate:  { greeting: 'Research notes rest safe in the Vault.', spotlight: 'vault' },
  professional:  { greeting: 'Deep work hours compound — Observatory first.', spotlight: 'observatory' },
  independent:   { greeting: 'Your path, your pace. Ask the Oracle.', spotlight: 'sanctum' },
  generic:       { greeting: 'Welcome to campus — every building knows your progress.', spotlight: 'tower' },
};

export function personaFor(state: NexusData): UserPersona | 'generic' {
  const persona = state.onboarding?.persona;
  return persona ?? 'generic';
}

// ─── Milestone-unlocked campus wings ─────────────────────────────────────────

export type CampusExpansionId = 'sakura' | 'skybridge' | 'amphitheater';

const EXPANSION_DEFS: { id: CampusExpansionId; name: string; blurb: string; atHours: number }[] = [
  { id: 'sakura',       name: 'Sakura Study Garden',      blurb: 'Pink canopies and quiet benches.', atHours: 5 },
  { id: 'skybridge',    name: 'Sky-Observatory Bridge',   blurb: 'A floating walk to the stars.',    atHours: 15 },
  { id: 'amphitheater', name: 'Starlight Amphitheater',   blurb: 'A stage lit by your longest nights.', atHours: 30 },
];

// ─── The selector ─────────────────────────────────────────────────────────────

/** Lifetime focused hours: sessions carry the truth, daily logs fill gaps (e.g. logged-by-hand days). */
export function cumulativeFocusHours(state: NexusData): number {
  const fromSessions = sum(state.sessions.map((s) => s.durationMin)) / 60;
  const fromLogs = sum(Object.values(state.dailyLogs).map((l) => dayTotalMinutes(l))) / 60;
  return Math.max(fromSessions, fromLogs);
}

export function lifetimeTasksDone(state: NexusData): number {
  return state.tasks.filter((t: Task) => t.status === 'done' || t.completedAt).length;
}

/** Last 7 days of focused hours, oldest first — drives the observatory hologram. */
export function weeklyFocusHours(state: NexusData, now = new Date()): number[] {
  const out: number[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    out.push(dayTotalMinutes(state.dailyLogs[key]) / 60);
  }
  return out;
}

export function deriveCampusState(state: NexusData): CampusState {
  const focusHours = cumulativeFocusHours(state);
  const tasksDone = lifetimeTasksDone(state);
  const streak = computeStreak(state.dailyLogs);
  const persona = personaFor(state);
  const rule = PERSONA_RULES[persona] ?? PERSONA_RULES.generic;
  const ownedItems = state.wardrobe?.owned?.length ?? 0;

  const buildingValue = (id: BuildingId): number => {
    if (id === 'workshop') return tasksDone;
    if (id === 'boutique') return ownedItems;
    // Guildhall leans on plan adherence: sessions + a nudge per habit tick this week.
    if (id === 'guildhall') return focusHours + Math.min(20, Object.values(state.habitRecords).length);
    return focusHours;
  };

  const buildings = {} as Record<BuildingId, CampusBuildingState>;
  (Object.keys(THRESHOLDS) as BuildingId[]).forEach((id) => {
    const th = THRESHOLDS[id];
    const value = buildingValue(id);
    const info = tierFor(value, th);
    info.nextUnit = th.unit;
    buildings[id] = {
      id, ...info,
      name: BUILDING_META[id].name,
      blurb: BUILDING_META[id].blurbs[info.tier],
      stageName: STAGE_NAMES[info.tier],
    };
  });

  const expansions = EXPANSION_DEFS.map((e) => ({
    ...e,
    unlocked: focusHours >= e.atHours,
  }));

  return {
    buildings,
    streakFlameLevel: Math.max(1, Math.min(6, Math.ceil(streak.current / 5))),
    lanternCount: Math.max(2, Math.min(14, 2 + Math.floor(streak.current / 3))),
    analyticsBars: weeklyFocusHours(state),
    trophies: state.easterEggs.discoveredIds
      .map((id) => EGG_DEFS.find((e) => e.id === id))
      .filter((e): e is (typeof EGG_DEFS)[number] => Boolean(e))
      .map((e) => ({ id: e.id, title: e.title, icon: e.icon })),
    persona: { id: persona, greeting: rule.greeting, spotlight: rule.spotlight },
    expansions,
    totals: { focusHours, tasksDone, streakDays: streak.current, bestStreak: streak.best },
  };
}

/**
 * Every evolution milestone currently satisfied (building stage-ups ≥ tier 2 and
 * unlocked expansions). GameMode diffs these against `campusCelebrated` and fires
 * the golden celebration exactly once per key.
 */
export function campusMilestoneKeys(campus: CampusState): string[] {
  const keys: string[] = [];
  (Object.keys(campus.buildings) as BuildingId[]).forEach((id) => {
    const tier = campus.buildings[id].tier;
    for (let t = 2; t <= tier; t += 1) keys.push(`b:${id}:${t}`);
  });
  campus.expansions.forEach((e) => {
    if (e.unlocked) keys.push(`x:${e.id}`);
  });
  return keys;
}

/** Tier → material palette hint the voxel layer renders with. */
export const TIER_MATERIALS: Record<BuildingTier, { frame: string; accent: string; glow: string }> = {
  1: { frame: '#8a6b46', accent: '#c9a86a', glow: '#ffd9a0' }, // wood
  2: { frame: '#7d7d82', accent: '#b9c4c9', glow: '#d7f1ff' }, // stone & glass
  3: { frame: '#3f8f5f', accent: '#e8c35a', glow: '#a5ffd6' }, // emerald & gold
  4: { frame: '#6fd6e8', accent: '#ffe9b0', glow: '#b7fbff' }, // crystal beacon
};
