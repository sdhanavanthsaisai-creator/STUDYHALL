'use client';

// ─── Building proximity prompt ────────────────────────────────────────────────
// One slim frosted pill that appears when the player is within 5 m of a
// building door (leaves at 5.6 m, see nearestBuilding in world-layout). It shows
// the building's app topic and one Open button that launches that topic at once,
// before walking inside. Touch devices get a plain "Open" button; desktop gets
// the [E] hint.

import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3, CalendarDays, CheckSquare, FileText, Music2, Shirt, Sparkles, Timer,
  type LucideIcon,
} from 'lucide-react';
import type { BuildingId } from '@/lib/nexus/campus-evolution';
import { clickTone } from '@/lib/nexus/feedback';
import { haptics } from '@/lib/nexus/haptics';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { interactBuilding, useWorldUI } from './world-store';
import { useIsTouchDevice } from './useMobileLandscape';
import { seatById } from './seat-layout';

/** App topic each shrine opens from its front steps. */
export const BUILDING_TOPICS: Record<BuildingId, { label: string; icon: LucideIcon }> = {
  tower: { label: 'Focus Timer', icon: Timer },
  observatory: { label: 'Analytics', icon: BarChart3 },
  sanctum: { label: 'AI Tutor', icon: Sparkles },
  guildhall: { label: 'Timetable', icon: CalendarDays },
  workshop: { label: 'Tasks', icon: CheckSquare },
  vault: { label: 'Notes', icon: FileText },
  pavilion: { label: 'Break Lounge', icon: Music2 },
  boutique: { label: 'Style Boutique', icon: Shirt },
};

export default function BuildingProximityPrompt() {
  const nearBuilding = useWorldUI((s) => s.nearBuilding);
  const seatedSeatId = useWorldUI((s) => s.seatedSeatId);
  const blocked = useWorldUI(
    (s) => s.openBuilding !== null || s.mapOpen || s.focusPickerOpen || s.settingsPanel !== null
      || s.shopOpen || s.inviteOpen || s.buildMode || s.hudHidden || s.hangoutOpen,
  );
  const isTouch = useIsTouchDevice();
  const motionLevel = useEffectiveMotion();
  // While seated inside a building, keep that building's topic one tap away.
  const seatedBuilding = seatById(seatedSeatId)?.building ?? null;
  const building = seatedBuilding ?? nearBuilding;
  const topic = building ? BUILDING_TOPICS[building] : null;
  const Icon = topic?.icon;

  const open = () => {
    if (!building) return;
    interactBuilding(building);
    haptics.tap();
    clickTone('wood');
  };

  const calm = motionLevel === 'off';

  return (
    <AnimatePresence>
      {building && topic && Icon && !blocked && (
        <motion.div
          key={building}
          data-testid="building-proximity-prompt"
          data-building={building}
          initial={calm ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={calm ? undefined : { opacity: 0, y: 8 }}
          transition={{ duration: 0.18 }}
          className="glass-strong pointer-events-auto fixed bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] left-1/2 z-30 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-foreground/12 py-1 pl-3.5 pr-1 shadow-2xl"
        >
          <Icon className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-300" aria-hidden="true" />
          <span className="truncate text-xs font-semibold" data-testid="proximity-topic">
            {topic.label}
          </span>
          <button
            type="button"
            data-testid="proximity-open-btn"
            onClick={open}
            className="ml-1 inline-flex h-11 min-w-[4.5rem] shrink-0 items-center justify-center gap-1.5 rounded-full bg-foreground px-4 text-xs font-bold text-background transition-transform active:scale-95"
            aria-label={`Open ${topic.label}`}
          >
            Open
            {!isTouch && !seatedBuilding && <span className="kbd ml-0.5">E</span>}
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
