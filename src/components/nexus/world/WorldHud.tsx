'use client';

// ─── World HUD ────────────────────────────────────────────────────────────────
// The entire game-mode interface over the canvas: proximity prompts, the World
// Pomodoro pill + tower panel, minimap with click-to-walk, mobile thumbstick,
// module overlays (the REAL app modules, mounted over the canvas), the break
// hangout drawer and the friend invite modal. Styled strictly with the four
// theme ink tokens so every theme (dark → clay) reads cleanly.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Camera, Coins, Eye, Focus, Gamepad2, Hammer, LoaderCircle, LogOut, Music2, Orbit,
  Pause, Play, Send, Shirt, SkipForward, Square, Users, Video, X, Copy, Check, Sparkles,
  Smile, RotateCcw, LocateFixed, Map as MapIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useIsland, pomoRemainingMs } from '@/lib/nexus/island-store';
import { useNexus, useTimerTick } from '@/lib/nexus/store';
import { computeStreak, pad2 } from '@/lib/nexus/utils';
import { clickTone } from '@/lib/nexus/feedback';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { STATIONS } from '@/lib/nexus/station-personas';
import { buildingLevelsSum, withBuildingLevels } from '@/lib/nexus/building-upgrades';
import {
  createStudyRoom, joinStudyRoom, sanitizePeerText, DEMO_ROOM,
  type PomodoroSyncInput, type StudyRoom, type StudyRoomApi,
} from '@/lib/nexus/world-multiplayer';
import type { BuildingId } from '@/lib/nexus/campus-evolution';
import { BUILDINGS, PLAZA_HALF, ROADS, SAKURA_GARDEN, SKY_BRIDGE, SPIRIT_TREE, AMPHITHEATER, WORLD_HALF } from './world-layout';
import { interactBuilding, playerRef, useWorldUI, CAMERA_ORDER, CAMERA_LABELS, type CameraMode } from './world-store';
import { inputBus } from './input-bus';
import { useCampusState } from './use-campus';
import SimStatus from './SimStatus';
import EmoteWheel from './EmoteSystem';
import { worldBurst } from './voxel-effects';
import WeatherControlPill from './WeatherControlPill';
import SanctuaryMapModal from './SanctuaryMapModal';
import SanctuaryShowcaseModal from './SanctuaryShowcaseModal';
import { isDemoModeActive } from '@/lib/nexus/demo-mode';

import AnalyticsModule from '@/components/nexus/modules/analytics';
import TimetableModule from '@/components/nexus/modules/timetable';
import HabitsModule from '@/components/nexus/modules/habits';
import TasksModule from '@/components/nexus/modules/tasks';
import NotesModule from '@/components/nexus/modules/notes';

const MAP_PX = 148; // minimap canvas size, px

/** world X → minimap px */
const wx = (x: number): number => ((x + WORLD_HALF + 4) / (WORLD_HALF * 2 + 8)) * MAP_PX;
const wz = (z: number): number => ((z + WORLD_HALF + 4) / (WORLD_HALF * 2 + 8)) * MAP_PX;

// ─── Minimap ──────────────────────────────────────────────────────────────────

function Minimap({ peers }: { peers: StudyRoomApi['peerList'] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const campus = useCampusState();
  const setMapOpen = useWorldUI((s) => s.setMapOpen);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let last = 0;

    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (t - last < 66) return; // ~15 fps is plenty for a map
      last = t;

      // Water backdrop + island.
      ctx.clearRect(0, 0, 148, 148);
      ctx.fillStyle = 'rgba(63,118,201,0.55)';
      ctx.fillRect(0, 0, 148, 148);
      ctx.fillStyle = 'rgba(95,158,70,0.92)';
      ctx.beginPath();
      ctx.roundRect(wx(-WORLD_HALF), wz(-WORLD_HALF), wx(WORLD_HALF) - wx(-WORLD_HALF), wz(WORLD_HALF) - wz(-WORLD_HALF), 8);
      ctx.fill();

      // Plaza.
      ctx.fillStyle = 'rgba(120,120,124,0.95)';
      ctx.fillRect(wx(-PLAZA_HALF), wz(-PLAZA_HALF), wx(PLAZA_HALF) - wx(-PLAZA_HALF), wz(PLAZA_HALF) - wz(-PLAZA_HALF));

      // Clean stone avenues and branch walkways.
      ctx.fillStyle = 'rgba(226,222,210,0.95)';
      ROADS.forEach((r) => {
        ctx.fillRect(wx(r.x0), wz(r.z0), wx(r.x1 + 1) - wx(r.x0), wz(r.z1 + 1) - wz(r.z0));
      });

      // Buildings with tier accents.
      (Object.keys(BUILDINGS) as BuildingId[]).forEach((id) => {
        const b = BUILDINGS[id];
        const tier = campus.buildings[id].tier;
        ctx.fillStyle = tier >= 4 ? '#6fd6e8' : tier === 3 ? '#e8c35a' : tier === 2 ? '#b9c4c9' : '#a07a4a';
        ctx.fillRect(wx(b.x - b.w / 2), wz(b.z - b.d / 2), wx(b.x + b.w / 2) - wx(b.x - b.w / 2), wz(b.z + b.d / 2) - wz(b.z - b.d / 2));
        ctx.fillStyle = '#0c0f14';
        ctx.font = '700 7px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.glyph, wx(b.x), wz(b.z));
      });

      // Milestone expansion wings.
      campus.expansions.forEach((e) => {
        if (!e.unlocked) return;
        if (e.id === 'sakura') {
          ctx.strokeStyle = 'rgba(242,162,196,0.85)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          const r = wx(SAKURA_GARDEN.x + SAKURA_GARDEN.radius) - wx(SAKURA_GARDEN.x);
          ctx.arc(wx(SAKURA_GARDEN.x), wz(SAKURA_GARDEN.z), r, 0, Math.PI * 2);
          ctx.stroke();
        } else if (e.id === 'skybridge') {
          ctx.strokeStyle = 'rgba(111,214,232,0.9)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(wx(SKY_BRIDGE.from.x), wz(SKY_BRIDGE.from.z));
          ctx.lineTo(wx(SKY_BRIDGE.to.x), wz(SKY_BRIDGE.to.z));
          ctx.stroke();
        } else if (e.id === 'amphitheater') {
          ctx.strokeStyle = 'rgba(232,195,90,0.9)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          const r = wx(AMPHITHEATER.x + AMPHITHEATER.radius) - wx(AMPHITHEATER.x);
          ctx.arc(wx(AMPHITHEATER.x), wz(AMPHITHEATER.z), r, 0, Math.PI * 2);
          ctx.stroke();
        }
      });

      // Spirit Tree heart.
      ctx.fillStyle = '#ff9ecb';
      ctx.beginPath();
      ctx.arc(wx(SPIRIT_TREE.x), wz(SPIRIT_TREE.z), 2, 0, Math.PI * 2);
      ctx.fill();

      // Remote peers.
      peers.forEach((p) => {
        if (p.user_id === 'self' || p.x == null || p.z == null) return;
        ctx.fillStyle = '#7cffb2';
        ctx.beginPath();
        ctx.arc(wx(p.x), wz(p.z), 2.4, 0, Math.PI * 2);
        ctx.fill();
      });

      // Player arrow.
      const px = wx(playerRef.x);
      const pz = wz(playerRef.z);
      ctx.save();
      ctx.translate(px, pz);
      ctx.rotate(-playerRef.yaw + Math.PI);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(3.4, 4);
      ctx.lineTo(-3.4, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [campus, peers]);

  const openMap = () => {
    setMapOpen(true);
    clickTone('wood');
  };

  return (
    <button
      type="button"
      data-testid="minimap-open-map"
      onClick={openMap}
      className="glass-strong group relative block h-[84px] w-[84px] shrink-0 cursor-pointer overflow-hidden rounded-xl border border-foreground/15 transition-transform active:scale-[0.97] sm:h-[118px] sm:w-[118px] md:h-[132px] md:w-[132px]"
      aria-label="Open the full Sanctuary map"
      title="Open the full Sanctuary map"
    >
      <canvas ref={canvasRef} width={148} height={148} className="pointer-events-none h-full w-full" aria-hidden="true" />
      <span className="pointer-events-none absolute bottom-1 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
        <MapIcon className="h-2.5 w-2.5" /> Map
      </span>
    </button>
  );
}

// ─── World Pomodoro pill + tower panel ────────────────────────────────────────

function usePomoLabel(): { text: string; phase: string } {
  const pomo = useIsland((s) => s.pomo);
  const active = pomo.phase !== 'idle';
  useTimerTick(active);
  const remaining = pomoRemainingMs(pomo, Date.now());
  const label = pomo.phase === 'focus' ? 'FOCUS'
    : pomo.phase === 'longBreak' ? 'LONG BREAK'
    : pomo.phase === 'break' ? 'BREAK' : 'READY';
  return { text: `${pad2(Math.floor(remaining / 60000))}:${pad2(Math.floor((remaining % 60000) / 1000))}`, phase: label };
}

function TowerPanel({ multiplayer, isHost }: { multiplayer: StudyRoomApi | null; isHost: boolean }) {
  const pomo = useIsland((s) => s.pomo);
  const setPomo = useIsland((s) => s.setPomo);
  const startPomodoro = useIsland((s) => s.startPomodoro);
  const pausePomodoro = useIsland((s) => s.pausePomodoro);
  const resumePomodoro = useIsland((s) => s.resumePomodoro);
  const skipPhase = useIsland((s) => s.skipPhase);
  const stopPomodoro = useIsland((s) => s.stopPomodoro);
  const subjects = useNexus((s) => s.subjects);
  const clock = usePomoLabel();

  const sync = (event: PomodoroSyncInput) => {
    if (multiplayer && isHost) multiplayer.broadcastPomodoro(event);
  };

  const start = () => {
    const lengths = pomo.lengths;
    const subjectId = pomo.subjectId ?? subjects[0]?.id ?? null;
    startPomodoro();
    const endsAt = Date.now() + lengths.focus * 60000;
    sync({ kind: 'start_focus', endsAt, durationMin: lengths.focus, subjectId });
  };

  const toBreak = () => {
    skipPhase();
    const p = useIsland.getState().pomo;
    const isLong = p.phase === 'longBreak';
    const len = isLong ? p.lengths.longBreak : p.lengths.break;
    sync({ kind: 'start_break', endsAt: Date.now() + len * 60000, durationMin: len });
  };

  const pause = () => { pausePomodoro(); sync({ kind: 'pause' }); };
  const resume = () => {
    resumePomodoro();
    const p = useIsland.getState().pomo;
    sync({ kind: 'resume', endsAt: p.endsAt ?? Date.now() + 60000 });
  };
  const stop = () => { stopPomodoro(); sync({ kind: 'reset' }); };

  const paused = pomo.pausedRemainingMs !== null;

  return (
    <div className="glass-strong pointer-events-auto w-[min(21rem,calc(100vw-2rem))] rounded-2xl border border-foreground/12 p-3 shadow-2xl">
      <div className="flex items-center justify-between gap-2 pb-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Clock Tower</p>
        {multiplayer && (
          <span className="rounded-full bg-foreground/10 px-2 py-0.5 text-[9px] uppercase tracking-wider text-muted-foreground">
            {isHost ? 'Host sync on' : 'Guest — host drives the room timer'}
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-3xl tabular-nums">{clock.text}</span>
        <span className="text-xs text-muted-foreground">{pomo.cycles} cycles today</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {pomo.phase === 'idle' ? (
          <Button size="sm" className="h-11 rounded-full px-3 text-xs sm:h-9" onClick={start}>
            <Play className="h-3.5 w-3.5" /> Start focus ({pomo.lengths.focus}m)
          </Button>
        ) : paused ? (
          <Button size="sm" variant="secondary" className="h-11 rounded-full px-3 text-xs sm:h-9" onClick={resume}>
            <Play className="h-3.5 w-3.5" /> Resume
          </Button>
        ) : (
          <Button size="sm" variant="secondary" className="h-11 rounded-full px-3 text-xs sm:h-9" onClick={pause}>
            <Pause className="h-3.5 w-3.5" /> Pause
          </Button>
        )}
        {pomo.phase === 'focus' && (
          <Button size="sm" variant="outline" className="h-11 rounded-full px-3 text-xs sm:h-9" onClick={toBreak}>
            <SkipForward className="h-3.5 w-3.5" /> Break
          </Button>
        )}
        {pomo.phase !== 'idle' && (
          <Button size="sm" variant="outline" className="h-11 rounded-full px-3 text-xs sm:h-9" onClick={stop}>
            <Square className="h-3.5 w-3.5" /> Stop
          </Button>
        )}
        <Button
          size="sm" variant="outline" className="h-11 rounded-full px-3 text-xs sm:h-9"
          onClick={() => {
            clickTone('glass');
            window.dispatchEvent(new CustomEvent('nexus:ai-station', { detail: { station: 'clocktower' } }));
          }}
        >
          <Sparkles className="h-3.5 w-3.5" /> Ask the {STATIONS.clocktower.short}
        </Button>
        <Select
          value={`${pomo.lengths.focus}`}
          onChange={(v) => setPomo({ lengths: { ...pomo.lengths, focus: Number(v) } })}
          options={[['25', '25 min'], ['50', '50 min'], ['15', '15 min']]}
          label="Focus length"
        />
      </div>
    </div>
  );
}

function Select({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: [string, string][]; label: string }) {
  return (
    <label className="glass-chip ml-auto flex items-center gap-1.5 rounded-full px-2.5 py-2 text-[11px] text-muted-foreground sm:py-1">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="cursor-pointer bg-transparent text-foreground outline-none [&>option]:text-background"
        aria-label={label}
      >
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

// ─── Module overlay (the real modules over the canvas) ────────────────────────

const OVERLAY_MODULES: Partial<Record<BuildingId, { title: string; blurb: string; station?: 'observatory' | 'archive' }>> = {
  observatory: { title: 'Analytics Observatory', blurb: 'Charts, trends and the AI Study Plan Optimizer.', station: 'observatory' },
  guildhall: { title: 'Schedule Guildhall', blurb: 'Your weekly timetable — tap any slot to add or edit a block.' },
  workshop: { title: 'Tasks & Habits Workshop', blurb: 'Clear the backlog, keep the streak. Every tick lights the forge.' },
  vault: { title: 'Notes Vault', blurb: 'Your markdown notes and study links, safe in the vault.', station: 'archive' },
};

function ModuleOverlay() {
  const openBuilding = useWorldUI((s) => s.openBuilding);
  const setOpenBuilding = useWorldUI((s) => s.setOpenBuilding);
  const [workshopTab, setWorkshopTab] = useState<'habits' | 'tasks'>('habits');
  const meta = openBuilding ? OVERLAY_MODULES[openBuilding] : null;

  useEffect(() => {
    if (!openBuilding) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenBuilding(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openBuilding, setOpenBuilding]);

  if (!openBuilding || !meta) return null;

  return (
    <AnimatePresence>
      <motion.div
        key={openBuilding}
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={{ type: 'spring', stiffness: 280, damping: 30 }}
        className="fixed inset-0 z-50 flex flex-col bg-background/85 backdrop-blur-xl"
        role="dialog"
        aria-modal="true"
        aria-label={meta.title}
      >
        <header className="flex items-center gap-3 border-b border-foreground/10 px-4 py-3 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] md:px-6 md:pt-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-black tracking-tight">{meta.title}</h2>
            <p className="hidden truncate text-xs text-muted-foreground sm:block">{meta.blurb}</p>
          </div>
          {openBuilding === 'workshop' && (
            <div className="glass-chip flex items-center gap-1 rounded-full p-1">
              {(['habits', 'tasks'] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setWorkshopTab(tab)}
                  className={`min-h-11 rounded-full px-3.5 py-1 text-[11px] font-semibold capitalize transition-colors sm:min-h-0 ${workshopTab === tab ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  {tab}
                </button>
              ))}
            </div>
          )}
          {meta.station && (
            <Button
              size="sm" variant="outline" className="shrink-0 rounded-full"
              onClick={() => {
                clickTone('glass');
                window.dispatchEvent(new CustomEvent('nexus:ai-station', { detail: { station: meta.station } }));
              }}
            >
              <Sparkles className="h-3.5 w-3.5" /> Ask the {STATIONS[meta.station].short}
            </Button>
          )}
          <Button size="sm" variant="outline" className="h-11 shrink-0 rounded-full sm:h-9" onClick={() => setOpenBuilding(null)}>
            <X className="h-3.5 w-3.5" /> Exit to Campus <span className="kbd ml-1 hidden sm:inline">Esc</span>
          </Button>
        </header>
        <div className="slim-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)] md:p-6">
          <div className="mx-auto w-full max-w-6xl">
            {openBuilding === 'observatory' && <AnalyticsModule />}
            {openBuilding === 'guildhall' && <TimetableModule />}
            {openBuilding === 'workshop' && (workshopTab === 'habits' ? <HabitsModule /> : <TasksModule />)}
            {openBuilding === 'vault' && <NotesModule />}
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

// ─── Break hangout drawer ─────────────────────────────────────────────────────

const SING_ALONG: { title: string; lines: string[] }[] = [
  {
    title: 'Campfire Study Blues',
    lines: ['Books on the table, tea going cold 🍵', 'One more page before the night gets old 🌙', 'Notes in the margin, lanterns aglow ✨', 'Streak keeps burning, watch it grow 🔥', 'Break time now, sing it slow 🎵', 'Back to focus, here we go! 🚀'],
  },
  {
    title: 'Lakeside Lo-fi Lullaby',
    lines: ['Pixel waves on a voxel shore 🌊', 'Clock tower counting down once more ⏳', 'Friends around the fire glow 🔥', 'Habits high and focus flow 💪', 'Five minutes fly, then we say 🎵', 'One more block, one page more!'],
  },
];

function HangoutDrawer({ multiplayer }: { multiplayer: StudyRoomApi | null }) {
  const hangoutOpen = useWorldUI((s) => s.hangoutOpen);
  const setHangoutOpen = useWorldUI((s) => s.setHangoutOpen);
  const pushHangoutEvent = useWorldUI((s) => s.pushHangoutEvent);
  const pomo = useIsland((s) => s.pomo);
  const isBreak = pomo.phase === 'break' || pomo.phase === 'longBreak';
  useTimerTick(hangoutOpen && isBreak); // live break countdown while open
  const [draft, setDraft] = useState('');
  const [song, setSong] = useState(0);
  const [line, setLine] = useState(0);
  const chat = multiplayer?.chat ?? [];
  const motionLevel = useEffectiveMotion();

  // Advance the sing-along line every ~4.5s while the drawer is open.
  useEffect(() => {
    if (!hangoutOpen || !isBreak) return;
    const id = window.setInterval(() => setLine((l) => (l + 1) % SING_ALONG[song].lines.length), 4500);
    return () => window.clearInterval(id);
  }, [hangoutOpen, isBreak, song]);

  const react = (value: string) => {
    pushHangoutEvent('reaction');
    multiplayer?.broadcastHangout({ kind: 'reaction', value });
    worldBurst(BUILDINGS.pavilion.x, BUILDINGS.pavilion.z, 'gold');
    clickTone('glass');
  };

  const send = () => {
    const text = sanitizePeerText(draft);
    if (!text) return;
    multiplayer?.broadcastHangout({ kind: 'chat', value: text });
    setDraft('');
  };

  if (!hangoutOpen) return null;

  return (
    <AnimatePresence>
      <motion.div
        key="hangout"
        initial={motionLevel === 'off' ? false : { opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 32 }}
        className="glass-strong pointer-events-auto fixed inset-x-2 bottom-[calc(env(safe-area-inset-bottom,0px)+0.5rem)] z-40 flex max-h-[52dvh] flex-col rounded-3xl border border-foreground/12 p-4 shadow-2xl sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-[24rem]"
        role="dialog"
        aria-label="Break hangout"
      >
        <div className="flex items-center gap-2 pb-2">
          <Music2 className="h-4 w-4 text-primary" aria-hidden="true" />
          <p className="flex-1 text-sm font-black tracking-tight">Break Hangout Pavilion</p>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${isBreak ? 'bg-emerald-500/15 text-emerald-400' : 'bg-foreground/10 text-muted-foreground'}`}>
            {isBreak ? `Break · ${Math.ceil(pomoRemainingMs(pomo, Date.now()) / 60000)}m left` : 'Waiting for break'}
          </span>
          <Button variant="ghost" size="icon" className="h-11 w-11 sm:h-9 sm:w-9" onClick={() => setHangoutOpen(false)} aria-label="Close hangout">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Sing-along */}
        <div className="rounded-2xl bg-foreground/[0.06] p-3">
          <div className="flex items-center justify-between gap-2 pb-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Sing-along</p>
            <div className="flex gap-1">
              {SING_ALONG.map((s, i) => (
                <button
                  key={s.title}
                  onClick={() => { setSong(i); setLine(0); multiplayer?.broadcastHangout({ kind: 'lyric', value: `${i}:0` }); }}
                  className={`rounded-full px-2.5 py-2 text-[10px] sm:py-0.5 ${song === i ? 'bg-foreground text-background' : 'bg-foreground/10 text-muted-foreground'}`}
                  aria-label={`Queue ${s.title}`}
                >
                  {i + 1}
                </button>
              ))}
            </div>
          </div>
          <p className="text-[10px] text-muted-foreground">{SING_ALONG[song].title}</p>
          <p className="mt-1 min-h-[2.4rem] text-sm font-medium leading-snug">{SING_ALONG[song].lines[line]}</p>
        </div>

        {/* Chat */}
        <div className="slim-scroll mt-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
          {chat.length === 0 && <p className="py-2 text-center text-xs text-muted-foreground">Room chat — say hi 👋 (solo campus stays local)</p>}
          {chat.map((c) => (
            <div key={c.id} className="rounded-xl bg-foreground/[0.06] px-2.5 py-1.5">
              <p className="text-[10px] font-semibold text-muted-foreground">{c.name}</p>
              <p className="break-words text-xs">{c.text}</p>
            </div>
          ))}
        </div>

        {/* Reactions + input */}
        <div className="flex items-center gap-1.5 pt-2">
          {['🔥', '👏', '🎵', '✨'].map((emoji) => (
            <button key={emoji} onClick={() => react(emoji)} className="glass-chip h-11 w-11 rounded-full text-sm sm:h-8 sm:w-8" aria-label={`React ${emoji}`}>
              {emoji}
            </button>
          ))}
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value.slice(0, 160))}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } }}
            placeholder="Chat with the room…"
            className="h-11 flex-1 rounded-full text-xs sm:h-8"
            maxLength={160}
          />
          <Button size="icon" className="h-11 w-11 shrink-0 rounded-full sm:h-8 sm:w-8" onClick={send} aria-label="Send message">
            <Send className="h-3.5 w-3.5" />
          </Button>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

// ─── Friend invite modal ──────────────────────────────────────────────────────

function InviteModal({ room, onLeaveRoom }: { room: StudyRoom | null; onLeaveRoom: () => void }) {
  const inviteOpen = useWorldUI((s) => s.inviteOpen);
  const setInviteOpen = useWorldUI((s) => s.setInviteOpen);
  const setRoomCode = useWorldUI((s) => s.setRoomCode);
  const profile = useNexus((s) => s.profile);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const roomCode = room?.room_code ?? null;

  if (!inviteOpen) return null;

  const enterRoom = (joined: StudyRoom) => {
    setRoomCode(joined.room_code);
    window.dispatchEvent(new CustomEvent<StudyRoom>('nexus:world-room-joined', { detail: joined }));
  };

  const create = async () => {
    if (isDemoModeActive()) {
      enterRoom(DEMO_ROOM);
      return;
    }
    setBusy(true);
    setError('');
    const res = await createStudyRoom({ name: `${profile.name || 'Student'}'s campus`, displayName: profile.name || 'Student', avatarPreset: 'oak' });
    setBusy(false);
    if ('error' in res) { setError(res.error); return; }
    setRoomCode(res.room_code);
    window.dispatchEvent(new CustomEvent<StudyRoom>('nexus:world-room-joined', { detail: res }));
  };

  const join = async () => {
    const code = joinCode.trim().toUpperCase();
    if (!code) return;
    if (isDemoModeActive()) {
      if (code === DEMO_ROOM.room_code) enterRoom(DEMO_ROOM);
      else setError(`Demo mode has one local room: ${DEMO_ROOM.room_code}`);
      return;
    }
    setBusy(true);
    setError('');
    const res = await joinStudyRoom(code, profile.name || 'Student', 'oak');
    setBusy(false);
    if ('error' in res) { setError(res.error); return; }
    setRoomCode(res.room_code);
    window.dispatchEvent(new CustomEvent<StudyRoom>('nexus:world-room-joined', { detail: res }));
  };

  const shareLink = roomCode ? `${window.location.origin}/?mode=game&room=${roomCode}` : '';

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Invite friends">
      <div className="glass-strong w-full max-w-sm rounded-3xl border border-foreground/12 p-5 shadow-2xl">
        <div className="flex items-center gap-2 pb-3">
          <Users className="h-4 w-4 text-primary" aria-hidden="true" />
          <h3 className="flex-1 text-sm font-black tracking-tight">Study with friends</h3>
          <Button variant="ghost" size="icon" className="h-11 w-11 sm:h-9 sm:w-9" onClick={() => setInviteOpen(false)} aria-label="Close invite dialog">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>

        {roomCode ? (
          <div className="space-y-3">
            <div className="rounded-2xl bg-foreground/[0.06] p-4 text-center">
              <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Room code</p>
              <p className="mt-1 font-mono text-3xl font-black tracking-widest">{roomCode}</p>
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                Friends open the campus and enter this code — or use the link. Only names and avatars are shared; your tasks, notes and keys stay on your device.
              </p>
            </div>
            <Button
              className="w-full rounded-full"
              onClick={() => {
                void navigator.clipboard?.writeText(shareLink).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1600); });
              }}
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Link copied' : 'Copy invite link'}
            </Button>
            <Button
              variant="outline" className="h-11 w-full rounded-full sm:h-10"
              onClick={() => { setRoomCode(null); onLeaveRoom(); }}
            >
              <LogOut className="h-4 w-4" /> Leave room (back to solo)
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Button className="h-11 w-full rounded-full sm:h-10" onClick={create} disabled={busy}>
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              Create a study room
            </Button>
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
              <span className="h-px flex-1 bg-foreground/15" /> or join <span className="h-px flex-1 bg-foreground/15" />
            </div>
            <div className="flex gap-2">
              <Input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="NEX-402"
                className="h-11 flex-1 rounded-full text-center font-mono tracking-widest sm:h-10"
                maxLength={7}
              />
              <Button className="h-11 rounded-full px-4 sm:h-10" onClick={join} disabled={busy || joinCode.trim().length < 4}>
                Join
              </Button>
            </div>
            {error && <p className="text-center text-xs text-red-400">{error}</p>}
            <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
              {isDemoModeActive()
                ? `Demo mode opens local room ${DEMO_ROOM.room_code} with a seeded friend so you can try the showcase.`
                : 'Solo campus is fully offline — rooms are optional and privacy-first.'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Mobile thumbstick ────────────────────────────────────────────────────────

function Thumbstick() {
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const activeId = useRef<number | null>(null);

  const setKnob = (dx: number, dy: number) => {
    const d = Math.min(1, Math.hypot(dx, dy) / 44);
    const ang = Math.atan2(dy, dx);
    const kx = Math.cos(ang) * d * 44;
    const ky = Math.sin(ang) * d * 44;
    if (knobRef.current) knobRef.current.style.transform = `translate(${kx}px, ${ky}px)`;
    inputBus.moveX = Math.cos(ang) * d;
    inputBus.moveZ = -Math.sin(ang) * d; // screen up = forward
    inputBus.sprint = d > 0.92;
  };

  const release = () => {
    activeId.current = null;
    if (knobRef.current) knobRef.current.style.transform = 'translate(0, 0)';
    inputBus.moveX = 0;
    inputBus.moveZ = 0;
    inputBus.sprint = false;
  };

  return (
    <div
      ref={baseRef}
      data-hud
      className="glass-strong pointer-events-auto fixed bottom-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] left-[calc(env(safe-area-inset-left,0px)+1rem)] z-30 hidden h-[7rem] w-[7rem] touch-none select-none place-items-center rounded-full border border-foreground/15 max-md:grid pointer-coarse:grid"
      onPointerDown={(e) => {
        activeId.current = e.pointerId;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        const rect = baseRef.current!.getBoundingClientRect();
        setKnob(e.clientX - (rect.left + rect.width / 2), e.clientY - (rect.top + rect.height / 2));
      }}
      onPointerMove={(e) => {
        if (activeId.current !== e.pointerId) return;
        const rect = baseRef.current!.getBoundingClientRect();
        setKnob(e.clientX - (rect.left + rect.width / 2), e.clientY - (rect.top + rect.height / 2));
      }}
      onPointerUp={release}
      onPointerCancel={release}
      role="application"
      aria-label="Movement thumbstick"
    >
      <div className="absolute inset-3 rounded-full border border-foreground/10" />
      <div ref={knobRef} className="h-12 w-12 rounded-full bg-foreground/85 shadow-lg transition-transform duration-75" />
    </div>
  );
}

// ─── The HUD root ─────────────────────────────────────────────────────────────

const CAMERA_ICONS: Record<CameraMode, React.ReactNode> = {
  follow: <Video className="h-3.5 w-3.5" />,
  first: <Eye className="h-3.5 w-3.5" />,
  ots: <Focus className="h-3.5 w-3.5" />,
  iso: <Camera className="h-3.5 w-3.5" />,
  orbit: <Orbit className="h-3.5 w-3.5" />,
};

export default function WorldHud({
  multiplayer,
  room,
  isHost,
  onLeaveRoom,
}: {
  multiplayer: StudyRoomApi | null;
  room: StudyRoom | null;
  isHost: boolean;
  onLeaveRoom: () => void;
}) {
  const nearBuilding = useWorldUI((s) => s.nearBuilding);
  const openBuilding = useWorldUI((s) => s.openBuilding);
  const mapOpen = useWorldUI((s) => s.mapOpen);
  const cameraMode = useWorldUI((s) => s.camera);
  const setCamera = useWorldUI((s) => s.setCamera);
  const cycleCamera = useWorldUI((s) => s.cycleCamera);
  const quickToggleCamera = useWorldUI((s) => s.quickToggleCamera);
  const hudHidden = useWorldUI((s) => s.hudHidden);
  const setHudHidden = useWorldUI((s) => s.setHudHidden);
  const shaderMode = useWorldUI((s) => s.shader);
  const setShader = useWorldUI((s) => s.setShader);
  const realisticShader = shaderMode === 'realistic';
  const buildMode = useWorldUI((s) => s.buildMode);
  const setBuildMode = useWorldUI((s) => s.setBuildMode);
  const rotateBuildItem = useWorldUI((s) => s.rotateBuildItem);
  const setEmoteOpen = useWorldUI((s) => s.setEmoteOpen);
  const resetView = useWorldUI((s) => s.resetView);
  const setShopOpen = useWorldUI((s) => s.setShopOpen);
  const setInviteOpen = useWorldUI((s) => s.setInviteOpen);
  const setHangoutOpen = useWorldUI((s) => s.setHangoutOpen);
  const pomo = useIsland((s) => s.pomo);
  const setSetting = useNexus((s) => s.setSetting);
  const coins = useNexus((s) => s.wardrobe.coins);
  const dailyLogs = useNexus((s) => s.dailyLogs);
  const tasks = useNexus((s) => s.tasks);
  const habitRecords = useNexus((s) => s.habitRecords);
  const pressSounds = useNexus((s) => s.settings.pressSounds);
  const profile = useNexus((s) => s.profile);
  const campus = useCampusState();
  const { text, phase } = usePomoLabel();
  const [towerOpen, setTowerOpen] = useState(false);
  // Store the peer id, not a snapshot: the modal follows live presence updates
  // and closes if the friend leaves the room.
  const [showcasePeerId, setShowcasePeerId] = useState<string | null>(null);

  const streak = useMemo(() => computeStreak(dailyLogs), [dailyLogs]);
  const isBreak = pomo.phase === 'break' || pomo.phase === 'longBreak';
  const peers = multiplayer?.peerList ?? [];
  const showcasePeer = showcasePeerId
    ? peers.find((p) => p.user_id === showcasePeerId) ?? null
    : null;
  const photoMode = cameraMode === 'orbit' && hudHidden;

  // E = interact, M = back to App Mode, C = cycle cameras, V = quick first/third,
  // P = photo mode, H = hide/show HUD, B = Build Mode, R = rotate in Build Mode.
  // Interior overlays own the keyboard: only Esc leaves them (ModuleOverlay).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      const world = useWorldUI.getState();
      if (world.openBuilding) return; // full input isolation in the interior
      const k = e.key.toLowerCase();
      // The Sanctuary Map owns the keyboard while open: only Esc closes it.
      if (world.mapOpen) {
        if (k === 'escape') { world.setMapOpen(false); clickTone('wood'); }
        return;
      }
      // Emote wheel owns 1–8 and Esc (see EmoteSystem); block background keys.
      if (world.emoteOpen) return;
      if (world.buildMode) {
        if (k === 'escape') {
          // First Esc puts a picked-up decoration back; next Esc leaves Build Mode.
          if (world.movingDecorationId) world.cancelMoveDecoration();
          else setBuildMode(false);
          clickTone('wood');
        }
        else if (k === 'r') { rotateBuildItem(); clickTone('wood'); }
        else if (k === 'b') { setBuildMode(false); clickTone('wood'); }
        return;
      }
      if (k === 'e' || k === 'enter') {
        const near = world.nearBuilding;
        if (near) interactBuilding(near);
        // Open space: E opens the emote wheel (not in the iso map, where E rotates).
        // Near a building E/Enter still interacts; G opens emotes anywhere.
        else if (k === 'e' && world.camera !== 'iso') { world.setEmoteOpen(true); clickTone('wood'); }
      } else if (k === 'g') {
        // G opens the emote wheel everywhere, including next to a building.
        world.setEmoteOpen(true);
        clickTone('wood');
      } else if (k === 'm') {
        setSetting({ workspaceMode: 'app' });
      } else if (k === 'v') {
        quickToggleCamera();
        clickTone('wood');
      } else if (k === 'c') {
        cycleCamera();
        clickTone('wood');
      } else if (k === 'p') {
        const cur = world.camera;
        setCamera(cur === 'orbit' ? 'follow' : 'orbit');
        clickTone('glass');
      } else if (k === 'h') {
        setHudHidden(!world.hudHidden);
      } else if (k === 'b') {
        setBuildMode(true);
        clickTone('wood');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setSetting, quickToggleCamera, cycleCamera, setCamera, setHudHidden, setBuildMode, rotateBuildItem]);

  // Tower panel opens from the tower interaction.
  useEffect(() => {
    const onOpen = () => setTowerOpen(true);
    window.addEventListener('nexus:world-open-tower', onOpen);
    return () => window.removeEventListener('nexus:world-open-tower', onOpen);
  }, []);

  // Completion bursts: tasks and habit ticks fire a voxel burst + chime at the
  // workshop while the campus is on screen (works from App Mode too).
  useEffect(() => {
    let doneTasks = tasks.filter((t) => t.status === 'done').length;
    let habitTicks = Object.values(habitRecords).reduce((n, rec) => n + Object.keys(rec).length, 0);
    return useNexus.subscribe((s) => {
      const nd = s.tasks.filter((t) => t.status === 'done').length;
      const nh = Object.values(s.habitRecords).reduce((n, rec) => n + Object.keys(rec).length, 0);
      if (nd > doneTasks) {
        doneTasks = nd;
        worldBurst(BUILDINGS.workshop.x, BUILDINGS.workshop.z, 'green');
        if (pressSounds) clickTone('success');
      } else if (nd < doneTasks) {
        doneTasks = nd;
      }
      if (nh > habitTicks) {
        habitTicks = nh;
        worldBurst(BUILDINGS.workshop.x, BUILDINGS.workshop.z, 'gold');
        if (pressSounds) clickTone('success');
      } else if (nh < habitTicks) {
        habitTicks = nh;
      }
    });
  }, [tasks, habitRecords, pressSounds]);

  const nearMeta = nearBuilding ? BUILDINGS[nearBuilding] : null;
  const overlayFrozen = openBuilding !== null || buildMode || mapOpen;

  const interact = useCallback(() => {
    const near = useWorldUI.getState().nearBuilding;
    if (near) interactBuilding(near);
  }, []);

  return (
    <>
      {/* Photo mode: everything hides except the exit chip. */}
      {photoMode && (
        <div className="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] left-1/2 z-40 -translate-x-1/2">
          <button
            onClick={() => { setHudHidden(false); clickTone('wood'); }}
            className="glass-strong pointer-events-auto flex items-center gap-1.5 rounded-full border border-foreground/12 px-3.5 py-1.5 text-[11px] font-semibold"
            aria-label="Show the HUD again"
          >
            <Orbit className="h-3.5 w-3.5" /> Photo mode · <span className="kbd">H</span> show HUD
          </button>
        </div>
      )}

      {!photoMode && (<>
      {/* Top-left: avatar + prompt + streak + coins */}
      <div className="pointer-events-none fixed left-[calc(env(safe-area-inset-left,0px)+0.75rem)] top-[calc(env(safe-area-inset-top,0px)+0.75rem)] z-30 flex items-start gap-2 md:left-3 md:top-3">
        <div className="flex flex-col gap-2">
        <div className="glass-strong pointer-events-auto flex items-center gap-2 rounded-2xl border border-foreground/12 px-2.5 py-1.5">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-foreground text-[11px] font-black text-background">
            {(profile.name || 'S').slice(0, 1).toUpperCase()}
          </span>
          <div className="hidden leading-tight sm:block">
            <p className="text-[11px] font-bold">{profile.name || 'Student'}</p>
            <p className="text-[9px] uppercase tracking-wider text-muted-foreground">{campus.persona.id} campus</p>
          </div>
          <span className="flex items-center gap-1 rounded-full bg-foreground/[0.08] px-2 py-0.5 text-[11px] font-bold" aria-label={`${streak.current} day streak`}>
            🔥 {streak.current}
          </span>
          <button
            onClick={() => { setShopOpen(true); clickTone('wood'); }}
            className="flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-bold text-amber-500 transition-colors hover:bg-amber-400/25 dark:text-amber-300"
            aria-label={`${coins.toLocaleString()} Focus Coins — open the Style Boutique`}
            title="Style Boutique — coins earned by focusing"
          >
            <Coins className="h-3 w-3" />
            <span className="font-mono tabular-nums">{coins.toLocaleString()}</span>
          </button>
        </div>
        <div className="hidden sm:block"><SimStatus variant="hud" /></div>
        </div>
      </div>

      {/* Proximity prompt */}
      <AnimatePresence>
        {nearMeta && !overlayFrozen && (
          <motion.div
            key={nearMeta.id}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="glass-strong pointer-events-none fixed left-1/2 top-[4.2rem] z-30 max-w-[calc(100vw-1.5rem)] -translate-x-1/2 rounded-full border border-foreground/12 px-3.5 py-1.5 text-center max-sm:top-[calc(env(safe-area-inset-top,0px)+7.2rem)]"
          >
            <p className="text-xs font-semibold">{nearMeta.prompt}</p>
            <p className="text-[10px] text-muted-foreground">
              <span className="kbd">E</span> enter · {campus.buildings[nearMeta.id].blurb}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top-center: World Pomodoro pill */}
      <div className="pointer-events-none fixed left-1/2 top-[calc(env(safe-area-inset-top,0px)+0.75rem)] z-30 -translate-x-1/2 md:top-3 max-sm:top-[calc(env(safe-area-inset-top,0px)+3.75rem)]">
        <button
          onClick={() => { setTowerOpen((v) => !v); clickTone('wood'); }}
          className={`island-shell pointer-events-auto flex h-10 items-center gap-2 rounded-full border px-4 ${isBreak ? 'border-orange-400/40' : 'border-foreground/12'}`}
          aria-label="Open clock tower pomodoro panel"
        >
          <span className={`island-live-dot h-1.5 w-1.5 rounded-full ${pomo.phase === 'focus' ? 'animate-pulse bg-emerald-400' : isBreak ? 'animate-pulse bg-orange-400' : 'bg-foreground/40'}`} />
          <span className="font-mono text-sm font-bold tabular-nums">{text}</span>
          <span className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">{phase}</span>
        </button>
        <AnimatePresence>
          {towerOpen && (
            <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="mt-2 flex justify-center">
              <TowerPanel multiplayer={multiplayer} isHost={isHost || !room} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Top-right: minimap + pills */}
      <div className="pointer-events-none fixed right-[calc(env(safe-area-inset-right,0px)+0.75rem)] top-[calc(env(safe-area-inset-top,0px)+0.75rem)] z-30 flex flex-col items-end gap-2 md:right-3 md:top-3">
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={() => { setShopOpen(true); clickTone('wood'); }}
            className="glass-strong flex h-11 w-11 items-center justify-center gap-1.5 rounded-full border border-foreground/12 px-0 text-[11px] font-semibold sm:w-auto sm:justify-start sm:px-3"
            aria-label="Open the Style Boutique"
            title="Style Boutique"
          >
            <Shirt className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => { setInviteOpen(true); }}
            className="glass-strong flex h-11 w-11 items-center justify-center gap-1.5 rounded-full border border-foreground/12 px-0 text-[11px] font-semibold sm:w-auto sm:justify-start sm:px-3"
            aria-label="Invite friends to a study room"
          >
            <Users className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">{peers.length > 0 ? `${peers.length + 1} here` : 'Invite'}</span>
          </button>
          <button
            onClick={() => { if (!buildMode) { setEmoteOpen(true); clickTone('wood'); } }}
            className="glass-strong hidden h-11 w-11 items-center justify-center gap-1.5 rounded-full border border-foreground/12 px-0 text-[11px] font-semibold lg:flex"
            aria-label="Open the emote wheel"
            title="Emotes — wave, cheer, bow and more (E in open space, or G anywhere)"
          >
            <Smile className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => { resetView(); clickTone('wood'); }}
            className="glass-strong hidden h-11 w-11 items-center justify-center gap-1.5 rounded-full border border-foreground/12 px-0 text-[11px] font-semibold sm:flex sm:w-auto sm:justify-start sm:px-3"
            aria-label={buildMode || cameraMode === 'iso' ? 'Center the Sim map on the character' : 'Reset the camera view behind the character'}
            title={buildMode || cameraMode === 'iso' ? 'Center on Character' : 'Reset View'}
          >
            {buildMode || cameraMode === 'iso' ? <LocateFixed className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={() => { setBuildMode(!buildMode); clickTone('wood'); }}
            className={`glass-strong hidden h-11 w-11 items-center justify-center gap-1.5 rounded-full border px-0 text-[11px] font-semibold sm:flex sm:w-auto sm:justify-start sm:px-3 ${buildMode ? 'border-emerald-400/50 bg-emerald-400/15 text-emerald-500' : 'border-foreground/12'}`}
            aria-pressed={buildMode}
            aria-label="Toggle Sanctuary Build Mode"
            title="Sanctuary Builder — drag and drop shrines and decorations"
          >
            <Hammer className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setSetting({ workspaceMode: 'app' })}
            className="glass-strong flex h-11 w-11 items-center justify-center gap-1.5 rounded-full border border-foreground/12 px-0 text-[11px] font-semibold sm:w-auto sm:justify-start sm:px-3"
            aria-label="Switch to App Mode"
            title="Switch to App Mode"
          >
            <Gamepad2 className="h-3.5 w-3.5" />
          </button>
          {/* Multi-angle cinema camera pills (C cycles, V flips first/third). */}
          <div
            className="glass-strong hidden items-center gap-0.5 rounded-full border border-foreground/12 p-0.5 xl:flex"
            role="group"
            aria-label="Camera modes"
          >
            {CAMERA_ORDER.map((m) => (
              <button
                key={m}
                onClick={() => { setCamera(m); clickTone('wood'); }}
                className={`grid h-11 w-11 place-items-center rounded-full transition-colors ${cameraMode === m ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-foreground/10 hover:text-foreground'}`}
                aria-pressed={cameraMode === m}
                aria-label={`${CAMERA_LABELS[m]} camera`}
                title={`${CAMERA_LABELS[m]} camera`}
              >
                {CAMERA_ICONS[m]}
              </button>
            ))}
          </div>
        </div>
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <Minimap peers={peers} />
          <WeatherControlPill />
          {peers.length > 0 && (
            <div className="flex max-w-[200px] flex-wrap justify-end gap-1" data-testid="friend-roster" aria-label="Friends in this room">
              {peers.map((p) => {
                const lvl = buildingLevelsSum(withBuildingLevels(p.buildingLevels ?? {}));
                return (
                  <button
                    key={p.user_id}
                    type="button"
                    onClick={() => { setShowcasePeerId(p.user_id); clickTone('wood'); }}
                    data-testid={`friend-roster-${p.user_id}`}
                    aria-label={`Open ${p.display_name || 'friend'}'s sanctuary showcase`}
                    className="glass-strong flex max-w-full items-center gap-1.5 rounded-full border border-foreground/12 px-2.5 py-1 text-[10px] font-semibold transition-colors hover:border-foreground/30"
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" aria-hidden="true" />
                    <span className="max-w-[84px] truncate">{p.display_name || 'Friend'}</span>
                    <span className="shrink-0 rounded-full bg-foreground/10 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">Lv.{lvl}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Mobile controls */}
      <Thumbstick />
      <div className="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] right-[calc(env(safe-area-inset-right,0px)+1rem)] z-30 hidden flex-col items-end gap-2 max-md:flex pointer-coarse:flex">
        <button
          onClick={() => { if (!buildMode) { setEmoteOpen(true); clickTone('wood'); } }}
          className="glass-strong pointer-events-auto grid h-12 w-12 place-items-center rounded-full border border-foreground/15"
          aria-label="Open the emote wheel"
        >
          <Smile className="h-4 w-4" />
        </button>
        <button
          onClick={() => { resetView(); clickTone('wood'); }}
          className="glass-strong pointer-events-auto grid h-12 w-12 place-items-center rounded-full border border-foreground/15"
          aria-label={buildMode || cameraMode === 'iso' ? 'Center the Sim map on the character' : 'Reset the camera view behind the character'}
        >
          {buildMode || cameraMode === 'iso' ? <LocateFixed className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
        </button>
        <button
          onClick={() => { cycleCamera(); clickTone('wood'); }}
          className="glass-strong pointer-events-auto grid h-12 w-12 place-items-center rounded-full border border-foreground/15"
          aria-label={`Cycle camera (${CAMERA_LABELS[cameraMode]})`}
        >
          {CAMERA_ICONS[cameraMode]}
        </button>
        <button
          onClick={() => { setShader(realisticShader ? 'classic' : 'realistic'); clickTone('wood'); }}
          className={`glass-strong pointer-events-auto grid h-12 w-12 place-items-center rounded-full border ${realisticShader ? 'border-amber-400/50 bg-amber-400/15 text-amber-500' : 'border-foreground/15'}`}
          aria-pressed={realisticShader}
          aria-label={`Toggle Realistic Shader (currently ${realisticShader ? 'Realistic' : 'Classic'})`}
          title={`Shader: ${realisticShader ? 'Realistic' : 'Classic'}`}
        >
          <Sparkles className="h-4 w-4" />
        </button>
        <button
          onClick={() => { setBuildMode(!buildMode); clickTone('wood'); }}
          className={`glass-strong pointer-events-auto grid h-12 w-12 place-items-center rounded-full border ${buildMode ? 'border-emerald-400/50 bg-emerald-400/15 text-emerald-500' : 'border-foreground/15'}`}
          aria-pressed={buildMode}
          aria-label="Toggle Sanctuary Build Mode"
        >
          <Hammer className="h-4 w-4" />
        </button>
        <button
          onClick={() => { inputBus.jump = true; }}
          className="glass-strong pointer-events-auto grid h-12 w-12 place-items-center rounded-full border border-foreground/15 text-xs font-bold"
          aria-label="Jump"
        >
          <span className="-rotate-45 text-lg leading-none">⤴</span>
        </button>
        {nearMeta && !overlayFrozen && (
          <button
            onClick={interact}
            className="pointer-events-auto grid h-16 w-16 place-items-center rounded-full bg-foreground text-[11px] font-black uppercase tracking-wide text-background shadow-xl"
            aria-label={`Enter ${nearMeta.prompt}`}
          >
            Enter
          </button>
        )}
      </div>

      {/* Desktop hints */}
      <div className="pointer-events-none fixed bottom-3 left-1/2 z-20 hidden -translate-x-1/2 items-center gap-2.5 whitespace-nowrap rounded-full bg-foreground/[0.06] px-3.5 py-1.5 text-[10px] text-muted-foreground pointer-fine:md:flex">
        <span><b className="text-foreground">WASD</b> move</span>
        <span><b className="text-foreground">drag</b> look</span>
        <span><b className="text-foreground">Space</b> jump</span>
        <span><b className="text-foreground">Shift</b> sprint</span>
        <span><b className="text-foreground">E</b> enter / emotes</span>
        <span><b className="text-foreground">G</b> emote wheel</span>
        <span><b className="text-foreground">Wheel</b> zoom</span>
        <span><b className="text-foreground">Q / E</b> map rotate</span>
        <span><b className="text-foreground">C</b> camera</span>
        <span><b className="text-foreground">V</b> first-person</span>
        <span><b className="text-foreground">P</b> photo</span>
        <span><b className="text-foreground">H</b> hud</span>
        <span><b className="text-foreground">B</b> build</span>
        <span><b className="text-foreground">R</b> rotate</span>
        <span><b className="text-foreground">M</b> app mode</span>
        <span className="flex items-center gap-1"><Camera className="h-3 w-3" /> minimap = full map · wheel = zoom</span>
      </div>

      </>)}

      <EmoteWheel />
      <ModuleOverlay />
      <HangoutDrawer multiplayer={multiplayer} />
      <InviteModal room={room} onLeaveRoom={onLeaveRoom} />
      <SanctuaryMapModal peers={peers} />
      <SanctuaryShowcaseModal peer={showcasePeer} onClose={() => setShowcasePeerId(null)} />
    </>
  );
}
