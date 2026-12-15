'use client';

import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Flame, Timer, Command, Database, Leaf, TreePine } from 'lucide-react';
import { useNexus, useUI, useTimerTick } from '@/lib/nexus/store';
import { useCloudSyncState } from './cloud-context';
import { todayKey, dayTotalMinutes, minutesToHM, secondsToClock, computeStreak } from '@/lib/nexus/utils';
import { RollingNumber } from './motion/rolling-number';
import { useSimState } from './world/use-sim';

export default function StatusBar() {
  const syncState = useCloudSyncState();
  // Anything other than an active cloud session (demo, signed out, offline) is
  // stored in this browser only, so the footer must not claim otherwise.
  const cloudLinked = syncState === 'synced' || syncState === 'syncing';
  const profile = useNexus((s) => s.profile);
  const dailyLogs = useNexus((s) => s.dailyLogs);
  const timer = useUI((s) => s.timer);
  const tick = useTimerTick(timer.running);
  const sim = useSimState();

  const todayMinutes = useMemo(() => dayTotalMinutes(dailyLogs[todayKey()]), [dailyLogs]);
  const streak = useMemo(() => computeStreak(dailyLogs).current, [dailyLogs]);
  const elapsed = timer.running || timer.accumulatedMs > 0
    ? Math.floor((timer.running ? (tick - (timer.startedAt ?? tick)) : 0) / 1000) + Math.floor(timer.accumulatedMs / 1000)
    : 0;
  const timerActive = timer.running || timer.accumulatedMs > 0;

  return (
    <footer
      className="glass sticky bottom-0 z-30 hidden h-9 shrink-0 items-center gap-3 overflow-x-auto border-x-0 border-b-0 px-3 pb-[env(safe-area-inset-bottom)] text-[11px] text-muted-foreground no-scrollbar lg:flex md:px-5"
      role="contentinfo"
      aria-label="Study Hall status bar"
    >
      <span className="flex items-center gap-1.5 font-semibold text-foreground/80">
        <Database className="h-3 w-3 text-primary" aria-hidden="true" />
        Study Hall v1.0
      </span>
      <span className="hidden sm:inline">·</span>
      <span className="hidden truncate sm:inline">{profile.name} · {profile.degree} · Sem {profile.semester}</span>

      <span className="mx-auto flex items-center gap-3">
        <span className="flex items-center gap-1" title="Today's logged study time">
          ⏱ Today <b className="font-mono tabular-nums text-foreground/85">{minutesToHM(todayMinutes)}</b>
        </span>
        <span className="hidden items-center gap-1 sm:flex" title="Current streak">
          <Flame className="h-3 w-3 text-foreground" aria-hidden="true" />
          <b className="font-mono tabular-nums text-foreground/85"><RollingNumber value={streak} suffix="d streak" /></b>
        </span>
        <span className="hidden items-center gap-1 md:flex" title="Sanctuary sim: phase, Focus Energy, Harmony, Spirit Timber">
          <Leaf className="h-3 w-3 text-foreground/70" aria-hidden="true" />
          <b className="font-mono tabular-nums text-foreground/85">{sim.clock.phaseLabel}</b>
          <span>· E {sim.needs.focusEnergy} · H {sim.needs.harmony}</span>
          <TreePine className="h-3 w-3 text-emerald-500" aria-hidden="true" />
          <b className="font-mono tabular-nums text-foreground/85">{sim.timber}</b>
        </span>
        {timerActive && (
          <motion.span
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 400, damping: 25 }}
            className="glass-chip flex items-center gap-1 rounded-full px-2 py-0.5 text-foreground"
            title="Focus timer"
          >
            <Timer className={timer.running ? 'h-3 w-3 animate-pulse' : 'h-3 w-3'} aria-hidden="true" />
            <b className="font-mono tabular-nums">{secondsToClock(elapsed)}</b>
            <span className="hidden sm:inline">{timer.running ? 'focus running' : 'paused'}</span>
          </motion.span>
        )}
      </span>

      <span className="hidden items-center gap-2 lg:flex">
        <span className="flex items-center gap-1"><span className="kbd">⌘K</span> palette</span>
        <span className="flex items-center gap-1"><span className="kbd">N</span> new task</span>
        <span className="flex items-center gap-1"><span className="kbd">S</span> timer</span>
        {cloudLinked ? (
          <span className="flex items-center gap-1 text-foreground/80" title="Your workspace syncs to your own account">
            <span className="h-1.5 w-1.5 animate-pulse-glow rounded-full bg-foreground" aria-hidden="true" />
            cloud sync on
          </span>
        ) : (
          <span className="flex items-center gap-1 text-foreground/80" title="Nothing is uploaded — this browser only">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
            local only
          </span>
        )}
        <Command className="h-3 w-3 opacity-40" aria-hidden="true" />
      </span>
    </footer>
  );
}
