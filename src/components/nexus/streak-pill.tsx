'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Flame } from 'lucide-react';
import { motion } from 'framer-motion';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { hapticPulse } from '@/lib/nexus/feedback';
import { useNexus } from '@/lib/nexus/store';
import { ringProgress, streakTier, type StreakTier } from '@/lib/nexus/streak';
import { useStreakTick } from './motion/use-streak-tick';
import { RollingNumber } from './motion/rolling-number';

const FLAME_SCALE: Record<StreakTier, number> = { spark: 1, steady: 1.08, blaze: 1.16 };
const EMBERS: Record<StreakTier, number> = { spark: 0, steady: 3, blaze: 5 };

const RING_RADIUS = 8.4;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
/** How long a tap's little burst stays mounted. Shorter than a real tick. */
const TAP_MS = 1400;

/**
 * The streak chip.
 *
 * `primary` (top bar) owns the celebration: growing flame, closing ring, rolling
 * digits and a few embers. `mirror` (dashboard) shares the same tick but shows
 * only the number and the ring — never a second burst or particle.
 *
 * A tap on the top-bar pill plays the same flame pop and embers, so touching it
 * gives an answer. That is feedback only: it changes no number and no data.
 */
export default function StreakPill({
  count,
  todayMinutes,
  variant = 'primary',
  onOpen,
  expanded,
}: {
  count: number;
  todayMinutes: number;
  variant?: 'primary' | 'mirror';
  /** Opens the streak bubble on the chip that was tapped. Without it the chip
      is a plain, non-focusable chip. */
  onOpen?: (chip: HTMLButtonElement) => void;
  expanded?: boolean;
}) {
  const mode = useEffectiveMotion();
  const haptics = useNexus((s) => s.settings.haptics);
  const flair = useNexus((s) => s.easterEggs.equippedFlair);
  const tier = streakTier(count);
  const progress = ringProgress(todayMinutes);
  // The tick we animate, or null. Only the top bar celebrates, and only at full
  // motion, so the dashboard mirror can never fire a second burst.
  const tick = useStreakTick();

  // A tap is a local, private burst: its own counter, its own timer, no bus.
  const [tap, setTap] = useState<{ seq: number; milestone: number | null } | null>(null);
  const tapSeq = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onTap = useCallback(() => {
    if (variant !== 'primary' || mode === 'off') return;
    if (haptics) hapticPulse('tap');
    tapSeq.current += 1;
    setTap({ seq: tapSeq.current, milestone: null });
    if (tapTimer.current) clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => setTap(null), TAP_MS);
  }, [mode, variant, haptics]);
  useEffect(() => () => {
    if (tapTimer.current) clearTimeout(tapTimer.current);
  }, []);

  const burst = variant === 'primary' && mode === 'full' ? (tick ?? tap) : null;

  return (
    <motion.button
      type="button"
      data-flair={flair === 'none' ? undefined : flair}
      data-streak-trigger=""
      className="glass-chip relative flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-foreground transition-shadow duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 data-[flair]:shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]"
      title={`Current study streak · ${Math.round(progress * 100)}% of today's 30-minute goal`}
      onClick={(event) => onOpen?.(event.currentTarget)}
      tabIndex={onOpen ? 0 : -1}
      aria-haspopup={onOpen ? 'dialog' : undefined}
      aria-expanded={onOpen ? Boolean(expanded) : undefined}
      aria-label={onOpen ? `Streak: ${count} days. ${expanded ? 'Close' : 'Open'} streak details` : `${count} day streak`}
      onPointerDown={onTap}
      whileHover={onOpen && mode !== 'off' ? { scale: 1.03 } : undefined}
      whileTap={mode === 'off' ? undefined : { scale: 0.94 }}
      transition={{ type: 'spring', stiffness: 500, damping: 30 }}
    >
      <span className="relative flex h-[18px] w-[18px] shrink-0 items-center justify-center">
        <svg viewBox="0 0 20 20" className="absolute inset-0 -rotate-90" aria-hidden="true">
          <circle cx="10" cy="10" r={RING_RADIUS} fill="none" stroke="currentColor" strokeOpacity={0.16} strokeWidth={1.6} />
          <circle
            cx="10"
            cy="10"
            r={RING_RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={RING_CIRCUMFERENCE * (1 - progress)}
            style={{ transition: burst ? 'stroke-dashoffset 700ms cubic-bezier(0.22,1,0.36,1)' : 'none' }}
          />
        </svg>
        <motion.span
          // Remount per burst, so two quick taps both play.
          key={burst ? `flame-${burst.seq}` : 'flame-idle'}
          className="relative z-10"
          animate={
            burst
              ? { scale: [1, 1.35, 1.12, 1], rotate: [0, -6, 4, 0], opacity: 1 }
              : { scale: FLAME_SCALE[tier], rotate: 0, opacity: progress >= 1 ? 1 : 0.72 }
          }
          transition={
            burst
              ? { duration: 0.9, ease: 'easeOut' }
              : { duration: mode === 'off' ? 0 : 0.3, ease: 'easeOut' }
          }
        >
          <Flame className="h-3.5 w-3.5" aria-hidden="true" />
        </motion.span>

        {burst && EMBERS[tier] > 0 &&
          Array.from({ length: EMBERS[tier] }, (_, i) => (
            <span
              key={`${burst.seq}-${i}`}
              className="nxs-ember"
              style={{ '--nxs-x': `${(i - (EMBERS[tier] - 1) / 2) * 3}px`, animationDelay: `${i * 110}ms` } as CSSProperties}
              aria-hidden="true"
            />
          ))}
        {burst?.milestone != null && <span key={`mn-${burst.seq}`} className="nxs-streak-ring" aria-hidden="true" />}
      </span>

      <span className="flex items-baseline gap-0.5 leading-none">
        <RollingNumber value={count} className="leading-none font-mono tabular-nums" label={`${count} day streak`} />
        <span className="text-[10px] font-medium leading-none text-muted-foreground" aria-hidden="true">d</span>
      </span>
    </motion.button>
  );
}
