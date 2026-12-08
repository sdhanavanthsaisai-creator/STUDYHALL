'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { OnboardingGoal } from '@/lib/nexus/onboarding/types';
import { Chip, FieldError } from './ui-chips';

const SUGGESTIONS = [
  'Improve academic performance',
  'Prepare for an examination',
  'Complete a project',
  'Learn programming',
  'Prepare for placements',
  'Improve productivity',
  'Build a professional portfolio',
  'Complete a research project',
];

const HORIZONS: { id: OnboardingGoal['horizon']; label: string }[] = [
  { id: 'short', label: 'This term' },
  { id: 'long', label: 'Longer term' },
];

/**
 * Goals with an optional deadline and weekly commitment.
 *
 * Nothing here is required: the step is skippable, and a goal with no date and no
 * weekly target is still a valid goal. Dates are plain `yyyy-MM-dd` values, which
 * the schema validates, so a malformed date is rejected rather than stored.
 */
export function GoalsSelector({
  goals,
  error,
  onAdd,
  onRemove,
}: {
  goals: OnboardingGoal[];
  error?: string;
  onAdd: (goal: Omit<OnboardingGoal, 'id'>) => void;
  onRemove: (id: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [horizon, setHorizon] = useState<OnboardingGoal['horizon']>('short');
  const [targetDate, setTargetDate] = useState('');
  const [weeklyHours, setWeeklyHours] = useState('');
  const [localError, setLocalError] = useState('');

  const add = () => {
    const trimmed = title.trim();
    if (!trimmed) {
      setLocalError('Type the goal you want to work towards.');
      return;
    }
    const hours = Number(weeklyHours);
    onAdd({
      title: trimmed,
      horizon,
      targetDate: targetDate || null,
      weeklyMinutes: Number.isFinite(hours) && hours > 0 ? Math.round(hours * 60) : null,
      custom: !SUGGESTIONS.some((suggestion) => suggestion.toLowerCase() === trimmed.toLowerCase()),
    });
    setTitle('');
    setTargetDate('');
    setWeeklyHours('');
    setLocalError('');
  };

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Common goals</p>
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((suggestion) => {
            const active = goals.some((goal) => goal.title.toLowerCase() === suggestion.toLowerCase());
            return (
              <Chip
                key={suggestion}
                active={active}
                onClick={() =>
                  active
                    ? onRemove(goals.find((goal) => goal.title.toLowerCase() === suggestion.toLowerCase())?.id ?? '')
                    : onAdd({ title: suggestion, horizon: 'short', targetDate: null, weeklyMinutes: null, custom: false })
                }
              >
                {suggestion}
              </Chip>
            );
          })}
        </div>
      </div>

      <div className="grid gap-2 rounded-2xl border border-border/60 bg-background/30 p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <Input
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            if (localError) setLocalError('');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
          placeholder="Your own goal — e.g. finish CS50 problem set 4"
          aria-label="Your own goal"
          className="h-10 rounded-xl text-sm sm:col-span-2"
        />
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex overflow-hidden rounded-lg border border-border/60" role="group" aria-label="Goal horizon">
            {HORIZONS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setHorizon(option.id)}
                aria-pressed={horizon === option.id}
                className={`px-2.5 py-1.5 text-[11px] font-medium transition ${
                  horizon === option.id ? 'bg-primary/15 text-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span>by</span>
            <input
              type="date"
              value={targetDate}
              onChange={(event) => setTargetDate(event.target.value)}
              aria-label="Target date"
              className="h-8 rounded-lg border border-input bg-background px-2 text-xs"
            />
          </label>
          <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span>weekly</span>
            <Input
              type="number"
              min={0}
              max={60}
              step={0.5}
              value={weeklyHours}
              onChange={(event) => setWeeklyHours(event.target.value)}
              aria-label="Weekly commitment in hours"
              placeholder="0"
              className="h-8 w-16 rounded-lg text-xs"
            />
            <span>h</span>
          </label>
        </div>
        <Button type="button" onClick={add} className="h-9 rounded-xl text-xs sm:col-span-2 sm:justify-self-start">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add goal
        </Button>
      </div>

      {goals.length > 0 ? (
        <ul className="space-y-1.5">
          {goals.map((goal) => (
            <li
              key={goal.id}
              className="flex items-center gap-2 rounded-xl border border-border/60 bg-background/35 px-3 py-2 text-sm"
            >
              <span className="min-w-0 flex-1 truncate">{goal.title}</span>
              <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground">
                {goal.horizon === 'short' ? 'This term' : 'Longer term'}
              </span>
              {goal.targetDate && (
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{goal.targetDate}</span>
              )}
              {goal.weeklyMinutes ? (
                <span className="shrink-0 text-[10px] text-muted-foreground">{(goal.weeklyMinutes / 60).toFixed(1)}h/wk</span>
              ) : null}
              <button
                type="button"
                onClick={() => onRemove(goal.id)}
                aria-label={`Remove goal ${goal.title}`}
                className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-background/60 hover:text-foreground"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-border/60 px-4 py-6 text-center text-sm text-muted-foreground">
          No goals yet. You can skip this step and add them later in Settings.
        </p>
      )}

      <FieldError message={localError || error} />
    </div>
  );
}
