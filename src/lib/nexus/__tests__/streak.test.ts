import { describe, expect, test } from 'bun:test';
import {
  STREAK_MIN_MINUTES,
  dayQualifies,
  milestoneAt,
  nextMilestone,
  ringProgress,
  shouldTick,
  streakTier,
} from '@/lib/nexus/streak';

const TODAY = '2026-12-09';

describe('streak day rule', () => {
  test('a day needs 30 logged minutes, the same rule computeStreak uses', () => {
    expect(STREAK_MIN_MINUTES).toBe(30);
    expect(dayQualifies(29)).toBe(false);
    expect(dayQualifies(30)).toBe(true);
    expect(dayQualifies(0)).toBe(false);
    expect(dayQualifies(Number.NaN)).toBe(false);
  });

  test('ring progress stops at 1', () => {
    expect(ringProgress(0)).toBe(0);
    expect(ringProgress(15)).toBe(0.5);
    expect(ringProgress(90)).toBe(1);
  });
});

describe('flame tiers and milestones', () => {
  test('tier grows at 7 and 30 days', () => {
    expect(streakTier(0)).toBe('spark');
    expect(streakTier(6)).toBe('spark');
    expect(streakTier(7)).toBe('steady');
    expect(streakTier(29)).toBe('steady');
    expect(streakTier(30)).toBe('blaze');
  });

  test('next milestone and exact milestone', () => {
    expect(nextMilestone(0)).toBe(7);
    expect(nextMilestone(7)).toBe(14);
    expect(nextMilestone(199)).toBe(200);
    expect(nextMilestone(200)).toBeNull();
    expect(milestoneAt(7)).toBe(7);
    expect(milestoneAt(8)).toBeNull();
  });
});

describe('shouldTick — one animation per achievement day', () => {
  const base = { lastClaimedOn: null, today: TODAY, minutes: 30, baselineMinutes: 0 };

  test('fires on the committed change that crosses 30 minutes', () => {
    expect(shouldTick({ ...base, minutes: 30, baselineMinutes: 25 })).toBe(true);
    expect(shouldTick({ ...base, minutes: 90, baselineMinutes: 29 })).toBe(true);
  });

  test('does not fire under 30 minutes', () => {
    expect(shouldTick({ ...base, minutes: 29, baselineMinutes: 0 })).toBe(false);
  });

  test('does not fire twice for the same local day', () => {
    expect(shouldTick({ ...base, lastClaimedOn: TODAY, minutes: 120, baselineMinutes: 0 })).toBe(false);
    // yesterday's claim does not block today
    expect(shouldTick({ ...base, lastClaimedOn: '2026-12-08', minutes: 40, baselineMinutes: 0 })).toBe(true);
  });

  test('never replays on mount or re-render', () => {
    // the tab opened when the day already qualified
    expect(shouldTick({ ...base, minutes: 60, baselineMinutes: 60 })).toBe(false);
    // a later unrelated commit keeps the baseline qualified
    expect(shouldTick({ ...base, minutes: 75, baselineMinutes: 60 })).toBe(false);
  });

  test('an older stored claim key does not leak across dates', () => {
    expect(shouldTick({ lastClaimedOn: '2026-12-07', today: TODAY, minutes: 31, baselineMinutes: 5 })).toBe(true);
  });
});
