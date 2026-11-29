'use client';

// ─── Pop-up queue (ephemeral) ────────────────────────────────────────────────
// Nothing here is persisted: notes are moments, not data. `recentIds` stops the
// mood bank repeating itself, `history` powers the Settings audit list, and
// `dayMarks` keeps a smart nudge from firing twice in one day.

import { create } from 'zustand';
import type { PopupMessage } from './popups';

export interface PopupHistoryEntry {
  id: string;
  text: string;
  at: number;
}

interface PopupStore {
  active: PopupMessage | null;
  queue: PopupMessage[];
  recentIds: string[];
  history: PopupHistoryEntry[];
  dayMarks: Record<string, string>;
  /** Epoch ms of the last *automatic* note (manual pushes do not set this). */
  lastAutoAt: number;
  /** Automatic notes stay quiet until this epoch ms (snooze). */
  snoozeUntil: number;
  push: (msg: PopupMessage, opts?: { auto?: boolean; markKey?: string }) => void;
  dismiss: () => void;
  snooze: (minutes: number) => void;
  isShownToday: (key: string, day: string) => boolean;
}

export const usePopups = create<PopupStore>((set, get) => ({
  active: null,
  queue: [],
  recentIds: [],
  history: [],
  dayMarks: {},
  lastAutoAt: 0,
  snoozeUntil: 0,

  push: (msg, opts) => {
    const state = get();
    // Identical note already on screen or queued → never stack duplicates.
    const duplicate =
      state.active?.id === msg.id || state.queue.some((m) => m.id === msg.id);
    if (duplicate) return;

    set({
      active: state.active ?? msg,
      queue: state.active ? [...state.queue, msg] : state.queue,
      recentIds: [msg.id, ...state.recentIds].slice(0, 20),
      history: [{ id: msg.id, text: msg.text, at: Date.now() }, ...state.history].slice(0, 8),
      lastAutoAt: opts?.auto ? Date.now() : state.lastAutoAt,
      dayMarks: opts?.markKey ? { ...state.dayMarks, [opts.markKey]: new Date().toISOString().slice(0, 10) } : state.dayMarks,
    });
  },

  dismiss: () =>
    set((s) => {
      const [next, ...rest] = s.queue;
      return { active: next ?? null, queue: rest };
    }),

  /** Hide automatic notes for a while without disabling them. */
  snooze: (minutes) => {
    set({ snoozeUntil: Date.now() + minutes * 60_000, active: null, queue: [] });
  },

  isShownToday: (key, day) => get().dayMarks[key] === day,
}));
