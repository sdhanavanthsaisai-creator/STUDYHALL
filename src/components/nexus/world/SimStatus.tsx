'use client';

// ─── Sanctuary Sim status ─────────────────────────────────────────────────────
// One readout for both modes: clock + season, Focus Energy, Harmony, level,
// coins, Spirit Timber and the next plot goal. Pure display — the engine owns
// every number.

import { ChevronDown, ChevronUp, Coins, Hammer, Heart, Leaf, Moon, Snowflake, Sparkles, Sun, Sunrise, Sunset, TreePine, Zap } from 'lucide-react';
import type { SimPhase, SimSeason } from '@/lib/nexus/sim-engine';
import { clickTone } from '@/lib/nexus/feedback';
import { useSimState } from './use-sim';
import { useWorldUI } from './world-store';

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

export default function SimStatus({ variant = 'card', collapsed = false, onToggle }: { variant?: 'card' | 'hud'; collapsed?: boolean; onToggle?: () => void }) {
  const sim = useSimState();
  const shaderMode = useWorldUI((s) => s.shader);
  const setShader = useWorldUI((s) => s.setShader);
  const realisticShader = shaderMode === 'realistic';
  const PhaseIcon = PHASE_ICON[sim.clock.phase];
  const SeasonIcon = SEASON_ICON[sim.clock.season];
  const hud = variant === 'hud';

  return (
    <section
      data-hud
      aria-label="Sanctuary simulation status"
      data-testid={hud ? 'sim-status' : undefined}
      className={hud
        ? `glass-strong pointer-events-auto rounded-2xl border border-foreground/12 px-2.5 ${collapsed ? 'w-auto py-1.5' : 'w-[13.5rem] py-2'}`
        : 'glass rounded-2xl p-4'}
    >
      <div className="flex items-center justify-between gap-2">
        <p className={`flex min-w-0 flex-1 items-center gap-1.5 whitespace-nowrap font-semibold ${hud ? 'text-[10px]' : 'text-sm'}`}>
          <PhaseIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{sim.clock.phaseLabel}</span>
          {!collapsed && (
            <>
              <span className="shrink-0 text-muted-foreground">·</span>
              <SeasonIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate text-muted-foreground">{sim.clock.seasonLabel}</span>
            </>
          )}
        </p>
        <div className="flex shrink-0 items-center gap-1 justify-between">
          <span className="font-mono text-[10px] font-bold tabular-nums text-muted-foreground">
            {sim.clock.clockLabel}
          </span>
          {hud && onToggle && (
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Expand simulation status' : 'Collapse simulation status'}
              data-testid="sim-status-toggle"
              className="grid h-11 w-11 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground sm:h-7 sm:w-7"
            >
              {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <>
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
        </>
      )}

      {hud && !collapsed && (
        <button
          onClick={() => { setShader(realisticShader ? 'classic' : 'realistic'); clickTone('wood'); }}
          className={`mt-2 flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-[10px] font-semibold transition-colors ${realisticShader ? 'border-amber-400/50 bg-amber-400/15 text-amber-500 dark:text-amber-300' : 'border-foreground/12 text-muted-foreground hover:text-foreground'}`}
          aria-pressed={realisticShader}
          aria-label={`Shader: ${realisticShader ? 'Realistic' : 'Classic'} — switch to ${realisticShader ? 'Classic' : 'Realistic'}`}
          title="Switch between Classic and Realistic lighting"
        >
          <span className="flex items-center gap-1.5">
            <Sparkles className="h-3 w-3" aria-hidden="true" /> Shader
          </span>
          <span>{realisticShader ? 'Realistic' : 'Classic'}</span>
        </button>
      )}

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
