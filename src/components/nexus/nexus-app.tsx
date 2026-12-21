'use client';

import { useEffect, useMemo, useRef } from 'react';
import type { ComponentType } from 'react';
import dynamic from 'next/dynamic';
import { motion } from 'framer-motion';
import { Toaster } from 'sonner';
import { useNexus, useUI } from '@/lib/nexus/store';
import type { ModuleId } from '@/lib/nexus/types';
import AuroraBackground from './aurora-background';
import DynamicIsland from './dynamic-island';
import Sidebar from './sidebar';
import Topbar from './topbar';
import StatusBar from './status-bar';
import MobileTabBar from './mobile-tabbar';
import CommandPalette from './command-palette';
import AIDrawer from './ai-drawer';
import HelpSheet from './help-sheet';
import VoiceCommand from './voice-command';
import { ModeLauncherCard } from './ModeSwitcher';

import DashboardModule from './modules/dashboard';
import DailyTrackerModule from './modules/daily-tracker';
import SessionsModule from './modules/sessions';
import TasksModule from './modules/tasks';
import HabitsModule from './modules/habits';
import AnalyticsModule from './modules/analytics';
import RoadmapModule from './modules/roadmap';
import DsaModule from './modules/dsa';
import CalendarModule from './modules/calendar';
import TimetableModule from './modules/timetable';
import NotesModule from './modules/notes';
import ReportsModule from './modules/reports';
import GradesModule from './modules/grades';
import FriendsModule from './modules/friends';
import SettingsModule from './modules/settings';
import PopupHost from './popup-host';
import WhatsNew from './whats-new';
import MotionDirector from './motion-director';
import CursorFollower from './motion/cursor-follower';
import StreakProvider from './streak-provider';
import EasterEggHost from './easter-egg';
import { SupporterHubHost } from './donate-dialog';
import { applyThemeToDocument, isDarkTheme } from '@/lib/nexus/themes';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';

/** The whole voxel campus rides in its own lazy chunk; App Mode pays zero
 *  Three.js bundle weight for it (the dashboard hero is separately lazy). */
const GameMode = dynamic(() => import('./world/GameMode'), {
  ssr: false,
  loading: () => (
    <div className="grid-bg absolute inset-0 flex flex-col items-center justify-center gap-4 bg-background">
      <div className="animate-pulse-glow text-gradient text-2xl font-black tracking-tight">STUDYCRAFT</div>
      <p className="text-xs text-muted-foreground">Generating the campus…</p>
    </div>
  ),
});

const MODULES: Record<ModuleId, ComponentType> = {
  dashboard: DashboardModule,
  tracker: DailyTrackerModule,
  sessions: SessionsModule,
  tasks: TasksModule,
  habits: HabitsModule,
  analytics: AnalyticsModule,
  roadmap: RoadmapModule,
  dsa: DsaModule,
  calendar: CalendarModule,
  timetable: TimetableModule,
  notes: NotesModule,
  reports: ReportsModule,
  grades: GradesModule,
  friends: FriendsModule,
  settings: SettingsModule,
};

function BootScreen() {
  return (
    <div className="grid-bg flex min-h-screen flex-col items-center justify-center gap-4 bg-background">
      <div className="animate-pulse-glow text-3xl font-bold tracking-tight text-gradient">STUDY HALL</div>
      <div className="flex items-center gap-1.5" aria-label="Loading Study Hall">
        {[0, 1, 2].map((i) => (
          <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-primary" style={{ animationDelay: `${i * 140}ms` }} />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Booting your productivity system…</p>
    </div>
  );
}

function urlExplicitlyRequestsGame(): boolean {
  if (typeof window === 'undefined') return false;
  const url = new URL(window.location.href);
  return url.pathname === '/world' || url.pathname.startsWith('/world/')
    || url.searchParams.get('mode') === 'game';
}

export default function NexusApp() {
  const hydrated = useNexus((s) => s._hydrated);
  const theme = useNexus((s) => s.settings.theme);
  const density = useNexus((s) => s.settings.density);
  const radius = useNexus((s) => s.settings.radius);
  const glass = useNexus((s) => s.settings.glass);
  const workspaceMode = useNexus((s) => s.settings.workspaceMode);
  const setSetting = useNexus((s) => s.setSetting);
  const cursor = useNexus((s) => s.settings.cursor);
  const active = useUI((s) => s.activeModule);
  const setPaletteOpen = useUI((s) => s.setPaletteOpen);
  const motionLevel = useEffectiveMotion();

  // Apply the mood, then the design levers, onto the document root. The store
  // fills any lever a saved snapshot predates with its default on load.
  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.density = density;
    root.dataset.radius = radius;
    root.dataset.glass = glass;
    root.dataset.cursor = cursor;
  }, [density, radius, glass, cursor]);

  // Every module starts at the top — landing mid-page after switching tabs was
  // disorienting, worse on a laptop where the wheel had already scrolled far.
  useEffect(() => {
    document.getElementById('nexus-main')?.scrollTo({ top: 0 });
  }, [active]);

  // The footer, sidebar and header sit *beside* the scroll container, so a wheel
  // over them went nowhere. Forward those to the module pane, but never steal
  // wheel from dialogs, popovers or anything that scrolls on its own.
  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.deltaY === 0) return;
      const main = document.getElementById('nexus-main');
      const target = event.target as HTMLElement | null;
      if (!main || !target || main.contains(target)) return;
      let el: HTMLElement | null = target;
      for (let depth = 0; depth < 6 && el && el !== document.body; depth += 1) {
        if (el.matches('[role="dialog"], [data-slot="dialog-content"], [data-radix-popper-content-wrapper]')) return;
        const style = window.getComputedStyle(el);
        const scrollsY = /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1;
        if (scrollsY || /(auto|scroll)/.test(style.overflowX)) return;
        el = el.parentElement;
      }
      main.scrollTop += event.deltaY;
      event.preventDefault();
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, []);

  // Global keyboard shortcuts. ⌘K works everywhere; the single-key shortcuts
  // (n / s) are App Mode only — Game Mode owns those letters for movement.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (useNexus.getState().settings.workspaceMode !== 'app') return;
      if (e.key.toLowerCase() === 'n') {
        useUI.getState().setActiveModule('tasks');
        window.dispatchEvent(new CustomEvent('nexus:new-task'));
      } else if (e.key.toLowerCase() === 's') {
        useUI.getState().setActiveModule('sessions');
        window.dispatchEvent(new CustomEvent('nexus:toggle-timer'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setPaletteOpen]);

  // URL activation: /world or ?mode=game boots the campus; everything else —
  // including a fresh open at `/` with a saved Game Mode — lands on App Mode.
  useEffect(() => {
    const apply = () => {
      const url = new URL(window.location.href);
      const qMode = url.searchParams.get('mode');
      const onWorld = url.pathname === '/world' || url.pathname.startsWith('/world/');
      const current = useNexus.getState().settings.workspaceMode;
      if (onWorld || qMode === 'game') {
        if (current !== 'game') setSetting({ workspaceMode: 'game' });
      } else if (current !== 'app') {
        setSetting({ workspaceMode: 'app' });
      }
    };
    apply();
    window.addEventListener('popstate', apply);
    return () => window.removeEventListener('popstate', apply);
  }, [setSetting]);

  // Re-check whenever the mode changes (click, palette, cloud restore): Game
  // Mode only stays on when the URL asks for it.
  useEffect(() => {
    if (urlExplicitlyRequestsGame()) {
      if (workspaceMode !== 'game') setSetting({ workspaceMode: 'game' });
    } else if (workspaceMode === 'game') {
      setSetting({ workspaceMode: 'app' });
    }
  }, [workspaceMode, setSetting]);

  // Leaving Game Mode returns to the home route and drops the ?mode=game
  // marker. Only on a real game→app transition — on mount the URL-activation
  // effect above may still be settling the saved mode.
  const prevModeRef = useRef(workspaceMode);
  useEffect(() => {
    const wasGame = prevModeRef.current === 'game';
    prevModeRef.current = workspaceMode;
    if (!wasGame || workspaceMode !== 'app') return;
    const url = new URL(window.location.href);
    if (url.pathname.startsWith('/world')) {
      window.history.replaceState(null, '', '/');
    } else if (url.searchParams.get('mode') === 'game') {
      url.searchParams.delete('mode');
      window.history.replaceState(null, '', url);
    }
  }, [workspaceMode]);

  const ActiveModule = useMemo(() => MODULES[active] ?? DashboardModule, [active]);

  if (!hydrated) return <BootScreen />;

  // ── Game Mode: the voxel campus owns the viewport; the global overlays
  // (⌘K, AI drawer, voice, pop-ups, streak, eggs) stay mounted so every
  // feature keeps working and switching back is instant.
  // Game Mode renders only with an explicit URL signal (`/world`, `?mode=game`,
  // or the marker a click writes before switching). Saved state alone never
  // opens the campus on startup.
  if (workspaceMode === 'game' && urlExplicitlyRequestsGame()) {
    return (
      <div className="relative h-[100dvh] overflow-hidden bg-background text-foreground">
        <GameMode />
        <CommandPalette />
        <HelpSheet />
        <AIDrawer />
        <VoiceCommand />
        <WhatsNew />
        {/* Popup nudges are a desk/app-mode surface; Game Mode keeps its own
            HUD and touch controls clear. */}
        <MotionDirector />
        <StreakProvider />
        <EasterEggHost />
        <SupporterHubHost />
        {/* Top-center in Game Mode so toasts never cover the phone\'s bottom
            joystick or Jump / Roll controls. */}
        <Toaster
          position="top-center"
          offset={{ top: 156 }}
          mobileOffset={{ top: 156 }}
          toastOptions={{
            classNames: {
              toast: 'max-w-[min(23rem,calc(100vw-1.5rem))]',
              title: '!text-xs',
              description: '!text-[11px] !leading-snug',
            },
          }}
          richColors
          closeButton
          theme={isDarkTheme(theme) ? 'dark' : 'light'}
        />
      </div>
    );
  }

  return (
    <div className="relative flex h-[100dvh] flex-col overflow-hidden bg-background text-foreground">
      {/* GlassOS living aurora backdrop (fixed, z-0) */}
      <AuroraBackground />

      <div className="relative z-10 flex min-h-0 flex-1">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar />
          <main id="nexus-main" className="slim-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-28 [scrollbar-gutter:stable] [scrollbar-width:thin] sm:p-5 sm:pb-28 lg:p-6 lg:pb-6" tabIndex={-1}>
            {/* First-entry Game Mode launcher (dashboard only, once per device). */}
            {active === 'dashboard' && (
              <div className="mx-auto mb-4 w-full max-w-7xl">
                <ModeLauncherCard />
              </div>
            )}
            {/* Spring entrance, but no exit gate: with `mode="wait"` a throttled
                rAF (background tab) could leave the old module mounted forever. */}
            <motion.div
              key={active}
              initial={motionLevel === 'off' ? false : motionLevel === 'calm' ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.985 }}
              animate={motionLevel === 'calm' ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
              transition={motionLevel === 'calm' ? { duration: 0.18, ease: 'easeOut' } : { type: 'spring', stiffness: 260, damping: 26, mass: 0.9 }}
              className="mx-auto w-full max-w-7xl"
            >
              <ActiveModule />
            </motion.div>
          </main>
          <StatusBar />
        </div>
      </div>

      <MobileTabBar />

      <CommandPalette />
      <HelpSheet />
      <AIDrawer />
      <VoiceCommand />
      <WhatsNew />
      <PopupHost />
      <DynamicIsland />
      <MotionDirector />
      <CursorFollower />
      <StreakProvider />
      <EasterEggHost />
      <SupporterHubHost />
      <Toaster position="bottom-right" richColors closeButton theme={isDarkTheme(theme) ? 'dark' : 'light'} />
    </div>
  );
}

/** Navigate programmatically from anywhere (used by palette/notifications). */
export function gotoModule(m: ModuleId) {
  useUI.getState().setActiveModule(m);
  document.getElementById('nexus-main')?.scrollTo({ top: 0 });
}
