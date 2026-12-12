// ─── Hidden feature discoveries ──────────────────────────────────────────────
// Eight small secrets, one per core feature. Each is found by tapping that
// feature's logo five times, or by using the feature for real. Everything is
// local-first: no server, no timers, no cost.
import type { EasterEggProgress, EggFlair, ModuleId } from './types';

export const EGG_XP = 50;
export const EGG_GRAND_XP = 250;

export interface EggDef {
  id: string;
  /** Witty name shown when the secret is found. */
  title: string;
  /** The feature it belongs to. */
  feature: string;
  /** Quiet clue, shown in Settings after the secret is found. */
  secret: string;
  /** Lucide key, resolved by the UI. */
  icon: string;
}

export const EGG_DEFS: EggDef[] = [
  { id: 'habits', title: 'Habit Alchemist', feature: 'Habits', secret: 'Tap the flame on Habits five times, or tick a habit.', icon: 'flame' },
  { id: 'timetable', title: 'Time Bender', feature: 'Timetable', secret: 'Tap the clock on Timetable five times, or add a class.', icon: 'calendar-range' },
  { id: 'focus', title: 'Deep Work Monk', feature: 'Focus', secret: 'Tap the focus ring five times, or log a session.', icon: 'timer' },
  { id: 'ai-coach', title: 'Oracle Whisperer', feature: 'AI Coach', secret: 'Tap the spark on the AI Coach five times, or ask a question.', icon: 'sparkles' },
  { id: 'notes', title: 'Knowledge Architect', feature: 'Notes', secret: 'Tap the pen on Notes five times, or save a note.', icon: 'notebook-pen' },
  { id: 'tasks', title: 'Zero-Backlog Ninja', feature: 'Tasks', secret: 'Tap the list on Tasks five times, or clear a task.', icon: 'list-checks' },
  { id: 'reports', title: 'Data Detective', feature: 'Reports', secret: 'Tap the chart on Reports five times, or open Analytics.', icon: 'chart' },
  { id: 'command', title: 'Keyboard Wizard', feature: 'Command palette', secret: 'Tap the brand logo five times, or open ⌘K.', icon: 'command' },
];

export const EGG_IDS: string[] = EGG_DEFS.map((e) => e.id);
export const EGG_TOTAL = EGG_IDS.length;

export function eggById(id: string | null | undefined): EggDef | undefined {
  return id ? EGG_DEFS.find((e) => e.id === id) : undefined;
}

export const EGG_FLAIRS: { id: EggFlair; label: string; hint: string }[] = [
  { id: 'none', label: 'None', hint: 'Plain ink.' },
  { id: 'gold', label: 'Founder’s Gold', hint: 'A warm gold frame.' },
  { id: 'holo', label: 'Holo', hint: 'A soft prism sheen.' },
  { id: 'neon', label: 'Neon', hint: 'A thin green glow.' },
];

export const emptyEasterEggs = (): EasterEggProgress => ({
  discoveredIds: [],
  xp: 0,
  grandRewardUnlocked: false,
  equippedFlair: 'none',
});

/** Safe shape for stored, imported or cloud copies that predate the eggs. */
export function withEggDefaults(saved?: Partial<EasterEggProgress> | null): EasterEggProgress {
  const base = emptyEasterEggs();
  if (!saved || typeof saved !== 'object') return base;
  const ids = Array.isArray(saved.discoveredIds)
    ? saved.discoveredIds.filter((id): id is string => EGG_IDS.includes(id))
    : [];
  const flair: EggFlair = EGG_FLAIRS.some((f) => f.id === saved.equippedFlair)
    ? (saved.equippedFlair as EggFlair)
    : 'none';
  return {
    discoveredIds: Array.from(new Set(ids)),
    xp: Number.isFinite(saved.xp) ? Math.max(0, Math.round(saved.xp as number)) : 0,
    grandRewardUnlocked: Boolean(saved.grandRewardUnlocked) || ids.length >= EGG_TOTAL,
    equippedFlair: saved.grandRewardUnlocked || ids.length >= EGG_TOTAL ? flair : 'none',
    lastDiscoveredAt: typeof saved.lastDiscoveredAt === 'string' ? saved.lastDiscoveredAt : undefined,
  };
}

/** Which secret a module page carries. Modules without one return null. */
export function eggForModule(id: ModuleId): string | null {
  switch (id) {
    case 'habits': return 'habits';
    case 'timetable': return 'timetable';
    case 'sessions': return 'focus';
    case 'notes': return 'notes';
    case 'tasks': return 'tasks';
    case 'analytics':
    case 'reports': return 'reports';
    default: return null;
  }
}
