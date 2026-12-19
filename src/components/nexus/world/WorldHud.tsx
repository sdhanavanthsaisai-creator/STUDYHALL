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
  Smile, RotateCcw, LocateFixed, Map as MapIcon, ChevronDown,
  ArrowUp, Wind, Armchair, EyeOff, Image as ImageIcon, Settings, SlidersHorizontal,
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
import { joystickToMove } from './movement';
import {
  createStudyRoom, joinStudyRoom, sanitizePeerText, DEMO_ROOM,
  type PomodoroSyncInput, type StudyRoom, type StudyRoomApi,
} from '@/lib/nexus/world-multiplayer';
import type { BuildingId } from '@/lib/nexus/campus-evolution';
import { BUILDINGS, PLAZA_HALF, ROADS, SAKURA_GARDEN, SKY_BRIDGE, SPIRIT_TREE, AMPHITHEATER, WORLD_HALF } from './world-layout';
import {
  interactBuilding, playerRef, useWorldUI, CAMERA_ORDER, CAMERA_LABELS, CAMERA_PRESET_LABELS,
  type CameraMode, type CameraPreset,
} from './world-store';
import { WEATHER_PRESETS, WEATHER_PRESET_ORDER, type WeatherPreset } from '@/lib/nexus/weather-system';
import { inputBus } from './input-bus';
import { useCampusState } from './use-campus';
import SimStatus from './SimStatus';
import FocusSubjectPopover from './FocusSubjectPopover';
import { seatById } from './seat-layout';
import EmoteWheel from './EmoteSystem';
import { worldBurst } from './voxel-effects';
import WeatherControlPill from './WeatherControlPill';
import SanctuaryMapModal from './SanctuaryMapModal';
import SanctuaryShowcaseModal from './SanctuaryShowcaseModal';
import { isDemoModeActive } from '@/lib/nexus/demo-mode';
import { haptics } from '@/lib/nexus/haptics';
import { useIsTouchDevice } from './useMobileLandscape';
import { captureWorldPhoto } from './WorldPhoto';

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
      ctx.fillStyle = 'rgba(61,122,52,0.95)';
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
      className="glass-strong group relative block h-[72px] w-[72px] shrink-0 cursor-pointer overflow-hidden rounded-xl border border-foreground/15 transition-transform active:scale-[0.97] xl:h-[132px] xl:w-[132px]"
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

// ─── Floating dynamic joystick (left thumb) ─────────────────────────────────

const JOY_RADIUS = 48;

function DynamicThumbstick() {
  const zoneRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const activeId = useRef<number | null>(null);
  const origin = useRef({ x: 0, y: 0 });
  const [active, setActive] = useState(false);
  const [sprinting, setSprinting] = useState(false);
  const [originPt, setOriginPt] = useState<{ x: number; y: number } | null>(null);

  const applyOffset = (dx: number, dy: number) => {
    const raw = Math.hypot(dx, dy);
    const clamp = raw > JOY_RADIUS ? JOY_RADIUS / raw : 1;
    const kx = dx * clamp;
    const ky = dy * clamp;
    if (knobRef.current) {
      knobRef.current.style.transform = `translate(${kx}px, ${ky}px)`;
    }
    const { moveX, moveZ, magnitude } = joystickToMove(kx, ky, JOY_RADIUS);
    inputBus.moveX = moveX;
    inputBus.moveZ = moveZ;
    const sprint = magnitude > 0.88;
    inputBus.sprint = sprint;
    setSprinting((prev) => (prev === sprint ? prev : sprint));
  };

  const release = () => {
    activeId.current = null;
    if (knobRef.current) knobRef.current.style.transform = 'translate(0, 0)';
    inputBus.moveX = 0;
    inputBus.moveZ = 0;
    inputBus.sprint = false;
    setActive(false);
    setSprinting(false);
    // Direct DOM updates keep the fade instant even if a slow frame delays React.
    if (baseRef.current) baseRef.current.style.opacity = '0';
    if (hintRef.current) hintRef.current.style.opacity = '1';
  };

  useEffect(() => () => {
    activeId.current = null;
    inputBus.moveX = 0;
    inputBus.moveZ = 0;
    inputBus.sprint = false;
  }, []);

  return (
    <div
      ref={zoneRef}
      data-hud
      data-testid="joystick-zone"
      role="application"
      aria-label="Movement touch area — touch the left side with your left thumb"
      className="pointer-events-auto fixed inset-y-0 left-0 z-20 w-[45vw] touch-none select-none"
      style={{ touchAction: 'none' }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' || activeId.current !== null) return;
        e.preventDefault();
        e.stopPropagation();
        activeId.current = e.pointerId;
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture unavailable */ }
        const x = e.clientX;
        const y = e.clientY;
        origin.current = { x, y };
        setOriginPt({ x, y });
        setActive(true);
        if (baseRef.current) baseRef.current.style.opacity = '1';
        if (hintRef.current) hintRef.current.style.opacity = '0';
        applyOffset(0, 0);
      }}
      onPointerMove={(e) => {
        if (activeId.current !== e.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        applyOffset(e.clientX - origin.current.x, e.clientY - origin.current.y);
      }}
      onPointerUp={(e) => {
        if (activeId.current !== e.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* capture released */ }
        release();
      }}
      onPointerCancel={(e) => {
        if (activeId.current !== e.pointerId) return;
        release();
      }}
      onLostPointerCapture={(e) => {
        if (activeId.current === e.pointerId) release();
      }}
    >
      {/* Resting hint in the bottom-left corner until the thumb lands. */}
      <div
        ref={hintRef}
        data-testid="joystick-hint"
        aria-hidden="true"
        style={{
          opacity: active ? 0 : 1,
          background: 'rgba(15, 18, 26, 0.65)',
          border: '1.5px solid rgba(255, 224, 170, 0.8)',
        }}
        className="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom,0px)+1.1rem)] left-[calc(env(safe-area-inset-left,0px)+1.1rem)] grid h-20 w-20 place-items-center rounded-full text-[10px] font-black uppercase tracking-widest text-white shadow-xl backdrop-blur-md transition-opacity duration-200"
      >
        <span className="flex flex-col items-center gap-1">
          <span className="h-4 w-4 rounded-full bg-white/80" />
          Move
        </span>
      </div>

      {/* The floating joystick spawns centered under the left thumb and fades
          out smoothly on release. Pushing past 88% triggers auto-sprint. */}
      <div
        ref={baseRef}
        data-testid="move-thumbstick"
        aria-hidden="true"
        className={`pointer-events-none fixed grid h-32 w-32 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full shadow-2xl backdrop-blur-md transition-[opacity,transform] duration-200 ${active ? 'scale-100' : 'scale-90'}`}
        style={{
          opacity: active ? 1 : 0,
          background: sprinting ? 'rgba(40, 30, 12, 0.72)' : 'rgba(15, 18, 26, 0.65)',
          border: `1.5px solid ${sprinting ? '#ffd166' : 'rgba(255, 224, 170, 0.8)'}`,
          ...(originPt
            ? { left: originPt.x, top: originPt.y }
            : {
              left: 'calc(env(safe-area-inset-left, 0px) + 4.6rem)',
              top: 'calc(100% - env(safe-area-inset-bottom, 0px) - 4.6rem)',
            }),
        }}
      >
        <span className={`pointer-events-none absolute inset-3 rounded-full border ${sprinting ? 'border-amber-300/80' : 'border-white/25'}`} />
        <span className={`pointer-events-none absolute inset-[38%] rounded-full border ${sprinting ? 'border-amber-300/80' : 'border-white/30'}`} />
        <span className={`pointer-events-none absolute -top-5 rounded-full px-2 py-0.5 text-[9px] font-black uppercase tracking-wider ${sprinting ? 'bg-amber-300 text-black' : 'bg-black/70 text-white'}`}>
          {sprinting ? 'Sprint' : 'Move'}
        </span>
        <div
          ref={knobRef}
          data-testid="thumbstick-knob"
          className={`relative h-12 w-12 rounded-full shadow-lg ring-2 transition-[transform,background-color] duration-75 ${sprinting ? 'bg-amber-300 ring-amber-100/70' : 'bg-white ring-white/60'}`}
        />
      </div>
    </div>
  );
}

// ─── Thumb-arc action cluster (right thumb) ──────────────────────────────────

function TouchArc({
  nearSeat,
  seatedSeat,
  nearMeta,
  buildMode,
  setBuildMode,
  setEmoteOpen,
  onInteract,
}: {
  nearSeat: ReturnType<typeof seatById> | null;
  seatedSeat: ReturnType<typeof seatById> | null;
  nearMeta: (typeof BUILDINGS)[BuildingId] | null;
  buildMode: boolean;
  setBuildMode: (v: boolean) => void;
  setEmoteOpen: (v: boolean) => void;
  onInteract: () => void;
}) {
  const contextLabel = seatedSeat ? 'Stand' : nearSeat ? 'Sit' : nearMeta ? 'Enter' : 'Use';
  const contextTestId = seatedSeat ? 'touch-stand-btn' : nearSeat ? 'touch-sit-btn' : nearMeta ? 'touch-enter-btn' : 'touch-interact-btn';
  const contextAria = seatedSeat
    ? `Stand up from ${seatedSeat.label}`
    : nearSeat
      ? `Sit at ${nearSeat.label}`
      : nearMeta
        ? `Enter ${nearMeta.prompt}`
        : 'Interact';
  const contextEnabled = Boolean(seatedSeat || nearSeat || nearMeta);

  const runContextAction = () => {
    const world = useWorldUI.getState();
    if (seatedSeat) {
      world.standUp();
      haptics.stand();
      clickTone('wood');
      return;
    }
    if (nearSeat) {
      onInteract();
      haptics.sit();
      return;
    }
    if (nearMeta) {
      onInteract();
      haptics.tap();
      return;
    }
    haptics.tap();
  };

  const arcBtn = 'touch-arc-btn glass-strong pointer-events-auto absolute grid place-items-center rounded-full border border-foreground/15 shadow-xl transition-transform duration-150 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/60 disabled:opacity-40';

  return (
    <div
      data-hud
      data-testid="touch-action-arc"
      aria-label="Touch action buttons"
      className="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom,0px)+0.65rem)] right-[calc(env(safe-area-inset-right,0px)+0.55rem)] z-30 h-[196px] w-[228px] touch-none select-none"
      style={{ touchAction: 'none' }}
    >
      {/* Build — upper-left of the arc */}
      <button
        type="button"
        data-testid="touch-action-build"
        aria-label="Toggle Sanctuary Build Mode"
        aria-pressed={buildMode}
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture */ } setBuildMode(!buildMode); haptics.tap(); clickTone('wood'); }}
        className={`${arcBtn} bottom-[98px] right-[82px] h-[52px] w-[52px] ${buildMode ? 'border-emerald-400/60 bg-emerald-400/15 text-emerald-500' : 'text-foreground'}`}
      >
        <Hammer className="h-4 w-4" aria-hidden="true" />
        <span className="text-[8px] font-bold uppercase tracking-wide">Build</span>
      </button>

      {/* Emotes — top of the arc above Jump */}
      <button
        type="button"
        data-testid="touch-action-emotes"
        aria-label="Open the emote wheel"
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture */ } setEmoteOpen(true); haptics.emote(); clickTone('wood'); }}
        className={`${arcBtn} bottom-[76px] right-[14px] h-[52px] w-[52px] text-foreground`}
      >
        <Smile className="h-4 w-4" aria-hidden="true" />
        <span className="text-[8px] font-bold uppercase tracking-wide">Emote</span>
      </button>

      {/* Contextual Sit / Stand / Enter — middle-left of the arc */}
      <button
        type="button"
        data-testid={contextTestId}
        aria-label={contextAria}
        disabled={!contextEnabled}
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture */ } runContextAction(); }}
        className={`${arcBtn} bottom-[42px] right-[138px] h-[52px] w-[52px] ${contextEnabled ? 'text-foreground' : 'text-muted-foreground'}`}
      >
        <Armchair className="h-4 w-4" aria-hidden="true" />
        <span className="text-[8px] font-bold uppercase tracking-wide">{contextLabel}</span>
      </button>

      {/* Roll / Dash — left of Jump */}
      <button
        type="button"
        data-testid="touch-action-roll"
        aria-label="Roll or dash"
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture */ } inputBus.roll = true; haptics.roll(); clickTone('wood'); }}
        className={`${arcBtn} bottom-[6px] right-[72px] h-[52px] w-[52px] text-foreground`}
      >
        <Wind className="h-4 w-4" aria-hidden="true" />
        <span className="text-[8px] font-bold uppercase tracking-wide">Roll</span>
      </button>

      {/* Jump — primary bottom-right thumb button */}
      <button
        type="button"
        data-testid="touch-action-jump"
        aria-label="Jump"
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture */ } inputBus.jump = true; haptics.jump(); clickTone('wood'); }}
        className={`${arcBtn} bottom-0 right-0 h-16 w-16 border-foreground/25 bg-foreground/15 text-foreground`}
      >
        <ArrowUp className="h-5 w-5" aria-hidden="true" />
        <span className="text-[9px] font-black uppercase tracking-wide">Jump</span>
      </button>
    </div>
  );
}

// ─── In-game settings panel (shader, weather, camera, controls, graphics) ────

function SettingRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-foreground/[0.05] p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-xs font-semibold">{label}</p>
        {hint && <p className="text-[11px] leading-snug text-muted-foreground">{hint}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

const CHIP_ON = 'bg-foreground text-background';
const CHIP_OFF = 'bg-foreground/[0.06] text-muted-foreground hover:text-foreground';

function GameSettingsPanel() {
  const panel = useWorldUI((s) => s.settingsPanel);
  const setSettingsPanel = useWorldUI((s) => s.setSettingsPanel);
  const shaderMode = useWorldUI((s) => s.shader);
  const setShader = useWorldUI((s) => s.setShader);
  const cameraPreset = useWorldUI((s) => s.cameraPreset);
  const setCameraPreset = useWorldUI((s) => s.setCameraPreset);
  const sensitivity = useWorldUI((s) => s.lookSensitivity);
  const setSensitivity = useWorldUI((s) => s.setLookSensitivity);
  const resetView = useWorldUI((s) => s.resetView);
  const weatherMode = useNexus((s) => s.settings.weatherMode);
  const customWeather = useNexus((s) => s.settings.customWeather);
  const hapticsOn = useNexus((s) => s.settings.haptics);
  const pressSounds = useNexus((s) => s.settings.pressSounds);
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const setSetting = useNexus((s) => s.setSetting);

  useEffect(() => {
    if (!panel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setSettingsPanel(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [panel, setSettingsPanel]);

  if (!panel) return null;

  const chip = 'min-h-11 rounded-full px-3 text-[11px] font-semibold transition-colors sm:min-h-9';

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/45 p-2 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Game settings"
      onPointerDown={(e) => { if (e.target === e.currentTarget) setSettingsPanel(null); }}
    >
      <div
        data-testid="game-settings-panel"
        className="glass-strong slim-scroll max-h-[92dvh] w-full max-w-md space-y-3 overflow-y-auto overscroll-contain rounded-3xl border border-foreground/15 p-3 shadow-2xl sm:p-4"
        style={{
          paddingTop: 'calc(env(safe-area-inset-top, 0px) + 0.75rem)',
          paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.75rem)',
        }}
      >
        <div className="flex items-center gap-2">
          <Settings className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="flex-1 text-sm font-black tracking-tight">Game Settings</h2>
          <button
            type="button"
            data-testid="game-settings-close"
            onClick={() => { setSettingsPanel(null); clickTone('wood'); }}
            aria-label="Close game settings"
            className="grid h-11 w-11 place-items-center rounded-full border border-foreground/15 text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Camera */}
        <SettingRow label="Camera" hint="Quick framing presets. Drag the scene to look around.">
          <div className="glass-chip flex flex-wrap gap-1 rounded-2xl p-1">
            {(Object.keys(CAMERA_PRESET_LABELS) as CameraPreset[]).map((p) => (
              <button
                key={p}
                type="button"
                data-testid={`camera-preset-${p}`}
                aria-pressed={cameraPreset === p}
                onClick={() => { setCameraPreset(p); clickTone('wood'); }}
                className={`${chip} ${cameraPreset === p ? CHIP_ON : CHIP_OFF}`}
              >
                {CAMERA_PRESET_LABELS[p]}
              </button>
            ))}
          </div>
        </SettingRow>
        <SettingRow label="Look sensitivity" hint={`${sensitivity.toFixed(1)}× — drag and swipe response.`}>
          <input
            type="range"
            min={0.4}
            max={2}
            step={0.1}
            value={sensitivity}
            data-testid="camera-sensitivity"
            aria-label="Look sensitivity"
            onChange={(e) => setSensitivity(Number(e.target.value))}
            className="h-11 w-40 accent-foreground"
          />
          <button
            type="button"
            data-testid="camera-reset-view"
            onClick={() => { resetView(); clickTone('wood'); }}
            className={`${chip} border border-foreground/15`}
          >
            <RotateCcw className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" /> Reset View
          </button>
        </SettingRow>

        {/* Shader */}
        <SettingRow label="Shader" hint="Realistic adds soft shadows, ACES tone mapping and richer light.">
          <div className="glass-chip flex gap-1 rounded-full p-1">
            {(['classic', 'realistic'] as const).map((m) => (
              <button
                key={m}
                type="button"
                data-testid={`settings-shader-${m}`}
                aria-pressed={shaderMode === m}
                onClick={() => { setShader(m); clickTone('wood'); }}
                className={`${chip} capitalize ${shaderMode === m ? CHIP_ON : CHIP_OFF}`}
              >
                {m}
              </button>
            ))}
          </div>
        </SettingRow>

        {/* Weather */}
        <SettingRow label="Weather" hint="Auto follows the clock and your focus timer.">
          <div className="glass-chip flex gap-1 rounded-full p-1">
            {(['auto', 'custom'] as const).map((m) => (
              <button
                key={m}
                type="button"
                data-testid={`settings-weather-${m}`}
                aria-pressed={weatherMode === m}
                onClick={() => { setSetting({ weatherMode: m }); clickTone('wood'); }}
                className={`${chip} capitalize ${weatherMode === m ? CHIP_ON : CHIP_OFF}`}
              >
                {m}
              </button>
            ))}
          </div>
          <div className="flex w-full flex-wrap gap-1.5">
            {WEATHER_PRESET_ORDER.map((p: WeatherPreset) => {
              const on = weatherMode === 'custom' && customWeather === p;
              return (
                <button
                  key={p}
                  type="button"
                  data-testid={`settings-weather-${p}`}
                  aria-pressed={on}
                  onClick={() => {
                    setSetting({ weatherMode: 'custom', customWeather: p });
                    clickTone('wood');
                  }}
                  className={`min-h-11 rounded-full px-3 text-[11px] font-medium transition-colors sm:min-h-8 ${on ? CHIP_ON : CHIP_OFF}`}
                >
                  {WEATHER_PRESETS[p].label}
                </button>
              );
            })}
          </div>
        </SettingRow>

        {/* Controls & graphics */}
        <SettingRow label="Controls" hint="Haptic feedback and UI sounds on press.">
          <button
            type="button"
            data-testid="settings-haptics"
            aria-pressed={hapticsOn}
            onClick={() => { setSetting({ haptics: !hapticsOn }); clickTone('wood'); }}
            className={`${chip} ${hapticsOn ? CHIP_ON : CHIP_OFF}`}
          >
            Haptics {hapticsOn ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            data-testid="settings-sounds"
            aria-pressed={pressSounds}
            onClick={() => { setSetting({ pressSounds: !pressSounds }); clickTone('wood'); }}
            className={`${chip} ${pressSounds ? CHIP_ON : CHIP_OFF}`}
          >
            Sounds {pressSounds ? 'On' : 'Off'}
          </button>
        </SettingRow>
        <SettingRow label="Graphics" hint="Lite graphics turns off heavy 3D effects on slow phones.">
          <button
            type="button"
            data-testid="settings-graphics"
            aria-pressed={reduce3d}
            onClick={() => { setSetting({ reduce3d: !reduce3d }); clickTone('wood'); }}
            className={`${chip} ${reduce3d ? CHIP_ON : CHIP_OFF}`}
          >
            {reduce3d ? 'Lite' : 'Full'}
          </button>
        </SettingRow>
        <p className="px-1 text-[10px] leading-snug text-muted-foreground">
          Resolution adapts to your device automatically (1.0×–1.5× on phones).
        </p>
      </div>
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
  const nearSeatId = useWorldUI((s) => s.nearSeatId);
  const seatedSeatId = useWorldUI((s) => s.seatedSeatId);
  const focusPickerOpen = useWorldUI((s) => s.focusPickerOpen);
  const setFocusPickerOpen = useWorldUI((s) => s.setFocusPickerOpen);
  const openBuilding = useWorldUI((s) => s.openBuilding);
  const mapOpen = useWorldUI((s) => s.mapOpen);
  const cameraMode = useWorldUI((s) => s.camera);
  const setCamera = useWorldUI((s) => s.setCamera);
  const cycleCamera = useWorldUI((s) => s.cycleCamera);
  const quickToggleCamera = useWorldUI((s) => s.quickToggleCamera);
  const hudHidden = useWorldUI((s) => s.hudHidden);
  const setHudHidden = useWorldUI((s) => s.setHudHidden);
  const touchActions = useWorldUI((s) => s.touchActions);
  const setTouchActions = useWorldUI((s) => s.setTouchActions);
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
  const [simCollapsed, setSimCollapsed] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  // Store the peer id, not a snapshot: the modal follows live presence updates
  // and closes if the friend leaves the room.
  const [showcasePeerId, setShowcasePeerId] = useState<string | null>(null);

  const streak = useMemo(() => computeStreak(dailyLogs), [dailyLogs]);
  const isBreak = pomo.phase === 'break' || pomo.phase === 'longBreak';
  const peers = multiplayer?.peerList ?? [];
  const showcasePeer = showcasePeerId
    ? peers.find((p) => p.user_id === showcasePeerId) ?? null
    : null;
  const isTouch = useIsTouchDevice();
  // Zen / Photo view hides every HUD layer, leaving only a small restore chip.
  const photoMode = hudHidden;
  const touchUiVisible = !photoMode && !openBuilding && !mapOpen && !focusPickerOpen;

  // E = interact, M = back to App Mode, C = cycle cameras, V = quick first/third,
  // P = photo mode, H = hide/show HUD, B = Build Mode, R = rotate in Build Mode.
  // Interior overlays own the keyboard: only Esc leaves them (ModuleOverlay).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      const world = useWorldUI.getState();
      if (world.settingsPanel) return; // settings panel handles its own Esc
      if (world.focusPickerOpen) return; // subject picker owns Esc and locks movement
      if (world.openBuilding) return; // full input isolation in the interior
      const k = e.key.toLowerCase();
      if (world.seatedSeatId) {
        if (k === 'e' || k === ' ' || k === 'enter') {
          e.preventDefault();
          world.standUp();
          haptics.stand();
          clickTone('wood');
        } else if (k === 'm') {
          setSetting({ workspaceMode: 'app' });
        }
        return;
      }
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
        if (world.nearSeatId) {
          world.sit(world.nearSeatId);
          haptics.sit();
          clickTone('wood');
          return;
        }
        const near = world.nearBuilding;
        if (near) interactBuilding(near);
        // Open space: E opens the emote wheel (not in the iso map, where E rotates).
        // Near a building E/Enter still interacts; G opens emotes anywhere.
        else if (k === 'e' && world.camera !== 'iso') { world.setEmoteOpen(true); haptics.emote(); clickTone('wood'); }
      } else if (k === 'g') {
        // G opens the emote wheel everywhere, including next to a building.
        world.setEmoteOpen(true);
        haptics.emote();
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
  const nearSeat = nearSeatId ? seatById(nearSeatId) : null;
  const seatedSeat = seatedSeatId ? seatById(seatedSeatId) : null;
  const overlayFrozen = openBuilding !== null || buildMode || mapOpen || focusPickerOpen;
  const startFocusFor = useCallback((subjectId: string, minutes: number) => {
    if (multiplayer && (isHost || !room)) {
      multiplayer.broadcastPomodoro({
        kind: 'start_focus',
        endsAt: Date.now() + minutes * 60000,
        durationMin: minutes,
        subjectId,
      });
      multiplayer.broadcastStatus('focusing', null);
    }
  }, [multiplayer, isHost, room]);

  const interact = useCallback(() => {
    const world = useWorldUI.getState();
    if (world.nearSeatId) {
      world.sit(world.nearSeatId);
      haptics.sit();
      clickTone('wood');
      return;
    }
    if (world.nearBuilding) {
      interactBuilding(world.nearBuilding);
      haptics.tap();
    }
  }, []);

  const takePhoto = useCallback(() => {
    haptics.photo();
    clickTone('glass');
    captureWorldPhoto();
  }, []);

  const toggleZenHud = useCallback(() => {
    const next = !useWorldUI.getState().hudHidden;
    setHudHidden(next);
    haptics.tap();
    clickTone('wood');
  }, [setHudHidden]);

  return (
    <>
      {/* Zen / Photo view: everything hides except a compact restore + capture chip. */}
      {photoMode && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] z-40 flex justify-center px-3">
          <div className="glass-strong pointer-events-auto flex items-center gap-1 rounded-full border border-foreground/12 p-1 pl-2.5 text-[11px] text-muted-foreground shadow-2xl">
            <span className="hidden items-center gap-1.5 pr-1 sm:flex">
              <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Zen view
            </span>
            <button
              type="button"
              data-testid="zen-photo-button"
              onClick={takePhoto}
              aria-label="Capture and share a Sanctuary photo"
              className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold text-foreground transition-colors hover:bg-foreground/10"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              Photo
            </button>
            <button
              type="button"
              data-testid="zen-exit-button"
              onClick={() => { setHudHidden(false); haptics.tap(); clickTone('wood'); }}
              aria-label="Show the HUD again"
              className="inline-flex h-11 items-center gap-1.5 rounded-full bg-foreground px-3.5 text-[11px] font-semibold text-background"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              Show HUD
            </button>
          </div>
        </div>
      )}

      {!photoMode && (<>
      {/* Top-left: avatar + prompt + streak + coins */}
      <div className={`pointer-events-none fixed left-[calc(env(safe-area-inset-left,0px)+0.75rem)] z-30 flex items-start gap-2 md:left-3 ${isTouch ? 'top-[calc(env(safe-area-inset-top,0px)+0.25rem)]' : 'top-[calc(env(safe-area-inset-top,0px)+0.75rem)] md:top-3'}`}>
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
        <div className={`hidden sm:block ${simCollapsed ? 'w-fit' : ''}`}>
          <SimStatus
            variant="hud"
            collapsed={simCollapsed}
            onToggle={() => { setSimCollapsed((v) => !v); clickTone('wood'); }}
          />
        </div>
        </div>
      </div>

      {/* Proximity prompts: building enter, seat sit, or seated study state.
          Touch devices get a tappable ≥44px button and never see key badges;
          desktop keeps the [E] / [Space] keyboard hints. */}
      <AnimatePresence>
        {nearMeta && !overlayFrozen && !nearSeatId && !seatedSeatId && (
          <motion.div
            key={nearMeta.id}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="glass-strong pointer-events-none fixed left-1/2 top-[4.6rem] z-30 max-w-[calc(100vw-1.5rem)] -translate-x-1/2 rounded-2xl border border-foreground/12 px-3.5 py-1.5 text-center max-lg:top-[calc(env(safe-area-inset-top,0px)+9.8rem)]"
          >
            <p className="text-xs font-semibold">{nearMeta.prompt}</p>
            {isTouch ? (
              <button
                type="button"
                data-testid="prompt-enter-btn"
                onClick={() => { interact(); }}
                className="pointer-events-auto mt-1 inline-flex h-11 min-w-[8.5rem] items-center justify-center rounded-full bg-foreground px-4 text-xs font-bold text-background"
              >
                {/^enter/i.test(nearMeta.prompt) ? nearMeta.prompt : `Enter ${nearMeta.prompt}`}
              </button>
            ) : (
              <p className="text-[10px] text-muted-foreground">
                <span className="kbd">E</span> enter · {campus.buildings[nearMeta.id].blurb}
              </p>
            )}
          </motion.div>
        )}
        {nearSeat && !overlayFrozen && !seatedSeatId && (
          <motion.div
            key={`seat-${nearSeat.id}`}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            data-testid="seat-prompt"
            className="glass-strong pointer-events-none fixed left-1/2 top-[4.6rem] z-30 max-w-[calc(100vw-1.5rem)] -translate-x-1/2 rounded-2xl border border-foreground/12 px-3.5 py-1.5 text-center max-lg:top-[calc(env(safe-area-inset-top,0px)+9.8rem)]"
          >
            <p className="text-xs font-semibold">Sit at {nearSeat.label}</p>
            {isTouch ? (
              <button
                type="button"
                data-testid="prompt-sit-btn"
                onClick={() => { interact(); }}
                className="pointer-events-auto mt-1 inline-flex h-11 min-w-[8.5rem] items-center justify-center rounded-full bg-foreground px-4 text-xs font-bold text-background"
              >
                Sit
              </button>
            ) : (
              <p className="text-[10px] text-muted-foreground">
                <span className="kbd">E</span> sit · study facing the desk
              </p>
            )}
          </motion.div>
        )}
        {seatedSeat && !overlayFrozen && (
          <motion.div
            key={`seated-${seatedSeat.id}`}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            data-testid="seated-prompt"
            className="glass-strong pointer-events-none fixed left-1/2 top-[4.6rem] z-30 max-w-[calc(100vw-1.5rem)] -translate-x-1/2 rounded-2xl border border-emerald-400/30 px-3.5 py-1.5 text-center max-lg:top-[calc(env(safe-area-inset-top,0px)+9.8rem)]"
          >
            <p className="text-xs font-semibold">Studying at {seatedSeat.label}</p>
            {isTouch ? (
              <button
                type="button"
                data-testid="prompt-stand-btn"
                onClick={() => {
                  useWorldUI.getState().standUp();
                  haptics.stand();
                  clickTone('wood');
                }}
                className="pointer-events-auto mt-1 inline-flex h-11 min-w-[8.5rem] items-center justify-center rounded-full bg-foreground px-4 text-xs font-bold text-background"
              >
                Stand Up
              </button>
            ) : (
              <p className="text-[10px] text-muted-foreground">
                <span className="kbd">E</span> / <span className="kbd">Space</span> / move to stand up
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top-center: dedicated timer badge + primary world action bar */}
      <div className={`pointer-events-none fixed left-1/2 z-30 flex -translate-x-1/2 flex-col items-center ${isTouch ? 'top-[calc(env(safe-area-inset-top,0px)+0.25rem)]' : 'top-[calc(env(safe-area-inset-top,0px)+0.75rem)] lg:top-3 max-lg:top-[calc(env(safe-area-inset-top,0px)+5.7rem)]'}`}>
        <div className="flex items-center gap-1.5 whitespace-nowrap sm:gap-2">
          <button
            onClick={() => { setTowerOpen((v) => !v); clickTone('wood'); }}
            data-testid="hud-timer"
            className={`island-shell pointer-events-auto inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 sm:h-10 sm:px-4 ${isBreak ? 'border-orange-400/40' : 'border-foreground/12'}`}
            aria-label="Open clock tower pomodoro panel"
          >
            <span className={`island-live-dot h-1.5 w-1.5 shrink-0 rounded-full ${pomo.phase === 'focus' ? 'animate-pulse bg-emerald-400' : isBreak ? 'animate-pulse bg-orange-400' : 'bg-foreground/40'}`} />
            <span className="font-mono text-sm font-bold tabular-nums">{text}</span>
            <span className="hidden text-[10px] uppercase tracking-[0.16em] text-muted-foreground lg:inline">{phase}</span>
          </button>
          <button
            type="button"
            onClick={() => { setFocusPickerOpen(!focusPickerOpen); clickTone('wood'); }}
            data-testid="focus-button"
            aria-haspopup="dialog"
            aria-expanded={focusPickerOpen}
            aria-label="Open the focus subject picker"
            className="glass-strong pointer-events-auto inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-foreground/12 px-3 text-[11px] font-semibold transition-colors hover:bg-foreground/10"
          >
            <Focus className="h-3.5 w-3.5 shrink-0" />
            <span>Focus</span>
          </button>
          <div className="glass-strong pointer-events-auto flex items-center gap-0.5 rounded-full border border-foreground/12 p-1">
            <button
              type="button"
              onClick={() => { setInviteOpen(true); clickTone('wood'); }}
              data-testid="hud-invite"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-0 text-[11px] font-semibold transition-colors hover:bg-foreground/10 xl:w-auto xl:px-2.5"
              aria-label="Invite friends to a study room"
            >
              <Users className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden xl:inline">{peers.length > 0 ? `${peers.length + 1} here` : 'Invite'}</span>
            </button>
            <button
              type="button"
              onClick={() => { setShopOpen(true); clickTone('wood'); }}
              data-testid="hud-boutique"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-0 text-[11px] font-semibold transition-colors hover:bg-foreground/10 xl:w-auto xl:px-2.5"
              aria-label="Open the Style Boutique"
              title="Style Boutique"
            >
              <Shirt className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden xl:inline">Boutique</span>
            </button>
            <button
              type="button"
              onClick={() => { if (!buildMode) { setEmoteOpen(true); clickTone('wood'); } }}
              className="hidden h-11 w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-0 text-[11px] font-semibold transition-colors hover:bg-foreground/10 lg:inline-flex xl:w-auto xl:px-2.5"
              aria-label="Open the emote wheel"
              title="Emotes — wave, cheer, bow and more (E in open space, or G anywhere)"
            >
              <Smile className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden xl:inline">Emotes</span>
            </button>
            <button
              type="button"
              onClick={() => { resetView(); clickTone('wood'); }}
              className="hidden h-11 w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-0 text-[11px] font-semibold transition-colors hover:bg-foreground/10 lg:inline-flex xl:w-auto xl:px-2.5"
              aria-label={buildMode || cameraMode === 'iso' ? 'Center the Sim map on the character' : 'Reset the camera view behind the character'}
              title={buildMode || cameraMode === 'iso' ? 'Center on Character' : 'Reset View'}
            >
              {buildMode || cameraMode === 'iso' ? <LocateFixed className="h-3.5 w-3.5 shrink-0" /> : <RotateCcw className="h-3.5 w-3.5 shrink-0" />}
              <span className="hidden xl:inline">Reset View</span>
            </button>
            <button
              type="button"
              onClick={() => { setBuildMode(!buildMode); clickTone('wood'); }}
              className={`hidden h-11 w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-0 text-[11px] font-semibold transition-colors hover:bg-foreground/10 lg:inline-flex xl:w-auto xl:px-2.5 ${buildMode ? 'bg-emerald-400/15 text-emerald-500' : ''}`}
              aria-pressed={buildMode}
              aria-label="Toggle Sanctuary Build Mode"
              title="Sanctuary Builder — drag and drop shrines and decorations"
            >
              <Hammer className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden xl:inline">Build</span>
            </button>
            <button
              type="button"
              onClick={() => setSetting({ workspaceMode: 'app' })}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-0 text-[11px] font-semibold transition-colors hover:bg-foreground/10 xl:w-auto xl:px-2.5"
              aria-label="Switch to App Mode"
              title="Switch to App Mode"
            >
              <Gamepad2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden xl:inline">App Mode</span>
            </button>
          </div>
        </div>
        <AnimatePresence>
          {towerOpen && (
            <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="mt-2 flex justify-center">
              <TowerPanel multiplayer={multiplayer} isHost={isHost || !room} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Top-right: clean utility + map cluster */}
      <div className={`pointer-events-none fixed right-[calc(env(safe-area-inset-right,0px)+0.75rem)] z-30 flex flex-col items-end gap-2.5 md:right-3 ${isTouch ? 'top-[calc(env(safe-area-inset-top,0px)+0.25rem)]' : 'top-[calc(env(safe-area-inset-top,0px)+0.75rem)] md:top-3'}`}>
        <div className="pointer-events-auto flex items-start gap-2.5">
          <button
            type="button"
            data-testid="hud-settings"
            onClick={() => { useWorldUI.getState().setSettingsPanel('game'); haptics.tap(); clickTone('wood'); }}
            className="glass-strong grid h-11 w-11 shrink-0 place-items-center rounded-full border border-foreground/15 text-foreground transition-colors hover:bg-foreground/10"
            aria-label="Open in-game settings"
            title="Game Settings"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="hud-camera-settings"
            onClick={() => { useWorldUI.getState().setSettingsPanel('camera'); haptics.tap(); clickTone('wood'); }}
            className="glass-strong grid h-11 w-11 shrink-0 place-items-center rounded-full border border-foreground/15 text-foreground transition-colors hover:bg-foreground/10"
            aria-label="Open camera settings"
            title="Camera Settings"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="shader-toggle"
            onClick={() => { setShader(realisticShader ? 'classic' : 'realistic'); haptics.tap(); clickTone('wood'); }}
            className={`glass-strong hidden h-11 w-11 shrink-0 place-items-center rounded-full border transition-colors md:grid ${realisticShader ? 'border-amber-400/50 bg-amber-400/15 text-amber-500' : 'border-foreground/12'}`}
            aria-pressed={realisticShader}
            aria-label={`Toggle Realistic Shader (currently ${realisticShader ? 'Realistic' : 'Classic'})`}
            title={`Shader: ${realisticShader ? 'Realistic' : 'Classic'}`}
          >
            <Sparkles className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-testid="hud-hide-toggle"
            onClick={toggleZenHud}
            className="glass-strong grid h-11 w-11 shrink-0 place-items-center rounded-full border border-foreground/12 transition-colors hover:bg-foreground/10 xl:hidden"
            aria-label="Hide HUD for a pure Sanctuary view"
            title="Hide HUD — Zen view (H)"
          >
            <EyeOff className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-testid="photo-mode-button"
            onClick={takePhoto}
            className="glass-strong grid h-11 w-11 shrink-0 place-items-center rounded-full border border-foreground/12 transition-colors hover:bg-foreground/10 xl:hidden"
            aria-label="Capture and share a Sanctuary photo"
            title="Photo Mode — capture & share"
          >
            <ImageIcon className="h-4 w-4" />
          </button>
          <Minimap peers={peers} />
        </div>
        <div className="pointer-events-auto hidden md:block">
          <WeatherControlPill />
        </div>
        <div
          className="glass-strong pointer-events-auto hidden items-center gap-0.5 rounded-full border border-foreground/12 p-0.5 xl:flex"
          role="group"
          aria-label="Zen HUD and Photo Mode"
        >
          <button
            type="button"
            data-testid="hud-hide-toggle-xl"
            onClick={toggleZenHud}
            className="grid h-11 w-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
            aria-label="Hide HUD for a pure Sanctuary view"
            title="Hide HUD — Zen view (H)"
          >
            <EyeOff className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-testid="photo-mode-button-xl"
            onClick={takePhoto}
            className="grid h-11 w-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
            aria-label="Capture and share a Sanctuary photo"
            title="Photo Mode — capture & share"
          >
            <ImageIcon className="h-4 w-4" />
          </button>
        </div>
        {peers.length > 0 && (
          <div className="pointer-events-auto flex max-w-[200px] flex-wrap justify-end gap-1" data-testid="friend-roster" aria-label="Friends in this room">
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
        {/* Multi-angle cinema camera pills (C cycles, V flips first/third). */}
        <div
          className="glass-strong pointer-events-auto hidden items-center gap-0.5 rounded-full border border-foreground/12 p-0.5 xl:flex"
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

      {/* Mobile touch controls: floating left joystick + curved right thumb arc */}
      {isTouch && touchUiVisible && (
        <>
          {!buildMode && <DynamicThumbstick />}
          <TouchArc
            nearSeat={nearSeat}
            seatedSeat={seatedSeat}
            nearMeta={nearMeta}
            buildMode={buildMode}
            setBuildMode={setBuildMode}
            setEmoteOpen={setEmoteOpen}
            onInteract={interact}
          />
        </>
      )}

      {/* Bottom-center: compact keybind pill with expandable full controls */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] z-20 hidden flex-col items-center gap-2 px-3 pointer-fine:flex">
        <AnimatePresence>
          {controlsOpen && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              data-testid="controls-expanded"
              className="glass-strong pointer-events-auto flex max-w-[min(92vw,44rem)] flex-wrap justify-center gap-x-3 gap-y-1.5 rounded-2xl border border-foreground/12 px-3.5 py-2.5 text-[10px] text-muted-foreground"
            >
              <span><b className="text-foreground">WASD</b> move</span>
              <span><b className="text-foreground">drag</b> look</span>
              <span><b className="text-foreground">Space</b> jump</span>
              <span><b className="text-foreground">Shift</b> sprint</span>
              <span><b className="text-foreground">E</b> enter / sit / emotes</span>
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
            </motion.div>
          )}
        </AnimatePresence>
        <div className="glass-strong pointer-events-auto flex items-center gap-2.5 whitespace-nowrap rounded-full border border-foreground/12 px-3.5 py-1.5 text-[10px] text-muted-foreground">
          <span><b className="text-foreground">WASD</b> move</span>
          <span><b className="text-foreground">drag</b> look</span>
          <span><b className="text-foreground">Space</b> jump</span>
          <span><b className="text-foreground">Shift</b> sprint</span>
          <span><b className="text-foreground">E</b> interact</span>
          <button
            type="button"
            onClick={() => { setControlsOpen((v) => !v); clickTone('wood'); }}
            aria-expanded={controlsOpen}
            data-testid="controls-toggle"
            className="inline-flex items-center gap-1 rounded-full bg-foreground/[0.08] px-2.5 py-1 font-semibold text-foreground transition-colors hover:bg-foreground/15"
          >
            Controls
            <ChevronDown className={`h-3 w-3 transition-transform ${controlsOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      </>)}

      {focusPickerOpen && (
        <FocusSubjectPopover onClose={() => setFocusPickerOpen(false)} onStarted={startFocusFor} />
      )}
      <GameSettingsPanel />
      <EmoteWheel />
      <ModuleOverlay />
      <HangoutDrawer multiplayer={multiplayer} />
      <InviteModal room={room} onLeaveRoom={onLeaveRoom} />
      <SanctuaryMapModal peers={peers} />
      <SanctuaryShowcaseModal peer={showcasePeer} onClose={() => setShowcasePeerId(null)} />
    </>
  );
}
