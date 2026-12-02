'use client';

import { useState } from 'react';
import { LoaderCircle, LogOut, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getSupabaseClient } from '@/lib/supabase';
import { LEGAL_UPDATED } from '@/lib/legal/config';

/**
 * Shown when a signed-in account accepted an older revision of the legal
 * notices. The workspace is not loaded until the current text is accepted,
 * which mirrors the checkbox a new account ticks at sign-up.
 *
 * The acceptance writes `privacy_version` and `privacy_accepted_at` to the
 * account's user metadata — the same two fields sign-up records — so the
 * acceptance is auditable and the prompt does not reappear on the next visit.
 */
export default function PolicyConsentGate({
  email,
  onAccepted,
  onSignOut,
}: {
  email: string;
  onAccepted: () => void;
  onSignOut: () => void;
}) {
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    if (!accepted || busy) return;
    setError('');
    const supabase = getSupabaseClient();
    if (!supabase) {
      setError('Account services are not configured. Please try again later.');
      return;
    }
    setBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({
      data: {
        privacy_accepted_at: new Date().toISOString(),
        privacy_version: LEGAL_UPDATED,
      },
    });
    setBusy(false);
    if (updateError) {
      setError('We could not save your acceptance. Check your connection and try again.');
      return;
    }
    onAccepted();
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10 text-foreground">
      <div className="aurora-stage pointer-events-none" aria-hidden="true">
        <div className="aurora-stars" />
        <div className="aurora-blob aurora-blob-a" />
        <div className="aurora-blob aurora-blob-c" />
        <div className="aurora-vignette" />
        <div className="aurora-grain" />
      </div>
      <div className="relative z-10 w-full max-w-md">
        <div className="mb-7 flex items-center justify-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-border/70 bg-card/60 text-primary shadow-lg backdrop-blur-xl">
            <img src="/logo.svg" alt="" width={26} height={26} aria-hidden="true" />
          </span>
          <div>
            <p className="text-lg font-black tracking-tight text-gradient">STUDY HALL</p>
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Your study workspace</p>
          </div>
        </div>

        <section className="glass-strong rounded-[28px] border border-border/60 p-6 shadow-2xl shadow-black/20 sm:p-8">
          <div className="mb-5">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">We updated our policies</h1>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              The Privacy Policy and Terms of Service changed on {LEGAL_UPDATED}. Please read them again and accept
              them to continue to your workspace.
            </p>
          </div>

          {error && (
            <p role="alert" className="mb-4 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
              {error}
            </p>
          )}

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/60 bg-background/35 p-3 text-[11.5px] leading-relaxed text-muted-foreground">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(event) => setAccepted(event.target.checked)}
              aria-describedby="policy-updated-note"
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-foreground"
            />
            <span id="policy-updated-note">
              I have read and agree to the updated{' '}
              <a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline decoration-foreground/30 underline-offset-2">
                Privacy Policy
              </a>{' '}
              and{' '}
              <a href="/terms" target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline decoration-foreground/30 underline-offset-2">
                Terms of Service
              </a>
              , including how my study data is stored and what the AI coach sends to a provider.
            </span>
          </label>

          <Button
            type="button"
            onClick={() => void submit()}
            disabled={!accepted || busy}
            className="mt-4 h-11 w-full rounded-xl font-semibold"
          >
            {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
            {busy ? 'Saving…' : 'Accept and continue'}
          </Button>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-4 text-[11px] text-muted-foreground">
            <span className="max-w-[60%] truncate">Signed in as {email}</span>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="touch-expand inline-flex items-center gap-1.5 transition hover:text-foreground"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
