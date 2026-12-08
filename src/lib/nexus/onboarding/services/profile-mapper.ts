/**
 * Plan → profile row, and plan → AI coach context.
 *
 * Two rules shape this file:
 *  1. `profiles` columns keep their existing meaning. `semester` is still 1–8
 *     and is clamped here; anything that does not fit a column (Class 5, a
 *     trimester programme, custom boards) lives in the `onboarding` jsonb.
 *  2. Only the fields the coach can use — and is allowed to see — cross into an
 *     AI request. Free text that is not needed for the answer stays home.
 */
import type { CoachProfileContext, UserPersona } from '../types';
import type { PlanOutput } from '../schema';
import { personaMeta } from '../taxonomy';

export interface ProfileFields {
  fullName: string;
  university: string;
  degree: string;
  semester: number;
  dailyTargetHours: number;
  weeklyCodingTargetHours: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** One-line description of where the user is, used in the UI and the prompt. */
export function stageLabel(plan: PlanOutput): string {
  const { education } = plan;
  switch (plan.persona) {
    case 'school': {
      const classLabel = education.classLevel ? `Class ${education.classLevel}` : 'School';
      const stream = education.stream ? ` · ${education.stream}` : '';
      const board = education.board ? ` · ${education.board}` : '';
      return `${classLabel}${stream}${board}`;
    }
    case 'competitive': {
      const track = plan.competitive[0];
      if (!track) return 'Competitive preparation';
      const year = track.targetYear ? ` · ${track.targetYear}` : '';
      return `${track.examination}${year}`;
    }
    case 'college': {
      const degree = education.degree || 'Undergraduate';
      const branch = education.branch || education.department || '';
      const semester = education.semester ? ` · semester ${education.semester}` : '';
      return `${degree}${branch ? ` ${branch}` : ''}${semester}`;
    }
    case 'postgraduate': {
      const programme = education.programme || education.degree || 'Postgraduate';
      const area = education.researchArea || education.specialization;
      return `${programme}${area ? ` · ${area}` : ''}`;
    }
    case 'professional': {
      const role = plan.professional.jobTitle || 'Professional';
      const industry = plan.professional.industry;
      return `${role}${industry ? ` · ${industry}` : ''}`;
    }
    case 'independent':
    default:
      return 'Independent learner';
  }
}

/** Conservative: a school persona is treated as a minor. */
export function isMinor(plan: PlanOutput): boolean {
  return plan.persona === 'school';
}

/** Practical age band for tone, without ever collecting a birth date. */
export function ageBand(plan: PlanOutput): 'child' | 'teen' | 'adult' {
  if (plan.persona !== 'school') return 'adult';
  const level = plan.education.classLevel ?? 12;
  return level <= 8 ? 'child' : 'teen';
}

export function planToProfileFields(plan: PlanOutput): ProfileFields {
  const minutes = plan.routine.availableMinutesPerDay ?? 240;
  const weeklyGoalMinutes = plan.learning.goals.reduce(
    (total, goal) => total + (goal.weeklyMinutes ?? 0),
    0,
  );
  const codingSubjects = plan.learning.subjects.filter((subject) => subject.category === 'coding').length;

  return {
    fullName: plan.name.trim().slice(0, 120),
    university: (plan.education.institution || '').slice(0, 160),
    degree: (plan.education.degree || plan.education.programme || '').slice(0, 160),
    semester: plan.education.semester ? clamp(Math.round(plan.education.semester), 1, 8) : 1,
    dailyTargetHours: clamp(Math.round((minutes / 60) * 10) / 10, 0, 24) || 4,
    weeklyCodingTargetHours: codingSubjects
      ? clamp(Math.round((weeklyGoalMinutes / 60) * 10) / 10, 0, 168) || 15
      : 0,
  };
}

/**
 * The slice of the plan an AI provider may receive.
 *
 * Note what is absent: institution name, board, custom free text beyond subject
 * and goal titles, workdays, and anything about school or workplace contacts.
 */
export function buildCoachContext(plan: PlanOutput | null | undefined): CoachProfileContext | undefined {
  if (!plan) return undefined;
  const track = plan.competitive[0];
  return {
    persona: plan.persona,
    stage: stageLabel(plan).slice(0, 80),
    minor: isMinor(plan),
    subjects: plan.learning.subjects.slice(0, 12).map((subject) => subject.name).filter(Boolean),
    goals: plan.learning.goals.slice(0, 6).map((goal) => goal.title).filter(Boolean),
    examination: track?.examination ?? null,
    availableMinutesPerDay: plan.routine.availableMinutesPerDay ?? null,
    interests: plan.interests.slice(0, 6),
  };
}

const PERSONAS: string[] = ['school', 'competitive', 'college', 'postgraduate', 'professional', 'independent'];

/**
 * Sanitize a coach context that arrived over the wire.
 *
 * The coach body is client-supplied, so this is the server's own clamp: strings
 * are trimmed and capped, arrays sliced, unknown personas dropped. It runs
 * before the prompt is built, so a crafted request cannot inject a long
 * instruction through `context.onboarding`.
 */
export function sanitizeCoachContext(raw: unknown): CoachProfileContext | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw as Record<string, unknown>;
  const persona = typeof value.persona === 'string' && PERSONAS.includes(value.persona) ? value.persona : null;
  if (!persona) return undefined;

  const text = (input: unknown, max: number) => (typeof input === 'string' ? input.trim().slice(0, max) : '');
  const list = (input: unknown, max: number, itemMax: number) =>
    Array.isArray(input)
      ? input
          .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
          .slice(0, max)
          .map((entry) => entry.trim().slice(0, itemMax))
      : [];

  return {
    persona: persona as UserPersona,
    stage: text(value.stage, 80),
    minor: value.minor === true,
    subjects: list(value.subjects, 12, 60),
    goals: list(value.goals, 6, 100),
    examination: text(value.examination, 60) || null,
    availableMinutesPerDay:
      typeof value.availableMinutesPerDay === 'number' && Number.isFinite(value.availableMinutesPerDay)
        ? clamp(Math.round(value.availableMinutesPerDay), 0, 1440)
        : null,
    interests: list(value.interests, 6, 40),
  };
}

/**
 * Prompt guidance for a persona.
 *
 * Deliberately short and behavioural. It changes how the coach explains things,
 * never what it claims to know: no syllabus, no timetable authority, no scores.
 */
export function personaGuidance(context: CoachProfileContext): string[] {
  const lines: string[] = [];
  const meta = personaMeta(context.persona);
  lines.push(`The user describes themselves as: ${meta.title} — ${context.stage}.`);

  if (context.minor) {
    lines.push(
      'They are likely under 18. Use age-appropriate, encouraging language; avoid commercial, career-pressure or competitive-comparison framing. Never suggest more than two hours of study in a day, and always include breaks and sleep.',
    );
  }

  switch (context.persona) {
    case 'school':
      lines.push('Explain with small, concrete examples and check understanding instead of assuming prior knowledge.');
      break;
    case 'competitive':
      lines.push('Frame advice around practice, revision cycles and analysing mistakes. Do not invent an official syllabus or exam pattern.');
      break;
    case 'college':
      lines.push('Assume comfort with self-directed study. Balance semester coursework, labs and projects. Do not invent university-specific syllabi or deadlines.');
      break;
    case 'postgraduate':
      lines.push('Assume research literacy. Prefer concrete next actions for reading, writing and analysis over motivational advice.');
      break;
    case 'professional':
      lines.push('Respect a working schedule. Suggest bounded blocks around work, not a student timetable.');
      break;
    case 'independent':
    default:
      lines.push('There is no institution and no deadline unless the profile says so. Keep suggestions small and self-directed.');
      break;
  }

  if (context.subjects.length) {
    lines.push(`Subjects in their profile: ${context.subjects.join(', ')}. Do not assume any subject that is not in this list.`);
  } else {
    lines.push('They have not listed subjects. Ask before assuming any.');
  }
  if (context.examination) {
    lines.push(`They are preparing for ${context.examination}. Treat it as context, not as proof of a syllabus.`);
  }
  if (context.goals.length) {
    lines.push(`Their stated goals: ${context.goals.join('; ')}.`);
  }
  lines.push('Suggested schedules and plans are recommendations they can change, never requirements.');
  return lines;
}

/** Compact summary for the Settings card. */
export function summarizePlan(plan: PlanOutput): {
  personaTitle: string;
  stage: string;
  subjects: number;
  goals: number;
  availableHours: string;
} {
  const minutes = plan.routine.availableMinutesPerDay;
  return {
    personaTitle: personaMeta(plan.persona).title,
    stage: stageLabel(plan),
    subjects: plan.learning.subjects.length,
    goals: plan.learning.goals.length,
    availableHours: minutes === null ? 'not set' : `${(minutes / 60).toFixed(1)}h / day`,
  };
}
