'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { PRESS_PRESETS } from '@/lib/nexus/motion';
import { THEMES, applyThemeToDocument } from '@/lib/nexus/themes';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Audition board: every press effect on a real button, and every mood applied
 * for real. `data-press-lock` keeps the director from overwriting these.
 */
export default function MotionGallery() {
  const [theme, setTheme] = useState('dark');

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Study Hall</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Press gallery</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Every button in the app draws one of these from its label. Hold a button to see the press.
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="rounded-xl">
          <Link href="/"><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to app</Link>
        </Button>
      </header>

      <section aria-labelledby="gallery-press" className="space-y-3">
        <h2 id="gallery-press" className="text-sm font-semibold">Press effects</h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {PRESS_PRESETS.map((preset) => (
            <li key={preset.id} className="glass rounded-2xl p-3">
              <button
                type="button"
                data-press-lock="off"
                data-press={preset.id}
                className="flex h-11 w-full items-center justify-center rounded-xl border border-border/60 bg-background/45 text-sm font-medium"
              >
                {preset.label}
              </button>
              <p className="mt-2 text-[10.5px] leading-snug text-muted-foreground">{preset.note}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="gallery-themes" className="space-y-3">
        <h2 id="gallery-themes" className="text-sm font-semibold">Moods</h2>
        <div className="flex flex-wrap gap-2">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTheme(t.id);
                applyThemeToDocument(t.id);
              }}
              aria-pressed={theme === t.id}
              className={cn(
                'rounded-xl border px-3 py-2 text-xs transition-colors',
                theme === t.id ? 'border-primary ring-2 ring-primary/60' : 'border-border/60',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground">
          The mood applies to this page immediately; pick it in Settings to keep it.
        </p>
      </section>
    </main>
  );
}
