'use client';

// ─── Pop-up message bank ─────────────────────────────────────────────────────
// One source of copy for every in-app note: the entry prompt, the mood-driven
// random notes, the smart nudges and the optional contribution card. The host
// (`popup-host.tsx`) only renders; all words live here so the voice stays
// consistent and editable in one place.

import type { ModuleId, PopupMood, Settings } from './types';
import { GPAY_FALLBACK } from './constants';

export type PopupContext = 'entry' | 'random' | 'smart' | 'friends' | 'session';

export interface PopupMessage {
  id: string;
  context: PopupContext;
  /** Small mono label above the message, e.g. "NOTE · CALM". */
  eyebrow: string;
  text: string;
  cta: string;
  /** Second, quieter action. Defaults to "Later" in the host. */
  secondary?: string;
  target?: ModuleId;
  /** When set, the card renders the premium UPI block with this value. */
  copyValue?: string;
  /** Optional supporting line under the body. */
  detail?: string;
}

type Row = [text: string, cta: string, target: ModuleId];

const bank = (mood: PopupMood, rows: Row[]): PopupMessage[] =>
  rows.map(([text, cta, target], i) => ({
    id: `mood-${mood}-${i}`,
    context: 'random',
    eyebrow: `NOTE \u00b7 ${mood.toUpperCase()}`,
    text,
    cta,
    target,
  }));

export const MOOD_BANK: Record<PopupMood, PopupMessage[]> = {
  friendly: bank('friendly', [
    ['Your task list is quietly waiting. Two minutes of tidying counts.', 'Open tasks', 'tasks'],
    ['A short block beats a perfect plan. Fifteen minutes?', 'Start a block', 'sessions'],
    ['You logged something today — that already puts you ahead of yesterday.', 'See the day', 'tracker'],
    ['Habits are just votes for the person you are becoming. Cast one.', 'Open habits', 'habits'],
    ['Nothing here is urgent. Pick the one thing that would make tonight feel good.', 'Review the week', 'analytics'],
    ['Your notes are where the studying sticks. Add one line from the last session.', 'Open notes', 'notes'],
  ]),
  motivational: bank('motivational', [
    ['Momentum is a decision, not a mood. One block. Right now.', 'Start focus', 'sessions'],
    ['The work you avoid today becomes the panic you inherit tomorrow.', 'Open tasks', 'tasks'],
    ['Discipline is choosing the boring rep when nobody is watching.', 'Log study', 'tracker'],
    ['You do not need more time. You need one uninterrupted hour.', 'Start a block', 'sessions'],
    ['Progress compounds quietly. Add today to the chain.', 'Open tracker', 'tracker'],
    ['Finish the thing you started. Then rest properly.', 'Back to tasks', 'tasks'],
  ]),
  playful: bank('playful', [
    ['Your streak called. It is not mad, just disappointed.', 'Rescue the streak', 'tracker'],
    ['The DSA plan is sitting there like an unopened gift. Rude.', 'Open DSA', 'dsa'],
    ['Breaking news: the tasks tab has been staring at you for a while.', 'Go look', 'tasks'],
    ['Study first, then the scroll. The scroll is not going anywhere.', 'Start a block', 'sessions'],
    ['Your notes want attention. They are dramatic like that.', 'Open notes', 'notes'],
    ['A habit skipped once is an accident. Twice is a new habit.', 'Open habits', 'habits'],
  ]),
  calm: bank('calm', [
    ['One page. No timer pressure. Just begin.', 'Open notes', 'notes'],
    ['Settle in for a short block. You can stop whenever you like.', 'Start focus', 'sessions'],
    ['Breathe. Then pick the smallest useful thing on the list.', 'Open tasks', 'tasks'],
    ['Nothing has to be finished today. Something can be started.', 'Log study', 'tracker'],
    ['Look at the week, not the hour. It usually looks better.', 'Open analytics', 'analytics'],
    ['Close a tab. Then open one book.', 'Open tracker', 'tracker'],
  ]),
  coach: bank('coach', [
    ['You have logged nothing today. Fix that before the day closes.', 'Log study', 'tracker'],
    ['Overdue work does not age well. Clear the oldest task.', 'Open tasks', 'tasks'],
    ['A paused timer is a decision to stop. Resume or call it.', 'Open sessions', 'sessions'],
    ['Your target is a number you chose. Meet it.', 'Open tracker', 'tracker'],
    ['Nobody is coming to do the habits for you.', 'Open habits', 'habits'],
    ['Review the week honestly. Then adjust one thing.', 'Open reports', 'reports'],
  ]),
};

const ENTRY: Record<PopupMood, Row> = {
  friendly: ['Start to study — lock in a focus block and build your streak.', 'Start a block', 'sessions'],
  motivational: ['Today is the day the chain gets longer. One block to begin.', 'Start focus', 'sessions'],
  playful: ['The books are not going to read themselves. Rude, honestly.', 'Start a block', 'sessions'],
  calm: ['Start small. One quiet block is enough to begin.', 'Start a block', 'sessions'],
  coach: ['Session one starts now, not after one more video.', 'Start focus', 'sessions'],
};

/** The first note of a session: warm, pointing at the focus timer. */
export function pickEntryMessage(mood: PopupMood): PopupMessage {
  const [text, cta, target] = ENTRY[mood] ?? ENTRY.friendly;
  return {
    id: `entry-${mood}`,
    context: 'entry',
    eyebrow: 'START HERE',
    text,
    cta,
    target,
    secondary: 'Not now',
  };
}

/** A mood note, never repeating any of the `recentIds` it was given. */
export function pickMoodMessage(mood: PopupMood, recentIds: string[] = []): PopupMessage {
  const pool = MOOD_BANK[mood] ?? MOOD_BANK.friendly;
  const fresh = pool.filter((m) => !recentIds.includes(m.id));
  const list = fresh.length > 0 ? fresh : pool;
  return list[Math.floor(Math.random() * list.length)] ?? pool[0];
}

/** Resolve the optional contribution address: user setting first, env second. */
export function resolveGpayNumber(settings: Pick<Settings, 'gpayNumber'>): string {
  return (settings.gpayNumber ?? '').trim() || GPAY_FALLBACK;
}

/**
 * The optional Friends contribution card. Deliberately composed like a note on
 * the desk rather than a paywall: free is the product, this is a nice extra.
 */
export function friendsContributionPopup(upi: string): PopupMessage {
  return {
    id: 'friends-cookie',
    context: 'friends',
    eyebrow: 'SUPPORT \u00b7 OPTIONAL',
    text: 'Study Hall is free, forever. If it earned it, buy the developer a cookie.',
    cta: upi ? 'Copy UPI' : 'Add your UPI id',
    secondary: 'Maybe later',
    copyValue: upi || undefined,
    target: upi ? undefined : 'settings',
    detail: 'Everything stays free. This unlocks nothing — it just says thanks.',
  };
}

/** Shown after the focus timer is stopped and a session has been logged. */
export function sessionSummaryPopup(minutes: number, subject: string, weekMinutes: number): PopupMessage {
  return {
    id: `session-${Date.now()}`,
    context: 'session',
    eyebrow: 'SESSION LOGGED',
    text: `${minutes} min in ${subject}. That is ${Math.round((weekMinutes / 60) * 10) / 10}h focused this week.`,
    cta: 'Open sessions',
    target: 'sessions',
    secondary: 'Done',
  };
}
