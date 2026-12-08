'use client';

/**
 * Onboarding form state (client-side only).
 *
 * This store is the *draft*, never the source of truth: the plan lives in
 * Supabase (`profiles.onboarding`) and is read back through `/api/onboarding`.
 * Keeping the draft here means a half-finished wizard survives a reload without
 * writing a second, conflicting persistence system into localStorage.
 *
 * Drafts are stored in `sessionStorage`, so they disappear when the tab closes
 * and never leak between accounts sharing a browser.
 */
import { create } from 'zustand';
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware';
import type { OnboardingGoal, OnboardingSubject, UserPersona } from './types';
import { blankPlan, parsePlan, slugify, type PlanOutput } from './schema';

export type OnboardingStepId =
  | 'welcome'
  | 'persona'
  | 'details'
  | 'subjects'
  | 'goals'
  | 'routine'
  | 'interests'
  | 'preview';

export const STEPS: OnboardingStepId[] = [
  'welcome',
  'persona',
  'details',
  'subjects',
  'goals',
  'routine',
  'interests',
  'preview',
];

const DRAFT_KEY = 'nexusos-onboarding-draft-v1';

/** sessionStorage that degrades to memory on the server and in private modes. */
const safeSessionStorage: StateStorage = {
  getItem: (name) => {
    try {
      return typeof window === 'undefined' ? null : window.sessionStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      if (typeof window !== 'undefined') window.sessionStorage.setItem(name, value);
    } catch {
      /* private mode / quota: the in-memory draft still works */
    }
  },
  removeItem: (name) => {
    try {
      if (typeof window !== 'undefined') window.sessionStorage.removeItem(name);
    } catch {
      /* ignore */
    }
  },
};

export interface OnboardingState {
  plan: PlanOutput;
  step: number;
  errors: Record<string, string>;
  saving: boolean;
  /** Load an existing plan (or a blank one) at the start of the flow. */
  start: (plan?: PlanOutput | null, name?: string) => void;
  setStep: (step: number) => void;
  next: () => void;
  back: () => void;
  setPersona: (persona: UserPersona, displayName?: string) => void;
  patch: (updater: (plan: PlanOutput) => PlanOutput) => void;
  setEducation: (patch: Partial<PlanOutput['education']>) => void;
  setProfessional: (patch: Partial<PlanOutput['professional']>) => void;
  setRoutine: (patch: Partial<PlanOutput['routine']>) => void;
  setResearch: (patch: Partial<PlanOutput['research']>) => void;
  setWorkspace: (patch: Partial<PlanOutput['workspace']>) => void;
  addSubject: (subject: Omit<OnboardingSubject, 'id'>, existing: OnboardingSubject[]) => void;
  removeSubject: (id: string) => void;
  addGoal: (goal: Omit<OnboardingGoal, 'id'>) => void;
  removeGoal: (id: string) => void;
  toggleInterest: (interest: string) => void;
  addTrack: () => void;
  patchTrack: (index: number, patch: Partial<PlanOutput['competitive'][number]>) => void;
  removeTrack: (index: number) => void;
  setError: (key: string, message: string) => void;
  clearError: (key: string) => void;
  setSaving: (saving: boolean) => void;
  markSaved: (plan: PlanOutput) => void;
  reset: () => void;
}

/**
 * Drop answers that no longer mean anything for the chosen persona.
 *
 * Common answers (subjects, goals, routine, interests, name) are kept — switching
 * from "college" to "postgraduate" should not make someone re-pick their goals.
 */
export function clearInapplicable(plan: PlanOutput, persona: UserPersona): PlanOutput {
  const education = { ...plan.education };
  if (persona !== 'school') {
    education.classLevel = null;
    education.board = '';
    education.stream = '';
    education.mathsLevel = '';
  }
  if (persona !== 'college') {
    education.degree = '';
    education.branch = '';
    education.department = '';
  }
  if (persona !== 'postgraduate') {
    education.programme = '';
    education.specialization = '';
    education.researchArea = '';
    education.thesisStage = '';
  }
  return { ...plan, persona, personaChosen: true, education };
}

export const useOnboarding = create<OnboardingState>()(
  persist(
    (set, get) => ({
      plan: blankPlan(),
      step: 0,
      errors: {},
      saving: false,

      start: (plan, name) =>
        set({
          plan: plan ?? blankPlan(name),
          step: 0,
          errors: {},
          saving: false,
        }),

      setStep: (step) => set({ step: Math.max(0, Math.min(STEPS.length - 1, step)) }),
      next: () => set((state) => ({ step: Math.min(STEPS.length - 1, state.step + 1) })),
      back: () => set((state) => ({ step: Math.max(0, state.step - 1) })),

      setPersona: (persona, displayName) =>
        set((state) => ({
          plan: clearInapplicable(
            { ...state.plan, name: displayName?.trim() || state.plan.name },
            persona,
          ),
          errors: {},
        })),

      patch: (updater) => set((state) => ({ plan: updater(state.plan) })),

      setEducation: (patch) =>
        set((state) => ({ plan: { ...state.plan, education: { ...state.plan.education, ...patch } } })),
      setProfessional: (patch) =>
        set((state) => ({ plan: { ...state.plan, professional: { ...state.plan.professional, ...patch } } })),
      setRoutine: (patch) =>
        set((state) => ({ plan: { ...state.plan, routine: { ...state.plan.routine, ...patch } } })),
      setResearch: (patch) =>
        set((state) => ({ plan: { ...state.plan, research: { ...state.plan.research, ...patch } } })),
      setWorkspace: (patch) =>
        set((state) => ({ plan: { ...state.plan, workspace: { ...state.plan.workspace, ...patch } } })),

      addSubject: (subject, existing) => {
        const name = subject.name.trim();
        if (!name) return;
        if (existing.some((entry) => entry.name.trim().toLowerCase() === name.toLowerCase())) {
          get().setError('subjects', 'That subject is already in your list.');
          return;
        }
        const base = slugify(name);
        let id = base;
        let suffix = 2;
        while (existing.some((entry) => entry.id === id)) id = `${base}-${suffix++}`;
        set((state) => ({
          plan: {
            ...state.plan,
            learning: {
              ...state.plan.learning,
              subjects: [...state.plan.learning.subjects, { ...subject, name, id }],
            },
          },
          errors: { ...state.errors, subjects: '' },
        }));
      },

      removeSubject: (id) =>
        set((state) => ({
          plan: {
            ...state.plan,
            learning: {
              ...state.plan.learning,
              subjects: state.plan.learning.subjects.filter((subject) => subject.id !== id),
            },
          },
        })),

      addGoal: (goal) => {
        const title = goal.title.trim();
        if (!title) return;
        if (get().plan.learning.goals.some((entry) => entry.title.toLowerCase() === title.toLowerCase())) {
          get().setError('goals', 'You already have that goal.');
          return;
        }
        const id = `goal-${slugify(title)}`;
        set((state) => ({
          plan: {
            ...state.plan,
            learning: {
              ...state.plan.learning,
              goals: [...state.plan.learning.goals, { ...goal, title, id }],
            },
          },
          errors: { ...state.errors, goals: '' },
        }));
      },

      removeGoal: (id) =>
        set((state) => ({
          plan: {
            ...state.plan,
            learning: {
              ...state.plan.learning,
              goals: state.plan.learning.goals.filter((goal) => goal.id !== id),
            },
          },
        })),

      toggleInterest: (interest) =>
        set((state) => {
          const has = state.plan.interests.includes(interest);
          return {
            plan: {
              ...state.plan,
              interests: has
                ? state.plan.interests.filter((entry) => entry !== interest)
                : [...state.plan.interests, interest].slice(0, 30),
            },
          };
        }),

      addTrack: () =>
        set((state) => ({
          plan: {
            ...state.plan,
            competitive: [
              ...state.plan.competitive,
              {
                id: `track-${state.plan.competitive.length + 1}`,
                examination: '',
                category: 'Other',
                targetYear: null,
                status: 'preparing',
                subjects: [],
                activities: [],
                dailyMinutes: null,
                targetDate: null,
                custom: true,
              },
            ],
          },
        })),

      patchTrack: (index, patch) =>
        set((state) => ({
          plan: {
            ...state.plan,
            competitive: state.plan.competitive.map((track, position) =>
              position === index ? { ...track, ...patch } : track,
            ),
          },
        })),

      removeTrack: (index) =>
        set((state) => ({
          plan: {
            ...state.plan,
            competitive: state.plan.competitive.filter((_, position) => position !== index),
          },
        })),

      setError: (key, message) => set((state) => ({ errors: { ...state.errors, [key]: message } })),
      clearError: (key) =>
        set((state) => {
          const errors = { ...state.errors };
          delete errors[key];
          return { errors };
        }),
      setSaving: (saving) => set({ saving }),

      markSaved: (plan) => set({ plan, saving: false }),

      reset: () => set({ plan: blankPlan(), step: 0, errors: {}, saving: false }),
    }),
    {
      name: DRAFT_KEY,
      storage: createJSONStorage(() => safeSessionStorage),
      partialize: (state) => ({ plan: state.plan, step: state.step }),
      // A draft from an older build must never crash the wizard: re-validate it
      // and fall back to a blank plan when it no longer parses.
      merge: (persisted, current) => {
        const draft = (persisted as { plan?: unknown; step?: unknown } | undefined) ?? {};
        const parsed = parsePlan(draft.plan);
        return {
          ...current,
          plan: parsed.ok ? parsed.plan : blankPlan(),
          step: typeof draft.step === 'number' ? Math.max(0, Math.min(STEPS.length - 1, draft.step)) : 0,
        };
      },
    },
  ),
);
