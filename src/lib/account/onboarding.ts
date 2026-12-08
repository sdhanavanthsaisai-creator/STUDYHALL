/**
 * Browser-side helpers for the onboarding API.
 *
 * The wizard never talks to `public.profiles` directly: it posts here, the
 * server validates the plan and writes it with the service role. That keeps the
 * browser out of the row entirely, so a missing GRANT or a policy mistake cannot
 * strand someone mid-onboarding.
 */
import type { PlanOutput } from '@/lib/nexus/onboarding/schema';

export interface LoadedPlan {
  plan: PlanOutput;
  legacy: boolean;
  completed: boolean;
  profile: { fullName: string; dsaActive: boolean; dailyTargetHours: number | null };
}

export type LoadResult = { ok: true; data: LoadedPlan } | { ok: false; message: string; unavailable?: boolean };

export async function loadOnboardingPlan(): Promise<LoadResult> {
  try {
    const response = await fetch('/api/onboarding', { method: 'GET', cache: 'no-store' });
    if (response.status === 503) {
      return { ok: false, unavailable: true, message: 'Personalization is unavailable on this deployment.' };
    }
    if (response.status === 401) {
      return { ok: false, message: 'Your session expired. Please sign in again.' };
    }
    const body = (await response.json().catch(() => ({}))) as Partial<LoadedPlan> & { message?: string };
    if (!response.ok || !body.plan) {
      return { ok: false, message: body.message || "We couldn't load your personalization." };
    }
    return {
      ok: true,
      data: {
        plan: body.plan,
        legacy: body.legacy === true,
        completed: body.completed === true,
        profile: {
          fullName: body.profile?.fullName ?? '',
          dsaActive: body.profile?.dsaActive === true,
          dailyTargetHours: body.profile?.dailyTargetHours ?? null,
        },
      },
    };
  } catch {
    return { ok: false, message: 'We could not reach the server. Check your connection and retry.' };
  }
}

export interface SaveOptions {
  /** Marks onboarding finished. Only the wizard's final step should set this. */
  complete?: boolean;
  /** Also refresh the matching profile columns (name, programme, targets). */
  syncProfile?: boolean;
  /** Clears the completion flag so the wizard runs again. */
  reset?: boolean;
}

export type SaveResult = { ok: true; plan: PlanOutput } | { ok: false; message: string; issues?: string[] };

export async function saveOnboardingPlan(plan: PlanOutput, options: SaveOptions = {}): Promise<SaveResult> {
  try {
    const response = await fetch('/api/onboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan, ...options }),
      cache: 'no-store',
    });

    const body = (await response.json().catch(() => ({}))) as {
      plan?: PlanOutput;
      message?: string;
      issues?: { path: string; message: string }[];
    };

    if (response.status === 401) {
      return { ok: false, message: 'Your session expired. Sign in again — your answers are still on this device.' };
    }
    if (!response.ok) {
      return {
        ok: false,
        message: body.message || "We couldn't save your answers. Retry in a moment.",
        issues: body.issues?.map((issue) => `${issue.path}: ${issue.message}`),
      };
    }
    if (!body.plan) {
      return { ok: false, message: 'The server did not confirm the save. Retry before closing this page.' };
    }
    return { ok: true, plan: body.plan };
  } catch {
    // The draft stays in sessionStorage, so a retry loses nothing.
    return { ok: false, message: 'We could not reach the server. Your answers are safe on this device — retry.' };
  }
}
