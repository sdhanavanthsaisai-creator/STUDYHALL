import { describe, expect, test } from 'bun:test';
import {
  blankPlan, hasDuplicateNames, parsePlan, readStoredPlan, slugify,
} from '../schema';
import { proposeWorkspace } from '../services/workspace-generator';
import { buildCoachContext, planToProfileFields, sanitizeCoachContext, stageLabel } from '../services/profile-mapper';
import { suggestTimetable } from '../defaults/timetable';
import type { TimetableData } from '../../types';

const baseTimetable: TimetableData = {
  days: [
    { id: 'mon', label: 'Monday', short: 'Mon' },
    { id: 'tue', label: 'Tuesday', short: 'Tue' },
    { id: 'wed', label: 'Wednesday', short: 'Wed' },
  ],
  categories: [{ id: 'cat-study', name: 'Self study', color: 'var(--ink-7)' }],
  settings: { dayStart: '08:00', dayEnd: '22:00', slotMinutes: 30 },
  events: [],
};

/** A realistic plan, built the way the wizard builds one: from a blank plan up. */
const schoolPlan = () => {
  const base = blankPlan('Ananya');
  return parsePlan({
    ...base,
    persona: 'school',
    personaChosen: true,
    name: 'Ananya',
    education: { ...base.education, classLevel: 5, board: 'CBSE', institution: 'Springfield' },
    learning: {
      ...base.learning,
      subjects: [
        { id: 'english', name: 'English', category: 'language', custom: false },
        { id: 'maths', name: 'Mathematics', category: 'college', custom: false },
      ],
      goals: [
        {
          id: 'goal-read', title: 'Read every day', horizon: 'short',
          targetDate: null, weeklyMinutes: null, custom: true,
        },
      ],
    },
    routine: {
      ...base.routine, wakeTime: '06:30', sleepTime: '21:30',
      availableMinutesPerDay: 60, daysAvailable: [1, 3],
    },
    interests: ['Reading'],
    workspace: { ...base.workspace, modules: [], timetable: true, starterTasks: false },
  });
};

describe('plan validation', () => {
  test('accepts a valid school plan and keeps the persona', () => {
    const result = schoolPlan();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.persona).toBe('school');
    expect(result.plan.education.classLevel).toBe(5);
    expect(result.plan.learning.subjects).toHaveLength(2);
  });

  test('rejects an unknown persona', () => {
    const result = parsePlan({ ...blankPlan('A'), persona: 'astronaut', personaChosen: true });
    expect(result.ok).toBe(false);
  });

  test('rejects a semester outside 1–8', () => {
    const plan = blankPlan('A');
    const result = parsePlan({ ...plan, education: { ...plan.education, semester: 9 } });
    expect(result.ok).toBe(false);
  });

  test('rejects a malformed routine time', () => {
    const plan = blankPlan('A');
    const result = parsePlan({ ...plan, routine: { ...plan.routine, wakeTime: '7:5' } });
    expect(result.ok).toBe(false);
  });

  test('rejects an empty custom subject name', () => {
    const plan = blankPlan('A');
    const result = parsePlan({
      ...plan,
      learning: { ...plan.learning, subjects: [{ id: 'x', name: '   ', custom: true }] },
    });
    expect(result.ok).toBe(false);
  });

  test('flags duplicate subject names', () => {
    expect(hasDuplicateNames(['Maths', 'maths'])).toBe(true);
    expect(hasDuplicateNames(['Maths', 'Physics'])).toBe(false);
  });

  test('slug ids are stable across runs', () => {
    expect(slugify('Data  Structures!')).toBe('data-structures');
    expect(slugify('Data  Structures!')).toBe(slugify('data structures'));
  });
});

describe('stored-plan compatibility', () => {
  test('lifts the legacy wizard shape without inventing a persona choice', () => {
    const { plan, legacy } = readStoredPlan({
      subjects: [{ id: 'maths', name: 'Maths' }],
      skills: [{ id: 'js', name: 'JavaScript' }],
    });
    expect(legacy).toBe(true);
    expect(plan.personaChosen).toBe(false);
    expect(plan.learning.subjects[0].name).toBe('Maths');
    expect(plan.learning.skills).toContain('JavaScript');
  });

  test('reads a versioned plan unchanged', () => {
    const parsed = schoolPlan();
    if (!parsed.ok) throw new Error('fixture failed');
    const { plan, legacy } = readStoredPlan({ ...parsed.plan, updatedAt: new Date().toISOString() });
    expect(legacy).toBe(false);
    expect(plan.persona).toBe('school');
    expect(plan.name).toBe('Ananya');
  });

  test('falls back to a blank plan for junk', () => {
    const { plan } = readStoredPlan('not a plan');
    expect(plan.personaChosen).toBe(false);
    expect(plan.learning.subjects).toHaveLength(0);
  });
});

describe('profile mapping', () => {
  test('clamps semester into the profiles column range', () => {
    const parsed = schoolPlan();
    if (!parsed.ok) throw new Error('fixture failed');
    const fields = planToProfileFields({ ...parsed.plan, education: { ...parsed.plan.education, semester: 8 } });
    expect(fields.semester).toBe(8);
  });

  test('describes a school stage without claiming a board rule', () => {
    const parsed = schoolPlan();
    if (!parsed.ok) throw new Error('fixture failed');
    expect(stageLabel(parsed.plan)).toContain('Class 5');
  });

  test('coach context carries only the allowed slice', () => {
    const parsed = schoolPlan();
    if (!parsed.ok) throw new Error('fixture failed');
    const context = buildCoachContext(parsed.plan);
    expect(context?.minor).toBe(true);
    expect(context?.subjects).toEqual(['English', 'Mathematics']);
    expect(JSON.stringify(context)).not.toContain('Springfield');
  });

  test('sanitizer caps strings and rejects unknown personas', () => {
    expect(sanitizeCoachContext({ persona: 'astronaut' })).toBeUndefined();
    const cleaned = sanitizeCoachContext({
      persona: 'college',
      stage: 'x'.repeat(500),
      subjects: Array.from({ length: 40 }, () => 'y'.repeat(200)),
    });
    expect(cleaned?.stage.length).toBe(80);
    expect(cleaned?.subjects).toHaveLength(12);
    expect(cleaned?.subjects[0].length).toBe(60);
  });
});

describe('workspace generation', () => {
  test('is idempotent: a second run proposes nothing already present', () => {
    const parsed = schoolPlan();
    if (!parsed.ok) throw new Error('fixture failed');
    const empty = { subjects: [], habits: [], skills: [] };
    const first = proposeWorkspace(parsed.plan, empty);
    expect(first.subjects).toHaveLength(2);
    expect(first.habits.length).toBeGreaterThan(0);

    const existing = {
      subjects: first.subjects,
      habits: first.habits,
      skills: first.skills,
    };
    const second = proposeWorkspace(parsed.plan, existing);
    expect(second.subjects).toHaveLength(0);
    expect(second.habits).toHaveLength(0);
  });

  test('keeps an existing subject id instead of duplicating the name', () => {
    const parsed = schoolPlan();
    if (!parsed.ok) throw new Error('fixture failed');
    const proposal = proposeWorkspace(parsed.plan, {
      subjects: [{ id: 'custom-maths', name: 'Mathematics', category: 'college', color: 'var(--ink-1)' }],
      habits: [],
      skills: [],
    });
    expect(proposal.subjects.map((subject) => subject.name)).toEqual(['English']);
  });

  test('adds no starter tasks unless the user asked for them', () => {
    const parsed = schoolPlan();
    if (!parsed.ok) throw new Error('fixture failed');
    expect(proposeWorkspace(parsed.plan, { subjects: [], habits: [], skills: [] }).starterTasks).toHaveLength(0);
    const withTasks = proposeWorkspace(
      { ...parsed.plan, workspace: { ...parsed.plan.workspace, starterTasks: true } },
      { subjects: [], habits: [], skills: [] },
    );
    expect(withTasks.starterTasks.length).toBeGreaterThan(0);
  });
});

describe('timetable suggestions', () => {
  test('never overlaps an existing event', () => {
    const parsed = schoolPlan();
    if (!parsed.ok) throw new Error('fixture failed');
    const timetable: TimetableData = {
      ...baseTimetable,
      events: [{
        id: 'existing', title: 'Class', dayId: 'mon', start: '17:00', end: '18:00',
        categoryId: 'cat-study', location: '', description: '', status: 'scheduled',
        createdAt: new Date().toISOString(),
      }],
    };
    const blocks = suggestTimetable(parsed.plan, timetable);
    const clash = blocks.some((block) => {
      if (block.dayId !== 'mon') return false;
      return block.start < '18:00' && '17:00' < block.end;
    });
    expect(clash).toBe(false);
  });

  test('uses deterministic ids so regeneration cannot duplicate', () => {
    const parsed = schoolPlan();
    if (!parsed.ok) throw new Error('fixture failed');
    const first = suggestTimetable(parsed.plan, baseTimetable);
    const second = suggestTimetable(parsed.plan, baseTimetable);
    expect(first.map((block) => block.id)).toEqual(second.map((block) => block.id));
  });

  test('schedules only on days the user said they are free', () => {
    const parsed = schoolPlan();
    if (!parsed.ok) throw new Error('fixture failed');
    const blocks = suggestTimetable(parsed.plan, baseTimetable);
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) expect(['mon', 'wed']).toContain(block.dayId);
  });

  test('returns nothing rather than forcing a block when availability is zero', () => {
    const parsed = schoolPlan();
    if (!parsed.ok) throw new Error('fixture failed');
    const tight: TimetableData = {
      ...baseTimetable,
      settings: { dayStart: '10:00', dayEnd: '10:20', slotMinutes: 30 },
    };
    expect(suggestTimetable(parsed.plan, tight)).toHaveLength(0);
  });
});
