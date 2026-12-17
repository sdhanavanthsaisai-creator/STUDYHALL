/**
 * Auth failure classification, friendly copy and transient-only retry logic.
 *
 * Supabase failures reach the browser as developer text ("Invalid login
 * credentials", "Request rate limit reached", "Failed to fetch"). The sign-in
 * screen must show one calm, actionable sentence and must only retry requests
 * that can safely be tried again: network drops and 408/425/429/5xx responses.
 * Wrong passwords, invalid emails and existing-account conflicts are final and
 * are never sent twice.
 */

export type AuthFlow = 'signin' | 'signup' | 'reset' | 'recovery';

export type AuthFailureKind =
  | 'network'
  | 'rate-limited'
  | 'server'
  | 'invalid-credentials'
  | 'email-not-confirmed'
  | 'email-in-use'
  | 'invalid-email'
  | 'weak-password'
  | 'signup-disabled'
  | 'forbidden'
  | 'conflict'
  | 'session-expired'
  | 'validation'
  | 'unknown';

export interface AuthFailure {
  kind: AuthFailureKind;
  /** Sentence safe to render on the sign-in screen. */
  message: string;
  /** True only when repeating the exact request can succeed. */
  retryable: boolean;
  status: number | null;
}

export const MAX_TRANSIENT_RETRIES = 2;
export const RETRY_BASE_DELAY_MS = 400;
export const RETRY_MAX_DELAY_MS = 4000;

interface ErrorShape {
  name?: unknown;
  message?: unknown;
  msg?: unknown;
  code?: unknown;
  error_code?: unknown;
  status?: unknown;
  statusCode?: unknown;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readError(error: unknown): { name: string; status: number | null; raw: string } {
  if (typeof error === 'string') {
    return { name: '', status: null, raw: error.toLowerCase() };
  }
  if (!error || typeof error !== 'object') {
    return { name: '', status: null, raw: '' };
  }
  const e = error as ErrorShape;
  const numericStatus = Number(e.status ?? e.statusCode);
  const status = Number.isFinite(numericStatus) && numericStatus > 0 ? numericStatus : null;
  const parts = [e.code, e.error_code, e.msg, e.message]
    .map(asText)
    .filter(Boolean);
  return {
    name: asText(e.name),
    status,
    raw: parts.join(' ').toLowerCase(),
  };
}

/** Exponential backoff: 400ms, 800ms, 1600ms, capped at 4s. */
export function backoffDelayMs(attempt: number, base = RETRY_BASE_DELAY_MS, max = RETRY_MAX_DELAY_MS): number {
  return Math.min(max, base * 2 ** Math.max(0, attempt - 1));
}

/** Maps any Supabase/fetch auth error to friendly copy plus a retry decision. */
export function classifyAuthFailure(error: unknown, flow: AuthFlow = 'signin'): AuthFailure {
  const { name, status, raw } = readError(error);
  const make = (
    kind: AuthFailureKind,
    message: string,
    retryable = false,
  ): AuthFailure => ({ kind, message, retryable, status });

  // Transport failure: supabase-js marks these AuthRetryableFetchError with
  // status 0, and a raw fetch rejects with "Failed to fetch" / "Load failed".
  if (
    status === 0
    || name.toLowerCase() === 'authretryablefetcherror' && status === null
    || /failed to fetch|fetch failed|networkerror|network request failed|load failed|econnrefused|econnreset|enotfound|etimedout|timed? ?out/.test(raw)
  ) {
    if (status === null || status === 0 || status >= 500 || status === 408 || status === 429) {
      return make('network', "We couldn't reach the account service. Check your connection and try again.", true);
    }
  }

  // Temporary backend or upstream failures.
  if (
    status === 408 || status === 425 || status === 500 || status === 502
    || status === 503 || status === 504 || status === 526
    || /service unavailable|bad gateway|gateway timeout|internal server error|upstream/.test(raw)
  ) {
    return make('server', 'The account service is having trouble right now. Please try again in a moment.', true);
  }

  // Rate limiting.
  if (
    status === 429
    || /rate limit|too many requests|over_request_rate_limit|over_email_send_rate_limit|too many attempts/.test(raw)
  ) {
    return make('rate-limited', 'Too many attempts. Please wait a minute, then try again.', true);
  }

  // Email verification required.
  if (status === 400 || status === 401 || status === 403 || /email_not_confirmed|email not confirmed/.test(raw)) {
    if (/email_not_confirmed|email not confirmed/.test(raw)) {
      return make('email-not-confirmed', 'Verify your email first. Open the link in your inbox, then sign in.');
    }
  }

  // Wrong email/password on sign-in.
  if (/invalid_credentials|invalid login credentials|invalid_grant|invalid login|user not found/.test(raw)) {
    return make('invalid-credentials', 'That email and password do not match. Check them and try again.');
  }

  // Duplicate account.
  if (/user_already_exists|email_exists|already registered|already been registered|user already exists/.test(raw)) {
    return make('email-in-use', 'An account with this email already exists. Sign in instead.');
  }

  // Invalid email syntax.
  if (
    /email_address_invalid|invalid format|unable to validate email|invalid email|email address.*invalid/.test(raw)
    || (flow !== 'recovery' && status === 400 && /validation_failed/.test(raw) && /email/.test(raw))
  ) {
    return make('invalid-email', 'Enter a valid email address.');
  }

  // Weak/rejected password.
  if (/weak_password|weak password|password should be|password is too short|password.*least|known to be weak/.test(raw)) {
    return make('weak-password', 'Choose a stronger password with at least 8 characters.');
  }

  if (/signup_disabled|signups not allowed|signup is disabled|email_provider_disabled/.test(raw)) {
    return make('signup-disabled', 'New account sign-up is turned off right now. Please try again later.');
  }

  // Expired or missing session (used by password recovery and workspace calls).
  if (/auth session missing|session_not_found|session expired|jwt expired|invalid refresh token|refresh token not found|invalid token/.test(raw)) {
    return make('session-expired', 'Your session expired. Please sign in again.');
  }

  if (status === 403) {
    return make('forbidden', "This request wasn't allowed. Check your account details and try again.");
  }

  if (status === 409) {
    return make('conflict', 'That request conflicts with an existing account. Try signing in instead.');
  }

  if (status === 400 || status === 422) {
    if (flow === 'signin') {
      return make('validation', 'Check your email and password, then try again.');
    }
    if (flow === 'reset') {
      return make('validation', 'Enter a valid email address to reset your password.');
    }
    if (flow === 'recovery') {
      return make('validation', "We couldn't update your password. Check that it has at least 8 characters and try again.");
    }
    return make('validation', 'Check your details and try again.');
  }

  const fallback = flow === 'signup'
    ? "We couldn't create your account right now. Please try again."
    : flow === 'recovery'
      ? "We couldn't update your password right now. Please try again."
      : flow === 'reset'
        ? "We couldn't send the reset link right now. Please try again."
        : "We couldn't sign you in right now. Please try again.";
  return make('unknown', fallback);
}

export interface RetryOutcome<T> {
  value?: T;
  failure: AuthFailure | null;
  attempts: number;
}

export interface RetryOptions {
  flow: AuthFlow;
  maxRetries?: number;
  baseDelayMs?: number;
  onRetry?: (nextAttempt: number, delayMs: number) => void;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs one auth request and retries only transient failures with exponential
 * backoff. `operation` may return `{ value, error }` (Supabase style) or throw.
 */
export async function retryAuthRequest<T>(
  operation: () => Promise<{ value: T; error?: unknown }>,
  options: RetryOptions,
): Promise<RetryOutcome<T>> {
  const maxRetries = options.maxRetries ?? MAX_TRANSIENT_RETRIES;
  let attempt = 0;

  for (;;) {
    let value: T | undefined;
    let error: unknown = null;
    try {
      const result = await operation();
      value = result.value;
      error = result.error ?? null;
    } catch (thrown) {
      error = thrown;
    }

    if (!error) return { value, failure: null, attempts: attempt + 1 };

    const failure = classifyAuthFailure(error, options.flow);

    if (!failure.retryable || attempt >= maxRetries) {
      return { value, failure, attempts: attempt + 1 };
    }

    attempt += 1;
    const delayMs = backoffDelayMs(attempt, options.baseDelayMs);
    options.onRetry?.(attempt, delayMs);
    await sleep(delayMs);
  }
}

/** True when the exact request may be sent again. */
export function isRetryableAuthError(error: unknown, flow: AuthFlow = 'signin'): boolean {
  return classifyAuthFailure(error, flow).retryable;
}
