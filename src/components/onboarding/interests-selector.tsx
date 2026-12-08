'use client';

import { Chip } from './ui-chips';
import { CustomOptionInput } from './custom-option-input';
import type { OptionGroup } from '@/lib/nexus/onboarding/taxonomy/types';

/**
 * Interests and hobbies.
 *
 * Optional by design: a school student is not asked to list a hobby to finish
 * setup. Selected interests become the suggested habits in the workspace
 * preview, where the user can drop them again.
 */
export function InterestsSelector({
  groups,
  selected,
  onToggle,
  onAddCustom,
}: {
  groups: OptionGroup[];
  selected: string[];
  onToggle: (value: string) => void;
  onAddCustom: (value: string) => void;
}) {
  const all = groups.flatMap((group) => group.options.map((option) => option.label));

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={group.id}>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {group.label}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {group.options.map((option) => (
              <Chip
                key={option.id}
                active={selected.includes(option.label)}
                onClick={() => onToggle(option.label)}
              >
                {option.label}
              </Chip>
            ))}
          </div>
        </div>
      ))}

      {selected.filter((entry) => !all.includes(entry)).length > 0 && (
        <div>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Your own</p>
          <div className="flex flex-wrap gap-1.5">
            {selected
              .filter((entry) => !all.includes(entry))
              .map((entry) => (
                <Chip key={entry} active onClick={() => onToggle(entry)}>
                  {entry}
                </Chip>
              ))}
          </div>
        </div>
      )}

      <div className="border-t border-border/50 pt-3">
        <CustomOptionInput
          label="Add an activity"
          placeholder="e.g. Skateboarding"
          existing={selected}
          onAdd={onAddCustom}
        />
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {selected.length
          ? `${selected.length} selected. These become optional habit suggestions — remove any you do not want.`
          : 'Nothing selected yet. This step is optional.'}
      </p>
    </div>
  );
}
