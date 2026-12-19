// ─── Grades & CGPA ────────────────────────────────────────────────────────────
// Pure, testable helpers behind the Grades module. The scale is the common
// Indian 10-point letter system (O … F); "pending" means the course is not
// graded yet and is left out of the CGPA until a grade is picked.
import type { GradeCourse, GradeLetter } from './types';
import { uid } from './utils';

export const GRADE_LETTERS: GradeLetter[] = [
  'O', 'A+', 'A', 'B+', 'B', 'C', 'P', 'F', 'pending',
];

export interface GradeScaleEntry {
  id: GradeLetter;
  label: string;
  /** Grade points out of 10; null for a course that is not graded yet. */
  points: number | null;
}

export const GRADE_SCALE: GradeScaleEntry[] = [
  { id: 'O', label: 'O — Outstanding', points: 10 },
  { id: 'A+', label: 'A+ — Excellent', points: 9 },
  { id: 'A', label: 'A — Very good', points: 8 },
  { id: 'B+', label: 'B+ — Good', points: 7 },
  { id: 'B', label: 'B — Above average', points: 6 },
  { id: 'C', label: 'C — Average', points: 5 },
  { id: 'P', label: 'P — Pass', points: 4 },
  { id: 'F', label: 'F — Fail', points: 0 },
  { id: 'pending', label: 'Not graded yet', points: null },
];

export const MIN_CREDITS = 1;
export const MAX_CREDITS = 30;

export function isGradeLetter(value: unknown): value is GradeLetter {
  return typeof value === 'string' && (GRADE_LETTERS as string[]).includes(value);
}

export function gradePoints(grade: GradeLetter): number | null {
  return GRADE_SCALE.find((g) => g.id === grade)?.points ?? null;
}

export function gradeLabel(grade: GradeLetter): string {
  return GRADE_SCALE.find((g) => g.id === grade)?.label ?? 'Not graded yet';
}

export function clampCredits(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return MIN_CREDITS;
  return Math.min(MAX_CREDITS, Math.max(MIN_CREDITS, Math.round(n)));
}

export interface GradeSummary {
  /** Weighted CGPA on the 10-point scale, or null when nothing is graded. */
  cgpa: number | null;
  /** Credits that count toward the CGPA (graded courses only). */
  gradedCredits: number;
  /** Credits actually earned — a failed course adds none. */
  earnedCredits: number;
  /** Credits of every course, graded or not. */
  totalCredits: number;
  gradedCount: number;
  pendingCount: number;
}

/** Weighted CGPA = Σ(points × credits) / Σ(credits), over graded courses only. */
export function computeCgpa(courses: GradeCourse[]): GradeSummary {
  let weighted = 0;
  let gradedCredits = 0;
  let earnedCredits = 0;
  let totalCredits = 0;
  let gradedCount = 0;
  let pendingCount = 0;

  for (const c of courses) {
    const credits = clampCredits(c.credits);
    totalCredits += credits;
    if (c.grade === 'pending') {
      pendingCount += 1;
      continue;
    }
    const points = gradePoints(c.grade);
    if (points == null) {
      pendingCount += 1;
      continue;
    }
    gradedCount += 1;
    gradedCredits += credits;
    weighted += points * credits;
    if (points > 0) earnedCredits += credits;
  }

  const cgpa = gradedCredits > 0 ? Math.round((weighted / gradedCredits) * 100) / 100 : null;
  return { cgpa, gradedCredits, earnedCredits, totalCredits, gradedCount, pendingCount };
}

/**
 * Heal stored, imported or older snapshots: keep only well-formed courses,
 * fix bad credits and grades, and give every item an id.
 */
export function sanitizeGradeCourses(input: unknown): GradeCourse[] {
  if (!Array.isArray(input)) return [];
  const out: GradeCourse[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Partial<GradeCourse>;
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 80) : '';
    if (!name) continue;
    out.push({
      id: typeof r.id === 'string' && r.id ? r.id : `grade-${uid()}`,
      name,
      credits: clampCredits(r.credits),
      grade: isGradeLetter(r.grade) ? r.grade : 'pending',
    });
  }
  return out;
}
