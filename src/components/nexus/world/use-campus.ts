'use client';

// ─── Campus state hook (shared by the HUD, minimap and the 2.5D fallback) ────
// Thin wrapper around the pure `deriveCampusState` selector with the minimal
// store subscriptions. Renderers recompute cheaply; the expensive world
// geometry rebuild only happens inside VoxelCampus when a tier or expansion
// signature changes.

import { useMemo } from 'react';
import { deriveCampusState } from '@/lib/nexus/campus-evolution';
import type { CampusState } from '@/lib/nexus/campus-evolution';
import type { NexusData } from '@/lib/nexus/types';
import { useNexus } from '@/lib/nexus/store';

export function useCampusState(): CampusState {
  const sessions = useNexus((s) => s.sessions);
  const dailyLogs = useNexus((s) => s.dailyLogs);
  const tasks = useNexus((s) => s.tasks);
  const habits = useNexus((s) => s.habits);
  const habitRecords = useNexus((s) => s.habitRecords);
  const easterEggs = useNexus((s) => s.easterEggs);
  const onboarding = useNexus((s) => s.onboarding);
  const wardrobeOwned = useNexus((s) => s.wardrobe.owned.length);

  return useMemo(
    () => deriveCampusState({ sessions, dailyLogs, tasks, habits, habitRecords, easterEggs, onboarding, wardrobe: { owned: Array.from({ length: wardrobeOwned }) } } as unknown as NexusData),
    [sessions, dailyLogs, tasks, habits, habitRecords, easterEggs, onboarding, wardrobeOwned],
  );
}
