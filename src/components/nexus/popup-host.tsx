'use client';

// ─── Pop-up host ─────────────────────────────────────────────────────────────
// One mount point for every in-app note: the entry prompt, mood-driven random
// notes, state-aware nudges, the optional contribution card and the post-session
// summary. It is a note on the desk — no backdrop, no focus trap, and it never
// steals a click. Escape and the close button dismiss it.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useNexus, useUI } from '@/lib/nexus/store';
import { usePopups } from '@/lib/nexus/popup-store';
import Link from 'next/link';
import {
  ownerCookiePopup, pickEntryMessage, pickMoodMessage, resolveGpayNumber,
  sessionSummaryPopup, underDevPopup, type PopupMessage,
} from '@/lib/nexus/popups';
import { ownerCookieDue } from '@/lib/nexus/owner-cookie';
import { pickSmartNudge } from '@/lib/nexus/nudges';
import { GPAY_QR_SRC } from '@/lib/nexus/constants';
import {
  addDaysKey, computeStreak, dayTotalMinutes, eachDayKeys, startOfWeek, sum, todayKey,
} from '@/lib/nexus/utils';
import type { PopupIntensity } from '@/lib/nexus/types';

const ENTRY_KEY = 'nexusos:entry-prompted';
const FRIENDS_KEY = 'nexusos:cookie-seen';
const OWNER_KEY = 'nexusos:owner-cookie';
const OWNER_AT_KEY = 'nexusos:owner-cookie-at';

const INTENSITY_FACTOR: Record<PopupIntensity, number> = {
  chill: 2.4,
  normal: 1,
  coach: 0.55,
};

/** Any surface that should keep the desk clear of notes. */
function aModalIsOpen(): boolean {
  const ui = useUI.getState();
  if (ui.paletteOpen || ui.aiOpen || ui.helpOpen || ui.mobileNavOpen) return true;
  if (typeof document === 'undefined') return false;
  return !!document.querySelector('[data-slot="dialog-content"], [data-slot="alert-dialog-content"], [role="dialog"]');
}

function minutesFromHHmm(value: string): number {
  const [h, m] = value.split(':').map((n) => Number.parseInt(n, 10));
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function inQuietHours(now: Date, start: string, end: string): boolean {
  const t = now.getHours() * 60 + now.getMinutes();
  const s = minutesFromHHmm(start);
  const e = minutesFromHHmm(end);
  if (s === e) return false;
  return s < e ? t >= s && t < e : t >= s || t < e;
}

export default function PopupHost() {
  const active = usePopups((s) => s.active);
  const settings = useNexus((s) => s.settings);
  const [copied, setCopied] = useState(false);
  const [tick, setTick] = useState(0);
  const pauseStartedRef = useRef<number | null>(null);

  // Track when the focus timer was paused so a nudge can mention it.
  useEffect(() => {
    const unsub = useUI.subscribe((s, p) => {
      const was = p.timer.running;
      const now = s.timer.running;
      if (was && !now && s.timer.accumulatedMs > 0) pauseStartedRef.current = Date.now();
      if (now) pauseStartedRef.current = null;
      if (s.timer.accumulatedMs === 0) pauseStartedRef.current = null;
    });
    return unsub;
  }, []);

  const dismiss = useCallback(() => {
    setCopied(false);
    usePopups.getState().dismiss();
  }, []);

  const go = useCallback((target?: PopupMessage['target']) => {
    if (target) {
      useUI.getState().setActiveModule(target);
      document.getElementById('nexus-main')?.scrollTo({ top: 0 });
    }
    usePopups.getState().dismiss();
    setCopied(false);
  }, []);

  const copyUpi = useCallback(async (value: string) => {
    const done = () => {
      setCopied(true);
      toast.success('UPI id copied', { description: 'Paste it in any UPI or GPay app.' });
      window.setTimeout(() => setCopied(false), 1600);
    };
    try {
      await navigator.clipboard.writeText(value);
      done();
      return;
    } catch {
      // WebViews often refuse the async clipboard API; fall back to a selection.
    }
    try {
      const area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      if (ok) done();
      else toast.error('Could not copy automatically', { description: 'Long-press the id to copy it.' });
    } catch {
      toast.error('Could not copy automatically', { description: 'Long-press the id to copy it.' });
    }
  }, []);

  // ── Entry prompt: once per browser session, after the workspace settles ──
  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        if (sessionStorage.getItem(ENTRY_KEY)) return;
        if (aModalIsOpen()) return;
        sessionStorage.setItem(ENTRY_KEY, '1');
      } catch {
        return; // storage blocked — stay silent rather than nag every load
      }
      usePopups.getState().push(pickEntryMessage(useNexus.getState().settings.popupMood), { auto: true });
    }, 1500);
    return () => window.clearTimeout(id);
  }, []);

  // ── Auto notes: smart nudge first, mood note otherwise ───────────────────
  useEffect(() => {
    if (!settings.popupsEnabled) return;
    const store = usePopups.getState();
    const base = settings.popupCooldownMin * 60_000 * (INTENSITY_FACTOR[settings.popupIntensity] ?? 1);
    const jitter = Math.random() * 3 * 60_000;
    const floor = store.lastAutoAt ? 15_000 : 3 * 60_000;
    const nextAt = Math.max(
      (store.lastAutoAt || Date.now()) + base + jitter,
      store.snoozeUntil,
      Date.now() + floor,
    );

    const id = window.setTimeout(() => {
      const s = useNexus.getState();
      const cfg = s.settings;
      if (!cfg.popupsEnabled) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (cfg.quietHoursEnabled && inQuietHours(new Date(), cfg.quietStart, cfg.quietEnd)) {
        setTick((t) => t + 1); // re-arm after quiet hours rather than spinning
        return;
      }
      if (aModalIsOpen()) {
        setTick((t) => t + 1);
        return;
      }

      const today = todayKey();
      const activeHabits = s.habits.filter((h) => !h.archived);
      const minutesToday = dayTotalMinutes(s.dailyLogs[today]);
      // A running block gets the in-session copy instead of the desk notes.
      const focusRunning = useUI.getState().timer.running;

      // Rare owner ask, ahead of the ordinary notes: after real study time, not
      // mid-block, not over a dialog, once a session and no sooner than 45
      // minutes apart. Storage failure fails closed — silence beats a nag.
      let offeredThisSession = false;
      let lastOfferedAt: number | null = null;
      try {
        offeredThisSession = sessionStorage.getItem(OWNER_KEY) === '1';
        const raw = localStorage.getItem(OWNER_AT_KEY);
        lastOfferedAt = raw ? Number(raw) || null : null;
      } catch {
        offeredThisSession = true;
      }

      const cookieReason = ownerCookieDue({
        now: Date.now(),
        minutesStudiedToday: minutesToday,
        focusRunning,
        modalOpen: false,
        offeredThisSession,
        lastOfferedAt,
      });

      if (cookieReason === 'due') {
        try {
          sessionStorage.setItem(OWNER_KEY, '1');
          localStorage.setItem(OWNER_AT_KEY, String(Date.now()));
        } catch {
          /* in-memory only; the session flag above already failed closed */
        }
        usePopups.getState().push(ownerCookiePopup(resolveGpayNumber(cfg)), { auto: true });
        return;
      }

      const nudge = pickSmartNudge({
        now: new Date(),
        todayMinutes: minutesToday,
        streak: computeStreak(s.dailyLogs).current,
        overdueTasks: s.tasks.filter((t) => t.status !== 'done' && !!t.dueDate && t.dueDate < today).length,
        habitsLeft: activeHabits.filter((h) => !s.habitRecords[h.id]?.[today]).length,
        habitsTotal: activeHabits.length,
        timerRunning: focusRunning,
        timerPausedMs: pauseStartedRef.current ? Date.now() - pauseStartedRef.current : 0,
        examTomorrow: s.exams.find((e) => e.date === addDaysKey(today, 1))?.title ?? null,
        friendsCount: s.friends.length,
      });

      const popups = usePopups.getState();
      if (nudge && !popups.isShownToday(nudge.id, today)) {
        popups.push(nudge, { auto: true, markKey: nudge.id });
        return;
      }
      popups.push(
        pickMoodMessage(cfg.popupMood, popups.recentIds, focusRunning ? 'timer' : 'random'),
        { auto: true },
      );
    }, Math.min(Math.max(0, nextAt - Date.now()), 30 * 60_000));

    return () => window.clearTimeout(id);
  }, [
    settings.popupsEnabled, settings.popupCooldownMin, settings.popupIntensity,
    settings.quietHoursEnabled, settings.quietStart, settings.quietEnd,
    settings.popupMood, active, tick,
  ]);

  // ── Quiet needs no notes (visibility change re-arms the scheduler) ──────
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setTick((t) => t + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // ── Entering Friends shows the optional contribution card, once a session ─
  useEffect(() => {
    const unsub = useUI.subscribe((s, p) => {
      if (s.activeModule !== 'friends' || p.activeModule === 'friends') return;
      try {
        if (sessionStorage.getItem(FRIENDS_KEY)) return;
        sessionStorage.setItem(FRIENDS_KEY, '1');
      } catch {
        return;
      }
      const upi = resolveGpayNumber(useNexus.getState().settings);
      // Entering Friends announces the build state once per session; the
      // "Buy a cookie" button still opens the plain contribution card.
      usePopups.getState().push(underDevPopup('friends', upi));
    });
    return unsub;
  }, []);

  // ── Window events: settings preview and post-session summary ────────────
  useEffect(() => {
    // The preview should show what you would actually get right now, including
    // the in-session bank while the focus timer is running.
    const onTest = () => {
      const cfg = useNexus.getState().settings;
      const focusRunning = useUI.getState().timer.running;
      usePopups.getState().push(pickMoodMessage(cfg.popupMood, [], focusRunning ? 'timer' : 'random'));
    };
    const onSession = (event: Event) => {
      const detail = (event as CustomEvent<{ minutes?: number; subject?: string }>).detail;
      const minutes = Math.max(1, Math.round(detail?.minutes ?? 0));
      const subject = detail?.subject ?? 'your subject';
      const s = useNexus.getState();
      const keys = eachDayKeys(startOfWeek(new Date()), new Date());
      const weekMinutes = sum(keys.map((k) => dayTotalMinutes(s.dailyLogs[k])));
      usePopups.getState().push(sessionSummaryPopup(minutes, subject, weekMinutes));
    };
    window.addEventListener('nexus:test-popup', onTest);
    window.addEventListener('nexus:session-complete', onSession);
    return () => {
      window.removeEventListener('nexus:test-popup', onTest);
      window.removeEventListener('nexus:session-complete', onSession);
    };
  }, []);

  // ── Escape dismisses, unless a dialog is using Escape itself ─────────────
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (aModalIsOpen()) return;
      e.stopPropagation();
      dismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, dismiss]);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+5.75rem)] z-[55] flex justify-start px-3 pr-[5.5rem] lg:inset-x-auto lg:bottom-12 lg:left-5 lg:px-0 lg:pr-0"
    >
      <div role="status" aria-live="polite" aria-atomic="true" className="pointer-events-none w-full max-w-[20rem]">
        {active && (
          <PopupCard
            key={active.id}
            message={active}
            copied={copied}
            onDismiss={dismiss}
            onGo={go}
            onCopy={copyUpi}
            onSnooze={() => usePopups.getState().snooze(60)}
          />
        )}
      </div>
    </div>
  );
}

function PopupCard({
  message, copied, onDismiss, onGo, onCopy, onSnooze,
}: {
  message: PopupMessage;
  copied: boolean;
  onDismiss: () => void;
  onGo: (target?: PopupMessage['target']) => void;
  onCopy: (value: string) => void;
  onSnooze: () => void;
}) {
  const upi = message.copyValue;
  // Every card that asks for money renders the same UPI block and QR.
  const isContribution =
    message.context === 'friends' ||
    message.context === 'owner_cookie' ||
    message.context === 'under_dev';

  return (
    <div className="animate-sheet-up pointer-events-auto relative overflow-hidden rounded-[20px] border border-border/70 bg-background/85 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.85)] backdrop-blur-xl glass-strong">
      {/* Left ink bar + top hairline: the "human surface" material. */}
      <span className="absolute inset-y-0 left-0 w-[2px] bg-gradient-to-b from-foreground/70 via-foreground/30 to-transparent" aria-hidden="true" />
      <span className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-foreground/30 via-foreground/10 to-transparent" aria-hidden="true" />

      <div className="space-y-2.5 p-4 pl-4.5">
        <div className="flex items-start justify-between gap-2">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.22em] text-muted-foreground">
            {message.eyebrow}
          </p>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="-mr-1.5 -mt-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <p className="text-[13.5px] leading-relaxed text-foreground/90">{message.text}</p>

        {isContribution && (
          <div className="rounded-xl border border-border/60 bg-background/40 p-2.5">
            <p className="font-mono text-[9.5px] uppercase tracking-[0.2em] text-muted-foreground">UPI / GPay</p>
            {upi ? (
              <div className="mt-2 space-y-2">
                <div className="flex items-center gap-2">
                  <p
                    className="min-w-0 flex-1 truncate font-mono text-[13px] tabular-nums tracking-tight"
                    title={upi}
                  >
                    {upi}
                  </p>
                  <button
                    type="button"
                    onClick={() => onCopy(upi)}
                    aria-label="Copy UPI id"
                    className={cn(
                      'flex shrink-0 items-center gap-1.5 rounded-lg border border-border/70 bg-foreground/[0.06] px-2 py-1 text-[10.5px] font-medium transition-colors hover:bg-foreground/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                      copied && 'bg-foreground text-background hover:bg-foreground',
                    )}
                  >
                    {copied ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                {/* The whole payment card is shown, uncropped: clipping a QR code
                    is the one thing that makes it unscannable. */}
                <img
                  src={GPAY_QR_SRC}
                  alt={`UPI QR code for ${upi}`}
                  width={152}
                  height={203}
                  loading="lazy"
                  className="mx-auto block h-auto w-[152px] rounded-lg border border-border/60 bg-white"
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onGo('settings')}
                className="mt-1 flex w-full items-center justify-between gap-2 rounded-lg border border-dashed border-border/70 px-2.5 py-2 text-left text-[12.5px] transition-colors hover:border-foreground/30 hover:bg-foreground/[0.04]"
              >
                <span className="font-mono text-[12.5px] text-muted-foreground">Add your UPI id</span>
                <span className="font-mono text-[10px] text-muted-foreground">Settings →</span>
              </button>
            )}
            <p className="mt-1.5 text-center text-[10.5px] leading-snug text-muted-foreground">
              Scan with any UPI app, or copy the id · no amount is set by us
            </p>
          </div>
        )}

        {message.detail && (!isContribution || message.context === 'under_dev') && (
          <p className="text-[11px] leading-snug text-muted-foreground">{message.detail}</p>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {message.href ? (
            <Button asChild size="sm" className="h-8 text-xs">
              <Link href={message.href}>{message.cta}</Link>
            </Button>
          ) : (
            <Button
              size="sm"
              className="h-8 text-xs"
              onClick={() => (isContribution && upi ? onCopy(upi) : onGo(message.target))}
            >
              {isContribution && upi && copied ? 'Copied' : message.cta}
            </Button>
          )}
          {isContribution && message.context !== 'under_dev' ? (
            <a
              href="/support"
              className="text-[11px] text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              Also on /support
            </a>
          ) : (
            message.secondary && (
              <button
                type="button"
                onClick={onDismiss}
                className="text-[11px] text-muted-foreground transition-colors hover:text-foreground"
              >
                {message.secondary}
              </button>
            )
          )}
          <button
            type="button"
            onClick={onSnooze}
            className="ml-auto font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground/70 transition-colors hover:text-foreground"
          >
            Snooze 1h
          </button>
        </div>
      </div>
    </div>
  );
}
