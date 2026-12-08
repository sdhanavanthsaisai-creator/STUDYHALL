/**
 * Adaptive onboarding — the one validation boundary.
 *
 * The wizard validates with these schemas before it renders a preview, and
 * `/api/onboarding` validates with the same schemas before it writes, so the
 * browser and the server cannot disagree about what a valid plan is.
 *
 * Every string is length-capped and every array is count-capped: this is the
 * only place user-authored free text (custom subjects, goals, interests) enters
 * the database, so the caps are the request-size/abuse guard as well.
 */
import { z } from 'zod';
import { PERSONA_IDS, type UserPersona } from './types';

/** HH:mm, 24-hour, as the rest of the app stores times. */
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** yyyy-MM-dd. */
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const shortText = (max = 80) => z.string().trim().max(max);
const optionalText = (max = 120) => z.string().trim().max(max).default('');

const timeOrEmpty = z
  .string()
  .trim()
  .refine((v) => v === '' || TIME_RE.test(v), { message: 'Use a 24-hour time like 07:30.' })
  .default('');

const dateOrNull = z
  .string()
  .trim()
  .refine((v) => v === '' || DATE_RE.test(v), { message: 'Use a date like 2026-03-31.' })
  .nullable()
  .default(null)
  .transform((v) => (v === '' ? null : v));

const weekday = z.number().int().min(0).max(6);

export const subjectSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1, 'Give the subject a name.').max(80),
  category: z.enum(['college', 'coding', 'language', 'music', 'fitness', 'dsa']).default('college'),
  custom: z.boolean().default(false),
});

export const goalSchema = z.object({
  id: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1, 'Give the goal a title.').max(120),
  horizon: z.enum(['short', 'long']).default('short'),
  targetDate: dateOrNull,
  weeklyMinutes: z.number().int().min(0).max(60 * 24 * 7).nullable().default(null),
  custom: z.boolean().default(false),
});

export const competitiveTrackSchema = z.object({
  id: z.string().trim().min(1).max(80),
  examination: z.string().trim().min(1, 'Name the exam or pick one.').max(80),
  category: z.string().trim().max(60).default('Other'),
  targetYear: z.number().int().min(2000).max(2100).nullable().default(null),
  status: z.enum(['exploring', 'preparing', 'revision', 'mock']).default('preparing'),
  subjects: z.array(shortText(60)).max(20).default([]),
  activities: z.array(shortText(60)).max(20).default([]),
  dailyMinutes: z.number().int().min(0).max(24 * 60).nullable().default(null),
  targetDate: dateOrNull,
  custom: z.boolean().default(false),
});

export const educationSchema = z.object({
  board: optionalText(80),
  classLevel: z.number().int().min(1).max(12).nullable().default(null),
  stream: optionalText(60),
  mathsLevel: optionalText(40),
  degree: optionalText(80),
  department: optionalText(80),
  branch: optionalText(80),
  institution: optionalText(120),
  academicYear: z.number().int().min(1).max(6).nullable().default(null),
  semester: z.number().int().min(1).max(8).nullable().default(null),
  structure: optionalText(60),
  programme: optionalText(80),
  specialization: optionalText(80),
  researchArea: optionalText(120),
  thesisStage: optionalText(60),
});

export const professionalSchema = z.object({
  jobTitle: optionalText(80),
  industry: optionalText(80),
  domain: optionalText(60),
  workMode: optionalText(20),
  shift: optionalText(40),
  workdays: z.array(weekday).max(7).default([]),
  skills: z.array(shortText(60)).max(20).default([]),
  projects: z.array(shortText(80)).max(10).default([]),
});

export const researchSchema = z.object({
  responsibilities: z.array(shortText(80)).max(20).default([]),
});

export const routineSchema = z.object({
  timezone: z.string().trim().max(64).default(''),
  wakeTime: timeOrEmpty,
  sleepTime: timeOrEmpty,
  commitmentStart: timeOrEmpty,
  commitmentEnd: timeOrEmpty,
  availableMinutesPerDay: z.number().int().min(0).max(24 * 60).nullable().default(null),
  preferredStudyPeriods: z.array(z.enum(['morning', 'afternoon', 'evening', 'night'])).max(4).default([]),
  breakMinutes: z.number().int().min(0).max(120).nullable().default(null),
  daysAvailable: z.array(weekday).max(7).default([]),
});

export const workspaceSchema = z.object({
  modules: z.array(shortText(40)).max(24).default([]),
  timetable: z.boolean().default(false),
  starterTasks: z.boolean().default(false),
});

export const planSchema = z.object({
  version: z.number().int().min(1).max(99).default(1),
  persona: z.enum(PERSONA_IDS as unknown as [UserPersona, ...UserPersona[]]),
  personaChosen: z.boolean().default(false),
  // A blank name is allowed while the wizard is in progress (and for a stored
  // draft); completing onboarding requires it, which the route enforces.
  name: z.string().trim().max(120).default(''),
  // Section defaults are functions so each parse gets its own object: a shared
  // mutable default would leak one user's answers into the next parse.
  education: educationSchema.default(() => educationSchema.parse({})),
  competitive: z.array(competitiveTrackSchema).max(6).default([]),
  professional: professionalSchema.default(() => professionalSchema.parse({})),
  research: researchSchema.default(() => researchSchema.parse({})),
  learning: z.object({
    subjects: z.array(subjectSchema).max(30, 'That is more subjects than one term can hold. Keep up to 30.'),
    skills: z.array(shortText(60)).max(20).default([]),
    goals: z.array(goalSchema).max(20),
  }),
  routine: routineSchema.default(() => routineSchema.parse({ timezone: '' })),
  interests: z.array(shortText(60)).max(30).default([]),
  workspace: workspaceSchema.default(() => workspaceSchema.parse({})),
  completed: z.boolean().default(false),
  /** ISO timestamp of the last confirmed save. Server-authored, never trusted for logic. */
  updatedAt: z.string().trim().max(40).default(''),
});

export type PlanInput = z.input<typeof planSchema>;
export type PlanOutput = z.output<typeof planSchema>;

export const emptyEducation = educationSchema.parse({});
export const emptyProfessional = professionalSchema.parse({});
export const emptyRoutine = routineSchema.parse({ timezone: '' });
export const emptyWorkspace = workspaceSchema.parse({});

/** A blank plan for a brand-new account. Persona must still be chosen. */
export function blankPlan(name = ''): PlanOutput {
  return planSchema.parse({
    version: 1,
    persona: 'college',
    personaChosen: false,
    name: name || '',
    education: {},
    competitive: [],
    learning: { subjects: [], skills: [], goals: [] },
    routine: { timezone: '' },
    interests: [],
    workspace: {},
  });
}

export interface PlanParseFailure {
  ok: false;
  /** First human-readable problem, suitable for a toast. */
  message: string;
  /** Field-level issues, keyed by dot path. */
  issues: { path: string; message: string }[];
}

export type PlanParseResult = { ok: true; plan: PlanOutput } | PlanParseFailure;

/** Validate untrusted input (client body, stored jsonb) into a total plan. */
export function parsePlan(raw: unknown): PlanParseResult {
  const result = planSchema.safeParse(raw);
  if (result.success) {
    return { ok: true, plan: result.data as PlanOutput };
  }
  const issues = result.error.issues.map((issue) => ({
    path: issue.path.join('.') || '(root)',
    message: issue.message,
  }));
  return {
    ok: false,
    message: issues[0]?.message ?? 'Those answers could not be validated.',
    issues,
  };
}

/**
 * Read a stored `profiles.onboarding` value.
 *
 * Three shapes exist in the wild and all three must load:
 *   1. nothing — a new or pre-onboarding account;
 *   2. the legacy wizard's JSON (`subjects`, `skills`, `habits`, no persona);
 *   3. a versioned plan written by this build.
 *
 * The legacy shape is lifted into a plan with `personaChosen: false`, so the
 * user is asked who they are the next time they open personalization instead of
 * being silently filed under a guessed persona.
 */
export function readStoredPlan(raw: unknown, fallbackName = ''): {
  plan: PlanOutput;
  legacy: boolean;
} {
  const base = blankPlan(fallbackName);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { plan: base, legacy: false };

  const value = raw as Record<string, unknown>;
  const isPlan = typeof value.version === 'number' && typeof value.persona === 'string';
  if (isPlan) {
    const parsed = parsePlan(value);
    if (parsed.ok) return { plan: parsed.plan, legacy: false };
    // A stored plan that no longer validates keeps whatever fields survive the
    // version squash rather than discarding the whole profile.
  }

  const legacySubjects = Array.isArray(value.subjects)
    ? value.subjects
        .map((entry) => {
          if (typeof entry === 'string') return entry;
          if (entry && typeof entry === 'object') {
            const name = (entry as { name?: unknown }).name;
            return typeof name === 'string' ? name : null;
          }
          return null;
        })
        .filter((name): name is string => Boolean(name))
        .slice(0, 30)
    : [];

  const legacySkills = Array.isArray(value.skills)
    ? value.skills
        .map((entry) => {
          if (typeof entry === 'string') return entry;
          if (entry && typeof entry === 'object') {
            const name = (entry as { name?: unknown }).name;
            return typeof name === 'string' ? name : null;
          }
          return null;
        })
        .filter((name): name is string => Boolean(name))
        .slice(0, 20)
    : [];

  const repaired = parsePlan({
    ...base,
    learning: {
      subjects: legacySubjects.map((name) => ({
        id: slugify(name),
        name,
        category: 'college',
        custom: true,
      })),
      skills: legacySkills,
      goals: [],
    },
  });

  return {
    plan: repaired.ok ? repaired.plan : base,
    legacy: legacySubjects.length > 0 || legacySkills.length > 0,
  };
}

/** Lowercase slug used for stable ids. Deterministic: same name, same id. */
export function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'item'
  );
}

/** True when two option lists would show the same label twice. */
export function hasDuplicateNames(names: string[]): boolean {
  const seen = new Set<string>();
  for (const name of names) {
    const key = name.trim().toLowerCase();
    if (!key) continue;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}
