'use client';

import { useState } from 'react';
import { LoaderCircle, Sparkles, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useNexus } from '@/lib/nexus/store';
import { loadOnboardingPlan, saveOnboardingPlan } from '@/lib/account/onboarding';
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow';
import { summarizePlan } from '@/lib/nexus/onboarding/services/profile-mapper';
import type { PlanOutput } from '@/lib/nexus/onboarding/schema';
import { FieldError } from '@/components/onboarding/ui-chips';

/**
 * Settings → Personalization.
 *
 * Onboarding is not a one-shot: this card shows what Nexus currently thinks
 * about the user, opens the same flow in edit mode to change it, and can reset
 * setup. Editing writes only the plan and the profile fields it owns — tasks,
 * timetable events and logged study time are never touched.
 */
export function PersonalizationCard() {
  const plan = useNexus((state) => state.onboarding);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [initial, setInitial] = useState<PlanOutput | null>(null);
  const [notice, setNotice] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const summary = plan ? summarizePlan(plan) : null;

  const openEditor = async () => {
    setLoading(true);
    setNotice('');
    const result = await loadOnboardingPlan();
    setLoading(false);

    if (result.ok) {
      setInitial(result.data.plan);
      setOpen(true);
      return;
    }
    // Offline or no service-role key: edit the local copy rather than blocking
    // the user out of their own settings.
    setInitial(plan ?? null);
    setNotice(result.message);
    setOpen(true);
  };

  const resetSetup = async () => {
    if (!plan) {
      setConfirmReset(false);
      return;
    }
    const result = await saveOnboardingPlan({ ...plan, completed: false }, { reset: true });
    if (!result.ok) {
      toast.error(result.message);
      setConfirmReset(false);
      return;
    }
    useNexus.setState({ onboarding: undefined });
    toast.success('Setup reset — you can start again any time');
    setConfirmReset(false);
  };

  return (
    <section className="glass space-y-4 rounded-2xl p-5">
      <header className="flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Personalization</h2>
          <p className="text-[11px] text-muted-foreground">Who Nexus is shaping the workspace for</p>
        </div>
      </header>

      {summary ? (
        <div className="space-y-2">
          <p className="text-xs font-medium">{summary.personaTitle}</p>
          <p className="text-[11px] text-muted-foreground">{summary.stage}</p>
          <dl className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-border/50 bg-background/40 px-2 py-1.5">
              <dt className="text-[10px] text-muted-foreground">Subjects</dt>
              <dd className="font-mono text-sm">{summary.subjects}</dd>
            </div>
            <div className="rounded-xl border border-border/50 bg-background/40 px-2 py-1.5">
              <dt className="text-[10px] text-muted-foreground">Goals</dt>
              <dd className="font-mono text-sm">{summary.goals}</dd>
            </div>
            <div className="rounded-xl border border-border/50 bg-background/40 px-2 py-1.5">
              <dt className="text-[10px] text-muted-foreground">Time</dt>
              <dd className="font-mono text-[11px]">{summary.availableHours}</dd>
            </div>
          </dl>
          {plan?.learning.subjects.length ? (
            <div className="flex flex-wrap gap-1">
              {plan.learning.subjects.slice(0, 6).map((subject) => (
                <span key={subject.id} className="rounded-full border border-border/60 px-2 py-0.5 text-[10px] text-muted-foreground">
                  {subject.name}
                </span>
              ))}
              {plan.learning.subjects.length > 6 && (
                <span className="text-[10px] text-muted-foreground">+{plan.learning.subjects.length - 6} more</span>
              )}
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Not set up yet. Answer a few optional questions and Nexus will shape Home, your timetable suggestions and the
          AI coach around what you are actually doing.
        </p>
      )}

      <FieldError message={notice} />

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => void openEditor()} disabled={loading} className="h-8 rounded-lg text-xs">
          {loading ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
          {summary ? 'Edit personalization' : 'Personalize my workspace'}
        </Button>
        {summary && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setConfirmReset(true)}
            className="h-8 rounded-lg text-xs"
          >
            Reset setup
          </Button>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto border-border/60 bg-background p-4 sm:p-6">
          <DialogTitle className="sr-only">Edit personalization</DialogTitle>
          <OnboardingFlow
            mode="edit"
            initialPlan={initial}
            onCancel={() => setOpen(false)}
          />
        </DialogContent>
      </Dialog>

      {confirmReset && (
        <AlertDialog open onOpenChange={(value) => !value && setConfirmReset(false)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Reset personalization?</AlertDialogTitle>
              <AlertDialogDescription>
                Your subjects, tasks, timetable events and study history stay exactly as they are. Only the
                personalization answers are cleared, and setup will run again next time.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => void resetSetup()}>Reset</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </section>
  );
}

export default PersonalizationCard;
