'use client';

import {
  Briefcase, BookOpen, Compass, GraduationCap, Microscope, Target, type LucideIcon,
} from 'lucide-react';
import { PERSONAS } from '@/lib/nexus/onboarding/taxonomy';
import type { UserPersona } from '@/lib/nexus/onboarding/types';
import { cn } from '@/lib/utils';

const ICONS: Record<UserPersona, LucideIcon> = {
  school: BookOpen,
  competitive: Target,
  college: GraduationCap,
  postgraduate: Microscope,
  professional: Briefcase,
  independent: Compass,
};

/**
 * Persona cards.
 *
 * Plain buttons in a labelled group with `aria-pressed`, so Tab and
 * Space/Enter work and the state is announced. Selection is never colour-only:
 * the chosen card also gets a ring and a "Selected" label.
 */
export function PersonaSelector({
  value,
  onSelect,
}: {
  /** `null` until the user actually picks — nothing is selected by default. */
  value: UserPersona | null;
  onSelect: (persona: UserPersona) => void;
}) {
  return (
    <div role="group" aria-label="Choose your situation" className="grid gap-3 sm:grid-cols-2">
      {PERSONAS.map((persona) => {
        const Icon = ICONS[persona.id];
        const active = persona.id === value;
        return (
          <button
            key={persona.id}
            type="button"
            onClick={() => onSelect(persona.id)}
            aria-pressed={active}
            className={cn(
              'group flex h-full items-start gap-3 rounded-2xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
              active
                ? 'border-primary/50 bg-primary/[0.08] shadow-[0_0_0_1px_hsl(var(--primary)/0.25)]'
                : 'border-border/60 bg-background/35 hover:border-border hover:bg-accent/40',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border',
                active ? 'border-primary/40 bg-primary/15 text-primary' : 'border-border/60 bg-background/40 text-muted-foreground',
              )}
            >
              <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="text-sm font-semibold">{persona.title}</span>
                {active && (
                  <span className="rounded-full border border-primary/40 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                    Selected
                  </span>
                )}
              </span>
              <span className="mt-1 block text-[11px] leading-relaxed text-muted-foreground">{persona.description}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
