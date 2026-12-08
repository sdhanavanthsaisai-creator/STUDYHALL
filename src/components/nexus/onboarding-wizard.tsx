'use client';

import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow';
import { useOnboarding } from '@/lib/nexus/onboarding/store';
import type { PlanOutput } from '@/lib/nexus/onboarding/schema';
import { loadOnboardingPlan } from '@/lib/account/onboarding';

/**
 * First-run setup entry point.
 *
 * This used to be the whole five-question wizard. It is now a thin shell around
 * `OnboardingFlow` so there is exactly one implementation of the onboarding
 * questions — the same component the Settings → Personalization card opens in
 * edit mode.
 *
 * Its job here is only to load any answers this account already has (a second
 * device, or a run that was abandoned after saving) before the flow starts, and
 * to give it the page-level aurora background the rest of the app uses.
 */
export default function OnboardingWizard({ onComplete }: { onComplete: () => void }) {
  const [ready, setReady] = useState(false);
  const [initial, setInitial] = useState<PlanOutput | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let alive = true;
    void loadOnboardingPlan().then((result) => {
      if (!alive) return;
      if (result.ok) {
        // A legacy (pre-persona) plan is loaded but not marked chosen, so the
        // flow asks who they are instead of guessing.
        setInitial(result.data.completed ? null : result.data.plan);
        if (result.data.legacy) setNotice('We kept the subjects from your earlier setup. Pick your situation to continue.');
      } else if (!result.unavailable) {
        setNotice(result.message);
      }
      setReady(true);
    });
    return () => {
      alive = false;
      // The draft is per-run: clearing it stops a signed-out browser from
      // resuming someone else's answers later in the same tab.
      useOnboarding.getState().reset();
    };
  }, []);

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-8 text-foreground">
      <div className="aurora-stage pointer-events-none" aria-hidden="true">
        <div className="aurora-stars" />
        <div className="aurora-blob aurora-blob-a" />
        <div className="aurora-blob aurora-blob-c" />
        <div className="aurora-vignette" />
        <div className="aurora-grain" />
      </div>

      {ready ? (
        <div className="relative z-10 w-full max-w-2xl space-y-3">
          {notice && (
            <p role="status" className="rounded-2xl border border-amber-500/30 bg-background/85 px-4 py-2 text-[11px] text-muted-foreground">
              {notice}
            </p>
          )}
          <OnboardingFlow mode="onboarding" initialPlan={initial} onComplete={() => onComplete()} />
        </div>
      ) : (
        <div className="relative z-10 flex items-center gap-3 text-sm text-muted-foreground">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          Preparing your setup…
        </div>
      )}
    </main>
  );
}
