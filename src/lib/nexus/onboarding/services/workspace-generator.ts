/**
 * Workspace generation.
 *
 * Turns a finished plan into concrete Study Hall state: subjects, habits,
 * roadmap skills, dashboard widgets and a few starter tasks. Everything is a
 * *proposal* first — the wizard shows it in the preview step and the user
 * confirms before any of it is applied.
 *
 * Idempotency: ids are derived from the item's name (`sub-maths`,
 * `habit-onb-read`, `skill-python`). Applying the same plan twice therefore
 * merges onto the same ids instead of creating duplicates, and anything the user
 * already has is left alone.
 */
import type { Habit, ModuleId, Skill, Subject, SubjectCategory, Task, TaskArea } from '../../types';
import { DASHBOARD_WIDGETS_DEFAULT, INK_VARS } from '../../constants';
import type { PlanOutput } from '../schema';
import { slugify } from '../schema';
import type { ModuleRecommendation } from '../types';

export interface WorkspaceContext {
  subjects: Subject[];
  habits: Habit[];
  skills: Skill[];
}

export interface StarterTaskDraft {
  title: string;
  area: TaskArea;
  priority: Task['priority'];
  dueInDays: number | null;
}

export interface WorkspaceProposal {
  subjects: Subject[];
  habits: Habit[];
  skills: Skill[];
  modules: ModuleRecommendation[];
  /** Dashboard widget ids, in display order. */
  widgets: string[];
  dsaActive: boolean;
  starterTasks: StarterTaskDraft[];
}

const PERSONA_MODULES: Record<string, { moduleId: ModuleId; reason: string }[]> = {
  school: [
    { moduleId: 'dashboard', reason: 'One page with today’s homework and what is due next.' },
    { moduleId: 'tasks', reason: 'Homework and assignments, grouped by when they are due.' },
    { moduleId: 'timetable', reason: 'Your class week, so study blocks do not land on school hours.' },
    { moduleId: 'tracker', reason: 'Log how long each subject took — no scores, just time.' },
  ],
  competitive: [
    { moduleId: 'dashboard', reason: 'Today’s preparation at a glance.' },
    { moduleId: 'tracker', reason: 'Time per exam subject shows which one is drifting.' },
    { moduleId: 'tasks', reason: 'Mock tests, revision targets and error-log follow-ups.' },
    { moduleId: 'analytics', reason: 'Weekly trends across subjects and study time.' },
    { moduleId: 'reports', reason: 'A weekly summary you can review before the next test.' },
  ],
  college: [
    { moduleId: 'dashboard', reason: 'Semester work, deadlines and today’s plan in one place.' },
    { moduleId: 'timetable', reason: 'Lectures and labs vs. the study time you actually have.' },
    { moduleId: 'tasks', reason: 'Assignments, lab records and project milestones.' },
    { moduleId: 'roadmap', reason: 'Skills and projects beyond the syllabus.' },
    { moduleId: 'tracker', reason: 'Semester subjects, logged by time.' },
  ],
  postgraduate: [
    { moduleId: 'dashboard', reason: 'Research and coursework in one view.' },
    { moduleId: 'tasks', reason: 'Milestones, reading lists and writing sessions.' },
    { moduleId: 'notes', reason: 'Paper notes and literature-review fragments.' },
    { moduleId: 'reports', reason: 'A weekly record of what moved.' },
  ],
  professional: [
    { moduleId: 'dashboard', reason: 'Work tasks and personal growth side by side.' },
    { moduleId: 'tasks', reason: 'Projects and deliverables, separate from deep work.' },
    { moduleId: 'calendar', reason: 'Deadlines next to the time you protected for them.' },
    { moduleId: 'analytics', reason: 'Where the week actually went.' },
  ],
  independent: [
    { moduleId: 'dashboard', reason: 'Your learning goals, without a school structure.' },
    { moduleId: 'roadmap', reason: 'Skills you are building and what comes next.' },
    { moduleId: 'tracker', reason: 'Practice time, so progress is visible.' },
    { moduleId: 'habits', reason: 'The small routines that keep it going.' },
  ],
};

const PERSONA_TASKS: Record<string, StarterTaskDraft[]> = {
  school: [
    { title: 'Add this week’s homework', area: 'college', priority: 'important', dueInDays: 1 },
    { title: 'Set a 20-minute reading slot', area: 'personal', priority: 'normal', dueInDays: 2 },
  ],
  competitive: [
    { title: 'Plan this week’s practice questions', area: 'college', priority: 'important', dueInDays: 1 },
    { title: 'Schedule the next mock test', area: 'college', priority: 'important', dueInDays: 3 },
  ],
  college: [
    { title: 'List this semester’s assignment deadlines', area: 'college', priority: 'important', dueInDays: 2 },
    { title: 'Pick one project to push this month', area: 'coding', priority: 'normal', dueInDays: 7 },
  ],
  postgraduate: [
    { title: 'Write the next thesis milestone', area: 'college', priority: 'important', dueInDays: 3 },
    { title: 'Queue three papers to read', area: 'college', priority: 'normal', dueInDays: 5 },
  ],
  professional: [
    { title: 'Block two deep-work hours this week', area: 'admin', priority: 'important', dueInDays: 2 },
    { title: 'Pick one skill to practise weekly', area: 'coding', priority: 'normal', dueInDays: 7 },
  ],
  independent: [
    { title: 'Define what “done” looks like for your goal', area: 'personal', priority: 'important', dueInDays: 3 },
    { title: 'Schedule three practice sessions', area: 'personal', priority: 'normal', dueInDays: 2 },
  ],
};

const CODING_BRANCH = /computer|information technology|artificial intelligence|data science|cybersecurity/i;

function colorFor(index: number): string {
  return INK_VARS[index % INK_VARS.length];
}

function categoryFor(category: string): SubjectCategory {
  const allowed: SubjectCategory[] = ['college', 'coding', 'language', 'music', 'fitness', 'dsa'];
  return (allowed as string[]).includes(category) ? (category as SubjectCategory) : 'college';
}

/** Deterministic subject id: `sub-<slug>` when free, otherwise the existing id. */
export function subjectIdFor(name: string, existing: Subject[]): string {
  const base = `sub-${slugify(name)}`;
  const same = existing.find((subject) => subject.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (same) return same.id;
  if (!existing.some((subject) => subject.id === base)) return base;
  let suffix = 2;
  while (existing.some((subject) => subject.id === `${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

/**
 * Build the proposal. Pure — no store access, no network, no ids from the clock
 * except the habit `createdAt`, which is not used for identity.
 */
export function proposeWorkspace(plan: PlanOutput, existing: WorkspaceContext): WorkspaceProposal {
  const taken = new Set(existing.subjects.map((subject) => subject.name.trim().toLowerCase()));

  const subjects: Subject[] = [];
  const skills: Skill[] = [];
  let colorIndex = existing.subjects.length;

  for (const entry of plan.learning.subjects) {
    const name = entry.name.trim();
    if (!name || taken.has(name.toLowerCase())) continue;
    taken.add(name.toLowerCase());
    const id = subjectIdFor(name, [...existing.subjects, ...subjects]);
    const category = entry.category;
    subjects.push({ id, name, category, color: colorFor(colorIndex++) });

    // A coding subject without an explicit roadmap track becomes one, so the
    // coding-hours target and the roadmap agree with the subject list.
    if (category === 'coding' && !existing.skills.some((skill) => skill.id === id || skill.name.toLowerCase() === name.toLowerCase())) {
      skills.push({
        id,
        name,
        color: colorFor(colorIndex++),
        status: 'active',
        currentLevel: 0,
        targetLevel: 80,
        weeklyHoursGoal: 3,
        nextMilestone: '',
        resources: '',
        notes: '',
        targetDate: null,
      });
    }
  }

  for (const skillName of plan.learning.skills) {
    const name = skillName.trim();
    if (!name) continue;
    if (skills.some((skill) => skill.name.toLowerCase() === name.toLowerCase())) continue;
    if (existing.skills.some((skill) => skill.name.toLowerCase() === name.toLowerCase())) continue;
    skills.push({
      id: `skill-${slugify(name)}`,
      name,
      color: colorFor(colorIndex++),
      status: 'active',
      currentLevel: 0,
      targetLevel: 80,
      weeklyHoursGoal: 3,
      nextMilestone: '',
      resources: '',
      notes: '',
      targetDate: null,
    });
  }

  const habits: Habit[] = [];
  const habitNames = new Set(existing.habits.map((habit) => habit.name.trim().toLowerCase()));
  for (const activity of plan.interests.slice(0, 3)) {
    const name = activity.trim();
    const key = name.toLowerCase();
    if (!name || habitNames.has(key)) continue;
    habitNames.add(key);
    habits.push({
      id: `habit-onb-${slugify(name)}`,
      name,
      icon: 'sparkles',
      color: colorFor(colorIndex++),
      targetPerWeek: 3,
      archived: false,
      createdAt: new Date().toISOString(),
    });
  }

  const modules = PERSONA_MODULES[plan.persona] ?? PERSONA_MODULES.independent;
  const widgets = personaWidgets(plan.persona);
  const dsaActive =
    plan.persona === 'college' && CODING_BRANCH.test(plan.education.branch) &&
    /B\.Tech|B\.E\.|Integrated/i.test(plan.education.degree);

  return {
    subjects,
    habits,
    skills,
    modules: modules.map((entry) => ({
      moduleId: entry.moduleId,
      label: entry.moduleId,
      reason: entry.reason,
    })),
    widgets,
    dsaActive,
    starterTasks: plan.workspace.starterTasks ? PERSONA_TASKS[plan.persona] ?? [] : [],
  };
}

/**
 * Dashboard widgets for a persona. Ordered subsets of the shipped widget list,
 * so a name that a future build renames or drops cannot break a saved plan.
 */
function personaWidgets(persona: string): string[] {
  const base = new Set(DASHBOARD_WIDGETS_DEFAULT);
  const wanted: Record<string, string[]> = {
    school: ['hero', 'starthere', 'kpis', 'focus', 'habits', 'weekly', 'exams'],
    competitive: ['hero', 'starthere', 'kpis', 'focus', 'weekly', 'exams', 'habits'],
    college: ['hero', 'starthere', 'kpis', 'shortcuts', 'focus', 'habits', 'weekly', 'exams'],
    postgraduate: ['hero', 'starthere', 'kpis', 'focus', 'weekly', 'exams'],
    professional: ['hero', 'starthere', 'kpis', 'shortcuts', 'focus', 'weekly', 'habits'],
    independent: ['hero', 'starthere', 'kpis', 'shortcuts', 'focus', 'habits', 'weekly'],
  };
  const list = wanted[persona] ?? DASHBOARD_WIDGETS_DEFAULT;
  const filtered = list.filter((widget) => base.has(widget));
  return filtered.length ? filtered : [...DASHBOARD_WIDGETS_DEFAULT];
}

/** Human labels for the preview, without importing the sidebar. */
export const MODULE_LABELS: Record<string, string> = {
  dashboard: 'Home',
  tracker: 'Daily Tracker',
  sessions: 'Focus Sessions',
  tasks: 'Tasks',
  habits: 'Habits',
  timetable: 'Timetable',
  calendar: 'Calendar',
  roadmap: 'Roadmap',
  notes: 'Notes',
  analytics: 'Analytics',
  reports: 'Reports',
  grades: 'Grades',
  dsa: 'DSA Plan',
  settings: 'Settings',
  friends: 'Friends',
};

export function moduleLabel(id: string): string {
  return MODULE_LABELS[id] ?? id;
}

/**
 * Dashboard widget labels.
 *
 * Kept as data here rather than imported from the dashboard module: that module
 * is a client component, and importing it into the wizard would pull the whole
 * dashboard bundle into the first onboarding step.
 */
export const WIDGET_LABELS: Record<string, string> = {
  hero: '3D Hero',
  starthere: 'Start here guide',
  kpis: 'Key numbers',
  shortcuts: 'Module shortcuts',
  focus: 'Focus today',
  habits: 'Habits today',
  weekly: 'Charts (last 7 days)',
  exams: 'Upcoming deadlines',
};

export function widgetLabel(id: string): string {
  return WIDGET_LABELS[id] ?? id;
}
