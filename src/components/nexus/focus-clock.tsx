'use client';

// ─── Focus clock ─────────────────────────────────────────────────────────────
// A hand-drawn SVG dial that sits behind the timer digits. Everything is ink
// (currentColor at four alphas), so it inherits all four themes. The sweep is a
// derived transform from elapsed seconds — there is no animation loop, and
// reduced motion simply removes the one-second easing.

import { cn } from '@/lib/utils';
import type { ClockStyle } from '@/lib/nexus/types';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';

const SIZE = 320;
const C = SIZE / 2;

// Dial furniture is static, so it is built once at module load. Rebuilding these
// ~130 nodes on every one-second timer tick was pure waste.
const BEZEL_TICKS = Array.from({ length: 60 }, (_, i) => {
  const major = i % 5 === 0;
  const angle = (i * 6 * Math.PI) / 180;
  const outer = 148;
  const inner = major ? 136 : 142;
  return {
    x1: C + Math.cos(angle) * outer, y1: C + Math.sin(angle) * outer,
    x2: C + Math.cos(angle) * inner, y2: C + Math.sin(angle) * inner,
    opacity: major ? 0.32 : 0.14,
    width: major ? 1.4 : 1,
  };
});

const MICRO_TICKS = Array.from({ length: 72 }, (_, i) => {
  const angle = (i * 5 * Math.PI) / 180;
  return {
    x1: C + Math.cos(angle) * 108, y1: C + Math.sin(angle) * 108,
    x2: C + Math.cos(angle) * 103, y2: C + Math.sin(angle) * 103,
    opacity: i % 6 === 0 ? 0.3 : 0.12,
  };
});

export default function FocusClock({
  elapsedSeconds,
  referenceMinutes = 50,
  running,
  paused,
  style = 'bezel',
  className,
}: {
  elapsedSeconds: number;
  referenceMinutes?: number;
  running: boolean;
  paused: boolean;
  style?: ClockStyle;
  className?: string;
}) {
  // One source of truth: the app level, already capped by the OS preference.
  const mode = useEffectiveMotion();
  const reduced = mode === 'off';
  const live = mode === 'full' && running && !paused;

  const total = Math.max(1, referenceMinutes * 60);
  const progress = Math.min(1, elapsedSeconds / total);
  const arcRadius = 136;
  const circumference = 2 * Math.PI * arcRadius;
  const sweep = ((elapsedSeconds % total) / total) * 360;
  const minimal = style === 'minimal';

  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className={cn('h-full w-full', className)}
      aria-hidden="true"
      focusable="false"
    >
      {/* ambient halo — breathes only while the block is live */}
      <circle
        cx={C}
        cy={C}
        r={156}
        fill="url(#focus-halo)"
        opacity={running ? 0.9 : 0.55}
        className={cn(live && 'nxs-dial-breathe')}
      />

      {/* outer bezel */}
      {!minimal && (
        <>
          <circle cx={C} cy={C} r={152} fill="none" stroke="currentColor" strokeOpacity={0.14} strokeWidth={1} />
          <circle cx={C} cy={C} r={118} fill="none" stroke="currentColor" strokeOpacity={0.08} strokeWidth={1} />
          {BEZEL_TICKS.map((t, i) => (
            <line
              key={i}
              x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2}
              stroke="currentColor"
              strokeOpacity={t.opacity}
              strokeWidth={t.width}
              strokeLinecap="round"
            />
          ))}
        </>
      )}

      {/* progress arc */}
      <circle
        cx={C}
        cy={C}
        r={arcRadius}
        fill="none"
        stroke="currentColor"
        strokeOpacity={paused ? 0.22 : 0.1}
        strokeWidth={4}
      />
      <circle
        cx={C}
        cy={C}
        r={arcRadius}
        fill="none"
        stroke="currentColor"
        strokeWidth={4}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - progress)}
        strokeOpacity={paused ? 0.45 : 0.95}
        transform={`rotate(-90 ${C} ${C})`}
        style={{ transition: reduced ? 'none' : 'stroke-dashoffset 900ms linear, stroke-opacity 300ms ease' }}
      />

      {/* inner micro-tick ring, counter-rotating with the sweep */}
      {!minimal && (
        <g
          transform={`rotate(${-sweep * 0.35} ${C} ${C})`}
          style={{ transition: reduced ? 'none' : 'transform 1s linear' }}
          opacity={0.5}
        >
          {MICRO_TICKS.map((t, i) => (
            <line
              key={i}
              x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2}
              stroke="currentColor"
              strokeOpacity={t.opacity}
              strokeWidth={1}
            />
          ))}
        </g>
      )}

      {/* sweep hand */}
      <g
        transform={`rotate(${sweep} ${C} ${C})`}
        style={{ transition: reduced ? 'none' : 'transform 1s linear' }}
        opacity={running ? 1 : 0.45}
      >
        <line x1={C} y1={C} x2={C + 122} y2={C} stroke="currentColor" strokeOpacity={0.85} strokeWidth={2} strokeLinecap="round" />
        <line x1={C} y1={C} x2={C + 96} y2={C} stroke="currentColor" strokeOpacity={0.2} strokeWidth={8} strokeLinecap="round" />
      </g>

      {/* crosshair + hub */}
      {!minimal && (
        <>
          <line x1={C} y1={C - 12} x2={C} y2={C + 12} stroke="currentColor" strokeOpacity={0.18} strokeWidth={1} />
          <line x1={C - 12} y1={C} x2={C + 12} y2={C} stroke="currentColor" strokeOpacity={0.18} strokeWidth={1} />
        </>
      )}
      <circle cx={C} cy={C} r={3} fill="currentColor" fillOpacity={0.9} />

      <defs>
        <radialGradient id="focus-halo" cx="50%" cy="50%" r="50%">
          <stop offset="55%" stopColor="currentColor" stopOpacity="0" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.06" />
        </radialGradient>
      </defs>
    </svg>
  );
}
