'use client';

import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Selection controls shared by every onboarding step.
 *
 * Both are real `<button>` elements with `aria-pressed`, so keyboard and screen
 * reader users get the same selected/not-selected signal as sighted users — the
 * ring and the check icon are additional cues, never the only one.
 */
export function Chip({
  active,
  onClick,
  children,
  className,
  disabled,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      disabled={disabled}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition',
        active
          ? 'border-primary/50 bg-primary/[0.12] text-foreground'
          : 'border-border/60 bg-background/35 text-muted-foreground hover:text-foreground',
        disabled && 'cursor-not-allowed opacity-50',
        className,
      )}
    >
      {active && <Check className="h-3 w-3 shrink-0 text-primary" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function ToggleCard({
  checked,
  onToggle,
  title,
  detail,
}: {
  checked: boolean;
  onToggle: () => void;
  title: string;
  detail?: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={checked}
      className={cn(
        'flex w-full items-start gap-3 rounded-2xl border px-3.5 py-3 text-left transition',
        checked ? 'border-primary/45 bg-primary/[0.09]' : 'border-border/60 bg-background/35 hover:bg-accent/50',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
          checked ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background/40',
        )}
      >
        {checked && <Check className="h-3.5 w-3.5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        {detail && <span className="mt-0.5 block text-[11px] leading-relaxed text-muted-foreground">{detail}</span>}
      </span>
    </button>
  );
}

/** Inline error text with `role="alert"` so it is announced when it appears. */
export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="flex items-start gap-1.5 text-xs text-destructive">
      <span aria-hidden="true">•</span>
      {message}
    </p>
  );
}
