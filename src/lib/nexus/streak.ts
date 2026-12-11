/**
 * Streak rules — one place, no React.
 *
 * `computeStreak` in `utils.ts` counts a day when it has 30+ logged minutes.
 * The animation must use the same rule, otherwise the flame would celebrate a
 * day the streak number ignores. These helpers are pure so `bun test` can cover
 * the claim decision without a browser.
 */
import { STREAK_MILESTONES } from './constants';

/** Minutes in a day that keep the chain alive. Mirrors `computeStreak`. */
export const STREAK_MIN_MINUTES = 30;

export type StreakTier = 'spark' | 'steady' | 'blaze';

/** How loud the flame looks. Purely visual — it never changes the count. */
export function streakTier(days: number): StreakTier {
  if (days >= 30) return 'blaze';
  if (days >= 7) return 'steady';
  return 'spark';
}

export function dayQualifies(minutes: number): boolean {
  return Number.isFinite(minutes) && minutes >= STREAK_MIN_MINUTES;
}

/** 0–1 progress towards today's qualifying 30 minutes. */
export function ringProgress(minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  return Math.min(1, minutes / STREAK_MIN_MINUTES);
}

/** The milestone the user is heading for, or null past the last one. */
export function nextMilestone(days: number, milestones: number[] = STREAK_MILESTONES): number | null {
  return milestones.find((m) => m > days) ?? null;
}

/** The milestone this exact count lands on, or null. */
export function milestoneAt(days: number, milestones: number[] = STREAK_MILESTONES): number | null {
  return milestones.includes(days) ? days : null;
}

export interface TickDecision {
  /** Local date key already claimed by this account, if any. */
  lastClaimedOn: string | null | undefined;
  /** Local date key of the achievement being judged. */
  today: string;
  /** Today's minutes after the committed change. */
  minutes: number;
  /** Today's minutes when this tab started watching. */
  baselineMinutes: number;
}

/**
 * True only for the one committed change that takes today over the line.
 *
 * - Under 30 minutes never fires.
 * - A day already claimed never fires again (other tab, other device, reload).
 * - A tab that opened after the target was already met never fires: that is a
 *   mount, not an achievement, so the animation cannot replay on load.
 */
export function shouldTick({ lastClaimedOn, today, minutes, baselineMinutes }: TickDecision): boolean {
  if (!dayQualifies(minutes)) return false;
  if (lastClaimedOn === today) return false;
  if (dayQualifies(baselineMinutes)) return false;
  return true;
}
