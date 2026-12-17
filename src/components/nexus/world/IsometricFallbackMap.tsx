'use client';

// ─── 2.5D isometric campus (fallback renderer) ────────────────────────────────
// The full 3D campus, flattened: a crisp isometric pixel map drawn on a single
// 2D canvas with zero WebGL shaders, for `prefers-reduced-motion`, the reduce-3D
// setting, or devices where a WebGL context cannot be created. Buildings stay
// clickable and open the same module overlays as the voxel world.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Boxes, Coins, Flame, Gamepad2, MapPin, Shirt, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNexus, useUI, useTimerTick } from '@/lib/nexus/store';
import { computeStreak } from '@/lib/nexus/utils';
import { useIsland, pomoRemainingMs } from '@/lib/nexus/island-store';
import type { BuildingId } from '@/lib/nexus/campus-evolution';
import { BUILDINGS, BUILDING_IDS, MONUMENT, PLAZA_HALF, ROADS } from './world-layout';
import { useWorldUI } from './world-store';
import { useCampusState } from './use-campus';

import AnalyticsModule from '@/components/nexus/modules/analytics';
import TimetableModule from '@/components/nexus/modules/timetable';
import HabitsModule from '@/components/nexus/modules/habits';
import TasksModule from '@/components/nexus/modules/tasks';
import NotesModule from '@/components/nexus/modules/notes';

const TILE_W = 13;
const TILE_H = 7;
const BLOCK_H = 5;

/** Iso projection: world (x, z, height) → canvas (cx, cy). */
function iso(x: number, z: number, y: number, cx: number, cy: number): [number, number] {
  return [cx + (x - z) * (TILE_W / 2), cy + (x + z) * (TILE_H / 2) - y * BLOCK_H];
}

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((n >> 8) & 255) * f));
  const b = Math.min(255, Math.round((n & 255) * f));
  return `rgb(${r},${g},${b})`;
}

/** One iso block: top + left + right faces. */
function drawBlock(
  ctx: CanvasRenderingContext2D, x: number, z: number, y: number,
  color: string, cx: number, cy: number, w = 1, d = 1,
): void {
  const p0 = iso(x, z, y, cx, cy);
  const p1 = iso(x + w, z, y, cx, cy);
  const p2 = iso(x + w, z + d, y, cx, cy);
  const p3 = iso(x, z + d, y, cx, cy);
  // top
  ctx.fillStyle = shade(color, 1.12);
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]);
  ctx.closePath(); ctx.fill();
  // left face
  ctx.fillStyle = shade(color, 0.78);
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p3[0], p3[1]); ctx.lineTo(p3[0], p3[1] + BLOCK_H); ctx.lineTo(p0[0], p0[1] + BLOCK_H);
  ctx.closePath(); ctx.fill();
  // right face
  ctx.fillStyle = shade(color, 0.6);
  ctx.beginPath();
  ctx.moveTo(p3[0], p3[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p2[0], p2[1] + BLOCK_H); ctx.lineTo(p3[0], p3[1] + BLOCK_H);
  ctx.closePath(); ctx.fill();
}

const TIER_COLORS: Record<number, string> = { 1: '#a07a4a', 2: '#9aa0a6', 3: '#3f8f5f', 4: '#6fd6e8', 5: '#d8b04c' };

export default function IsometricFallbackMap({ reason }: { reason: 'motion' | 'webgl' }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const campus = useCampusState();
  const buildingLevels = useNexus((s) => s.buildingLevels);
  const dailyLogs = useNexus((s) => s.dailyLogs);
  const setSetting = useNexus((s) => s.setSetting);
  const profile = useNexus((s) => s.profile);
  const pomo = useIsland((s) => s.pomo);
  const pomoActive = pomo.phase !== 'idle';
  useTimerTick(pomoActive);
  const openBuilding = useWorldUI((s) => s.openBuilding);
  const setOpenBuilding = useWorldUI((s) => s.setOpenBuilding);
  const setHangoutOpen = useWorldUI((s) => s.setHangoutOpen);
  const setShopOpen = useWorldUI((s) => s.setShopOpen);
  const coins = useNexus((s) => s.wardrobe.coins);
  const [hovered, setHovered] = useState<BuildingId | null>(null);
  const streak = useMemo(() => computeStreak(dailyLogs), [dailyLogs]);

  const meta = openBuilding ? BUILDINGS[openBuilding] : null;

  // ── Static campus render (redrawn when tiers change) ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Fit the whole 129 × 129 sanctuary to this canvas width: larger screens
    // pull the camera closer, phones zoom out so the map never clips.
    const sc = Math.max(1.2, 924 / Math.max(W, 280));
    const cx = W / 2;
    const cy = H / 2 - TILE_H * 6;

    // Ground: the open sanctuary plateau on its grass island.
    drawBlock(ctx, -56 / sc, -56 / sc, 0, '#5f9e46', cx, cy, 112 / sc, 112 / sc);
    // Paved plaza, then every wide avenue and branch walkway.
    drawBlock(ctx, -PLAZA_HALF / sc, -PLAZA_HALF / sc, 0.5, '#cfc9bb', cx, cy, (PLAZA_HALF * 2) / sc, (PLAZA_HALF * 2) / sc);
    for (const r of ROADS) {
      drawBlock(ctx, r.x0 / sc, r.z0 / sc, 0.56, r.kind === 'avenue' ? '#d8d4c8' : '#d2cec2', cx, cy, (r.x1 - r.x0 + 1) / sc, (r.z1 - r.z0 + 1) / sc);
    }

    // Streak flame pillar.
    const flameH = 1 + Math.min(4, Math.ceil(streak.current / 5));
    drawBlock(ctx, (MONUMENT.x - 1) / sc, (MONUMENT.z - 1) / sc, 1, '#c96a2f', cx, cy, 2 / sc, 2 / sc);
    drawBlock(ctx, (MONUMENT.x - 0.6) / sc, (MONUMENT.z - 0.6) / sc, 1 + flameH * 0.4, '#ffb066', cx, cy, 1.2 / sc, 1.2 / sc);

    // Buildings (drawn north→south so overlaps look right).
    const order = [...BUILDING_IDS].sort((a, b) => (BUILDINGS[a].x + BUILDINGS[a].z) - (BUILDINGS[b].x + BUILDINGS[b].z));
    for (const id of order) {
      const b = BUILDINGS[id];
      const tier = Math.max(1, Math.min(5, Math.round(buildingLevels?.[id] ?? 1)));
      const color = TIER_COLORS[tier] ?? TIER_COLORS[1];
      const w = b.w / sc;
      const d = b.d / sc;
      const bx = b.x / sc;
      const bz = b.z / sc;
      drawBlock(ctx, bx - w / 2, bz - d / 2, 1, color, cx, cy, w, d);
      drawBlock(ctx, bx - w / 2.6, bz - d / 2.6, 2.1, color, cx, cy, w * 0.8, d * 0.8);
      // Roof cap + tier beacon (gold crown at Lv.5)
      drawBlock(ctx, bx - w / 3.4, bz - d / 3.4, 2.3, tier >= 5 ? '#ffd86b' : tier >= 4 ? '#6fd6e8' : '#a07a4a', cx, cy, w * 0.6, d * 0.6);
      if (tier >= 4) drawBlock(ctx, bx - w / 8, bz - d / 8, 3.2, tier >= 5 ? '#ffe7a6' : '#9bf7ff', cx, cy, w * 0.25, d * 0.25);
      if (hovered === id) {
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.font = '700 11px ui-monospace, monospace';
        ctx.textAlign = 'center';
        const [tx, ty] = iso(bx, bz, 3.4, cx, cy);
        ctx.fillText(b.glyph, tx, ty);
      }
    }
  }, [campus, buildingLevels, hovered, streak.current]);

  const remaining = pomoRemainingMs(pomo, Date.now());
  const clock = `${String(Math.floor(remaining / 60000)).padStart(2, '0')}:${String(Math.floor((remaining % 60000) / 1000)).padStart(2, '0')}`;

  const open = useCallback((id: BuildingId) => {
    switch (id) {
      case 'tower': {
        // No tower panel in 2.5D — the clock button start/pauses directly.
        const island = useIsland.getState();
        if (island.pomo.phase === 'idle') island.startPomodoro();
        else if (island.pomo.pausedRemainingMs !== null) island.resumePomodoro();
        else island.pausePomodoro();
        break;
      }
      case 'sanctum':
        useUI.getState().setAiOpen(true);
        window.dispatchEvent(new CustomEvent('nexus:ai-station', { detail: { station: 'sanctum' } }));
        break;
      case 'pavilion':
        setHangoutOpen(true);
        break;
      case 'boutique':
        setShopOpen(true);
        break;
      default:
        setOpenBuilding(id);
        useNexus.getState().discoverEgg(id === 'observatory' ? 'reports' : id === 'guildhall' ? 'timetable' : id === 'workshop' ? 'habits' : 'notes');
        break;
    }
  }, [setOpenBuilding, setHangoutOpen, setShopOpen]);

  // Keyboard: Esc closes the overlay.
  useEffect(() => {
    if (!openBuilding) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenBuilding(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openBuilding, setOpenBuilding]);

  const buildingButtons = BUILDING_IDS.map((id) => ({
    id,
    label: BUILDINGS[id].prompt,
    tier: Math.max(1, Math.min(5, Math.round(buildingLevels?.[id] ?? 1))),
    blurb: campus.buildings[id].blurb,
  }));

  return (
    <div className="absolute inset-0 overflow-hidden bg-background">
      {/* Iso canvas backdrop */}
      <div className="absolute inset-x-0 top-16 bottom-40 mx-auto max-w-3xl px-4">
        <canvas
          ref={canvasRef}
          className="h-full w-full"
          aria-hidden="true"
        />
      </div>

      {/* Header — same HUD vocabulary as the 3D campus */}
      <div className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top,0px)+0.75rem)] z-20 flex items-start justify-between gap-2 px-3">
        <div className="glass-strong pointer-events-auto flex items-center gap-2 rounded-2xl border border-foreground/12 px-3 py-2">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-foreground text-[11px] font-black text-background">
            {(profile.name || 'S').slice(0, 1).toUpperCase()}
          </span>
          <div className="hidden leading-tight sm:block">
            <p className="text-[11px] font-bold">{profile.name || 'Student'}</p>
            <p className="text-[9px] uppercase tracking-wider text-muted-foreground">
              {reason === 'motion' ? 'Calm mode — 2.5D campus' : '2.5D campus (no WebGL)'}
            </p>
          </div>
          <span className="flex items-center gap-1 rounded-full bg-foreground/[0.08] px-2 py-0.5 text-[11px] font-bold">
            <Flame className="h-3 w-3 text-orange-400" aria-hidden="true" /> {streak.current}
          </span>
          <button
            onClick={() => setShopOpen(true)}
            className="flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-bold text-amber-500 transition-colors hover:bg-amber-400/25 dark:text-amber-300"
            aria-label={`${coins.toLocaleString()} Focus Coins — open the Style Boutique`}
          >
            <Coins className="h-3 w-3" />
            <span className="font-mono tabular-nums">{coins.toLocaleString()}</span>
          </button>
        </div>
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={() => setShopOpen(true)}
            className="glass-strong flex h-11 w-11 items-center justify-center gap-1.5 rounded-full border border-foreground/12 px-0 text-[11px] font-semibold sm:w-auto sm:justify-start sm:px-3"
            aria-label="Open the Style Boutique"
          >
            <Shirt className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Boutique</span>
          </button>
          <button
            onClick={() => { if (reason === 'motion') setSetting({ workspaceMode: 'app' }); else setSetting({ workspaceMode: 'app' }); }}
            className="glass-strong flex h-11 w-11 items-center justify-center gap-1.5 rounded-full border border-foreground/12 px-0 text-[11px] font-semibold sm:w-auto sm:justify-start sm:px-3"
            aria-label="Switch to App Mode"
          >
            <Gamepad2 className="h-3.5 w-3.5" /> <span className="hidden sm:inline">App Mode</span>
          </button>
          {reason === 'webgl' && (
            <button
              onClick={() => window.location.reload()}
              className="glass-strong flex h-11 w-11 items-center justify-center gap-1.5 rounded-full border border-foreground/12 px-0 text-[11px] font-semibold sm:w-auto sm:justify-start sm:px-3"
              aria-label="Retry the 3D campus"
            >
              <Boxes className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Retry 3D</span>
            </button>
          )}
        </div>
      </div>

      {/* Pomodoro clock (top centre) */}
      <div className="pointer-events-none absolute left-1/2 top-[calc(env(safe-area-inset-top,0px)+4.5rem)] z-20 -translate-x-1/2 md:top-3">
        <button
          onClick={() => open('tower')}
          className="island-shell pointer-events-auto flex h-10 items-center gap-2 rounded-full border border-foreground/12 px-4"
          aria-label="Open clock tower"
        >
          <span className={`island-live-dot h-1.5 w-1.5 rounded-full ${pomo.phase === 'focus' ? 'animate-pulse bg-emerald-400' : pomoActive ? 'animate-pulse bg-orange-400' : 'bg-foreground/40'}`} />
          <span className="font-mono text-sm font-bold tabular-nums">{clock}</span>
          <span className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            {pomo.phase === 'focus' ? 'FOCUS' : pomoActive ? 'BREAK' : 'READY'}
          </span>
        </button>
      </div>

      {/* Building launcher rail (bottom) */}
      <div className="absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] z-20 mx-auto flex max-w-3xl snap-x gap-2 overflow-x-auto overscroll-contain px-3 pb-1">
        {buildingButtons.map((b) => (
          <button
            key={b.id}
            onClick={() => open(b.id)}
            onMouseEnter={() => setHovered(b.id)}
            onMouseLeave={() => setHovered(null)}
            className="glass-strong group flex w-36 shrink-0 snap-start flex-col items-start gap-0.5 rounded-2xl border border-foreground/12 p-2.5 text-left transition-transform hover:-translate-y-0.5"
          >
            <span className="flex w-full items-center justify-between">
              <span className="text-[11px] font-bold leading-tight">{b.label}</span>
              <span className="rounded-full bg-foreground/10 px-1.5 py-0.5 text-[9px] font-bold">{`Lv.${b.tier}`}</span>
            </span>
            <span className="line-clamp-2 text-[9px] leading-snug text-muted-foreground">{b.blurb}</span>
            <span className="mt-0.5 flex items-center gap-1 text-[9px] font-semibold text-primary">
              <MapPin className="h-2.5 w-2.5" /> Open module
            </span>
          </button>
        ))}
      </div>

      {/* Module overlay — the same real modules over the map */}
      <AnimatePresence>
        {meta && (
          <motion.div
            key={openBuilding}
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex flex-col bg-background/90 backdrop-blur-xl"
            role="dialog"
            aria-modal="true"
          >
            <header className="flex items-center gap-3 border-b border-foreground/10 px-4 py-3 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] md:px-6 md:pt-3">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-black tracking-tight">{meta.prompt}</h2>
                <p className="hidden truncate text-xs text-muted-foreground sm:block">From the isometric campus</p>
              </div>
              <Button size="sm" variant="outline" className="h-11 rounded-full sm:h-9" onClick={() => setOpenBuilding(null)}>
                <X className="h-3.5 w-3.5" /> Exit <span className="kbd ml-1">Esc</span>
              </Button>
            </header>
            <div className="slim-scroll min-h-0 flex-1 overflow-y-auto p-4 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)] md:p-6">
              <div className="mx-auto w-full max-w-6xl">
                {openBuilding === 'observatory' && <AnalyticsModule />}
                {openBuilding === 'guildhall' && <TimetableModule />}
                {openBuilding === 'workshop' && <HabitsModule />}
                {openBuilding === 'vault' && <NotesModule />}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
