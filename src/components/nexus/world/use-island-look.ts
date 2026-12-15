'use client';

// ─── Live island look hook ────────────────────────────────────────────────────
// Reads the sim clock (season + phase + lantern glow) and refreshes when the
// season or time phase changes. The 30s poll is tiny and skips re-renders when
// nothing changed, so the canvas does not re-render every tick.

import { useEffect, useState } from 'react';
import { islandLookForDate, type IslandLook } from './island-look';

function sameLook(a: IslandLook, b: IslandLook): boolean {
  return a.season === b.season && a.phase === b.phase && a.lanternGlow === b.lanternGlow;
}

export function useIslandLook(): IslandLook {
  const [look, setLook] = useState<IslandLook>(() => islandLookForDate(new Date()));

  useEffect(() => {
    const refresh = () => {
      const next = islandLookForDate(new Date());
      setLook((prev) => (sameLook(prev, next) ? prev : next));
    };
    const id = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  return look;
}
