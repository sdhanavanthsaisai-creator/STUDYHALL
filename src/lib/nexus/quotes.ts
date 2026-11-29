'use client';

// ─── Focus quotes ────────────────────────────────────────────────────────────
// Short lines that sit under the focus clock. They reward the block in progress
// rather than lecturing, and never claim a streak or a number that is not real.

export const FOCUS_QUOTES: string[] = [
  'The next twenty minutes are yours. Nobody else gets them.',
  'You do not have to finish it. You only have to stay.',
  'Depth is a decision you make every four minutes.',
  'Boredom is the price of understanding something properly.',
  'One block. Then you are allowed to be proud.',
  'The page in front of you is the only thing that matters right now.',
  'You came here to work, not to feel ready.',
  'Slow is smooth, smooth is fast. Stay in the rep.',
  'Attention is the rarest thing you own. Spend it here.',
  'Half an hour of real focus beats three hours of pretending.',
  'You are not behind. You are just early in the story.',
  'Put the phone down. Pick the pen up. That is the whole method.',
  'The hard part is starting. You already did.',
  'If it feels slow, it is probably working.',
  'Finish the thought before you finish the session.',
  'Momentum is built in minutes nobody sees.',
  'You will thank yourself at the end of this block.',
  'Close the loop. One session, properly done.',
];

/** Next index in the bank, wrapping — deterministic so it can be tested. */
export function nextQuoteIndex(current: number, length = FOCUS_QUOTES.length): number {
  if (length <= 0) return 0;
  return ((current % length) + 1) % length;
}
