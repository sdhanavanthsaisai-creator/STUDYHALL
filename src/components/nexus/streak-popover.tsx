'use client';

/**
 * The fire chip in the header and the bubble it opens.
 *
 * The chip owns the existing streak animation (flame, ring, rolling digits).
 * Tapping it opens a glass bubble with the streak story: today's status, the
 * last seven days, two future streak modes, and a way to help the build.
 *
 * The bubble is positioned inside the header, right-aligned and width-clamped
 * to the viewport, so it never leaves the screen on a 320 px phone.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Flame, MessageCircleQuestion, Users } from 'lucide-react';
import { useNexus } from '@/lib/nexus/store';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { addDays, computeStreak, dateKey, dayTotalMinutes, eachDayKeys, todayKey } from '@/lib/nexus/utils';
import { STREAK_MIN_MINUTES } from '@/lib/nexus/streak';
import { hapticPulse } from '@/lib/nexus/feedback';
import { useStreakUI } from '@/lib/nexus/streak-ui';
import StreakPill from './streak-pill';
import { openSupporterHub } from './donate-dialog';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** Bubble spring: quick, slightly bouncy, never rubbery. */
const POP = { type: 'spring', stiffness: 380, damping: 26, mass: 0.7 } as const;
const FADE = { duration: 0.15, ease: 'easeOut' } as const;

function hasOpenDialog(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.querySelector('[data-slot="dialog-content"], [data-slot="alert-dialog-content"]'));
}

/** One day bubble: done, today, or empty. */
function DayBubble({
  label, done, today, minutes, index, motion: mode,
}: {
  label: string;
  done: boolean;
  today: boolean;
  minutes: number;
  index: number;
  motion: 'full' | 'calm' | 'off';
}) {
  return (
    <motion.li
      initial={mode === 'full' ? { opacity: 0, scale: 0.8, y: 4 } : false}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={mode === 'full' ? { ...POP, delay: 0.04 + index * 0.03 } : FADE}
      className="flex flex-1 flex-col items-center gap-1"
    >
      <span
        className={[
          'flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-semibold transition-colors',
          done
            ? 'bg-[var(--nxs-fire-bg)] text-[color:var(--nxs-fire)] shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_0_14px_rgba(255,140,40,0.25)]'
            : 'bg-foreground/[0.06] text-muted-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]',
          today && 'ring-1 ring-[color:var(--nxs-fire)] ring-offset-2 ring-offset-background',
        ].join(' ')}
        title={`${label} · ${minutes} min`}
        aria-label={`${label}: ${done ? `${minutes} focused minutes, streak kept` : 'no streak activity'}`}
      >
        {done ? <Flame className="h-3.5 w-3.5" aria-hidden="true" /> : label}
      </span>
      <span className="text-[9px] font-medium uppercase tracking-wider text-muted-foreground" aria-hidden="true">
        {label}
      </span>
    </motion.li>
  );
}

function SoonCard({
  icon, title, text, index, mode,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  index: number;
  mode: 'full' | 'calm' | 'off';
}) {
  return (
    <motion.div
      initial={mode === 'full' ? { opacity: 0, y: 6, scale: 0.97 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={mode === 'full' ? { ...POP, delay: 0.16 + index * 0.04 } : FADE}
      className="rounded-2xl border border-border/60 bg-foreground/[0.04] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
    >
      <div className="flex items-start gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.07] text-foreground/85">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="text-xs font-semibold">{title}</p>
            <span className="rounded-full border border-border/70 bg-foreground/[0.05] px-1.5 py-[1px] font-mono text-[8px] uppercase tracking-[0.14em] text-muted-foreground">
              Soon
            </span>
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{text}</p>
        </div>
      </div>
    </motion.div>
  );
}

export default function StreakPopover() {
  const dailyLogs = useNexus((s) => s.dailyLogs);
  const haptics = useNexus((s) => s.settings.haptics);
  const mode = useEffectiveMotion();

  // Shared with the greeting-header pill, so both chips open this one bubble,
  // and the chip that opened it is the one the bubble is anchored to.
  const open = useStreakUI((s) => s.open);
  const trigger = useStreakUI((s) => s.trigger);
  const toggleFrom = useStreakUI((s) => s.toggleFrom);
  const close = useStreakUI((s) => s.close);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // The bubble is fixed and drawn in a portal, so a clipping card cannot cut it
  // off. The chip is part of the placement, so a bubble placed for one chip is
  // never shown at the other chip's box for a frame.
  const [pos, setPos] = useState<
    { top: number; left: number; width: number; maxHeight: number; chip: HTMLElement } | null
  >(null);

  const streak = useMemo(() => computeStreak(dailyLogs), [dailyLogs]);
  const todayMinutes = dayTotalMinutes(dailyLogs[todayKey()]);
  const todayDone = todayMinutes >= STREAK_MIN_MINUTES;

  const week = useMemo(() => {
    const now = new Date();
    return eachDayKeys(addDays(now, -6), now).map((key) => ({
      key,
      label: WEEKDAYS[new Date(`${key}T00:00:00`).getDay()],
      done: dayTotalMinutes(dailyLogs[key]) >= STREAK_MIN_MINUTES,
      minutes: dayTotalMinutes(dailyLogs[key]),
      today: key === dateKey(now),
    }));
  }, [dailyLogs]);

  const toggle = useCallback((chip: HTMLButtonElement) => {
    if (haptics) hapticPulse('tap');
    toggleFrom(chip);
  }, [haptics, toggleFrom]);

  // Follow the chip: place the bubble under it, or above when the phone has no
  // room below. A scroll or a resize moves it with the chip, and a chip that has
  // left the page (another module) closes the bubble instead of stranding it.
  useEffect(() => {
    if (!open || !trigger) return;
    let frame = 0;

    const place = () => {
      frame = 0;
      if (!trigger.isConnected) {
        close();
        return;
      }
      const rect = trigger.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(320, vw - 24);
      const left = Math.min(Math.max(rect.right - width, 12), Math.max(12, vw - width - 12));
      const below = vh - rect.bottom - 20;
      const above = rect.top - 20;
      const wanted = panelRef.current?.offsetHeight ?? 400;
      const top = below < Math.min(wanted, 280) && above > below
        ? Math.max(12, rect.top - 8 - Math.min(wanted, above))
        : rect.bottom + 8;
      setPos({ top, left, width, maxHeight: Math.max(160, vh - top - 12), chip: trigger });
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };

    place();
    // A second pass after the bubble has measured itself, to flip it up when it
    // does not fit below the chip.
    const settle = requestAnimationFrame(place);
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(settle);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [open, trigger, close]);

  // Outside press closes the bubble. A press on any streak chip is the toggle,
  // including the greeting-header pill, and a press inside the bubble is a use.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (panelRef.current?.contains(event.target as Node)) return;
      if (event.target instanceof Element && event.target.closest('[data-streak-trigger]')) return;
      close();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open, close]);

  // Escape closes it, unless a real dialog is on top and should get the key.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (hasOpenDialog()) return;
      close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  const fuel = () => {
    close();
    openSupporterHub();
  };

  return (
    <div className="relative flex shrink-0">
      <StreakPill count={streak.current} todayMinutes={todayMinutes} onOpen={toggle} expanded={open} />

      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {open && pos && pos.chip === trigger && (
            <motion.div
              ref={panelRef}
              role="dialog"
              aria-label="Streak details"
              initial={mode === 'full' ? { opacity: 0, scale: 0.92, y: 6 } : { opacity: 0 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={mode === 'full' ? { opacity: 0, scale: 0.95, y: 4, transition: FADE } : { opacity: 0, transition: FADE }}
              transition={mode === 'full' ? POP : FADE}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                width: pos.width,
                maxHeight: pos.maxHeight,
                transformOrigin: pos.left < window.innerWidth / 2 ? 'top left' : 'top right',
              }}
              className="z-[60] overflow-y-auto overscroll-contain rounded-[26px] border border-border/60 bg-background/95 p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_24px_50px_-24px_rgba(0,0,0,0.75)] backdrop-blur-2xl slim-scroll"
            >
            {/* Hero */}
            <div className="flex flex-col items-center pb-1 text-center">
              <motion.span
                initial={mode === 'full' ? { scale: 0.6, opacity: 0 } : false}
                animate={{ scale: 1, opacity: 1 }}
                transition={mode === 'full' ? { ...POP, delay: 0.02 } : FADE}
                className="relative flex h-12 w-12 items-center justify-center rounded-full bg-[var(--nxs-fire-bg)] text-[color:var(--nxs-fire)] shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_0_24px_rgba(255,140,40,0.35)]"
              >
                <Flame className="h-6 w-6" aria-hidden="true" />
                {mode === 'full' && (
                  <motion.span
                    className="absolute inset-0 rounded-full ring-1 ring-[color:var(--nxs-fire)]"
                    animate={{ opacity: [0.7, 0.15, 0.7], scale: [1, 1.12, 1] }}
                    transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
                    aria-hidden="true"
                  />
                )}
              </motion.span>
              <p className="mt-2 text-base font-semibold tracking-tight">{streak.current} Day Streak</p>
              <div className="mt-1.5 flex flex-wrap items-center justify-center gap-1.5">
                <span className="rounded-full border border-border/70 bg-foreground/[0.05] px-2 py-[3px] font-mono text-[10px] tabular-nums text-muted-foreground">
                  Best: {streak.best}d
                </span>
                <span
                  className={[
                    'rounded-full px-2 py-[3px] text-[10px] font-medium',
                    todayDone
                      ? 'bg-[var(--nxs-fire-bg)] text-[color:var(--nxs-fire-ink)]'
                      : 'border border-border/70 bg-foreground/[0.04] text-muted-foreground',
                  ].join(' ')}
                >
                  {todayDone
                    ? 'Streak active today'
                    : `${Math.ceil(STREAK_MIN_MINUTES - todayMinutes)} min left to ignite today`}
                </span>
              </div>
            </div>

            {/* Last seven days */}
            <ul className="mt-3 flex items-start gap-1" aria-label="Last seven days">
              {week.map((day, i) => (
                <DayBubble
                  key={day.key}
                  label={day.label}
                  done={day.done}
                  today={day.today}
                  minutes={day.minutes}
                  index={i}
                  motion={mode}
                />
              ))}
            </ul>

            {/* Coming streak modes */}
            <div className="mt-3 space-y-1.5">
              <SoonCard
                icon={<Users className="h-3.5 w-3.5" aria-hidden="true" />}
                title="Friend streak"
                text="Pair up with a study buddy and keep a shared daily streak alive."
                index={0}
                mode={mode}
              />
              <SoonCard
                icon={<MessageCircleQuestion className="h-3.5 w-3.5" aria-hidden="true" />}
                title="Community doubt streak"
                text="Solve one peer doubt a day to build a Helper streak and unlock badges."
                index={1}
                mode={mode}
              />
            </div>

            <motion.button
              type="button"
              onClick={fuel}
              whileTap={mode === 'off' ? undefined : { scale: 0.96 }}
              transition={POP}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full bg-foreground px-4 py-2.5 text-xs font-semibold text-background shadow-[inset_0_1px_0_rgba(255,255,255,0.25)] transition-transform hover:scale-[1.01] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              Fuel faster build
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </motion.button>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}
