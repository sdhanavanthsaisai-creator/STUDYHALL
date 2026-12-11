'use client';

import type { CSSProperties } from 'react';
import { Flame } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { ringProgress, streakTier, type StreakTier } from '@/lib/nexus/streak';
import { useStreakTick } from './motion/use-streak-tick';
import { RollingNumber } from './motion/rolling-number';

const FLAME_SCALE: Record<StreakTier, number> = { spark: 1, steady: 1.08, blaze: 1.16 };
const EMBERS: Record<StreakTier, number> = { spark: 0, steady: 3, blaze: 5 };

const RING_RADIUS = 8.4;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * The streak chip.
 *
 * `primary` (top bar) owns the celebration: growing flame, closing ring, rolling
 * digits and a few embers. `mirror` (dashboard) subscribes to the same tick and
 * only updates its number and ring — never a second flame burst or particle.
 */
export default function StreakPill({
  count,
  todayMinutes,
  variant = 'primary',
  className,
}: {
  count: number;
  todayMinutes: number;
  variant?: 'primary' | 'mirror';
  className?: string;
}) {
  const mode = useEffectiveMotion();
  const tick = useStreakTick();
  const tier = streakTier(count);
  const progress = ringProgress(todayMinutes);
  const loud = variant === 'primary' && mode === 'full';
  const active = loud && tick !== null;
  const milestone = active ? tick?.milestone ?? null : null;

  return (
    <div
      className={cn(
        'glass-chip relative flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-foreground',
        className,
      )}
      title={`Current study streak · ${Math.round(progress * 100)}% of today's 30-minute goal`}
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
            style={{ transition: loud ? 'stroke-dashoffset 700ms cubic-bezier(0.22,1,0.36,1)' : 'none' }}
          />
        </svg>
        <motion.span
          className="relative z-10"
          animate={
            active
              ? { scale: [1, 1.35, 1.12, 1], rotate: [0, -6, 4, 0], opacity: 1 }
              : { scale: FLAME_SCALE[tier], rotate: 0, opacity: progress >= 1 ? 1 : 0.72 }
          }
          transition={
            active
              ? { duration: 0.9, ease: 'easeOut' }
              : { duration: mode === 'off' ? 0 : 0.3, ease: 'easeOut' }
          }
        >
          <Flame className="h-3.5 w-3.5" aria-hidden="true" />
        </motion.span>

        {active && EMBERS[tier] > 0 &&
          Array.from({ length: EMBERS[tier] }, (_, i) => (
            <span
              key={`${tick.seq}-${i}`}
              className="nxs-ember"
              style={{ '--nxs-x': `${(i - (EMBERS[tier] - 1) / 2) * 3}px`, animationDelay: `${i * 110}ms` } as CSSProperties}
              aria-hidden="true"
            />
          ))}
        {milestone !== null && <span key={`mn-${tick?.seq}`} className="nxs-streak-ring" aria-hidden="true" />}
      </span>

      <span className="flex items-baseline gap-0.5 leading-none">
        <RollingNumber value={count} className="leading-none" label={`${count} day streak`} />
        <span className="text-[10px] font-medium leading-none text-muted-foreground" aria-hidden="true">d</span>
      </span>
    </div>
  );
}
