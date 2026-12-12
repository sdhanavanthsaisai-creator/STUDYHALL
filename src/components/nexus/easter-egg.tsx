'use client';

/**
 * Hidden feature discoveries: the five-tap logo secret, the discovery card and
 * the grand explorer reward.
 *
 * Everything here is free and local. A discovery is written once by the store;
 * this file only reads that state and shows the reward.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  BadgeCheck, CalendarRange, Command, FileBarChart2, Flame, ListChecks, NotebookPen,
  Sparkles, Timer, Trophy, X, type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useNexus, useUI } from '@/lib/nexus/store';
import { EGG_DEFS, EGG_FLAIRS, EGG_GRAND_XP, EGG_TOTAL, EGG_XP, eggById } from '@/lib/nexus/easter-eggs';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { hapticPulse } from '@/lib/nexus/feedback';

export const EGG_ICONS: Record<string, LucideIcon> = {
  flame: Flame,
  'calendar-range': CalendarRange,
  timer: Timer,
  sparkles: Sparkles,
  'notebook-pen': NotebookPen,
  'list-checks': ListChecks,
  chart: FileBarChart2,
  command: Command,
};

const CONFetti_COLORS = ['#FFFFFF', '#C9C9C9', '#F1F1F1'];

/** Taps must land inside this many milliseconds, five in a row. */
const TAP_WINDOW_MS = 1500;
const TAPS_TO_OPEN = 5;

/**
 * Returns an onPointerDown handler for a secret logo. Five quick taps inside
 * the window discover the egg; slower taps only reset the count.
 */
export function useEggTaps(eggId: string | null) {
  const taps = useRef<number[]>([]);
  return useCallback(() => {
    if (!eggId) return;
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < TAP_WINDOW_MS), now];
    if (taps.current.length < TAPS_TO_OPEN) return;
    taps.current = [];
    useNexus.getState().discoverEgg(eggId);
  }, [eggId]);
}

/**
 * Surfaces that take over the screen. The grand reward must not open while one
 * of these is up: it would sit under it and the first outside click would close
 * it, which is exactly what happened with the welcome tour.
 */
const MODAL_SELECTOR = [
  '[data-slot="dialog-content"]',
  '[data-slot="alert-dialog-content"]',
  '[data-slot="sheet-content"]',
  '[data-slot="drawer-content"]',
].join(', ');

function anotherDialogOpen(): boolean {
  if (typeof document === 'undefined') return false;
  // A dialog that is closing keeps its node while the exit animation runs — and
  // in a background tab or a WebView that animation may never finish. Closed
  // state never blocks the reward; only a surface the user can still see does.
  const nodes = document.querySelectorAll<HTMLElement>(MODAL_SELECTOR);
  return Array.from(nodes).some((node) => node.dataset.state !== 'closed');
}

// ─── Discovery card + grand reward ───────────────────────────────────────────
export default function EasterEggHost() {
  const reveal = useUI((s) => s.eggReveal);
  const dismiss = useUI((s) => s.dismissEggReveal);
  const eggs = useNexus((s) => s.easterEggs);
  const confettiEnabled = useNexus((s) => s.settings.confettiEnabled);
  const haptics = useNexus((s) => s.settings.haptics);
  const mode = useEffectiveMotion();

  const found = eggs?.discoveredIds.length ?? 0;
  const def = eggById(reveal?.id);
  const grand = Boolean(reveal?.grand);

  // The reveal id the grand card is allowed to open for. Tying it to the id
  // means a new discovery resets the wait without a setState in an effect.
  const [grandReadyFor, setGrandReadyFor] = useState<string | null>(null);
  const grandVisible = grand && grandReadyFor === reveal?.id;

  // The last egg is often found inside a dialog or under the welcome tour. The
  // reward waits — quietly, with no timer of its own — until the screen is
  // clear, then opens on top of nothing.
  useEffect(() => {
    if (!reveal?.grand) return;
    let cancelled = false;
    let timer: number | undefined;
    const wait = () => {
      if (cancelled) return;
      if (!anotherDialogOpen()) {
        setGrandReadyFor(reveal.id);
        return;
      }
      timer = window.setTimeout(wait, 250);
    };
    // One frame of slack: a dialog that just closed is still in the DOM while
    // this render commits.
    timer = window.setTimeout(wait, 120);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [reveal]);

  // Sound-free celebration: a haptic signature and one confetti burst. The card
  // closes itself; the grand reward waits for the user, and never fires its
  // celebration behind another dialog.
  useEffect(() => {
    if (!reveal) return;
    if (grand && !grandVisible) return;
    if (haptics) hapticPulse(grand ? 'milestone' : 'celebrate');
    if (confettiEnabled && mode === 'full') {
      void confetti({ particleCount: grand ? 220 : 90, spread: grand ? 110 : 80, origin: { y: 0.7 }, colors: CONFetti_COLORS, disableForReducedMotion: true });
    }
    if (grand) return;
    const id = window.setTimeout(() => dismiss(), 6000);
    return () => window.clearTimeout(id);
  }, [reveal, grand, grandVisible, haptics, confettiEnabled, mode, dismiss]);

  if (!reveal || !def) return null;

  // Grand reward still waiting for the screen to clear: show nothing yet.
  if (grand && !grandVisible) return null;

  if (grand) {
    return (
      <Dialog open onOpenChange={(o) => !o && dismiss()}>
        <DialogContent className="slim-scroll max-h-[85vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-primary" aria-hidden="true" />
              Nexus Grand Explorer
            </DialogTitle>
            <DialogDescription>
              You found all {EGG_TOTAL} hidden secrets. That is every corner of Study Hall explored.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col items-center gap-2 rounded-2xl border border-border/60 bg-muted/30 px-4 py-6 text-center">
            <span data-flair="gold" className="flex h-16 w-16 items-center justify-center rounded-2xl bg-foreground text-background">
              <BadgeCheck className="h-8 w-8" aria-hidden="true" />
            </span>
            <p className="mt-1 text-sm font-semibold">Founder&rsquo;s Golden Badge</p>
            <p className="text-xs text-muted-foreground">
              A permanent frame on your streak pill, plus {EGG_GRAND_XP} bonus XP.
            </p>
            <p className="font-mono text-xs text-muted-foreground">{eggs.xp} Explorer XP</p>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium">Wear a frame</p>
            <div className="flex flex-wrap gap-1.5">
              {EGG_FLAIRS.filter((f) => f.id !== 'none').map((f) => (
                <button
                  key={f.id}
                  type="button"
                  data-flair={f.id}
                  onClick={() => useNexus.getState().setEquippedFlair(f.id)}
                  aria-pressed={eggs.equippedFlair === f.id}
                  className="rounded-lg border border-border/60 px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-muted/50 aria-pressed:bg-muted"
                >
                  {f.label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">Change it any time in Settings → Explorer.</p>
          </div>

          <Button className="w-full rounded-xl" onClick={dismiss}>Continue exploring</Button>
        </DialogContent>
      </Dialog>
    );
  }

  const Icon = EGG_ICONS[def.icon] ?? Sparkles;
  const progress = Math.round((found / EGG_TOTAL) * 100);

  return (
    <AnimatePresence>
      <motion.div
        key={def.id}
        role="status"
        aria-live="polite"
        initial={mode === 'full' ? { opacity: 0, y: 18, scale: 0.96 } : { opacity: 0 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10 }}
        transition={{ type: 'spring', stiffness: 320, damping: 26 }}
        className="glass pointer-events-auto fixed bottom-20 left-4 right-4 z-[65] rounded-2xl p-3.5 shadow-lg sm:bottom-6 sm:left-auto sm:right-6 sm:w-[21rem]"
      >
        <div className="flex items-start gap-3">
          <span data-flair="gold" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Secret found · {def.feature}</p>
            <p className="text-sm font-semibold tracking-tight">{def.title}</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">+{EGG_XP} Explorer XP</p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss discovery"
            className="-mr-1 -mt-1 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-2.5">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>{found} / {EGG_TOTAL} hidden secrets found</span>
            <span className="font-mono">{eggs.xp} XP</span>
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-foreground/70 transition-all duration-700" style={{ width: `${progress}%` }} />
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

/** Title of a secret, for checklists that must not reveal unfound ones. */
export const eggTitles = EGG_DEFS.map((e) => e.title);
