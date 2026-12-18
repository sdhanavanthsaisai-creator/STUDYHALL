'use client';

// ─── Focus subject picker ─────────────────────────────────────────────────────
// Opened from the HUD Focus button. Lists the student's real subjects from the
// Nexus store, lets them pick 25 / 45 / 60 minutes and starts a focus session
// that updates the island Pomodoro timer, HUD timer pill and room presence.

import { useEffect, useRef, useState } from 'react';
import { Check, Plus, X, Play } from 'lucide-react';
import { useIsland } from '@/lib/nexus/island-store';
import { useNexus } from '@/lib/nexus/store';
import { clickTone } from '@/lib/nexus/feedback';
import { useWorldUI } from './world-store';

const LENGTHS = [25, 45, 60] as const;

export default function FocusSubjectPopover({
  onClose,
  onStarted,
}: {
  onClose: () => void;
  onStarted?: (subjectId: string, minutes: number) => void;
}) {
  const subjects = useNexus((s) => s.subjects);
  const addSubject = useNexus((s) => s.addSubject);
  const seatedSeatId = useWorldUI((s) => s.seatedSeatId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<number>(25);
  const [newName, setNewName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = subjects.find((s) => s.id === selectedId) ?? subjects[0] ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        clickTone('wood');
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const addNewSubject = () => {
    const name = newName.trim().slice(0, 40);
    if (!name) return;
    addSubject(name, 'college', '#e8c37a');
    // Zustand updates synchronously: pick the just-added subject right away.
    const added = useNexus.getState().subjects.find((s) => s.name === name);
    if (added) setSelectedId(added.id);
    setNewName('');
    clickTone('wood');
  };

  const start = () => {
    if (!selected) return;
    const now = Date.now();
    const island = useIsland.getState();
    island.setPomo({
      lengths: { ...island.pomo.lengths, focus: minutes },
      subjectId: selected.id,
      phase: 'focus',
      cycles: 0,
      endsAt: now + minutes * 60000,
      pausedRemainingMs: null,
      phaseStartedAt: now,
    });
    clickTone('success');
    onStarted?.(selected.id, minutes);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70]" role="presentation">
      {/* Click-outside backdrop */}
      <button
        type="button"
        aria-label="Close subject picker"
        className="absolute inset-0 cursor-default bg-black/25 max-sm:bg-black/40"
        onClick={() => { clickTone('wood'); onClose(); }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Pick a focus subject"
        data-testid="focus-subject-popover"
        className="glass-strong absolute z-10 flex max-h-[70dvh] w-[min(22rem,calc(100vw-1.5rem))] flex-col rounded-2xl border border-foreground/12 p-3.5 shadow-2xl max-sm:inset-x-3 max-sm:bottom-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] max-sm:w-auto sm:left-1/2 sm:top-[4.6rem] sm:-translate-x-1/2"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-black tracking-tight">Start a focus session</p>
            <p className="text-[10px] text-muted-foreground">
              {seatedSeatId ? 'You are seated — the timer will run here.' : 'Pick a subject and a length.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => { clickTone('wood'); onClose(); }}
            aria-label="Close subject picker"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-foreground/12 text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground sm:h-9 sm:w-9"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-0.5">
          {subjects.length === 0 ? (
            <p className="rounded-xl border border-dashed border-foreground/15 px-3 py-4 text-center text-[11px] text-muted-foreground">
              No subjects yet. Add one below to start focusing.
            </p>
          ) : (
            <ul className="grid gap-1.5" aria-label="Subjects">
              {subjects.map((s) => {
                const active = selected?.id === s.id;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => { setSelectedId(s.id); clickTone('wood'); }}
                      aria-pressed={active}
                      className={`flex min-h-11 w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-semibold transition-colors ${active ? 'border-foreground/40 bg-foreground/10' : 'border-foreground/10 hover:bg-foreground/5'}`}
                    >
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color || '#e8c37a' }} aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{s.name}</span>
                      <span className="shrink-0 text-[10px] font-medium capitalize text-muted-foreground">{s.category}</span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mt-2 flex items-center gap-1.5">
            <input
              ref={inputRef}
              value={newName}
              onChange={(e) => setNewName(e.target.value.slice(0, 40))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); addNewSubject(); }
                e.stopPropagation();
              }}
              placeholder="Add a subject…"
              aria-label="New subject name"
              className="h-11 min-w-0 flex-1 rounded-xl border border-foreground/12 bg-transparent px-2.5 text-xs outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-foreground/30"
            />
            <button
              type="button"
              onClick={addNewSubject}
              disabled={!newName.trim()}
              aria-label="Add subject"
              className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-foreground/12 px-3 text-xs font-semibold transition-colors hover:bg-foreground/10 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>
        </div>

        <div className="mt-3 border-t border-foreground/10 pt-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Session length</p>
          <div className="mt-1.5 flex items-center gap-1.5" role="group" aria-label="Focus duration">
            {LENGTHS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => { setMinutes(m); clickTone('wood'); }}
                aria-pressed={minutes === m}
                className={`h-11 min-w-0 flex-1 rounded-xl border text-xs font-bold tabular-nums transition-colors ${minutes === m ? 'border-foreground/40 bg-foreground text-background' : 'border-foreground/12 hover:bg-foreground/10'}`}
              >
                {m}m
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={start}
            disabled={!selected}
            data-testid="start-focus-btn"
            className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-foreground text-xs font-black uppercase tracking-wide text-background transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            <Play className="h-3.5 w-3.5" /> Start Focus · {minutes}m
          </button>
        </div>
      </div>
    </div>
  );
}
