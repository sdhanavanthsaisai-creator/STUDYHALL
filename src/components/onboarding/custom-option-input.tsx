'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FieldError } from './ui-chips';

/**
 * "Add your own" control.
 *
 * Every taxonomy in onboarding can be extended, so this component is the single
 * place a custom value is entered. It validates locally (non-empty, length,
 * duplicate against the options already offered) and reports the problem inline
 * rather than silently doing nothing.
 *
 * Custom values are saved to the user's own plan. They never touch the shared
 * catalogues, so one user's custom subject cannot appear for anyone else.
 */
export function CustomOptionInput({
  label,
  placeholder = 'Add your own…',
  existing,
  maxLength = 60,
  onAdd,
}: {
  label: string;
  placeholder?: string;
  /** Labels already available; used to reject duplicates. */
  existing: string[];
  maxLength?: number;
  onAdd: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  const submit = () => {
    const trimmed = value.trim().replace(/\s+/g, ' ');
    if (!trimmed) {
      setError('Type something first.');
      return;
    }
    if (trimmed.length > maxLength) {
      setError(`Keep it under ${maxLength} characters.`);
      return;
    }
    if (existing.some((entry) => entry.toLowerCase() === trimmed.toLowerCase())) {
      setError('That is already in the list.');
      return;
    }
    onAdd(trimmed);
    setValue('');
    setError('');
    setOpen(false);
  };

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="h-8 rounded-full border-dashed text-xs"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        {label}
      </Button>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          autoFocus
          value={value}
          maxLength={maxLength}
          onChange={(event) => {
            setValue(event.target.value);
            if (error) setError('');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            }
            if (event.key === 'Escape') {
              setOpen(false);
              setError('');
            }
          }}
          placeholder={placeholder}
          aria-label={label}
          aria-invalid={Boolean(error)}
          className="h-8 w-44 rounded-full text-xs"
        />
        <Button type="button" size="sm" onClick={submit} className="h-8 rounded-full text-xs">
          Add
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setOpen(false);
            setError('');
          }}
          className="h-8 rounded-full text-xs"
        >
          Cancel
        </Button>
      </div>
      <FieldError message={error} />
    </div>
  );
}
