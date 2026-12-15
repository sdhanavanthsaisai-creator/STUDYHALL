'use client';

import { useMemo } from 'react';
import {
  Search, Bell, Sparkles, Menu, Sun, Moon, MonitorSmartphone,
  Palette, AlertTriangle, CalendarClock, CircleHelp, Zap, Radar, type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { motion } from 'framer-motion';
import { useNexus, useUI } from '@/lib/nexus/store';
import type { ThemeId } from '@/lib/nexus/types';
import { moduleMeta } from '@/lib/nexus/constants';
import { revealThemeSwitch, themeById } from '@/lib/nexus/themes';
import { todayKey, fmtDayFull, isOverdue, computeStreak, dayTotalMinutes } from '@/lib/nexus/utils';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { NavList } from './sidebar';
import StreakPopover from './streak-popover';
import StreakAnnouncer from './motion/streak-announcer';
import { GameEntryButton } from './ModeSwitcher';

/**
 * The six quick moods this menu offers. Names, order and the "New" tag all
 * come from THEMES, so a mood is renamed or released in one place.
 */
const QUICK_THEMES: { id: ThemeId; icon: LucideIcon }[] = [
  { id: 'comic', icon: Zap },
  { id: 'hud', icon: Radar },
  { id: 'dark', icon: Moon },
  { id: 'light', icon: Sun },
  { id: 'oled', icon: MonitorSmartphone },
  { id: 'cyberpunk', icon: Palette },
];

const THEME_OPTIONS = QUICK_THEMES.map(({ id, icon }) => ({ ...themeById(id), icon }));

type Notification = { id: string; title: string; detail: string; tone: 'danger' | 'warning' | 'info'; module: string };

export default function Topbar() {
  const profile = useNexus((s) => s.profile);
  const theme = useNexus((s) => s.settings.theme);
  const ActiveThemeIcon = THEME_OPTIONS.find((t) => t.id === theme)?.icon;
  const setSetting = useNexus((s) => s.setSetting);
  const tasks = useNexus((s) => s.tasks);
  const exams = useNexus((s) => s.exams);
  const dailyLogs = useNexus((s) => s.dailyLogs);
  const setActiveModule = useUI((s) => s.setActiveModule);
  const setPaletteOpen = useUI((s) => s.setPaletteOpen);
  const setAiOpen = useUI((s) => s.setAiOpen);
  const setHelpOpen = useUI((s) => s.setHelpOpen);
  const mobileNavOpen = useUI((s) => s.mobileNavOpen);
  const setMobileNavOpen = useUI((s) => s.setMobileNavOpen);
  const activeModule = useUI((s) => s.activeModule);


  const notifications = useMemo<Notification[]>(() => {
    const today = todayKey();
    const list: Notification[] = [];
    for (const t of tasks) {
      if (t.status === 'done') continue;
      if (isOverdue(t)) {
        list.push({ id: t.id, title: t.title, detail: `Overdue since ${fmtDayFull(t.dueDate!)}`, tone: 'danger', module: 'tasks' });
      } else if (t.dueDate === today) {
        list.push({ id: t.id, title: t.title, detail: 'Due today', tone: 'warning', module: 'tasks' });
      }
    }
    const in7 = new Date();
    in7.setDate(in7.getDate() + 7);
    for (const e of exams) {
      if (e.date >= today && e.date <= in7.toISOString().slice(0, 10)) {
        list.push({ id: e.id, title: e.title, detail: `${e.type === 'exam' ? 'Exam' : 'Deadline'} · ${fmtDayFull(e.date)}`, tone: 'info', module: 'calendar' });
      }
    }
    return list;
  }, [tasks, exams]);

  const moduleLabel = moduleMeta(activeModule).label;

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-0 px-3 md:glass md:border-x-0 md:border-t-0 md:px-5 max-md:pt-[env(safe-area-inset-top,0px)]">
      {/* Mobile nav */}
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="h-11 w-11 min-h-11 min-w-11 shrink-0 rounded-full lg:hidden" aria-label="Open navigation">
            <Menu className="h-5 w-5" aria-hidden="true" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="glass-strong w-64 p-0">
          <SheetHeader className="px-4 pb-0 pt-4">
            <SheetTitle className="text-left text-sm font-bold text-gradient">STUDY HALL</SheetTitle>
          </SheetHeader>
          <div className="px-3 pt-2">
            <button
              onClick={() => { setMobileNavOpen(false); setPaletteOpen(true); }}
              className="glass-chip flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs text-muted-foreground transition-colors hover:text-foreground"
              aria-label="Open command palette (Cmd+K)"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="flex-1 text-left">Search & commands</span>
              <span className="kbd">⌘K</span>
            </button>
          </div>
          <NavList collapsed={false} onNavigate={() => setMobileNavOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="hidden min-w-0 max-w-[9.5rem] shrink-0 sm:block xl:max-w-[15rem]">
        <p className="truncate text-sm font-black tracking-tight">{moduleLabel}</p>
        <p className="hidden truncate text-[11px] text-muted-foreground sm:block">{fmtDayFull(todayKey())} · {profile.university}</p>
      </div>

      {/* Centre slot: from md up the Dynamic Island portals its compact pill in
          here, so the two share one flex row and cannot overlap. Below md the
          island renders its own fixed capsule, and this slot stays collapsed. */}
      <div
        id="island-slot"
        className="hidden min-w-0 flex-1 items-center justify-center px-2 md:flex"
      />

      {/* Streak pill — the primary streak animation (flame, digits, ring).
          On phones the row is menu, island, pill: the island needs the width,
          and search and voice are in the nav sheet and the ⌘K palette. */}
      <div className="ml-auto flex shrink-0">
        <StreakPopover />
      </div>
      {/* Game button — visible on phones (44px round) and laptops (labelled pill). */}
      <div className="flex shrink-0 items-center">
        <GameEntryButton />
      </div>
      <StreakAnnouncer />

      <div className="flex shrink-0 items-center gap-1 max-sm:hidden">
        <Button variant="ghost" size="icon" onClick={() => setHelpOpen(true)} aria-label="How Study Hall works" className="shrink-0">
          <CircleHelp className="h-4.5 w-4.5" aria-hidden="true" />
        </Button>
        {/* Compact glass search trigger (lg+ — the slot and cluster come first) */}
        <motion.button
          onClick={() => setPaletteOpen(true)}
          className="glass-chip hidden shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs text-muted-foreground lg:flex"
          aria-label="Open command palette (Cmd+K)"
          whileHover={{ scale: 1.04 }}
          whileTap={{ scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 400, damping: 25 }}
        >
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="kbd">⌘K</span>
        </motion.button>

        {/* Notifications */}
        <Popover>
          <PopoverTrigger asChild>
            <motion.div
              className="inline-flex"
              whileTap={{ scale: 0.9 }}
              transition={{ type: 'spring', stiffness: 400, damping: 25 }}
            >
              <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications (${notifications.length})`}>
                <Bell className="h-4.5 w-4.5" aria-hidden="true" />
                {notifications.length > 0 && (
                  <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-0.5 text-[9px] font-bold text-background">
                    {notifications.length > 9 ? '9+' : notifications.length}
                  </span>
                )}
              </Button>
            </motion.div>
          </PopoverTrigger>
          <PopoverContent align="end" className="glass-strong w-80 p-2">
            <p className="px-2 pb-1.5 pt-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Notification center
            </p>
            <div className="slim-scroll max-h-80 space-y-1 overflow-y-auto">
              {notifications.length === 0 && (
                <p className="px-2 py-6 text-center text-xs text-muted-foreground">All clear — nothing needs attention 🎉</p>
              )}
              {notifications.slice(0, 12).map((n) => (
                <button
                  key={n.id}
                  onClick={() => setActiveModule(n.module as never)}
                  className="flex w-full items-start gap-2.5 rounded-lg p-2 text-left transition-colors hover:bg-accent"
                >
                  {n.tone === 'danger' ? (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-foreground font-medium" aria-hidden="true" />
                  ) : n.tone === 'warning' ? (
                    <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-foreground/80" aria-hidden="true" />
                  ) : (
                    <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden="true" />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-medium">{n.title}</span>
                    <span className="block text-[11px] text-muted-foreground">{n.detail}</span>
                  </span>
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>

        {/* Theme switcher (sm+ — Settings module covers mobile) */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="hidden shrink-0 xl:inline-flex" aria-label="Switch theme">
              {ActiveThemeIcon && <ActiveThemeIcon className="h-4.5 w-4.5" aria-hidden="true" />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="glass-strong">
            <DropdownMenuLabel className="text-xs text-muted-foreground">Theme</DropdownMenuLabel>
            {THEME_OPTIONS.map((t) => (
              <DropdownMenuItem
                key={t.id}
                onClick={(event) =>
                  revealThemeSwitch(t.id, () => setSetting({ theme: t.id }), { x: event.clientX, y: event.clientY })
                }
                className={cn('gap-2 text-xs', theme === t.id && 'bg-primary/10 text-primary')}
              >
                <t.icon className="h-3.5 w-3.5" aria-hidden="true" /> {t.label}
                {t.isNew && <Badge variant="secondary" className="px-1 py-0 text-[9px]">New</Badge>}
                {theme === t.id && <Badge variant="secondary" className="ml-auto px-1 py-0 text-[9px]">on</Badge>}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* AI Coach */}
        <motion.div
          className="rounded-xl"
          whileHover={{ scale: 1.04, transition: { type: 'spring', stiffness: 400, damping: 25 } }}
          whileTap={{ scale: 0.96, transition: { type: 'spring', stiffness: 400, damping: 25 } }}
          animate={{
            boxShadow: [
              '0 0 20px -4px rgba(255,255,255,0.35)',
              '0 0 30px -2px rgba(255,255,255,0.45)',
              '0 0 20px -4px rgba(255,255,255,0.35)',
            ],
          }}
          transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
        >
          <Button
            size="sm"
            onClick={() => setAiOpen(true)}
            className="gap-1.5 rounded-xl bg-foreground px-2.5 text-background transition-colors hover:bg-foreground/90"
            aria-label="Open AI productivity coach"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">AI Coach</span>
          </Button>
        </motion.div>
      </div>
    </header>
  );
}
