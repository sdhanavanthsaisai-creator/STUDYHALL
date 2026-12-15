'use client';

// ─── Sim state hook ───────────────────────────────────────────────────────────
// Subscribes to the exact slices the pure engine reads, so App Mode and Game
// Mode show the same meters at the same moment. Nothing is stored here.

import { useMemo } from 'react';
import { useNexus } from '@/lib/nexus/store';
import { useIsland } from '@/lib/nexus/island-store';
import { useSanctuary } from '@/lib/nexus/sanctuary-store';
import { deriveSimState } from '@/lib/nexus/sim-engine';
import type { NexusData } from '@/lib/nexus/types';
import { playerRef, useWorldUI } from './world-store';

export function useSimState() {
  const sessions = useNexus((s) => s.sessions);
  const dailyLogs = useNexus((s) => s.dailyLogs);
  const tasks = useNexus((s) => s.tasks);
  const habits = useNexus((s) => s.habits);
  const habitRecords = useNexus((s) => s.habitRecords);
  const notes = useNexus((s) => s.notes);
  const coins = useNexus((s) => s.wardrobe.coins);
  const pomoPhase = useIsland((s) => s.pomo.phase);
  const buildMode = useWorldUI((s) => s.buildMode);
  const openBuilding = useWorldUI((s) => s.openBuilding);
  const spentTimber = useSanctuary((s) => s.spentTimber);
  const unlockedTerraces = useSanctuary((s) => s.unlockedTerraces);

  return useMemo(
    () => deriveSimState(
      {
        sessions, dailyLogs, tasks, habits, habitRecords, notes,
        wardrobe: { coins },
      } as unknown as NexusData,
      {
        pomoPhase,
        buildMode,
        openBuilding: openBuilding !== null,
        moving: playerRef.moving,
        timberSpent: spentTimber,
        unlockedTerraces,
      },
    ),
    [sessions, dailyLogs, tasks, habits, habitRecords, notes, coins, pomoPhase, buildMode, openBuilding, spentTimber, unlockedTerraces],
  );
}
