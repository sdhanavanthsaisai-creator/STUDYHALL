'use client';

// ─── App Mode ⇄ Game Mode switcher ────────────────────────────────────────────
// One shared control surface for the dual-mode workspace: a compact pill for the
// topbar (and anywhere else), plus the first-entry Mode Launcher Card that
// introduces the voxel campus. Both write the same `settings.workspaceMode`
// field, so the preference persists, syncs through the cloud snapshot (key-free)
// and both modes keep reading the same stores through the switch.

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Boxes, Gamepad2, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNexus } from '@/lib/nexus/store';
import { clickTone } from '@/lib/nexus/feedback';
import { enterGameModeWithLandscape } from '@/components/nexus/world/useMobileLandscape';

const CARD_SEEN_KEY = 'nexusos-mode-card-seen-v1';

/**
 * Always-visible game button for the top bar (phone + laptop). A bold round
 * 44px gamepad button on phones and a labelled pill from sm up.
 */
export function GameEntryButton({ className = '' }: { className?: string }) {
  const mode = useNexus((s) => s.settings.workspaceMode);
  const setSetting = useNexus((s) => s.setSetting);
  const inGame = mode === 'game';

  const flip = () => {
    clickTone('glass');
    if (inGame) setSetting({ workspaceMode: 'app' });
    else enterGameModeWithLandscape(setSetting);
  };

  return (
    <motion.button
      onClick={flip}
      whileTap={{ scale: 0.93 }}
      transition={{ type: 'spring', stiffness: 400, damping: 25 }}
      className={`flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-foreground px-0 text-xs font-bold text-background shadow-md transition-colors hover:bg-foreground/90 sm:h-10 sm:w-auto sm:px-4 ${className}`}
      aria-label={inGame ? 'Back to App Mode' : 'Play Game Mode (voxel campus)'}
      title={inGame ? 'Back to the classic workspace' : 'Play the StudyCraft voxel campus'}
    >
      {inGame ? <Gamepad2 className="h-5 w-5 sm:h-4 sm:w-4" aria-hidden="true" /> : <Boxes className="h-5 w-5 sm:h-4 sm:w-4" aria-hidden="true" />}
      <span className="hidden sm:inline">{inGame ? 'Back to Study' : 'Play Game'}</span>
    </motion.button>
  );
}

/** Compact one-click pill. Flips the mode instantly; state is shared. */
export function ModeSwitcherPill({ className = '' }: { className?: string }) {
  const mode = useNexus((s) => s.settings.workspaceMode);
  const setSetting = useNexus((s) => s.setSetting);

  const flip = () => {
    clickTone('glass');
    if (mode === 'app') enterGameModeWithLandscape(setSetting);
    else setSetting({ workspaceMode: 'app' });
  };

  return (
    <motion.button
      onClick={flip}
      whileTap={{ scale: 0.94 }}
      transition={{ type: 'spring', stiffness: 400, damping: 25 }}
      className={`glass-chip flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-foreground transition-colors hover:bg-foreground/10 ${className}`}
      aria-label={mode === 'app' ? 'Switch to Game Mode (voxel campus)' : 'Switch back to App Mode'}
      title={mode === 'app' ? 'Enter the StudyCraft campus' : 'Back to the classic workspace'}
    >
      {mode === 'app' ? (
        <>
          <Boxes className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Game Mode</span>
        </>
      ) : (
        <>
          <Gamepad2 className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">App Mode</span>
        </>
      )}
    </motion.button>
  );
}

/**
 * First-entry launcher card (dashboard only, once per device). Introduces the
 * voxel campus without blocking anything — dismiss or dive in.
 */
export function ModeLauncherCard() {
  const setSetting = useNexus((s) => s.setSetting);
  // One-shot read at first client render (this tree never SSRs — NexusApp is
  // dynamically imported with ssr:false), so no effect or storage subscribe
  // is needed; dismissing writes storage and flips local state.
  const [visible, setVisible] = useState(() => {
    try {
      return !window.localStorage.getItem(CARD_SEEN_KEY);
    } catch {
      return false;
    }
  });

  const dismiss = () => {
    try { window.localStorage.setItem(CARD_SEEN_KEY, '1'); } catch { /* ignore */ }
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 260, damping: 26 }}
      className="glass relative overflow-hidden rounded-3xl border border-foreground/10 p-5"
      aria-label="Game Mode launcher"
    >
      <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-foreground/[0.05] blur-2xl" aria-hidden="true" />
      <button
        onClick={dismiss}
        className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
        aria-label="Dismiss the Game Mode card"
      >
        <X className="h-3.5 w-3.5" />
      </button>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-foreground text-background">
          <Boxes className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-black tracking-tight">New: StudyCraft Campus — Game Mode</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Walk a voxel island where every building is your workspace — the clock tower runs your
            pomodoro, the observatory charts your hours, the forge lights up when you clear tasks.
            Same account, same data, one tap back.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="ghost" size="sm" className="rounded-full" onClick={dismiss}>
            Maybe later
          </Button>
          <Button
            size="sm"
            className="gap-1.5 rounded-full"
            onClick={() => {
              clickTone('success');
              dismiss();
              enterGameModeWithLandscape(setSetting);
            }}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Enter the campus
          </Button>
        </div>
      </div>
    </motion.section>
  );
}
