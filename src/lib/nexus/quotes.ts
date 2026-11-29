'use client';

// ─── Focus quotes ────────────────────────────────────────────────────────────
// Short lines that sit under the focus clock. They reward the block in progress
// rather than lecturing, and never claim a streak or a number that is not real.
// The bank is deliberately long so a 50-minute block with a 20-second rotation
// practically never repeats a line.

export const FOCUS_QUOTES: string[] = [
  'Lockin asap — finish this block before checking anything else.',
  'We need rule over our attention, or everything else will rule us.',
  'One focused block beats three distracted hours.',
  'Stay with the problem five minutes longer than feels comfortable.',
  'Clarity comes from starting, not from waiting to feel ready.',
  'Guard this clock like it is the only thing on your schedule.',
  'Quiet the noise around you; sharpen the signal inside you.',
  'Small daily blocks build unshakable confidence.',
  'Do the work now so later feels effortless.',
  'Consistency turns ordinary days into serious results.',
  'Keep your eyes on the page and your mind off the clock.',
  'Progress is built one finished block at a time.',
  'Do not negotiate with distractions while the timer is live.',
  'Master the basics first; speed follows accuracy.',
  'Every finished session is a vote for your future self.',
  'Stay calm, stay sharp, finish the current round.',
  'Focus is not forced, it is protected.',
  'One topic, one timer, zero clutter.',
  'When focus drops, simplify the next step.',
  'Real momentum starts the moment you stop looking away.',
  'Treat this block like a promise kept.',
  'Slow down enough to actually understand it.',
  'Resilience is coming back to the desk and trying again.',
  'Keep moving forward — even a quiet step is a step.',
  'Lock in now; celebrate when the session wraps.',
  'The next twenty minutes are yours. Nobody else gets them.',
  'You do not have to finish it. You only have to stay.',
  'Depth is a decision you make every four minutes.',
  'Boredom is the price of understanding something properly.',
  'The page in front of you is the only thing that matters right now.',
  'Slow is smooth, smooth is fast. Stay in the rep.',
  'Attention is the rarest thing you own. Spend it here.',
  'You are not behind. You are just early in the story.',
  'Put the phone down. Pick the pen up. That is the whole method.',
  'If it feels slow, it is probably working.',
  'Finish the thought before you finish the session.',
  'Momentum is built in minutes nobody sees.',
  'Close the loop. One session, properly done.',
];

/** Next index in the bank, wrapping — deterministic so it can be tested. */
export function nextQuoteIndex(current: number, length = FOCUS_QUOTES.length): number {
  if (length <= 0) return 0;
  return ((current % length) + 1) % length;
}
