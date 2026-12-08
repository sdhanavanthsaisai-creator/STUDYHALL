/**
 * Adaptive onboarding — domain types.
 *
 * These types describe one user's answers, not the product's feature set. They
 * are deliberately independent of `NexusData` so the wizard, the server route
 * and the coach can share them without importing the whole store.
 *
 * `version` exists so a plan written by an older build can be read by a newer
 * one. Never remove a field from a released version; add and migrate instead.
 */
import type { SubjectCategory } from '../types';

export type UserPersona =
  | 'school'
  | 'competitive'
  | 'college'
  | 'postgraduate'
  | 'professional'
  | 'independent';

/** Version of the persisted plan shape. Bump when a migration is needed. */
export const ONBOARDING_VERSION = 1;

export const PERSONA_IDS: readonly UserPersona[] = [
  'school',
  'competitive',
  'college',
  'postgraduate',
  'professional',
  'independent',
] as const;

export function isPersona(value: unknown): value is UserPersona {
  return typeof value === 'string' && (PERSONA_IDS as readonly string[]).includes(value);
}

/** A subject the user picked or typed. `custom` marks a user-authored entry. */
export interface OnboardingSubject {
  /** Stable slug, derived from the name. Never a display name lookup. */
  id: string;
  name: string;
  category: SubjectCategory;
  custom: boolean;
}

export type GoalHorizon = 'short' | 'long';

export interface OnboardingGoal {
  id: string;
  title: string;
  horizon: GoalHorizon;
  /** yyyy-MM-dd, or null when the user has no deadline in mind. */
  targetDate: string | null;
  /** Weekly minutes the user committed to. Null means "not set". */
  weeklyMinutes: number | null;
  custom: boolean;
}

export interface EducationDetails {
  /** e.g. CBSE, IB, a custom board name. */
  board: string;
  /** 1–12 for school users; null for everyone else. */
  classLevel: number | null;
  /** PCM / PCB / Commerce… for classes 11–12, free text so custom works. */
  stream: string;
  /** Mathematics Standard / Basic, where the board distinguishes them. */
  mathsLevel: string;
  degree: string;
  department: string;
  branch: string;
  institution: string;
  /** Academic year of the programme (1–6), null when year-based or unset. */
  academicYear: number | null;
  /** 1–8 today; a custom structure is kept as text in `structure`. */
  semester: number | null;
  /** Free-text academic structure for programmes that are not semester based. */
  structure: string;
  programme: string;
  specialization: string;
  researchArea: string;
  thesisStage: string;
}

export type CompetitiveStatus = 'exploring' | 'preparing' | 'revision' | 'mock';

/**
 * One exam track. A school or college user can hold several, which is how
 * "competitive preparation as an additional track" works without a second
 * profile: the track list is simply not empty for a non-competitive persona.
 */
export interface CompetitiveTrack {
  id: string;
  examination: string;
  /** Engineering / Medical / Other — drives the suggestion catalogue. */
  category: string;
  targetYear: number | null;
  status: CompetitiveStatus;
  subjects: string[];
  activities: string[];
  dailyMinutes: number | null;
  targetDate: string | null;
  custom: boolean;
}

export interface ProfessionalDetails {
  jobTitle: string;
  industry: string;
  domain: string;
  workMode: string;
  shift: string;
  /** 0 = Sunday … 6 = Saturday, matching `Date#getDay`. */
  workdays: number[];
  skills: string[];
  projects: string[];
}

export interface ResearchDetails {
  responsibilities: string[];
}

export interface RoutineDetails {
  /** IANA zone captured from the browser; used to explain, never to guess. */
  timezone: string;
  wakeTime: string;
  sleepTime: string;
  /** Fixed block: school, college or office hours. Empty when none. */
  commitmentStart: string;
  commitmentEnd: string;
  availableMinutesPerDay: number | null;
  /** morning / afternoon / evening / night. */
  preferredStudyPeriods: ('morning' | 'afternoon' | 'evening' | 'night')[];
  breakMinutes: number | null;
  /** Weekdays the user can study at all. */
  daysAvailable: number[];
}

export interface WorkspacePreferences {
  /** Dashboard widget ids the user accepted in the preview. */
  modules: string[];
  /** Whether the user asked for the suggested timetable blocks. */
  timetable: boolean;
  /** Whether the user asked for starter tasks. */
  starterTasks: boolean;
}

export interface OnboardingPlan {
  version: number;
  persona: UserPersona;
  /** False until the user actually picks a persona — keeps partial onboarding honest. */
  personaChosen: boolean;
  name: string;
  education: EducationDetails;
  competitive: CompetitiveTrack[];
  professional: ProfessionalDetails;
  research: ResearchDetails;
  learning: {
    subjects: OnboardingSubject[];
    skills: string[];
    goals: OnboardingGoal[];
  };
  routine: RoutineDetails;
  interests: string[];
  workspace: WorkspacePreferences;
  completed: boolean;
  /** ISO timestamp of the last save, for conflict diagnostics. */
  updatedAt: string;
}

/**
 * `OnboardingPlan` (above) is the documented shape; `PlanOutput` in schema.ts is
 * the same shape as zod produces it. They are kept structurally identical so a
 * plan read from the database can be passed straight into the wizard.
 */

/** A single suggestion shown in the preview; nothing is written until confirmed. */
export interface ModuleRecommendation {
  moduleId: string;
  label: string;
  reason: string;
}

export interface SuggestedBlock {
  /** Deterministic id, so regenerating never creates a second copy. */
  id: string;
  title: string;
  dayId: string;
  start: string;
  end: string;
  categoryId: string;
  reason: string;
}

/** The compact slice of a plan that is allowed to reach an AI provider. */
export interface CoachProfileContext {
  persona: UserPersona;
  /** Human-readable stage, e.g. "Class 5", "B.Tech CSE, semester 3". */
  stage: string;
  /** True when the plan describes someone under 18. */
  minor: boolean;
  subjects: string[];
  goals: string[];
  examination: string | null;
  availableMinutesPerDay: number | null;
  interests: string[];
}
