// ─── Mobile haptics ──────────────────────────────────────────────────────────
// Short, optional vibration pulses for the Sanctuary. Every call respects the
// existing Settings → Feel → Haptics toggle (`settings.haptics`) and fails
// silently on devices without a vibration motor (desktop, iOS Safari).

import { useNexus } from './store';

type VibrationPattern = number | number[];

/** True when the user has haptics switched on in Settings. */
export function hapticsEnabled(): boolean {
  try {
    return Boolean(useNexus.getState().settings.haptics);
  } catch {
    return false;
  }
}

/** Send one pulse, or a short pattern, when haptics are enabled. */
export function vibrate(pattern: VibrationPattern = 10): boolean {
  if (!hapticsEnabled()) return false;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
  if (typeof document !== 'undefined' && document.hidden) return false;
  try {
    return navigator.vibrate(pattern);
  } catch {
    return false;
  }
}

/** Named pulses used across the world HUD and controls. */
export const haptics = {
  /** Light button / touch-surface press. */
  press: () => vibrate(8),
  /** Tap / toggle. */
  tap: () => vibrate(10),
  /** Jump or roll action. */
  jump: () => vibrate(12),
  roll: () => vibrate(14),
  /** Sit down or stand up. */
  sit: () => vibrate(16),
  stand: () => vibrate(12),
  /** Place, move, pick up or remove a block / decoration. */
  block: () => vibrate(14),
  /** Emote selection. */
  emote: () => vibrate(14),
  /** Pomodoro focus block complete. */
  pomodoro: () => vibrate([12, 40, 18]),
  /** Photo captured / shared. */
  photo: () => vibrate(10),
  /** Portrait rotation guard bypass or orientation feedback. */
  orientation: () => vibrate(10),
};
