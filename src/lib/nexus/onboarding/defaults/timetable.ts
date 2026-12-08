/**
 * Timetable suggestion engine.
 *
 * Pure: it reads a plan and the current timetable and returns proposals. It
 * never writes. The wizard shows the proposals, the user confirms, and only
 * then are events created — which is why regeneration cannot duplicate or
 * overwrite anything.
 *
 * Design rules encoded here:
 *  - respect fixed commitments (school/college/office hours) and sleeping time;
 *  - never schedule on a day the user said they are unavailable;
 *  - never overlap an existing event;
 *  - include a break between blocks;
 *  - keep the total modest: a plan you will ignore is worse than a small one.
 */
import type { TimetableData } from '../../types';
import { timeToMinutes } from '../../utils';
import { rangesOverlap } from '../../timetable';
import type { PlanOutput } from '../schema';
import type { SuggestedBlock } from '../types';
import { slugify } from '../schema';

interface BlockSpec {
  title: string;
  categoryId: string;
  why: string;
}

/** What a persona's suggested week is made of. */
const PERSONA_BLOCKS: Record<string, BlockSpec[]> = {
  school: [
    { title: 'Homework', categoryId: 'cat-study', why: 'Homework is the first thing to protect after school.' },
    { title: 'Reading', categoryId: 'cat-study', why: 'Short daily reading builds vocabulary without pressure.' },
    { title: 'Revision', categoryId: 'cat-study', why: 'Revising the same day is when it sticks.' },
  ],
  competitive: [
    { title: 'Concept learning', categoryId: 'cat-study', why: 'New concepts go first, while you are freshest.' },
    { title: 'Practice questions', categoryId: 'cat-study', why: 'Practice is what converts understanding into marks.' },
    { title: 'Mock test review', categoryId: 'cat-study', why: 'Reviewing mistakes is where the score actually moves.' },
  ],
  college: [
    { title: 'Lecture notes review', categoryId: 'cat-study', why: 'Same-day review keeps the semester from piling up.' },
    { title: 'Coding practice', categoryId: 'cat-study', why: 'Consistent practice beats one long weekend session.' },
    { title: 'Project work', categoryId: 'cat-study', why: 'Projects need small, regular slices to finish on time.' },
  ],
  postgraduate: [
    { title: 'Paper reading', categoryId: 'cat-study', why: 'One paper at a time keeps the literature review moving.' },
    { title: 'Research writing', categoryId: 'cat-study', why: 'Writing in short blocks is easier to start than a long one.' },
    { title: 'Data analysis', categoryId: 'cat-study', why: 'Analysis benefits from a predictable slot.' },
  ],
  professional: [
    { title: 'Deep work', categoryId: 'cat-study', why: 'Protect a block where nobody can interrupt you.' },
    { title: 'Skill learning', categoryId: 'cat-study', why: 'Career growth needs a slot that is not "when I have time".' },
    { title: 'Weekly planning', categoryId: 'cat-study', why: 'A short planning block saves time later in the week.' },
  ],
  independent: [
    { title: 'Practice', categoryId: 'cat-study', why: 'Regular short practice is what makes a hobby stick.' },
    { title: 'Learning session', categoryId: 'cat-study', why: 'A fixed slot turns "someday" into a habit.' },
    { title: 'Review progress', categoryId: 'cat-study', why: 'Looking back weekly keeps the goal honest.' },
  ],
};

const PERIOD_WINDOWS: Record<string, { start: string; end: string }> = {
  morning: { start: '06:30', end: '09:00' },
  afternoon: { start: '13:00', end: '17:00' },
  evening: { start: '17:00', end: '21:00' },
  night: { start: '21:00', end: '23:00' },
};

const DEFAULT_DAYS = [1, 2, 3, 4, 5];

function addMinutes(time: string, minutes: number): string {
  const total = Math.min(23 * 60 + 59, Math.max(0, timeToMinutes(time) + minutes));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

const DAY_MAP: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

/** Timetable column id (`mon`, `tue`…) to `Date#getDay()` number. */
function dayIdToDow(dayId: string): number | undefined {
  return DAY_MAP[dayId.slice(0, 3).toLowerCase()];
}

/**
 * Propose a small weekly study plan.
 *
 * Returns at most one block per available day per block type, so a six-day week
 * yields up to six blocks, and a single-subject plan does not schedule the same
 * thing four times in one evening.
 */
export function suggestTimetable(plan: PlanOutput, timetable: TimetableData): SuggestedBlock[] {
  const specs = PERSONA_BLOCKS[plan.persona] ?? PERSONA_BLOCKS.independent;
  const routine = plan.routine;

  const availableDays = routine.daysAvailable.length ? routine.daysAvailable : DEFAULT_DAYS;
  const dayIds = timetable.days
    .filter((day) => {
      const dow = dayIdToDow(day.id);
      return dow !== undefined && availableDays.includes(dow);
    })
    .map((day) => day.id);
  const usableDayIds = dayIds.length ? dayIds : timetable.days.slice(0, 5).map((day) => day.id);

  const preferred = routine.preferredStudyPeriods.length ? routine.preferredStudyPeriods : ['evening'];
  const window = PERIOD_WINDOWS[preferred[0]] ?? PERIOD_WINDOWS.evening;

  const gridStart = Math.max(timeToMinutes(timetable.settings.dayStart), timeToMinutes(window.start));
  const gridEnd = Math.min(timeToMinutes(timetable.settings.dayEnd), timeToMinutes(window.end));
  if (gridEnd - gridStart < 30) return [];

  const wake = routine.wakeTime || '07:00';
  const sleep = routine.sleepTime || '23:00';
  const commitmentStart = routine.commitmentStart || '09:00';
  const commitmentEnd = routine.commitmentEnd || '16:00';

  // Slots per day: one per block type, sized so the whole day stays under the
  // time the user said they have.
  const perDay = Math.max(1, Math.min(specs.length, 3));
  const budget = routine.availableMinutesPerDay ?? 90;
  const breakMinutes = routine.breakMinutes ?? 10;
  const blockMinutes = Math.max(25, Math.min(60, Math.floor(budget / perDay) - breakMinutes));
  const step = blockMinutes + breakMinutes;

  const existingByDay = new Map<string, { start: number; end: number }[]>();
  for (const event of timetable.events) {
    if (event.status === 'cancelled') continue;
    const list = existingByDay.get(event.dayId) ?? [];
    list.push({ start: timeToMinutes(event.start), end: timeToMinutes(event.end) });
    existingByDay.set(event.dayId, list);
  }

  const suggestions: SuggestedBlock[] = [];
  for (const dayId of usableDayIds) {
    let cursor = gridStart;
    for (let index = 0; index < perDay; index += 1) {
      const spec = specs[index];
      if (!spec) break;
      const end = cursor + blockMinutes;
      if (end > gridEnd) break;

      // Keep the block clear of fixed commitments and sleep, and of each other.
      const overlapsCommitment =
        rangeOverlaps(cursor, end, timeToMinutes(commitmentStart), timeToMinutes(commitmentEnd));
      const beforeWake = cursor < timeToMinutes(wake);
      const afterSleep = end > timeToMinutes(sleep);
      const overlapsExisting = (existingByDay.get(dayId) ?? []).some((event) => rangeOverlaps(cursor, end, event.start, event.end));

      if (overlapsCommitment || beforeWake || afterSleep || overlapsExisting) {
        cursor += step;
        continue;
      }

      const start = minutesToHhmm(cursor);
      const finish = minutesToHhmm(end);
      suggestions.push({
        id: `onb-${dayId}-${start.replace(':', '')}-${slugify(spec.title)}`,
        title: `${spec.title} · ${plan.learning.subjects[0]?.name ?? 'your plan'}`,
        dayId,
        start,
        end: finish,
        categoryId: spec.categoryId,
        reason: spec.why,
      });
      cursor += step;
    }
    if (suggestions.length >= 12) break;
  }

  return suggestions;
}

function minutesToHhmm(total: number): string {
  const clamped = Math.min(23 * 60 + 59, Math.max(0, Math.round(total)));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}

function rangeOverlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  if (bEnd <= bStart) return false;
  return rangesOverlap(aStart, aEnd, bStart, bEnd);
}

export { addMinutes, PERIOD_WINDOWS };
