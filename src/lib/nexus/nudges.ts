'use client';

// ─── Smart nudges ────────────────────────────────────────────────────────────
// Random notes are nice; notes that notice something are better. These are
// derived from the workspace state, deduped per day by the host, and always
// point at the module that can fix the thing they mention.

import type { PopupMessage } from './popups';

export interface NudgeInput {
  now: Date;
  todayMinutes: number;
  streak: number;
  overdueTasks: number;
  habitsLeft: number;
  habitsTotal: number;
  timerRunning: boolean;
  /** How long the timer has been paused, in ms (0 when idle or running). */
  timerPausedMs: number;
  examTomorrow: string | null;
  friendsCount: number;
}

const nudge = (
  eyebrow: string,
  text: string,
  cta: string,
  target: PopupMessage['target'],
  id: string,
): PopupMessage => ({
  id: `smart-${id}`,
  context: 'smart',
  eyebrow,
  text,
  cta,
  target,
});

/** Highest-priority nudge for the current state, or null when nothing applies. */
export function pickSmartNudge(input: NudgeInput): PopupMessage | null {
  const hour = input.now.getHours();

  if (input.examTomorrow && hour >= 16) {
    return nudge(
      'TOMORROW',
      `${input.examTomorrow} is tomorrow. One block now beats three at midnight.`,
      'Open calendar',
      'calendar',
      'exam',
    );
  }

  if (input.todayMinutes === 0 && hour >= 18) {
    return nudge(
      'QUIET DAY',
      'Nothing logged yet today. A ten-minute block still counts — start it.',
      'Log study',
      'tracker',
      'quiet',
    );
  }

  if (input.overdueTasks >= 3) {
    return nudge(
      'OVERDUE',
      `${input.overdueTasks} tasks are past their date. Clear the oldest one first.`,
      'Open tasks',
      'tasks',
      'overdue',
    );
  }

  if (!input.timerRunning && input.timerPausedMs >= 20 * 60_000) {
    return nudge(
      'TIMER PAUSED',
      'Your timer has been paused for a while. Resume it, or log what you did and stop.',
      'Open sessions',
      'sessions',
      'paused',
    );
  }

  if (input.habitsTotal > 0 && input.habitsLeft === 0 && hour >= 16) {
    return nudge(
      'ALL HABITS',
      'Every habit is done today. That is the whole game — nothing to fix here.',
      'See habits',
      'habits',
      'habits',
    );
  }

  if (input.streak >= 7 && input.todayMinutes === 0 && hour >= 20) {
    return nudge(
      'STREAK AT RISK',
      `${input.streak} days in a row — do not let today be the gap. Ten minutes is enough.`,
      'Save the streak',
      'tracker',
      'streak',
    );
  }

  if (input.friendsCount > 0 && hour >= 19) {
    return nudge(
      'STUDY BUDDIES',
      'Check where your friends landed today, then start one last block of your own.',
      'Open friends',
      'friends',
      'friends',
    );
  }

  return null;
}
