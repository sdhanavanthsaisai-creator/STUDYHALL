'use client';

/**
 * UnderDevDonateBanner — the "Under Development" notice shared by the Friends
 * module and the Voice panel.
 *
 * It is a sign on the door, not a paywall: the feature keeps working, nothing is
 * gated, and the donate action is optional and secondary to just using the app.
 * The UPI helper resolves through `resolveGpayNumber` (Settings → env → default),
 * so no address is duplicated here.
 *
 * Collapse is in-memory: it hides the card for this view so the stub UI
 * underneath can be inspected, and does not write anything to storage.
 */

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronDown, Construction, Copy, Heart } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useNexus, useUI } from '@/lib/nexus/store';
import { resolveGpayNumber } from '@/lib/nexus/popups';
import { cn } from '@/lib/utils';

export type UnderDevFeature = 'friends' | 'voice' | 'lecture';

const COPY: Record<UnderDevFeature, { region: string; headline: string; helper: string }> = {
  friends: {
    region: 'Friends under development',
    headline: 'Friends is currently under development — donate to the owner so he builds it faster!',
    helper: 'Study buddies stay free and local. A tip only buys development time.',
  },
  voice: {
    region: 'Voice mode under development',
    headline: 'Voice mode is currently under development — donate to the owner so he builds it faster!',
    helper: 'Commands already work offline with no key. The tip is optional.',
  },
  lecture: {
    region: 'Lecture Mode under development',
    headline: 'Lecture Mode is currently under development — donate to the owner so he builds it faster!',
    helper: 'Lecture Mode plays a YouTube lecture inside Study Hall and asks the coach about that moment. The tip is optional.',
  },
};

/** Clipboard with the fallback WebViews need when the async API is blocked. */
async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    /* fall through */
  }
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export default function UnderDevDonateBanner({
  feature,
  compact = false,
  className,
}: {
  feature: UnderDevFeature;
  /** Tighter layout for the voice panel, where vertical space is scarce. */
  compact?: boolean;
  className?: string;
}) {
  const settings = useNexus((s) => s.settings);
  const setActiveModule = useUI((s) => s.setActiveModule);
  const [collapsed, setCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);

  const copy = COPY[feature];
  const upi = resolveGpayNumber(settings);

  const onCopy = useCallback(async () => {
    if (!upi) {
      toast.info('No UPI id set yet', { description: 'Add one in Settings → Support.' });
      setActiveModule('settings');
      return;
    }
    const ok = await copyText(upi);
    if (!ok) {
      toast.error('Could not copy automatically', { description: 'Long-press the id to copy it.' });
      return;
    }
    setCopied(true);
    toast.success('Number copied', { description: 'Paste it in GPay or any UPI app.' });
    window.setTimeout(() => setCopied(false), 1800);
  }, [upi, setActiveModule]);

  return (
    <section
      role="region"
      aria-label={copy.region}
      className={cn(
        'relative overflow-hidden rounded-2xl border border-border/60',
        compact ? 'bg-foreground/[0.03] p-2.5' : 'glass-strong p-3.5',
        className,
      )}
    >
      <span
        className="absolute inset-y-0 left-0 w-[2px] bg-gradient-to-b from-foreground/60 via-foreground/25 to-transparent"
        aria-hidden="true"
      />

      <div className="flex items-start justify-between gap-2 pl-1">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-foreground/[0.06] px-2 py-[3px] font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">
          <Construction className="h-2.5 w-2.5" aria-hidden="true" />
          Under development
        </span>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Show development notice' : 'Hide development notice'}
          className="-mr-1 -mt-1 flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <ChevronDown
            className={cn('h-3.5 w-3.5 transition-transform', collapsed ? '' : 'rotate-180')}
            aria-hidden="true"
          />
        </button>
      </div>

      {!collapsed && (
        <div className={cn('space-y-2 pl-1', compact ? 'mt-1.5' : 'mt-2')}>
          <p className={cn('text-foreground/90', compact ? 'text-[11.5px] leading-snug' : 'text-[13px] leading-relaxed')}>
            {copy.headline}
          </p>
          {!compact && (
            <p className="text-[10.5px] leading-snug text-muted-foreground">{copy.helper}</p>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <Button asChild size="sm" className="h-7 gap-1.5 px-2.5 text-[11px]">
              <Link href="/support">
                <Heart className="h-3 w-3" aria-hidden="true" />
                Donate to owner
              </Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 px-2.5 text-[11px]"
              onClick={onCopy}
            >
              {copied ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
              {upi ? 'Copy UPI' : 'Add UPI'}
            </Button>
            <span className="text-[10px] text-muted-foreground">optional · nothing is gated</span>
          </div>
        </div>
      )}
    </section>
  );
}
