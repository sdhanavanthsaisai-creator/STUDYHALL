/**
 * Client helpers for the server-side workspace bootstrap.
 *
 * The browser never writes public.profiles itself. That write is done by
 * /api/account/bootstrap with the service-role key, so a missing GRANT or a
 * mistyped RLS policy can no longer dead-end sign-up with a Postgres message.
 */
import { friendlyAccountError } from '@/lib/account/messages';

export interface WorkspaceProfile {
  onboardingCompleted: boolean;
  onboarding: unknown;
  /** Latest policy revision recorded in the server-side ledger, if any. */
  policyVersion: string | null;
  /**
   * True when this deployment could read the ledger, which makes
   * `policyVersion` the record of truth. False means the migration has not been
   * applied (or the table is unreachable) and user metadata still decides.
   */
  policyLedger: boolean;
}

export type WorkspaceResult =
  | { ok: true; profile: WorkspaceProfile }
  /** `unavailable` means the deployment has no service-role key; callers may fall back. */
  | { ok: false; kind: 'unavailable' | 'error'; message: string };

interface BootstrapBody {
  profile?: {
    onboardingCompleted?: boolean;
    onboarding?: unknown;
    policyVersion?: string | null;
    policyLedger?: boolean;
  };
  message?: string;
}

/**
 * Ensures the signed-in user has a profile row, and returns its onboarding state
 * plus the policy revision the server has on record.
 */
export async function ensureWorkspace(): Promise<WorkspaceResult> {
  try {
    const response = await fetch('/api/account/bootstrap', { method: 'GET', cache: 'no-store' });

    if (response.status === 503) return { ok: false, kind: 'unavailable', message: '' };
    if (response.status === 401) {
      return { ok: false, kind: 'error', message: 'Your session expired. Please sign in again.' };
    }

    const body = (await response.json().catch(() => ({}))) as BootstrapBody;

    if (!response.ok || !body.profile) {
      return { ok: false, kind: 'error', message: body.message || friendlyAccountError(body) };
    }

    return {
      ok: true,
      profile: {
        onboardingCompleted: body.profile.onboardingCompleted === true,
        onboarding: body.profile.onboarding ?? {},
        policyVersion:
          typeof body.profile.policyVersion === 'string' && body.profile.policyVersion.length > 0
            ? body.profile.policyVersion
            : null,
        policyLedger: body.profile.policyLedger === true,
      },
    };
  } catch (error) {
    return { ok: false, kind: 'error', message: friendlyAccountError(error) };
  }
}

export interface WorkspaceProfileInput {
  fullName?: string;
  university?: string;
  degree?: string;
  semester?: number;
  dailyTargetHours?: number;
  weeklyCodingTargetHours?: number;
  themePreference?: string;
  dsaActive?: boolean;
  onboarding?: unknown;
}

/** Persists the onboarding answers and marks the profile complete, server-side. */
export async function saveWorkspaceProfile(
  input: WorkspaceProfileInput,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const response = await fetch('/api/account/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });

    if (response.ok) return { ok: true };

    const body = (await response.json().catch(() => ({}))) as BootstrapBody;
    return { ok: false, message: body.message || friendlyAccountError(body) };
  } catch (error) {
    return { ok: false, message: friendlyAccountError(error) };
  }
}

/**
 * Records acceptance of the current policy revision server-side.
 *
 * `storage: 'ledger'` means the tamper-proof row was written and user metadata
 * no longer matters. `storage: 'metadata'` means this deployment cannot keep
 * that record yet — the migration is not applied, or there is no service-role
 * key — so the caller should write user metadata, as the app did before the
 * ledger existed.
 */
export async function recordPolicyAcceptance(
  version: string,
): Promise<{ ok: true; storage: 'ledger' | 'metadata' } | { ok: false; message: string }> {
  try {
    const response = await fetch('/api/account/policy-acceptance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version }),
    });

    const body = (await response.json().catch(() => ({}))) as { storage?: unknown; message?: string };

    if (response.ok) {
      return { ok: true, storage: body.storage === 'ledger' ? 'ledger' : 'metadata' };
    }

    if (response.status === 401) {
      return { ok: false, message: 'Your session expired. Please sign in again.' };
    }

    return { ok: false, message: body.message || 'We could not save your acceptance. Retry in a moment.' };
  } catch {
    return { ok: false, message: 'We could not reach the server. Check your connection and retry.' };
  }
}
