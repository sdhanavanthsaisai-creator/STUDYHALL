'use client';

import { STEPS } from '@/lib/nexus/onboarding/store';

const LABELS: Record<string, string> = {
  welcome: 'Welcome',
  persona: 'You',
  details: 'Details',
  subjects: 'Subjects',
  goals: 'Goals',
  routine: 'Routine',
  interests: 'Interests',
  preview: 'Preview',
};

/**
 * Progress indicator.
 *
 * The bar carries `aria-valuenow` so assistive tech announces real progress, and
 * the step names are text (not colour) so the position is readable without
 * seeing the highlight.
 */
export function OnboardingProgress({ step }: { step: number }) {
  const percent = Math.round(((step + 1) / STEPS.length) * 100);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
        <span>
          Step {step + 1} of {STEPS.length} · {LABELS[STEPS[step]] ?? ''}
        </span>
        <span className="hidden sm:inline">{percent}%</span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label="Onboarding progress"
        className="h-1 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${percent}%` }} />
      </div>
      <ol className="hidden flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted-foreground sm:flex">
        {STEPS.map((id, index) => (
          <li key={id} className={index === step ? 'font-semibold text-foreground' : index < step ? 'text-foreground/70' : ''}>
            {LABELS[id]}
            {index < step ? ' ✓' : ''}
          </li>
        ))}
      </ol>
    </div>
  );
}
