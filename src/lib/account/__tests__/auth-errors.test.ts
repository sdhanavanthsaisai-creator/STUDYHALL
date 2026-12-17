import { describe, expect, test } from 'bun:test';
import {
  backoffDelayMs,
  classifyAuthFailure,
  retryAuthRequest,
} from '../auth-errors';

describe('classifyAuthFailure', () => {
  test('wrong password is friendly and never retryable', () => {
    const failure = classifyAuthFailure({ status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' }, 'signin');
    expect(failure.kind).toBe('invalid-credentials');
    expect(failure.retryable).toBe(false);
    expect(failure.message).toContain('do not match');
  });

  test('invalid email is friendly and never retryable', () => {
    const failure = classifyAuthFailure({ status: 400, code: 'validation_failed', message: 'Unable to validate email address: invalid format' }, 'signup');
    expect(failure.kind).toBe('invalid-email');
    expect(failure.retryable).toBe(false);
    expect(failure.message).toBe('Enter a valid email address.');
  });

  test('duplicate account is friendly and never retryable', () => {
    const failure = classifyAuthFailure({ status: 422, code: 'user_already_exists', message: 'User already registered' }, 'signup');
    expect(failure.kind).toBe('email-in-use');
    expect(failure.retryable).toBe(false);
    expect(failure.message).toContain('already exists');
  });

  test('unconfirmed email is friendly and never retryable', () => {
    const failure = classifyAuthFailure({ status: 400, code: 'email_not_confirmed', message: 'Email not confirmed' }, 'signin');
    expect(failure.kind).toBe('email-not-confirmed');
    expect(failure.retryable).toBe(false);
  });

  test('rate limit is friendly and retryable', () => {
    const failure = classifyAuthFailure({ status: 429, code: 'over_request_rate_limit', message: 'Request rate limit reached' }, 'signin');
    expect(failure.kind).toBe('rate-limited');
    expect(failure.retryable).toBe(true);
    expect(failure.message).toContain('Too many attempts');
  });

  test('5xx and 526 upstream failures are retryable', () => {
    for (const status of [500, 502, 503, 504, 526]) {
      const failure = classifyAuthFailure({ status, message: 'upstream error' }, 'signin');
      expect(failure.kind).toBe('server');
      expect(failure.retryable).toBe(true);
    }
  });

  test('network failures are retryable', () => {
    const failure = classifyAuthFailure({ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' }, 'signin');
    expect(failure.kind).toBe('network');
    expect(failure.retryable).toBe(true);
    expect(failure.message).toContain('connection');
  });

  test('403 and 409 are not retried', () => {
    expect(classifyAuthFailure({ status: 403, message: 'Forbidden' }, 'signin').retryable).toBe(false);
    expect(classifyAuthFailure({ status: 409, message: 'Conflict' }, 'signup').retryable).toBe(false);
  });
});

describe('retryAuthRequest', () => {
  test('does not retry invalid credentials', async () => {
    let calls = 0;
    const outcome = await retryAuthRequest(
      async () => {
        calls += 1;
        return { value: null, error: { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' } };
      },
      { flow: 'signin', baseDelayMs: 1 },
    );
    expect(calls).toBe(1);
    expect(outcome.attempts).toBe(1);
    expect(outcome.failure?.kind).toBe('invalid-credentials');
  });

  test('retries transient 503 twice then succeeds', async () => {
    let calls = 0;
    const retries: number[] = [];
    const outcome = await retryAuthRequest(
      async () => {
        calls += 1;
        if (calls < 3) return { value: null, error: { status: 503, message: 'Service unavailable' } };
        return { value: 'ok' };
      },
      { flow: 'signin', baseDelayMs: 1, onRetry: (attempt) => retries.push(attempt) },
    );
    expect(calls).toBe(3);
    expect(outcome.failure).toBeNull();
    expect(outcome.value).toBe('ok');
    expect(retries).toEqual([1, 2]);
  });

  test('stops after two retries and returns the friendly failure', async () => {
    let calls = 0;
    const outcome = await retryAuthRequest(
      async () => {
        calls += 1;
        throw new TypeError('Failed to fetch');
      },
      { flow: 'signin', baseDelayMs: 1 },
    );
    expect(calls).toBe(3);
    expect(outcome.failure?.kind).toBe('network');
    expect(outcome.failure?.retryable).toBe(true);
  });

  test('backoff doubles and is capped', () => {
    expect(backoffDelayMs(1, 400)).toBe(400);
    expect(backoffDelayMs(2, 400)).toBe(800);
    expect(backoffDelayMs(3, 400)).toBe(1600);
    expect(backoffDelayMs(10, 400)).toBe(4000);
  });
});
