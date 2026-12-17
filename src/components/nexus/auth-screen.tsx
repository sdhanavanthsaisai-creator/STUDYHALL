'use client';

import { useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, KeyRound, LoaderCircle, Mail, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getSupabaseClient } from '@/lib/supabase';
import { LEGAL_UPDATED } from '@/lib/legal/config';
import { recordPolicyAcceptance } from '@/lib/account/bootstrap';
import {
  classifyAuthFailure,
  MAX_TRANSIENT_RETRIES,
  retryAuthRequest,
  type AuthFailure,
} from '@/lib/account/auth-errors';
import AuthShell from '@/components/nexus/auth-shell';

export type AuthMode = 'signin' | 'signup' | 'forgot';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MODE_PATHS: Record<AuthMode, string> = {
  signin: '/login',
  signup: '/signup',
  forgot: '/forgot-password',
};

/** Email links return to /auth/confirm, which handles both code and token_hash links. */
function authCallbackUrl(nextPath?: string): string {
  const base = `${window.location.origin}/auth/confirm`;
  return nextPath ? `${base}?next=${encodeURIComponent(nextPath)}` : base;
}

export default function AuthScreen({
  configured,
  initialNotice,
  initialMode = 'signin',
  recovering = false,
  onPasswordUpdated,
  demoAvailable = false,
  onStartDemo,
}: {
  configured: boolean;
  initialNotice?: string;
  initialMode?: AuthMode;
  recovering?: boolean;
  onPasswordUpdated?: () => void;
  demoAvailable?: boolean;
  onStartDemo?: () => void;
}) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [notice, setNotice] = useState(initialNotice ?? '');
  const [errorInfo, setErrorInfo] = useState<AuthFailure | null>(null);
  const [retryNote, setRetryNote] = useState('');
  const [busy, setBusy] = useState(false);
  // A ref closes the double-click window before React re-renders the disabled
  // button, so one click can never send two sign-up or sign-in requests.
  const inFlightRef = useRef(false);
  // A new account cannot be created without an explicit yes. The build number
  // of the policy they accepted is stored with the sign-up so the acceptance is
  // auditable rather than implied by a line of small print.
  const [acceptedPolicy, setAcceptedPolicy] = useState(false);

  const syncModeUrl = (nextMode: AuthMode) => {
    if (typeof window === 'undefined') return;
    const path = MODE_PATHS[nextMode];
    if (window.location.pathname !== path) {
      window.history.replaceState(window.history.state, '', path);
    }
  };

  const resetForm = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorInfo(null);
    setNotice('');
    setRetryNote('');
    setAcceptedPolicy(false);
    syncModeUrl(nextMode);
  };

  const failLocal = (message: string) => {
    setErrorInfo({ kind: 'validation', message, retryable: false, status: null });
  };

  const runAuth = async () => {
    if (inFlightRef.current) return;
    setErrorInfo(null);
    setNotice('');
    setRetryNote('');

    if (!configured) {
      failLocal('Account services are not configured on this deployment. Please try again later.');
      return;
    }

    const trimmedEmail = email.trim();
    if (!recovering && !EMAIL_PATTERN.test(trimmedEmail)) {
      failLocal('Enter a valid email address.');
      return;
    }
    if (mode === 'signup' && !recovering && !acceptedPolicy) {
      failLocal('Please accept the Privacy Policy and Terms of Service to create your account.');
      return;
    }
    if (mode === 'signup' && !recovering && password !== confirmPassword) {
      failLocal('Your passwords do not match.');
      return;
    }
    if ((mode === 'signup' || recovering) && password.length < 8) {
      failLocal('Use a password with at least 8 characters.');
      return;
    }
    if (!recovering && mode !== 'forgot' && password.length === 0) {
      failLocal('Enter your password.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      failLocal('Account services are not configured. Check the public environment variables and restart the app.');
      return;
    }

    const flow = recovering ? 'recovery' : mode === 'signup' ? 'signup' : mode === 'forgot' ? 'reset' : 'signin';
    const onRetry = (attempt: number, delayMs: number) => {
      setRetryNote(`Connection problem. Retrying automatically (attempt ${attempt} of ${MAX_TRANSIENT_RETRIES}) in ${Math.max(1, Math.ceil(delayMs / 1000))}s…`);
    };

    inFlightRef.current = true;
    setBusy(true);
    try {
      if (recovering) {
        const { failure } = await retryAuthRequest(
          async () => {
            const result = await supabase.auth.updateUser({ password });
            return { value: result, error: result.error };
          },
          { flow: 'recovery', onRetry },
        );
        if (failure) {
          setErrorInfo(failure);
          return;
        }
        window.history.replaceState(null, '', '/');
        setNotice('Password updated. You can continue to your workspace.');
        onPasswordUpdated?.();
        return;
      }

      if (mode === 'signup') {
        const { value, failure } = await retryAuthRequest(
          async () => {
            const result = await supabase.auth.signUp({
              email: trimmedEmail,
              password,
              options: {
                emailRedirectTo: authCallbackUrl(),
                data: {
                  privacy_accepted_at: new Date().toISOString(),
                  privacy_version: LEGAL_UPDATED,
                },
              },
            });
            return { value: result, error: result.error };
          },
          { flow: 'signup', onRetry },
        );
        if (failure) {
          setErrorInfo(failure);
          return;
        }

        const data = value?.data;
        // With email confirmation enabled Supabase hides duplicate accounts by
        // returning a user with no identities instead of an error.
        if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setErrorInfo(classifyAuthFailure({ code: 'user_already_exists', message: 'User already registered', status: 422 }, 'signup'));
          return;
        }

        if (data?.session?.user.email_confirmed_at) {
          setNotice('Account created. Loading your workspace…');
        } else {
          setMode('signin');
          syncModeUrl('signin');
          setPassword('');
          setConfirmPassword('');
          setAcceptedPolicy(false);
          setNotice('Account created. Check your inbox and open the verification link before signing in.');
        }
        return;
      }

      if (mode === 'forgot') {
        const { failure } = await retryAuthRequest(
          async () => {
            const result = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
              redirectTo: authCallbackUrl('/?flow=recovery'),
            });
            return { value: result, error: result.error };
          },
          { flow: 'reset', onRetry },
        );
        if (failure) {
          setErrorInfo(failure);
          return;
        }
        setNotice('If an account exists for that email, we sent a password reset link. Check your inbox.');
        return;
      }

      const { value, failure } = await retryAuthRequest(
        async () => {
          const result = await supabase.auth.signInWithPassword({
            email: trimmedEmail,
            password,
          });
          return { value: result, error: result.error };
        },
        { flow: 'signin', onRetry },
      );
      if (failure) {
        setErrorInfo(failure);
        return;
      }

      // Accounts created before the policy version was recorded have none, so
      // record the revision accepted here — signing in states agreement to the
      // current terms. A stale version is left alone: the workspace then asks
      // that account to accept the newer text instead of consenting for them.
      const signInData = value?.data;
      const stampedVersion = signInData?.user?.user_metadata?.privacy_version;
      if (typeof stampedVersion !== 'string' || stampedVersion.length === 0) {
        const recorded = await recordPolicyAcceptance(LEGAL_UPDATED);
        // Keep the metadata copy for deployments that cannot read the ledger.
        if (!recorded.ok || recorded.storage === 'metadata') {
          await supabase.auth.updateUser({
            data: {
              privacy_accepted_at: new Date().toISOString(),
              privacy_version: LEGAL_UPDATED,
            },
          });
        }
      }
    } catch (cause) {
      setErrorInfo(classifyAuthFailure(cause, flow));
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runAuth();
  };

  const heading = recovering
    ? 'Choose a new password'
    : mode === 'signup'
      ? 'Create your workspace'
      : mode === 'forgot'
        ? 'Reset your password'
        : 'Welcome back';
  const subheading = recovering
    ? 'Set a new password for your Study Hall account.'
    : mode === 'signup'
      ? 'Your study system, synced securely across devices.'
      : mode === 'forgot'
        ? 'We’ll send a secure reset link to your email.'
        : 'Sign in to continue to your personal study space.';
  const busyLabel = recovering
    ? 'Updating password…'
    : mode === 'signup'
      ? 'Creating account…'
      : mode === 'forgot'
        ? 'Sending link…'
        : 'Signing in…';

  return (
    <AuthShell>
      <div className="mb-6">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          {recovering ? <KeyRound className="h-5 w-5" /> : mode === 'forgot' ? <Mail className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">{heading}</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">{subheading}</p>
      </div>

      {initialNotice && !notice && !errorInfo && (
        <p role="status" className="mb-4 rounded-xl border border-primary/20 bg-primary/[0.07] px-3 py-2.5 text-sm text-foreground/90">{initialNotice}</p>
      )}
      {notice && <p role="status" className="mb-4 rounded-xl border border-primary/20 bg-primary/[0.07] px-3 py-2.5 text-sm text-foreground/90">{notice}</p>}
      {errorInfo && (
        <div role="alert" className="mb-4 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
          <p>{errorInfo.message}</p>
        </div>
      )}
      {retryNote && (
        <p role="status" aria-live="polite" className="mb-4 rounded-xl border border-border/60 bg-background/40 px-3 py-2 text-xs text-muted-foreground">
          {retryNote}
        </p>
      )}

      {!configured && (
        <div className="mb-5 rounded-2xl border border-amber-500/25 bg-amber-500/[0.07] p-4 text-sm">
          <p className="font-medium">Connect a Supabase project to enable account access.</p>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">Set <code className="rounded bg-background/70 px-1">NEXT_PUBLIC_SUPABASE_URL</code> and <code className="rounded bg-background/70 px-1">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in <code>.env.local</code>. The project schema is in <code>supabase/schema.sql</code>.</p>
        </div>
      )}

      <form onSubmit={submit} aria-busy={busy} className="space-y-4">
        {!recovering && (
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Email address</span>
            <Input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" disabled={busy || !configured} className="h-11 rounded-xl bg-background/45" />
          </label>
        )}
        {mode !== 'forgot' && (
          <label className="block space-y-1.5 text-sm font-medium">
            <span>{recovering ? 'New password' : 'Password'}</span>
            <Input type="password" autoComplete={recovering ? 'new-password' : mode === 'signup' ? 'new-password' : 'current-password'} minLength={recovering || mode === 'signup' ? 8 : undefined} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder={recovering || mode === 'signup' ? 'At least 8 characters' : 'Your password'} disabled={busy || !configured} className="h-11 rounded-xl bg-background/45" />
          </label>
        )}
        {mode === 'signup' && !recovering && (
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Confirm password</span>
            <Input type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter your password again" disabled={busy || !configured} className="h-11 rounded-xl bg-background/45" />
          </label>
        )}

        {mode === 'signup' && !recovering && (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/60 bg-background/35 p-3 text-[11.5px] leading-relaxed text-muted-foreground">
            <input
              type="checkbox"
              checked={acceptedPolicy}
              onChange={(event) => setAcceptedPolicy(event.target.checked)}
              required
              aria-describedby="policy-consent-note"
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-foreground"
            />
            <span id="policy-consent-note">
              I have read and agree to the{' '}
              <a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline decoration-foreground/30 underline-offset-2">Privacy Policy</a>
              {' and '}
              <a href="/terms" target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline decoration-foreground/30 underline-offset-2">Terms of Service</a>
              , including how my study data is stored and synced.
            </span>
          </label>
        )}

        <Button
          type="submit"
          disabled={busy || !configured}
          className="h-11 w-full rounded-xl font-semibold"
        >
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : recovering ? <KeyRound className="h-4 w-4" /> : mode === 'forgot' ? <Mail className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
          {busy ? busyLabel : recovering ? 'Update password' : mode === 'signup' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Sign in'}
          {!busy && <ArrowRight className="ml-auto h-4 w-4 opacity-70" />}
        </Button>

        {errorInfo?.retryable && (
          <Button
            type="button"
            variant="outline"
            onClick={() => void runAuth()}
            disabled={busy || !configured}
            className="h-10 w-full rounded-xl"
          >
            <RefreshCw className="h-4 w-4" /> Try again
          </Button>
        )}
      </form>

      {!recovering && configured && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm">
          {mode === 'signin' ? (
            <>
              <button type="button" onClick={() => resetForm('forgot')} className="touch-expand text-muted-foreground transition hover:text-foreground">Forgot password?</button>
              <button type="button" onClick={() => resetForm('signup')} className="touch-expand font-medium text-primary transition hover:text-primary/80">Create an account</button>
            </>
          ) : mode === 'signup' ? (
            <button type="button" onClick={() => resetForm('signin')} className="touch-expand inline-flex items-center gap-1.5 text-muted-foreground transition hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" /> Back to sign in</button>
          ) : (
            <button type="button" onClick={() => resetForm('signin')} className="touch-expand inline-flex items-center gap-1.5 text-muted-foreground transition hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" /> Back to sign in</button>
          )}
        </div>
      )}

      {demoAvailable && onStartDemo && !recovering && (
        <div className="mt-5 rounded-2xl border border-border/60 bg-background/35 p-3.5">
          <Button type="button" variant="outline" onClick={onStartDemo} className="h-10 w-full rounded-xl">
            <Sparkles className="h-4 w-4" /> Explore the demo workspace
          </Button>
          <p className="mt-2 text-center text-[11px] leading-relaxed text-muted-foreground">
            Sample data, no account. Nothing leaves this browser.
          </p>
        </div>
      )}

      <p className="mt-5 text-center text-[11px] leading-relaxed text-muted-foreground">
        {mode === 'signup' && !recovering ? (
          <>
            Your study data stays in your account. You can read the{' '}
            <a href="/privacy" className="underline decoration-foreground/30 underline-offset-2 transition hover:text-foreground">Privacy Policy</a>
            {' and '}
            <a href="/terms" className="underline decoration-foreground/30 underline-offset-2 transition hover:text-foreground">Terms</a>
            {' again any time.'}
          </>
        ) : (
          <>
            By continuing you agree to our{' '}
            <a href="/terms" className="underline decoration-foreground/30 underline-offset-2 transition hover:text-foreground">Terms of Service</a>
            {' and '}
            <a href="/privacy" className="underline decoration-foreground/30 underline-offset-2 transition hover:text-foreground">Privacy Policy</a>
            .
          </>
        )}
      </p>

      <div className="mt-4 flex items-center justify-center gap-1.5 border-t border-border/50 pt-4 text-[11px] text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
        Your study data is private to your account.
      </div>
    </AuthShell>
  );
}
