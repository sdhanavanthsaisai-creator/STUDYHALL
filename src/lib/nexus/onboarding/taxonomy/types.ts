/** Shared shapes for the onboarding catalogues. Data only — no React. */
import type { SubjectCategory } from '../../types';

export interface Option {
  /** Stable id. Catalogues never key on a display label. */
  id: string;
  label: string;
}

export interface OptionGroup {
  id: string;
  label: string;
  hint?: string;
  options: Option[];
}

/** A subject suggestion, already carrying its Study Hall category. */
export interface SubjectOption extends Option {
  category: SubjectCategory;
}

export interface SubjectGroup extends OptionGroup {
  options: SubjectOption[];
}

/** Turn labels into ids without a second source of truth. */
export const opts = (labels: string[]): Option[] =>
  labels.map((label) => ({ id: slug(label), label }));

export const subjects = (
  labels: string[],
  category: SubjectCategory = 'college',
): SubjectOption[] => labels.map((label) => ({ id: slug(label), label, category }));

export const group = (id: string, label: string, labels: string[], category: SubjectCategory = 'college'): SubjectGroup => ({
  id,
  label,
  options: subjects(labels, category),
});

export function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'item'
  );
}
