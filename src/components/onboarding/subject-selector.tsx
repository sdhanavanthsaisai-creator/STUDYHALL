'use client';

import { useDeferredValue, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { CATEGORY_META } from '@/lib/nexus/constants';
import type { SubjectCategory } from '@/lib/nexus/types';
import type { SubjectGroup } from '@/lib/nexus/onboarding/taxonomy/types';
import type { OnboardingSubject } from '@/lib/nexus/onboarding/types';
import { Chip, FieldError } from './ui-chips';
import { CustomOptionInput } from './custom-option-input';

/**
 * Searchable, grouped multi-select with custom entry.
 *
 * There is no maximum on how many subjects can be selected: six is a useful
 * default hint, not a rule, and a semester can legitimately hold eight. Search is
 * deferred (`useDeferredValue`) so typing stays responsive while the list filters.
 */
export function SubjectSelector({
  groups,
  selected,
  error,
  hint,
  onAdd,
  onRemove,
  onAddCustom,
}: {
  groups: SubjectGroup[];
  selected: OnboardingSubject[];
  error?: string;
  hint?: string;
  onAdd: (option: { id: string; label: string; category: SubjectCategory }) => void;
  onRemove: (id: string) => void;
  onAddCustom: (name: string, category: SubjectCategory) => void;
}) {
  const [query, setQuery] = useState('');
  const [customCategory, setCustomCategory] = useState<SubjectCategory>('college');
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());

  const selectedNames = useMemo(
    () => new Set(selected.map((subject) => subject.name.trim().toLowerCase())),
    [selected],
  );

  const filtered = useMemo(() => {
    return groups
      .map((group) => ({
        ...group,
        options: group.options.filter((option) =>
          deferredQuery ? option.label.toLowerCase().includes(deferredQuery) : true,
        ),
      }))
      .filter((group) => group.options.length > 0);
  }, [groups, deferredQuery]);

  const totalSuggestions = groups.reduce((count, group) => count + group.options.length, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search subjects…"
            aria-label="Search subjects"
            className="h-10 rounded-xl pl-9 text-sm"
          />
        </div>
        <p className="shrink-0 text-xs text-muted-foreground" aria-live="polite">
          {selected.length} selected
        </p>
      </div>

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5 rounded-2xl border border-border/60 bg-background/30 p-2.5">
          {selected.map((subject) => (
            <span
              key={subject.id}
              className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/[0.1] py-1 pl-2.5 pr-1 text-xs"
            >
              {subject.name}
              <button
                type="button"
                onClick={() => onRemove(subject.id)}
                aria-label={`Remove ${subject.name}`}
                className="grid h-5 w-5 place-items-center rounded-full text-muted-foreground transition hover:bg-background/60 hover:text-foreground"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}

      {hint && <p className="text-[11px] leading-relaxed text-muted-foreground">{hint}</p>}

      <div className="max-h-[19rem] space-y-4 overflow-y-auto pr-1">
        {filtered.map((group) => (
          <div key={group.id}>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {group.label}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {group.options.map((option) => {
                const active = selectedNames.has(option.label.trim().toLowerCase());
                return (
                  <Chip
                    key={option.id}
                    active={active}
                    onClick={() =>
                      active
                        ? onRemove(selected.find((subject) => subject.name.trim().toLowerCase() === option.label.trim().toLowerCase())?.id ?? option.id)
                        : onAdd(option)
                    }
                  >
                    {option.label}
                  </Chip>
                );
              })}
            </div>
          </div>
        ))}

        {filtered.length === 0 && (
          <p className="rounded-2xl border border-dashed border-border/60 px-4 py-6 text-center text-sm text-muted-foreground">
            {totalSuggestions === 0
              ? 'No suggestions for this choice yet — add your own below.'
              : `Nothing matches “${query.trim()}”. Add it as your own subject below.`}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-2 border-t border-border/50 pt-3">
        <CustomOptionInput
          label="Add a subject"
          placeholder="e.g. Thermodynamics"
          existing={selected.map((subject) => subject.name)}
          onAdd={(name) => onAddCustom(name, customCategory)}
        />
        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span>as</span>
          <select
            value={customCategory}
            onChange={(event) => setCustomCategory(event.target.value as SubjectCategory)}
            aria-label="Category for a custom subject"
            className="h-8 rounded-lg border border-input bg-background px-2 text-xs"
          >
            {Object.entries(CATEGORY_META).map(([category, meta]) => (
              <option key={category} value={category}>
                {meta.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <FieldError message={error} />
    </div>
  );
}
