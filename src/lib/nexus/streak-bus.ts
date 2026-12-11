/**
 * The streak tick bus — one event, many listeners.
 *
 * The top bar owns the loud version (flame, particles, ring). The dashboard
 * subscribes to the same event and only rolls its number, so the two can never
 * disagree or fire twice. No React here, so `bun test` can drive it.
 */
import type { StreakTier } from './streak';

export interface StreakTickEvent {
  /** Bumped on every tick; safe to use as an animation key. */
  seq: number;
  date: string;
  count: number;
  best: number;
  tier: StreakTier;
  /** Set when this tick also completes a milestone (7, 14, 30…). */
  milestone: number | null;
}

/** How long the loud part stays mounted. Keeps particles off the screen. */
export const STREAK_TICK_MS = 2400;

let current: StreakTickEvent | null = null;
let seq = 0;
let clearTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function clearTimerNow() {
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
}

export function clearStreakTick(): void {
  clearTimerNow();
  if (!current) return;
  current = null;
  notify();
}

export function emitStreakTick(input: Omit<StreakTickEvent, 'seq'>): StreakTickEvent {
  clearTimerNow();
  seq += 1;
  current = { ...input, seq };
  notify();

  // A hidden tab must not hold a decorative timer. It also must not queue the
  // celebration: the user did not see it, and replays on focus would be noise.
  if (typeof document !== 'undefined' && document.hidden) {
    clearStreakTick();
    return { ...current, seq };
  }

  clearTimer = setTimeout(() => {
    clearTimer = null;
    current = null;
    notify();
  }, STREAK_TICK_MS);

  return { ...current, seq };
}

export function subscribeStreakTick(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getStreakTickSnapshot(): StreakTickEvent | null {
  return current;
}
