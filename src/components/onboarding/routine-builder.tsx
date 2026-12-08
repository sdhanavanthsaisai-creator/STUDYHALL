'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Chip } from './ui-chips';
import type { PlanOutput } from '@/lib/nexus/onboarding/schema';

const PERIODS: { id: string; label: string }[] = [
  { id: 'morning', label: 'Morning' },
  { id: 'afternoon', label: 'Afternoon' },
  { id: 'evening', label: 'Evening' },
  { id: 'night', label: 'Late night' },
];

const DAYS: { id: number; label: string }[] = [
  { id: 1, label: 'Mon' },
  { id: 2, label: 'Tue' },
  { id: 3, label: 'Wed' },
  { id: 4, label: 'Thu' },
  { id: 5, label: 'Fri' },
  { id: 6, label: 'Sat' },
  { id: 0, label: 'Sun' },
];

const MINUTE_PRESETS = [30, 60, 90, 120, 180];

/**
 * Daily routine.
 *
 * Everything is optional and every time field is a real `<input type="time">`,
 * so mobile users get their platform picker and the values arrive as local
 * `HH:mm`. The timezone is captured from the browser rather than asked for; it is
 * shown back so the assumption is visible and correctable.
 *
 * No "9-to-5" assumption is baked in: the commitment block starts empty, and a
 * night-shift user can set 22:00–06:00 across midnight — the timetable engine
 * simply refuses to place blocks inside it.
 */
export function RoutineBuilder({
  routine,
  onChange,
}: {
  routine: PlanOutput['routine'];
  onChange: (patch: Partial<PlanOutput['routine']>) => void;
}) {
  const togglePeriod = (id: string) => {
    const has = routine.preferredStudyPeriods.includes(id as never);
    onChange({
      preferredStudyPeriods: (has
        ? routine.preferredStudyPeriods.filter((entry) => entry !== id)
        : [...routine.preferredStudyPeriods, id]) as PlanOutput['routine']['preferredStudyPeriods'],
    });
  };

  const toggleDay = (day: number) => {
    const has = routine.daysAvailable.includes(day);
    onChange({
      daysAvailable: has
        ? routine.daysAvailable.filter((entry) => entry !== day)
        : [...routine.daysAvailable, day].sort((a, b) => a - b),
    });
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="wake" className="text-xs">Usually awake from</Label>
          <Input
            id="wake"
            type="time"
            value={routine.wakeTime}
            onChange={(event) => onChange({ wakeTime: event.target.value })}
            className="h-10 rounded-xl"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sleep" className="text-xs">Usually asleep by</Label>
          <Input
            id="sleep"
            type="time"
            value={routine.sleepTime}
            onChange={(event) => onChange({ sleepTime: event.target.value })}
            className="h-10 rounded-xl"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="commit-start" className="text-xs">Fixed commitment starts</Label>
          <Input
            id="commit-start"
            type="time"
            value={routine.commitmentStart}
            onChange={(event) => onChange({ commitmentStart: event.target.value })}
            className="h-10 rounded-xl"
          />
          <p className="text-[10px] text-muted-foreground">School, college or office. Leave blank if none.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="commit-end" className="text-xs">Fixed commitment ends</Label>
          <Input
            id="commit-end"
            type="time"
            value={routine.commitmentEnd}
            onChange={(event) => onChange({ commitmentEnd: event.target.value })}
            className="h-10 rounded-xl"
          />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-baseline justify-between">
          <Label className="text-xs">Realistic study time per day</Label>
          <span className="font-mono text-xs text-primary">
            {routine.availableMinutesPerDay === null ? 'not set' : `${routine.availableMinutesPerDay} min`}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {MINUTE_PRESETS.map((minutes) => (
            <Chip
              key={minutes}
              active={routine.availableMinutesPerDay === minutes}
              onClick={() => onChange({ availableMinutesPerDay: minutes })}
            >
              {minutes >= 60 ? `${minutes / 60}h` : `${minutes}m`}
            </Chip>
          ))}
          <Chip active={routine.availableMinutesPerDay === null} onClick={() => onChange({ availableMinutesPerDay: null })}>
            Not sure yet
          </Chip>
        </div>
        <p className="text-[10px] leading-relaxed text-muted-foreground">
          Pick the time you can usually keep, not the time you wish you had. The timetable suggestion is built from this.
        </p>
      </div>

      <div className="space-y-2">
        <Label className="text-xs">When do you focus best?</Label>
        <div className="flex flex-wrap gap-1.5">
          {PERIODS.map((period) => (
            <Chip
              key={period.id}
              active={routine.preferredStudyPeriods.includes(period.id as never)}
              onClick={() => togglePeriod(period.id)}
            >
              {period.label}
            </Chip>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <Label className="text-xs">Days you can study</Label>
        <div className="flex flex-wrap gap-1.5">
          {DAYS.map((day) => (
            <Chip
              key={day.id}
              active={routine.daysAvailable.includes(day.id)}
              onClick={() => toggleDay(day.id)}
            >
              {day.label}
            </Chip>
          ))}
        </div>
        <p className="text-[10px] text-muted-foreground">
          Leave all unselected to treat weekdays as available.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Break between blocks</span>
          <Input
            type="number"
            min={0}
            max={120}
            step={5}
            value={routine.breakMinutes ?? 10}
            onChange={(event) => onChange({ breakMinutes: Number(event.target.value) || 0 })}
            className="h-8 w-16 rounded-lg text-xs"
          />
          <span>min</span>
        </label>
        <p className="text-[10px] text-muted-foreground">
          Times are shown in your timezone{routine.timezone ? ` (${routine.timezone})` : ''}.
        </p>
      </div>
    </div>
  );
}
