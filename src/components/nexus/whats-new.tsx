'use client';

/**
 * WhatsNew — the one-time notice a user sees when the workspace first opens.
 *
 * It answers "what does this app actually do?" with two lists: what shipped in
 * this build, and every module with its purpose. Dismissal is stored in
 * `settings.featureTourSeen` (synced with the workspace), so it appears once per
 * account per version rather than once per browser.
 */

import { Sparkles } from 'lucide-react';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useNexus } from '@/lib/nexus/store';
import { FEATURE_TOUR_VERSION, MODULE_NAV } from '@/lib/nexus/constants';

/** Only things that are actually in the build — no roadmap promises. */
const RECENT: { title: string; body: string }[] = [
  {
    title: 'Voice to schedule',
    body: 'Say or type “add a DBMS lecture tomorrow at 10”. Understood on this device: no key, no upload.',
  },
  {
    title: 'Focus sessions with a subject chooser',
    body: 'Pick the subject, start the clock, and the block logs itself when you stop.',
  },
  {
    title: 'Study buddies',
    body: 'A local leaderboard of your week next to your friends’. Nothing leaves this device.',
  },
  {
    title: 'Mood pop-ups',
    body: 'Five tones, 139 lines, drawn from a shuffle bag so you rarely see the same note twice.',
  },
  {
    title: 'A dashboard you arrange',
    body: 'Drag the widgets into the order you actually read them in.',
  },
  {
    title: 'Everything works offline',
    body: 'The core modules run on device; signing in adds cloud sync across devices.',
  },
];

export default function WhatsNew() {
  const seen = useNexus((s) => s.settings.featureTourSeen);
  const setSetting = useNexus((s) => s.setSetting);

  // Openness is derived from the setting, never latched in local state: Settings
  // clears the value to show the tour again, and a local "dismissed" flag made
  // that button do nothing until a reload.
  const open = seen !== FEATURE_TOUR_VERSION;

  const dismiss = () => setSetting({ featureTourSeen: FEATURE_TOUR_VERSION });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
    >
      {/* Inline width so it cannot lose to the primitive's own max-width class. */}
      <DialogContent
        className="glass-strong max-h-[88dvh] gap-0 overflow-y-auto p-0"
        style={{ width: '100%', maxWidth: 'min(32rem, 92vw)' }}
      >
        <DialogHeader className="border-b border-border/60 px-5 py-4 text-left">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.2em] text-muted-foreground">
            Welcome to Study Hall
          </p>
          <DialogTitle className="mt-1 text-lg">What this app does</DialogTitle>
          <DialogDescription className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
            A one-screen tour. Everything below is already working — nothing here is locked behind a payment.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 px-5 py-4">
          <section aria-labelledby="whats-new-recent">
            <h3
              id="whats-new-recent"
              className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.18em] text-muted-foreground"
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              New in this build
            </h3>
            <ul className="mt-2.5 space-y-2.5">
              {RECENT.map((item) => (
                <li key={item.title} className="flex gap-2.5">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-foreground/50" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-medium leading-snug">{item.title}</p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">{item.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="whats-new-modules" className="border-t border-border/50 pt-4">
            <h3
              id="whats-new-modules"
              className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-muted-foreground"
            >
              Every module, and what it is for
            </h3>
            <ul className="mt-2.5 space-y-2">
              {MODULE_NAV.map((entry) => (
                <li key={entry.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2.5">
                  <p className="text-[12px] font-medium leading-snug">{entry.label}</p>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">{entry.blurb}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-border/60 bg-background/85 px-5 py-3 backdrop-blur-xl">
          <p className="text-[10.5px] leading-snug text-muted-foreground">
            You can reopen this any time from Settings → Help.
          </p>
          <Button type="button" size="sm" className="h-8 shrink-0 text-xs" onClick={dismiss}>
            Start studying
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
