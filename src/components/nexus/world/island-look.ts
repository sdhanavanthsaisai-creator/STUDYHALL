// ─── Island look: season + time-of-day rules ──────────────────────────────────
// Pure helpers that tie the island art to the same sim clock the Sim panel uses
// (sim-engine: seasonForMonth + phaseForHour). No React, no renderer, so tests
// can pin any month and hour.

import { phaseForHour, seasonForMonth, type SimPhase, type SimSeason } from '@/lib/nexus/sim-engine';

export interface PetalProfile {
  /** CSS hex color for the falling particles. */
  color: string;
  /** Point size in world units. */
  size: number;
  /** Base particle count before device scaling. */
  count: number;
  /** Fall speed multiplier. */
  fall: number;
  /** Sideways drift multiplier. */
  drift: number;
  opacity: number;
  /** What the particles read as. */
  kind: 'petal' | 'pollen' | 'leaf' | 'snow';
}

export interface SeasonPalette {
  canopy: string;
  ambient: { sky: string; ground: string };
  sky: { day: string; evening: string; night: string };
  particles: PetalProfile;
}

export const SEASON_PALETTES: Record<SimSeason, SeasonPalette> = {
  spring: {
    canopy: '#f2a2c4',
    ambient: { sky: '#d8ecff', ground: '#5a6a44' },
    sky: { day: '#8fc3ea', evening: '#d9896a', night: '#0b1322' },
    particles: { color: '#ffc4d8', size: 0.12, count: 220, fall: 1, drift: 1, opacity: 0.9, kind: 'petal' },
  },
  summer: {
    canopy: '#3f8f3a',
    ambient: { sky: '#e6f4ff', ground: '#4e6a38' },
    sky: { day: '#7fc4f0', evening: '#e08e5a', night: '#081424' },
    particles: { color: '#d9f2a6', size: 0.08, count: 80, fall: 0.35, drift: 1.5, opacity: 0.55, kind: 'pollen' },
  },
  autumn: {
    canopy: '#c9782c',
    ambient: { sky: '#ffe9cf', ground: '#6b5335' },
    sky: { day: '#a9bfd0', evening: '#c97845', night: '#0d1220' },
    particles: { color: '#e8a23a', size: 0.15, count: 160, fall: 0.8, drift: 1.25, opacity: 0.92, kind: 'leaf' },
  },
  winter: {
    canopy: '#dfe9f2',
    ambient: { sky: '#e4efff', ground: '#9aa8b8' },
    sky: { day: '#a9c4dc', evening: '#b78a98', night: '#101b2e' },
    particles: { color: '#ffffff', size: 0.11, count: 280, fall: 0.55, drift: 0.7, opacity: 0.95, kind: 'snow' },
  },
};

/** Lantern / torch glow: off by day, full from evening through night. */
export function lanternGlowFor(phase: SimPhase): number {
  if (phase === 'morning' || phase === 'afternoon') return 0;
  return phase === 'evening' ? 1 : 1;
}

/** Dim warm daylight color of an unlit lantern block. */
export const LANTERN_DAY_COLOR = '#7a6a52';
/** Bright warm color of a lit lantern block. */
export const LANTERN_NIGHT_COLOR = '#ffd88a';

/** Daytime sky for a season, overridden by evening / night. */
export function skyColorFor(season: SimSeason, phase: SimPhase, breakActive = false): string {
  const palette = SEASON_PALETTES[season];
  if (breakActive) return '#3d2431';
  if (phase === 'evening') return palette.sky.evening;
  if (phase === 'night') return palette.sky.night;
  return palette.sky.day;
}

export interface IslandLook {
  season: SimSeason;
  phase: SimPhase;
  /** 0..24 local clock hour. */
  hour: number;
  /** 0 = day, 1 = evening/night. */
  lanternGlow: number;
}

/** Pure look for a 0-based month and a clock hour (tests + components). */
export function islandLookForHour(month: number, hour: number): IslandLook {
  const season = seasonForMonth(month);
  const h = Math.max(0, Math.min(24, hour));
  const phase = phaseForHour(Math.floor(h) % 24);
  return { season, phase, hour: h, lanternGlow: lanternGlowFor(phase) };
}

/** Look derived from a real Date (local time, matching the Sim engine). */
export function islandLookForDate(date: Date): IslandLook {
  const hour = date.getHours() + date.getMinutes() / 60;
  return islandLookForHour(date.getMonth(), hour);
}
