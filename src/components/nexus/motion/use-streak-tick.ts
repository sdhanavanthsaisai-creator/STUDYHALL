'use client';

import { useSyncExternalStore } from 'react';
import { getStreakTickSnapshot, subscribeStreakTick } from '@/lib/nexus/streak-bus';

/** The current streak tick, or null. Clears itself after the celebration. */
export function useStreakTick() {
  return useSyncExternalStore(subscribeStreakTick, getStreakTickSnapshot, () => null);
}
