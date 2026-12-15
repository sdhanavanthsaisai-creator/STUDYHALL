'use client';

// ─── Sanctuary Sim status ─────────────────────────────────────────────────────
// One readout for both modes: clock + season, Focus Energy, Harmony, level,
// coins, Spirit Timber and the next plot goal. Pure display — the engine owns
// every number.

import { Coins, Hammer, Heart, Leaf, Moon, Snowflake, Sun, Sunrise, Sunset, TreePine, Zap } from 'lucide-react';
import type { SimPhase, SimSeason } from '@/lib/nexus/sim-engine';
import { useSimState } from './use-sim';

const PHASE_ICON: Record<SimPhase, typeof Sun> = {
  morning: Sunrise,
  afternoon: Sun,
  evening: Sunset,
  night: Moon,
};

const SEASON_ICON: Record<SimSeason, typeof Leaf> = {
  spring: Leaf,
  summer: Sun,
  autumn: Leaf,
  winter: Snowflake,
};

function Meter({ label, value, icon: Icon }: { label: string; value: number; icon: typeof Heart }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span className="flex items-center gap-1 text-muted-foreground">
          <Icon className="h-3 w-3" aria-hidden="true" /> {label}
        </span>
        <span className="font-mono font-bold tabular-nums">{value}</span>
      </div>
      <div
        className="mt-1 h-1.5 overflow-hidden rounded-full bg-foreground/10"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
      >
        <div className="h-full rounded-full bg-foreground/70" style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

export default function SimStatus({ variant = 'card' }: { variant?: 'card' | 'hud' }) {
  const sim = useSimState();
  const PhaseIcon = PHASE_ICON[sim.clock.phase];
  const SeasonIcon = SEASON_ICON[sim.clock.season];
  const hud = variant === 'hud';

  return (
    <section
      data-hud
      aria-label="Sanctuary simulation status"
      className={hud
        ? 'glass-strong pointer-events-auto w-[13.5rem] rounded-2xl border border-foreground/12 px-2.5 py-2'
        : 'glass rounded-2xl p-4'}
    >
      <div className="flex items-center justify-between gap-2">
        <p className={`flex items-center gap-1.5 font-semibold ${hud ? 'text-[10px]' : 'text-sm'}`}>
          <PhaseIcon className="h-3.5 w-3.5" aria-hidden="true" />
          {sim.clock.phaseLabel}
          <span className="text-muted-foreground">·</span>
          <SeasonIcon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <span className="text-muted-foreground">{sim.clock.seasonLabel}</span>
        </p>
        <span className="font-mono text-[10px] font-bold tabular-nums text-muted-foreground">
          {sim.clock.clockLabel}
        </span>
      </div>

      <div className={`mt-2 grid gap-2 ${hud ? '' : 'sm:grid-cols-2'}`}>
        <Meter label="Focus Energy" value={sim.needs.focusEnergy} icon={Zap} />
        <Meter label="Harmony" value={sim.needs.harmony} icon={Heart} />
      </div>

      <div className={`mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] ${hud ? '' : 'text-xs'}`}>
        <span className="flex items-center gap-1 font-mono font-bold tabular-nums" title="Focus Coins">
          <Coins className="h-3 w-3 text-amber-500" aria-hidden="true" /> {sim.coins.toLocaleString()}
        </span>
        <span className="flex items-center gap-1 font-mono font-bold tabular-nums" title="Spirit Timber">
          <TreePine className="h-3 w-3 text-emerald-500" aria-hidden="true" /> {sim.timber}
        </span>
        <span className="font-mono font-bold tabular-nums" title="Sim level">
          Lv {sim.progress.level}
        </span>
        <span className="flex items-center gap-1 text-muted-foreground" title="Current activity">
          <Hammer className="h-3 w-3" aria-hidden="true" /> {sim.activityLabel}
        </span>
      </div>

      {!hud && (
        <>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/10" aria-hidden="true">
            <div className="h-full rounded-full bg-foreground/50" style={{ width: `${Math.round(sim.progress.levelProgress * 100)}%` }} />
          </div>
          <p className="mt-1 text-[10px] text-muted-foreground">
            {sim.progress.xp.toLocaleString()} XP · next level at {sim.progress.nextLevelXp.toLocaleString()}
          </p>
          {sim.nextUnlock && (
            <p className="mt-2 rounded-xl border border-foreground/10 px-2 py-1.5 text-[10px] text-muted-foreground">
              <b className="text-foreground">Next plot:</b> {sim.nextUnlock.name} — {sim.nextUnlock.requirement}
              {!sim.nextUnlock.met && ' · keep studying'}
            </p>
          )}
        </>
      )}
    </section>
  );
}
