'use client';

/**
 * Supporter & Roadmap hub — the "More → Donate" surface.
 *
 * One dialog with two halves: an optional contribution card, and the list of
 * features being built. Nothing is gated and nothing unlocks by paying; "Boost"
 * only tells us which feature you care about and pre-fills the amount.
 *
 * The contribution button does not charge anything here. It opens `/support`
 * with the chosen amount, and that page owns the checkout, the fine print and
 * the "not switched on yet" state.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BadgeCheck, Check, ChevronRight, Copy, HeartHandshake,
  MessageCircleQuestion, Sparkles, Smartphone,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useNexus } from '@/lib/nexus/store';
import { resolveGpayNumber } from '@/lib/nexus/popups';
import { CONTRIBUTION, formatInr } from '@/lib/support/config';
import { hapticPulse } from '@/lib/nexus/feedback';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { cn } from '@/lib/utils';

// ─── Open from anywhere ──────────────────────────────────────────────────────
export const SUPPORTER_HUB_EVENT = 'nexus:open-supporter-hub';

/** Opens the hub. `boost` pre-selects a feature and the ₹199 tier. */
export function openSupporterHub(boost?: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(SUPPORTER_HUB_EVENT, { detail: { boost } }));
}

/** Mounted once in the app shell so any surface can open the hub. */
export function SupporterHubHost() {
  const [open, setOpen] = useState(false);
  const [boost, setBoost] = useState<string | undefined>(undefined);
  // Remounts the dialog on each open, so an earlier boost or amount never leaks
  // into a fresh one. This replaces resetting a dozen pieces of state in an
  // effect, which would render twice.
  const [session, setSession] = useState(0);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ boost?: string }>).detail;
      setBoost(detail?.boost);
      setSession((n) => n + 1);
      setOpen(true);
    };
    window.addEventListener(SUPPORTER_HUB_EVENT, onOpen);
    return () => window.removeEventListener(SUPPORTER_HUB_EVENT, onOpen);
  }, []);

  return <DonateDialog key={session} open={open} onOpenChange={setOpen} boost={boost} />;
}

// ─── Content ─────────────────────────────────────────────────────────────────
const TIERS = [
  { amount: 49, label: 'Chai boost' },
  { amount: 99, label: 'Hosting fuel' },
  { amount: 199, label: 'Feature sprint' },
  { amount: 499, label: 'Big thank you' },
  { amount: 1000, label: 'VIP Builder Pass' },
] as const;

interface RoadmapItem {
  title: string;
  text: string;
  status: 'dev' | 'next';
  icon: typeof Sparkles;
}

const ROADMAP: RoadmapItem[] = [
  {
    title: 'Friend Streak & Community Doubt Solver',
    text: 'Solve one peer doubt a day for a Helper Streak, plus a peer Q&A feed and streak badges.',
    status: 'dev',
    icon: MessageCircleQuestion,
  },
  {
    title: 'Module logo easter eggs',
    text: 'Hidden icon secrets, Explorer XP and the Grand Explorer flair.',
    status: 'next',
    icon: Sparkles,
  },
];

const STATUS_META = {
  dev: { label: 'In development', dot: true },
  next: { label: 'Up next', dot: false },
} as const;

function StatusPill({ status }: { status: RoadmapItem['status'] }) {
  const meta = STATUS_META[status];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-foreground/[0.05] px-2 py-[3px] text-[9px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
      {meta.dot && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" aria-hidden="true" />}
      {meta.label}
    </span>
  );
}

export default function DonateDialog({
  open,
  onOpenChange,
  boost,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boost?: string;
}) {
  const settings = useNexus((s) => s.settings);
  const mode = useEffectiveMotion();

  const [amount, setAmount] = useState<number>(199);
  const [custom, setCustom] = useState('');
  const [useCustom, setUseCustom] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [copied, setCopied] = useState(false);
  const [boosting, setBoosting] = useState<string | undefined>(boost);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const shownAmount = useCustom ? Number.parseInt(custom, 10) : amount;
  const amountValid =
    Number.isFinite(shownAmount) &&
    shownAmount >= CONTRIBUTION.minAmountInr &&
    shownAmount <= CONTRIBUTION.maxAmountInr;
  const upi = resolveGpayNumber(settings);

  // A Boost click from the streak popover arrives with the dialog already open
  // on the ₹199 tier; this only brings the checkout card into view.
  useEffect(() => {
    if (!boost) return;
    const id = window.setTimeout(() => {
      cardRef.current?.scrollIntoView({ behavior: mode === 'off' ? 'auto' : 'smooth', block: 'start' });
    }, 120);
    return () => window.clearTimeout(id);
  }, [boost, mode]);

  // The chosen feature travels in the link, so the support page can still show
  // which one the student picked after this dialog closes.
  const supportHref = boosting
    ? `/support?amount=${shownAmount}&boost=${encodeURIComponent(boosting)}`
    : `/support?amount=${shownAmount}`;

  const boostFeature = useCallback((title: string) => {
    hapticPulse('light');
    setBoosting(title);
    setAmount(199);
    setUseCustom(false);
    setCopyError('');
    cardRef.current?.scrollIntoView({ behavior: mode === 'off' ? 'auto' : 'smooth', block: 'start' });
  }, [mode]);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setCopied(false);
      setCopyError('');
    }
    onOpenChange(next);
  };

  const copyUpi = async () => {
    hapticPulse('tap');
    // Clipboard API first; a hidden textarea covers browsers that refuse it
    // (older Android WebView, no clipboard permission).
    let ok = false;
    try {
      await navigator.clipboard.writeText(upi);
      ok = true;
    } catch {
      try {
        const field = document.createElement('textarea');
        field.value = upi;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        ok = document.execCommand('copy');
        field.remove();
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopyError('');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } else {
      setCopyError(`Copy did not work. The UPI id is ${upi}`);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="slim-scroll max-h-[88vh] overflow-y-auto rounded-[26px] border-border/60 p-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_30px_60px_-30px_rgba(0,0,0,0.8)] sm:max-w-lg">
        <div className="space-y-4 p-5">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-500/15 text-amber-300">
                <HeartHandshake className="h-4 w-4" aria-hidden="true" />
              </span>
              Support Study Hall
            </DialogTitle>
            <DialogDescription className="text-[11px] leading-relaxed">
              Study Hall stays free for every student. A contribution buys development hours — it unlocks nothing,
              because nothing here is locked.
            </DialogDescription>
          </DialogHeader>

          {/* ── Contribution card ── */}
          <div
            ref={cardRef}
            className="scroll-mt-2 rounded-[22px] border border-border/60 bg-foreground/[0.04] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]"
          >
            <AnimatePresence initial={false}>
              {boosting && (
                <motion.div
                  key={boosting}
                  initial={mode === 'full' ? { opacity: 0, y: -4, scale: 0.96 } : { opacity: 0 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                  className="mb-2.5 inline-flex max-w-full items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-[10px] font-medium text-amber-200"
                >
                  <BadgeCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">Boosting: {boosting}</span>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Contribution amount">
              {TIERS.map((tier) => {
                const active = !useCustom && amount === tier.amount;
                return (
                  <motion.button
                    key={tier.amount}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => { setUseCustom(false); setAmount(tier.amount); hapticPulse('tap'); }}
                    whileTap={mode === 'off' ? undefined : { scale: 0.94 }}
                    transition={{ type: 'spring', stiffness: 460, damping: 24 }}
                    className={cn(
                      'relative rounded-full border px-3 py-1.5 text-left transition-colors',
                      active
                        ? 'border-amber-400/70 bg-amber-500/15 text-amber-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_0_16px_rgba(255,140,40,0.2)]'
                        : 'border-border/60 bg-foreground/[0.03] text-foreground hover:bg-foreground/[0.07]',
                    )}
                  >
                    <span className="block font-mono text-xs font-semibold tabular-nums">{formatInr(tier.amount)}</span>
                    <span className={cn('block text-[9px] leading-tight', active ? 'text-amber-200/80' : 'text-muted-foreground')}>
                      {tier.label}
                    </span>
                  </motion.button>
                );
              })}

              <label
                className={cn(
                  'flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs transition-colors',
                  useCustom ? 'border-amber-400/70 bg-amber-500/10' : 'border-border/60 bg-foreground/[0.03]',
                )}
              >
                <span className="text-[10px] text-muted-foreground">Custom ₹</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={CONTRIBUTION.minAmountInr}
                  max={CONTRIBUTION.maxAmountInr}
                  value={custom}
                  onFocus={() => setUseCustom(true)}
                  onChange={(event) => { setCustom(event.target.value); setUseCustom(true); }}
                  placeholder="—"
                  aria-label="Custom amount in rupees"
                  className="w-14 bg-transparent font-mono text-xs tabular-nums outline-none placeholder:text-muted-foreground"
                />
              </label>
            </div>

            <div className="mt-3 flex gap-2">
              {amountValid ? (
                <Link
                  href={supportHref}
                  onClick={() => hapticPulse('tap')}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full bg-foreground px-4 text-xs font-semibold text-background shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] transition-colors hover:bg-foreground/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <HeartHandshake className="h-4 w-4" aria-hidden="true" />
                  Contribute {formatInr(shownAmount)}
                </Link>
              ) : (
                <button
                  type="button"
                  disabled
                  className="flex min-h-[44px] flex-1 cursor-not-allowed items-center justify-center gap-2 rounded-full bg-foreground px-4 text-xs font-semibold text-background opacity-50"
                >
                  Enter an amount
                </button>
              )}

              <motion.button
                type="button"
                onClick={() => void copyUpi()}
                whileTap={mode === 'off' ? undefined : { scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 420, damping: 26 }}
                className="flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-border/70 bg-foreground/[0.05] px-3 text-xs font-medium text-foreground transition-colors hover:bg-foreground/[0.09]"
                aria-label={copied ? 'UPI ID copied' : `Copy UPI ID ${upi}`}
              >
                {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                {copied ? 'Copied ✓' : 'GPay'}
              </motion.button>
            </div>

            <p className="mt-2 text-center text-[10px] text-muted-foreground">
              Opens the support page · UPI and cards · nothing is unlocked by paying
            </p>

            {copied && (
              <p role="status" className="mt-2 text-center text-[10px] text-emerald-300">UPI ID copied ✓ — paste it in any UPI app</p>
            )}
            {copyError && (
              <p role="status" aria-live="polite" className="mt-2 rounded-xl border border-border/60 bg-foreground/[0.04] px-2.5 py-2 text-[10px] leading-relaxed text-muted-foreground">
                {copyError}
              </p>
            )}
          </div>

          {/* ── Roadmap ── */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">What&rsquo;s shipping next</p>
              <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground/70">Roadmap</span>
            </div>
            <ul className="space-y-1.5">
              {ROADMAP.map((item, i) => {
                const Icon = item.icon;
                return (
                  <motion.li
                    key={item.title}
                    initial={mode === 'full' ? { opacity: 0, y: 8, scale: 0.98 } : false}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={mode === 'full' ? { type: 'spring', stiffness: 340, damping: 28, delay: i * 0.03 } : { duration: 0.15 }}
                    className="rounded-[22px] border border-border/60 bg-foreground/[0.03] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]"
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-foreground/[0.07] text-foreground/85">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs font-semibold leading-tight">{item.title}</p>
                          <StatusPill status={item.status} />
                        </div>
                        <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{item.text}</p>
                        <button
                          type="button"
                          onClick={() => boostFeature(item.title)}
                          className="mt-2 inline-flex min-h-[32px] items-center gap-1 rounded-full border border-border/70 bg-foreground/[0.05] px-2.5 text-[10px] font-medium transition-colors hover:bg-foreground/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                          aria-label={`Boost ${item.title}`}
                        >
                          Boost
                          <ChevronRight className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </motion.li>
                );
              })}
            </ul>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <Button variant="ghost" size="sm" className="rounded-full" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
              <Smartphone className="h-3 w-3" aria-hidden="true" /> Works in the Android app
            </span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
