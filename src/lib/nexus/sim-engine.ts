// ─── StudyHall Sim engine ─────────────────────────────────────────────────────
// Pure, deterministic derivation of the life-sim layer from real study data.
// No React, no timers, no writes: the same data + the same clock always give
// the same meters, so reloads, tab switches and App ↔ Game mode switches can
// never drift or double-count. Coins stay in the synced wardrobe ledger; only
// Spirit Timber spending is stored locally (see sanctuary-store).

import type { NexusData } from './types';
import { computeStreak, dayTotalMinutes, todayKey } from './utils';
import { cumulativeFocusHours } from './campus-evolution';
import { TERRACES } from './sanctuary-expansion';

export type SimPhase = 'morning' | 'afternoon' | 'evening' | 'night';
export type SimSeason = 'spring' | 'summer' | 'autumn' | 'winter';
export type SimActivity = 'idle' | 'walking' | 'studying' | 'resting' | 'building';

export const PHASE_LABELS: Record<SimPhase, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Night',
};

export const SEASON_LABELS: Record<SimSeason, string> = {
  spring: 'Spring Blossom',
  summer: 'Summer Sun',
  autumn: 'Autumn Lantern',
  winter: 'Winter Calm',
};

export const ACTIVITY_LABELS: Record<SimActivity, string> = {
  idle: 'Idle in the courtyard',
  walking: 'Walking the sakura roads',
  studying: 'Studying at a shrine',
  resting: 'Resting at the pavilion',
  building: 'Building the sanctuary',
};

export interface SimState {
  clock: {
    phase: SimPhase;
    season: SimSeason;
    phaseLabel: string;
    seasonLabel: string;
    /** HH:MM, local time. */
    clockLabel: string;
  };
  needs: {
    /** 0–100. Refills with study and rest, drains on very long stretches. */
    focusEnergy: number;
    /** 0–100. Habits, tasks, subject balance and streak. */
    harmony: number;
  };
  progress: {
    xp: number;
    level: number;
    /** 0..1 through the current level. */
    levelProgress: number;
    nextLevelXp: number;
  };
  coins: number;
  timberEarned: number;
  timberSpent: number;
  timber: number;
  activity: SimActivity;
  activityLabel: string;
  todayMinutes: number;
  focusMinutes: number;
  streakDays: number;
  tasksDone: number;
  habitsDoneToday: number;
  activeHabits: number;
  nextUnlock: {
    id: string;
    name: string;
    requirement: string;
    met: boolean;
  } | null;
}

export interface SimInput {
  now?: Date;
  /** Spirit Timber already spent (local sanctuary store). */
  timberSpent?: number;
  pomoPhase?: 'idle' | 'focus' | 'break' | 'longBreak';
  buildMode?: boolean;
  openBuilding?: boolean;
  moving?: boolean;
  unlockedTerraces?: string[];
}

const clamp = (min: number, max: number, value: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

export function phaseForHour(hour: number): SimPhase {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

export function seasonForMonth(month: number): SimSeason {
  // month is 0-based (Date#getMonth).
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'winter';
}

export function activityFor(input: SimInput): SimActivity {
  if (input.buildMode) return 'building';
  if (input.pomoPhase === 'focus') return 'studying';
  if (input.pomoPhase === 'break' || input.pomoPhase === 'longBreak') return 'resting';
  if (input.openBuilding) return 'studying';
  if (input.moving) return 'walking';
  return 'idle';
}

/** XP thresholds: level n starts at 120·(n−1)². */
export function levelForXp(xp: number): { level: number; levelProgress: number; nextLevelXp: number } {
  const safe = Math.max(0, Math.floor(xp));
  const level = Math.max(1, Math.floor(Math.sqrt(safe / 120)) + 1);
  const start = 120 * (level - 1) ** 2;
  const next = 120 * level ** 2;
  return {
    level,
    levelProgress: clamp(0, 1, (safe - start) / Math.max(1, next - start)),
    nextLevelXp: next,
  };
}

export function deriveSimState(data: NexusData, input: SimInput = {}): SimState {
  const now = input.now ?? new Date();
  const today = todayKey();
  const todayMinutes = dayTotalMinutes(data.dailyLogs?.[today]);
  const focusMinutes = Math.round(cumulativeFocusHours(data) * 60);
  const streak = computeStreak(data.dailyLogs ?? {});
  const tasksDone = (data.tasks ?? []).filter((t) => t.status === 'done').length;
  const activeHabits = (data.habits ?? []).filter((h) => !h.archived);
  const habitsDoneToday = activeHabits.filter((h) => !!data.habitRecords?.[h.id]?.[today]).length;
  const habitRatio = activeHabits.length > 0 ? habitsDoneToday / activeHabits.length : 0;
  const overdue = (data.tasks ?? []).filter(
    (t) => t.status !== 'done' && !!t.dueDate && t.dueDate < today,
  ).length;
  const subjectsToday = Object.values(data.dailyLogs?.[today]?.minutes ?? {}).filter((m) => m > 0).length;
  const habitTicks = Object.values(data.habitRecords ?? {}).reduce(
    (n, rec) => n + Object.values(rec).filter(Boolean).length,
    0,
  );

  // Focus Energy: study and streak lift it; a very long unbroken day drains it.
  const focusEnergy = clamp(
    0, 100,
    52 + Math.min(30, todayMinutes / 4) + Math.min(12, streak.current * 1.2)
      - Math.max(0, (todayMinutes - 180) / 8),
  );
  // Harmony: consistency, task completion, subject balance; overdue work pulls it down.
  const harmony = clamp(
    0, 100,
    38 + habitRatio * 30 + Math.min(15, subjectsToday * 5)
      + Math.min(12, streak.current) - Math.min(18, overdue * 3),
  );

  const xp = focusMinutes * 2 + tasksDone * 25 + (data.notes?.length ?? 0) * 10 + habitTicks * 5;
  const progress = levelForXp(xp);

  const timberEarned = Math.floor(focusMinutes / 120) + Math.floor(tasksDone / 2);
  const timberSpent = Math.max(0, Math.floor(input.timberSpent ?? 0));
  const timber = Math.max(0, timberEarned - timberSpent);

  const phase = phaseForHour(now.getHours());
  const season = seasonForMonth(now.getMonth());
  const activity = activityFor(input);

  const unlocked = input.unlockedTerraces ?? ['courtyard'];
  const nextPlot = TERRACES.find((t) => t.id !== 'courtyard' && !unlocked.includes(t.id));
  const nextUnlock = nextPlot
    ? {
      id: nextPlot.id,
      name: nextPlot.name,
      requirement: `${nextPlot.costCoins} coins + ${nextPlot.costTimber} timber · ${nextPlot.atHours}h focus`,
      met: focusMinutes / 60 >= nextPlot.atHours,
    }
    : null;

  return {
    clock: {
      phase,
      season,
      phaseLabel: PHASE_LABELS[phase],
      seasonLabel: SEASON_LABELS[season],
      clockLabel: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    },
    needs: {
      focusEnergy: Math.round(focusEnergy),
      harmony: Math.round(harmony),
    },
    progress: {
      xp,
      level: progress.level,
      levelProgress: progress.levelProgress,
      nextLevelXp: progress.nextLevelXp,
    },
    coins: Math.max(0, Math.floor(data.wardrobe?.coins ?? 0)),
    timberEarned,
    timberSpent,
    timber,
    activity,
    activityLabel: ACTIVITY_LABELS[activity],
    todayMinutes,
    focusMinutes,
    streakDays: streak.current,
    tasksDone,
    habitsDoneToday,
    activeHabits: activeHabits.length,
    nextUnlock,
  };
}
