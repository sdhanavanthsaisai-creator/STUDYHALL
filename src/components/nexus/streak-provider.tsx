'use client';

/**
 * StreakProvider — the only place that decides a streak tick happened.
 *
 * It watches committed store updates (the app's source of truth for minutes)
 * and fires once when today crosses 30 minutes for the first time. The claim is
 * written to the persisted store (`streakTickedOn`), which also travels in the
 * cloud snapshot, so a second tab or another device cannot replay it.
 */
import { useEffect, useRef } from 'react';
import { useNexus } from '@/lib/nexus/store';
import { computeStreak, dayTotalMinutes, todayKey } from '@/lib/nexus/utils';
import { emitStreakTick } from '@/lib/nexus/streak-bus';
import { milestoneAt, shouldTick, streakTier } from '@/lib/nexus/streak';
import { clickTone, hapticPulse, primeAudio } from '@/lib/nexus/feedback';

export default function StreakProvider() {
  const hydrated = useNexus((s) => s._hydrated);
  const baselineRef = useRef<number | null>(null);
  const dayRef = useRef<string>(todayKey());

  useEffect(() => {
    if (!hydrated) return;

    const start = useNexus.getState();
    baselineRef.current = dayTotalMinutes(start.dailyLogs[dayRef.current]);

    return useNexus.subscribe((s) => {
      const today = todayKey();
      if (today !== dayRef.current) {
        // A new day: re-baseline silently. Waking up should never celebrate.
        dayRef.current = today;
        baselineRef.current = dayTotalMinutes(s.dailyLogs[today]);
        return;
      }

      const minutes = dayTotalMinutes(s.dailyLogs[today]);
      const baseline = baselineRef.current ?? 0;
      if (minutes === baseline) return;

      const claimed = shouldTick({
        lastClaimedOn: s.streakTickedOn ?? null,
        today,
        minutes,
        baselineMinutes: baseline,
      });

      if (claimed) {
        const streak = computeStreak(s.dailyLogs);
        const milestone = milestoneAt(streak.current);
        // Claim first: a second commit in the same tick cannot fire again.
        s.markStreakTick(today);
        if (s.settings.pressSounds) {
          primeAudio();
          clickTone(milestone ? 'success' : 'glass');
        }
        if (s.settings.haptics) hapticPulse(milestone ? 'milestone' : 'celebrate');
        emitStreakTick({
          date: today,
          count: streak.current,
          best: streak.best,
          tier: streakTier(streak.current),
          milestone,
        });
      }

      baselineRef.current = minutes;
    });
  }, [hydrated]);

  return null;
}
