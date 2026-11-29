// ─── Owner-cookie timing ─────────────────────────────────────────────────────
// The optional contribution nudge is the one note that asks for money, so it is
// held to a stricter rule than the mood banks: at most once per browser
// session, never more than once every 45 minutes, only after real study time is
// logged, and never while a block is running or a dialog is open.
//
// This file has no imports on purpose: the rule is pure, so it can be tested
// without a browser, storage or the React tree.

export const OWNER_COOKIE_COOLDOWN_MS = 45 * 60_000;

/** A note asking for money should never be the first thing a new user sees. */
export const OWNER_COOKIE_MIN_MINUTES = 20;

export interface OwnerCookieInput {
  now: number;
  minutesStudiedToday: number;
  focusRunning: boolean;
  modalOpen: boolean;
  offeredThisSession: boolean;
  lastOfferedAt: number | null;
}

export type OwnerCookieReason =
  | 'due'
  | 'modal-open'
  | 'focus-running'
  | 'already-offered'
  | 'nothing-studied'
  | 'too-soon';

export function ownerCookieDue(input: OwnerCookieInput): OwnerCookieReason {
  if (input.modalOpen) return 'modal-open';
  if (input.focusRunning) return 'focus-running';
  if (input.offeredThisSession) return 'already-offered';
  if (input.minutesStudiedToday < OWNER_COOKIE_MIN_MINUTES) return 'nothing-studied';
  if (input.lastOfferedAt && input.now - input.lastOfferedAt < OWNER_COOKIE_COOLDOWN_MS) {
    return 'too-soon';
  }
  return 'due';
}
