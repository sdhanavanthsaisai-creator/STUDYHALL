import { describe, expect, test } from 'bun:test';
import {
  clampCredits,
  computeCgpa,
  gradePoints,
  isGradeLetter,
  sanitizeGradeCourses,
} from '@/lib/nexus/grades';
import type { GradeCourse } from '@/lib/nexus/types';

const c = (name: string, credits: number, grade: GradeCourse['grade']): GradeCourse => ({
  id: name, name, credits, grade,
});

describe('grade scale', () => {
  test('points match the 10-point letter scale', () => {
    expect(gradePoints('O')).toBe(10);
    expect(gradePoints('A+')).toBe(9);
    expect(gradePoints('A')).toBe(8);
    expect(gradePoints('F')).toBe(0);
    expect(gradePoints('pending')).toBeNull();
  });

  test('only known letters are accepted', () => {
    expect(isGradeLetter('O')).toBe(true);
    expect(isGradeLetter('pending')).toBe(true);
    expect(isGradeLetter('Z')).toBe(false);
    expect(isGradeLetter(null)).toBe(false);
  });

  test('credits are clamped to 1–30', () => {
    expect(clampCredits(4)).toBe(4);
    expect(clampCredits(0)).toBe(1);
    expect(clampCredits(-3)).toBe(1);
    expect(clampCredits(99)).toBe(30);
    expect(clampCredits('4.6')).toBe(5);
    expect(clampCredits(Number.NaN)).toBe(1);
  });
});

describe('computeCgpa', () => {
  test('returns null when nothing is graded yet', () => {
    const s = computeCgpa([c('Yoga', 1, 'pending')]);
    expect(s.cgpa).toBeNull();
    expect(s.gradedCount).toBe(0);
    expect(s.pendingCount).toBe(1);
    expect(s.totalCredits).toBe(1);
  });

  test('weights grade points by credits', () => {
    // (10*4 + 8*2) / 6 = 56/6 = 9.333… → 9.33
    const s = computeCgpa([c('C Programming', 4, 'O'), c('Chinese', 2, 'A')]);
    expect(s.cgpa).toBe(9.33);
    expect(s.gradedCredits).toBe(6);
    expect(s.earnedCredits).toBe(6);
  });

  test('pending courses do not change the CGPA', () => {
    const graded = computeCgpa([c('Maths', 4, 'A+'), c('CS', 4, 'O')]);
    const withPending = computeCgpa([
      c('Maths', 4, 'A+'), c('CS', 4, 'O'), c('Yoga', 1, 'pending'),
    ]);
    expect(withPending.cgpa).toBe(graded.cgpa);
    expect(withPending.gradedCredits).toBe(8);
    expect(withPending.totalCredits).toBe(9);
    expect(withPending.pendingCount).toBe(1);
  });

  test('a failed course counts in the CGPA but earns no credits', () => {
    // (10*4 + 0*2) / 6 = 6.67
    const s = computeCgpa([c('Maths', 4, 'O'), c('Chem', 2, 'F')]);
    expect(s.cgpa).toBe(6.67);
    expect(s.gradedCredits).toBe(6);
    expect(s.earnedCredits).toBe(4);
    expect(s.gradedCount).toBe(2);
  });
});

describe('sanitizeGradeCourses', () => {
  test('keeps good rows and repairs bad ones', () => {
    const out = sanitizeGradeCourses([
      { id: 'a', name: '  Maths ', credits: 4, grade: 'O' },
      { name: 'Chem', credits: 0, grade: 'nope' },
      { name: '   ', credits: 3, grade: 'A' },
      null,
      'x',
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({ id: 'a', name: 'Maths', credits: 4, grade: 'O' });
    expect(out[1].name).toBe('Chem');
    expect(out[1].credits).toBe(1);
    expect(out[1].grade).toBe('pending');
    expect(out[1].id.startsWith('grade-')).toBe(true);
  });

  test('non-arrays become an empty list', () => {
    expect(sanitizeGradeCourses(undefined)).toEqual([]);
    expect(sanitizeGradeCourses({ name: 'x' })).toEqual([]);
  });
});
