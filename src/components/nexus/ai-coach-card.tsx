'use client';

// ─── AI Coach home entry ──────────────────────────────────────────────────────
// Sits directly under the home hero card. Opens the real Study Hall Coach
// drawer (the same BYOK / offline coach the top bar uses); it never sends a
// message on its own — quick prompts just open the panel ready to type.

import { ArrowRight, Sparkles } from 'lucide-react';
import { useNexus, useUI } from '@/lib/nexus/store';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

const QUICK_PROMPTS = [
  'Summarize my week',
  "Plan tomorrow's study",
  'Which subject am I neglecting?',
] as const;

export default function AiCoachCard() {
  const setAiOpen = useUI((s) => s.setAiOpen);
  const provider = useNexus((s) => s.settings.aiProvider);
  const hasKey = useNexus((s) => Boolean(s.settings.geminiKey.trim() || s.settings.openaiKey.trim()));
  const liveModel = provider !== 'nexus' && hasKey;

  const open = () => setAiOpen(true);

  return (
    <section
      className="glass relative overflow-hidden rounded-2xl p-4 md:p-5"
      aria-labelledby="ai-coach-card-title"
    >
      <div
        className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-foreground/[0.06] blur-2xl"
        aria-hidden="true"
      />
      <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="glow-soft flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 id="ai-coach-card-title" className="flex flex-wrap items-center gap-2 text-sm font-semibold tracking-tight">
              AI Coach
              <Badge variant="outline" className="text-[10px] font-medium text-muted-foreground">
                {liveModel ? 'AI model ready' : 'Offline coach ready'}
              </Badge>
            </h3>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground">
              Ask about your week, plan tomorrow, or find the subject you are neglecting.
              The coach reads your live study stats on this device.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={open}
                  className="min-h-9 rounded-full border border-border/70 bg-background/40 px-3 py-1 text-[11px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        </div>
        <Button size="sm" className="h-10 shrink-0 gap-1.5 self-start sm:h-9 md:self-center" onClick={open}>
          Ask AI Coach
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
    </section>
  );
}
