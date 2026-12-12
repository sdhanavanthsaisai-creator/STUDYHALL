'use client';

// ─── Pop-up message bank ─────────────────────────────────────────────────────
// One source of copy for every in-app note: the entry prompt, the mood-driven
// random notes, the in-session nudge, the optional contribution card and the
// post-session summary. The host only renders; all words live here.
//
// Picking is a shuffle bag, not random: every line in a (context, mood) pair is
// shown once before any line repeats, and a fresh bag never opens with the line
// you just saw. `recentIds` from the store is a second guard across mood
// switches, so repeats stay rare even for someone who flips moods often.

import type { ModuleId, PopupMood, Settings } from './types';
import { GPAY_FALLBACK } from './constants';

export type PopupContext =
  | 'entry' | 'random' | 'timer' | 'smart' | 'friends' | 'session'
  /** The rare, optional owner-cookie ask. Separate from the friends card. */
  | 'owner_cookie'
  /** "Under development — donate so it ships faster", for Friends and Voice. */
  | 'under_dev';

export interface PopupMessage {
  id: string;
  context: PopupContext;
  /** Small mono label above the message, e.g. "NOTE · CALM". */
  eyebrow: string;
  text: string;
  cta: string;
  /** Second, quieter action. Defaults to "Later" in the host. */
  secondary?: string;
  target?: ModuleId;
  /** When set, the card renders the premium UPI block with this value. */
  copyValue?: string;
  /** Primary action navigates here instead of switching module (e.g. /support). */
  href?: string;
  /** Optional supporting line under the body. */
  detail?: string;
}

type Bank = Record<PopupMood, string[]>;

// ─── Entry: app open, "start to study" ───────────────────────────────────────
const ENTRY: Bank = {
  friendly: [
    'Hey bestie, lockin asap — one quick block before the day gets loud.',
    'We need rule today: pick one easy win and let momentum do the heavy lifting.',
    'Welcome back! Your desk missed you — ease into a smooth session.',
    'Zero pressure to do it all at once. Start small and stay steady.',
    'Good to see you! Pick just one thing to tackle right now.',
    'Quick check-in: water, sit tall, 25-minute warm-up block.',
    'Even a tiny step counts today. Let’s get the first session rolling.',
    'You’re in — let’s turn this tab into your quiet focus zone.',
    'One clean block now saves hours of panic later. Ready?',
    'Start light: review one concept, clear one task, build real calm.',
    'Pick your top priority and give it your undivided attention.',
    'No rushing — just a friendly nudge to start while your head is fresh.',
  ],
  motivational: [
    'Lockin asap. Future-you is watching the next thirty minutes.',
    'We need rule over distractions today — own the clock before it owns you.',
    'Main character arc starts now. Head down, execute.',
    'No warm-up lag — start to study and stack real proof today.',
    'Champions don’t wait for mood; they start the timer and build the fire.',
    'Every rep compounds. Hit start and outwork yesterday’s version of you.',
    'Today’s discipline is tomorrow’s flex.',
    'Stop scrolling the idea of progress. Start the session and make it real.',
    'High standards need daily action. One focused block changes the whole day.',
    'Lockin asap — your goals don’t care how tired you feel, only what you finish.',
    'Turn potential into output. Open your workspace and get to work.',
    'You built this setup to win. Now run the play.',
  ],
  playful: [
    'Lockin asap or the syllabus is going to start chasing you on foot.',
    'We need rule in this chat — and your notes tab is currently acting lawless.',
    'Alert: your brain just asked if we’re studying today or just vibing.',
    'Spoiler: the exam won’t grade your vibes. Time to start to study!',
    'Zero NPC energy allowed here — hit start and show some main-character grit.',
    'Your to-do list just sighed loudly. Give it attention before it gets dramatic.',
    'Side quests can wait. Main quest unlocked: actually opening the material.',
    'Lockin asap! Five real minutes beats an hour of guilt-scrolling.',
    'We need rule around here — starting with closing five random tabs.',
    'Your streak is standing by with popcorn. Don’t keep it waiting.',
    'Plot twist: you actually know more once you start. Open the timer.',
    'Warning: procrastinating now may cause severe future-you side-eye.',
  ],
  calm: [
    'Take a quiet breath. Start to study gently, one clear thought at a time.',
    'We need rule, not rush — a calm pace is enough.',
    'Soft start: open one note, breathe out, let focus settle.',
    'No noise, no hurry. Just you, one topic, a steady mind.',
    'Begin softly. Ten unhurried minutes can clear the fog.',
    'Ground yourself first. A calm start makes hard concepts lighter.',
    'One task, clear boundaries, zero overwhelm.',
    'Quiet focus is strong focus. Start whenever you feel centred.',
    'Slow down to speed up later. Pick one calm block.',
    'A steady mind wins long marathons. Start at your own rhythm.',
    'Breathe in clarity, let go of noise, open your first study item.',
    'Peace first, productivity second. You’ve got plenty of runway.',
  ],
  coach: [
    'Lockin asap. No delay — open Sessions and start your first block.',
    'We need rule: set the target, start the timer, log real minutes.',
    'You’re logged in. Now execute — one priority task, immediately.',
    'Stop planning mode. Start execution mode.',
    'Every minute wasted at the start costs double later. Begin.',
    'Check your targets, pick a subject, hit start. No stalling.',
    'Accountability check: what’s the highest-value block you can run right now?',
    'Lockin asap — discipline is proven on the clock, not in your head.',
    'Open your tracker, choose one focus item, move.',
    'Don’t drift into passive browsing. Start a timed session now.',
  ],
};

// ─── Random: periodic notes across the app ──────────────────────────────────
const RANDOM: Bank = {
  friendly: [
    'Quick tap: still feeling good? Knock out one small task before switching gears.',
    'You’re doing great. Water, comfy pace, keep going.',
    'Need a two-minute tidy on your tasks, or ready for another round?',
    'Steady little efforts add up way faster than cramming.',
    'How’s the energy? If it’s dipping, switch to an easier topic for a bit.',
    'Don’t forget the habits today — even one tick feels good.',
    'Pick just the next logical step and keep it simple.',
    'Stuck? Break the topic into one tiny question and answer that.',
    'A breather is cool too. Come back when you’re ready to roll.',
    'Little progress is still real progress.',
    'Friendly hello from your workspace — what’s one win you can grab next?',
    'Smooth and steady wins the day. You’re on track.',
  ],
  motivational: [
    'Lockin asap — don’t let the middle of the day slip without a real win.',
    'We need rule over every distraction trying to steal your attention.',
    'Push past the dip. This is where average stops and sharp begins.',
    'Keep the fire lit. One more clean block puts you ahead of the curve.',
    'Lock in — you didn’t come this far to coast on half-effort.',
    'Stay locked on the target. Every concept mastered now pays off forever.',
    'Build the streak, protect the focus, own the outcome.',
    'No autopilot — decide what matters for the next 25 minutes and hit it.',
    'Real confidence comes from keeping promises to yourself.',
    'Turn today’s effort into unstoppable momentum.',
    'Focus is the superpower right now — guard it like gold.',
    'One sharp session now = zero last-minute panic later.',
  ],
  playful: [
    'We need rule: no "just checking one thing for two minutes" traps.',
    'Lockin asap — future-you just sent a time-travelling reminder.',
    'Mildly chaotic thought: what if you finished it before your brain noticed?',
    'Your focus bar is looking at you like 👀 — got a quick session in you?',
    'Don’t let the side-tab monster win. Back to the main quest.',
    'Vibe check: locking in, or professionally overthinking again?',
    'We need rule! One timer, zero excuses, maximum smugness after.',
    'Your notes won’t read themselves. Science hasn’t fixed that yet.',
    'Lockin asap — make past-you proud and future-you relieved.',
    'Plot twist: finishing this makes the rest of the day feel illegal.',
    'You’re closer to done than you think if you stop over-planning.',
    'Keep it fun, keep it moving — one quick sprint.',
  ],
  calm: [
    'Quiet check-in: unclench your jaw, drop your shoulders, one task.',
    'We need rule, gently applied — one calm step is enough.',
    'Stillness helps clarity. Three slow breaths before the next step.',
    'No rush. Let attention rest on one clean idea.',
    'Keep the space uncluttered and the mind unhurried.',
    'Soft focus beats tense rushing. Move smoothly.',
    'A calm pause resets a tired mind. Breathe, then continue.',
    'You don’t have to solve the whole semester in one sitting.',
    'Gentle consistency is underrated. Keep a peaceful speed.',
    'Quiet minds catch details rushed minds miss.',
  ],
  coach: [
    'Lockin asap. Check overdue or top tasks and clear one now.',
    'We need rule: no drifting, no tab-hopping — pick one item and finish it.',
    'Time check: do your actual minutes match today’s goal?',
    'Stop hovering over the list. Hardest item first, while energy is there.',
    'Execution check: start a session, log the work, keep the streak alive.',
    'Excuses don’t move checkboxes. Action does.',
    'Audit the focus: urgent or easy?',
    'Keep standards high. One more focused block before you wrap.',
    'No half-measures. Commit to the block and see it through.',
    'Check the schedule, pick the next slot, lock in.',
  ],
};

// ─── Timer: while a focus block is running ──────────────────────────────────
const TIMER: Bank = {
  friendly: [
    'Timer is rolling. Nice start — just stay with this block.',
    'You’re in the zone. Keep it light and steady while the clock ticks.',
    'Great start! Don’t chase perfection, follow the rhythm.',
    'Clock is ticking and you’re already moving. Keep going.',
    'One concept at a time while the session runs.',
  ],
  motivational: [
    'Lockin asap — the clock is live and every second counts.',
    'We need rule over your attention right now. Own this block.',
    'Timer’s running. Outwork your distractions and finish strong.',
    'Stay locked to the clock. Real progress gets forged here.',
    'No breaking focus mid-round. Ride it to the bell.',
  ],
  playful: [
    'Clock is ticking. Don’t let the timer look cooler than your focus.',
    'Lockin asap — the stopwatch is watching and it takes notes.',
    'We need rule: hands off the distractions until the ring finishes its lap.',
    'Main-character timer activated. Pretend you’re in a montage.',
    'Tick-tock — make that progress ring proud.',
  ],
  calm: [
    'The clock is turning quietly. Slow breath, steady focus.',
    'No rush inside the timer. Stay present with what you’re solving.',
    'We need rule, gently held — let the minutes pass calmly.',
    'Soft focus, steady clock. One calm thought after another.',
    'Let the timer hold the time so your mind doesn’t have to.',
  ],
  coach: [
    'Timer active. Stay on the single assigned topic until the block ends.',
    'Keep concentration high. No context-switching mid-session.',
    'We need rule: honour the block you started. Finish it.',
    'Eyes on the work. Log clean, distraction-free minutes.',
    'Quality minutes beat rushed hours. Stay disciplined.',
  ],
};

const COPY: Record<'entry' | 'random' | 'timer', Bank> = {
  entry: ENTRY,
  random: RANDOM,
  timer: TIMER,
};

// ─── Phrasing decides where the CTA points ──────────────────────────────────
const TARGET_HINTS: { re: RegExp; target: ModuleId; cta: string }[] = [
  { re: /friend|squad|circle/i, target: 'friends', cta: 'Open friends' },
  { re: /habit/i, target: 'habits', cta: 'Open habits' },
  { re: /note|concept|page|material|read|topic/i, target: 'notes', cta: 'Open notes' },
  { re: /task|list|checkbox|overdue|finish it|clear one/i, target: 'tasks', cta: 'Open tasks' },
  { re: /timer|session|block|clock|stopwatch|sprint|round/i, target: 'sessions', cta: 'Start a block' },
  { re: /week|analytics|streak|minutes|logged|tracker|target|goal|progress/i, target: 'tracker', cta: 'Open tracker' },
];

function hintFor(text: string, context: PopupContext): { target: ModuleId; cta: string } {
  if (context === 'entry') return { target: 'sessions', cta: 'Start a block' };
  if (context === 'timer') return { target: 'sessions', cta: 'View session' };
  for (const hint of TARGET_HINTS) {
    if (hint.re.test(text)) return { target: hint.target, cta: hint.cta };
  }
  return { target: 'tracker', cta: 'Open tracker' };
}

function buildMessages(): Record<'entry' | 'random' | 'timer', Record<PopupMood, PopupMessage[]>> {
  const out = {} as Record<'entry' | 'random' | 'timer', Record<PopupMood, PopupMessage[]>>;
  for (const context of ['entry', 'random', 'timer'] as const) {
    out[context] = {} as Record<PopupMood, PopupMessage[]>;
    for (const mood of Object.keys(COPY[context]) as PopupMood[]) {
      out[context][mood] = COPY[context][mood].map((text, index) => {
        const hint = hintFor(text, context);
        return {
          id: `${context}-${mood}-${index}`,
          context,
          eyebrow:
            context === 'entry' ? 'START HERE'
              : context === 'timer' ? 'IN SESSION'
                : `NOTE · ${mood.toUpperCase()}`,
          text,
          cta: hint.cta,
          target: hint.target,
          secondary: context === 'entry' ? 'Not now' : undefined,
        };
      });
    }
  }
  return out;
}

const MESSAGES = buildMessages();

// ─── Shuffle bag ────────────────────────────────────────────────────────────

const bags = new Map<string, string[]>();
const lastDrawn = new Map<string, string>();

function shuffle(ids: string[]): string[] {
  const list = [...ids];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/**
 * Draw the next id from the bag for `key`. A new bag is shuffled and rotated so
 * its first line is never the one just shown, then every id in it is used once.
 */
function drawId(key: string, ids: string[], recentIds: string[] = []): string | null {
  if (ids.length === 0) return null;
  let bag = bags.get(key);
  if (!bag || bag.length === 0) {
    bag = shuffle(ids);
    const previous = lastDrawn.get(key);
    if (previous && bag.length > 1 && bag[0] === previous) {
      const swap = 1 + Math.floor(Math.random() * (bag.length - 1));
      [bag[0], bag[swap]] = [bag[swap], bag[0]];
    }
    bags.set(key, bag);
  }
  // Skip anything still in the store's recent list, up to a few attempts.
  let index = bag.findIndex((id) => !recentIds.includes(id));
  if (index < 0) index = 0;
  const [next] = bag.splice(index, 1);
  lastDrawn.set(key, next);
  return next;
}

const moodBank = (context: 'entry' | 'random' | 'timer', mood: PopupMood) =>
  MESSAGES[context][mood] ?? MESSAGES[context].friendly;

/** The first note of a session: warm, pointing at the focus timer. */
export function pickEntryMessage(mood: PopupMood, recentIds: string[] = []): PopupMessage {
  const pool = moodBank('entry', mood);
  const id = drawId(`entry:${mood}`, pool.map((m) => m.id), recentIds);
  return pool.find((m) => m.id === id) ?? pool[0];
}

/**
 * A mood note for the current context. During a focus block the timer bank is
 * used, so the copy knows the clock is already running.
 */
export function pickMoodMessage(
  mood: PopupMood,
  recentIds: string[] = [],
  context: 'random' | 'timer' = 'random',
): PopupMessage {
  const pool = moodBank(context, mood);
  const id = drawId(`${context}:${mood}`, pool.map((m) => m.id), recentIds);
  const chosen = pool.find((m) => m.id === id);
  if (chosen) return chosen;
  const fallback = MESSAGES.random.friendly;
  return fallback[0];
}

/** Resolve the optional contribution address: user setting first, env second. */
export function resolveGpayNumber(settings: Pick<Settings, 'gpayNumber'>): string {
  return (settings.gpayNumber ?? '').trim() || GPAY_FALLBACK;
}

// ─── Optional contribution card ─────────────────────────────────────────────

const FRIENDS_LINES: { text: string; detail: string }[] = [
  {
    text: 'Squad mode active. Want to fuel the dev?',
    detail: 'GPay to the UPI below and buy him a cookie — the app stays free either way.',
  },
  {
    text: 'Studying with friends hits different.',
    detail: 'If it earned it, send a little something to the UPI below. Even a cookie fund helps.',
  },
  {
    text: 'Look who found the Friends tab.',
    detail: 'A quick GPay to the UPI below keeps the build moving. Zero pressure.',
  },
  {
    text: 'Good vibes in here.',
    detail: 'Feeling generous? The UPI below buys the developer a well-earned cookie.',
  },
  {
    text: 'Lockin asap with your circle.',
    detail: 'And if the app is carrying you, the UPI below is how you say thanks.',
  },
  {
    text: 'Friends area unlocked.',
    detail: 'Quick pitch: the UPI below feeds the cookie fund. That is the whole business model.',
  },
  {
    text: 'Study buddies make it easier.',
    detail: 'Want to back the build? The UPI below is the one-tap way.',
  },
  {
    text: 'We need rule: check on your friends, stay focused, then maybe a cookie.',
    detail: 'Everything here is free. The UPI below is for people who want to say thanks.',
  },
  {
    text: 'Zero pressure, all love.',
    detail: 'If you want to support the app, the UPI below buys him a cookie. If not, keep studying.',
  },
  {
    text: 'Squad energy is up.',
    detail: 'Help keep the momentum going — the UPI below is the tip jar, nothing more.',
  },
];

/**
 * The rare owner-cookie ask, shown at most once a session. Kept separate from
 * the friends card so each can be tuned — this one is quieter, and it is never
 * the only way to find the contribution option.
 */
const OWNER_LINES: string[] = [
  'Contribute to the owner for cookies if you’re enjoying the app — zero pressure, it just keeps the build going.',
  'If this app saved your study block today, the cookie fund keeps development rolling.',
  'Casual dev check-in: toss a quick GPay to the owner for cookies if you want to back new features.',
  'No pressure at all — if you feel like helping the owner grab a cookie and keep shipping updates, the UPI below is right there.',
  'Quick side note: contributing to the owner for cookies helps fund server and API experiments for future features.',
  'Loving the workspace? You can GPay the owner for cookies anytime to support ongoing development.',
];

const OWNER_IDS = OWNER_LINES.map((_, index) => `owner-cookie-${index}`);

export type UnderDevFeature = 'friends' | 'voice' | 'lecture';

const UNDER_DEV: Record<UnderDevFeature, { region: string; text: string; detail: string }> = {
  friends: {
    region: 'Friends',
    text: 'Friends is under development — donate to the owner so he builds it faster.',
    detail: 'Nothing here is gated. The tip only buys development time.',
  },
  voice: {
    region: 'Voice mode',
    text: 'Voice mode is under development — donate to the owner so he builds it faster.',
    detail: 'Commands already work offline with no key. The tip is optional.',
  },
  lecture: {
    region: 'Lecture Mode',
    text: 'Lecture Mode is under development — donate to the owner so he builds it faster.',
    detail: 'Watch a YouTube lecture here and ask the coach about that moment. The tip is optional.',
  },
};

/**
 * The once-per-session "under development" note for a feature. Its primary
 * action goes to the existing /support flow; the UPI block is the quick copy.
 */
export function underDevPopup(feature: UnderDevFeature, upi: string): PopupMessage {
  const copy = UNDER_DEV[feature];
  return {
    id: `under-dev-${feature}`,
    context: 'under_dev',
    eyebrow: 'UNDER DEVELOPMENT',
    text: copy.text,
    detail: copy.detail,
    cta: 'Donate to owner',
    secondary: 'Later',
    href: '/support',
    copyValue: upi || undefined,
  };
}

export function ownerCookiePopup(upi: string): PopupMessage {
  const drawn = drawId('owner-cookie', OWNER_IDS);
  const index = drawn ? Number(drawn.split('-')[2]) : 0;
  return {
    id: `owner-cookie-${index}`,
    context: 'owner_cookie',
    eyebrow: 'COOKIE FUND · OPTIONAL',
    text: OWNER_LINES[index] ?? OWNER_LINES[0],
    cta: upi ? 'Copy UPI' : 'Add your UPI id',
    secondary: 'Not now',
    copyValue: upi || undefined,
    target: upi ? undefined : 'settings',
  };
}

/**
 * The optional contribution card. Composed like a note on the desk rather than
 * a paywall: free is the product, this is a nice extra. The line rotates, so the
 * card is not the same sentence every visit.
 */
const FRIENDS_IDS = FRIENDS_LINES.map((_, index) => `friends-${index}`);

export function friendsContributionPopup(upi: string): PopupMessage {
  const drawn = drawId('friends', FRIENDS_IDS);
  const index = drawn ? Number(drawn.split('-')[1]) : 0;
  const line = FRIENDS_LINES[index] ?? FRIENDS_LINES[0];
  return {
    id: `friends-cookie-${index}`,
    context: 'friends',
    eyebrow: 'SUPPORT · OPTIONAL',
    text: line.text,
    detail: line.detail,
    cta: upi ? 'Copy UPI' : 'Add your UPI id',
    secondary: 'Maybe later',
    copyValue: upi || undefined,
    target: upi ? undefined : 'settings',
  };
}

/** Shown after the focus timer is stopped and a session has been logged. */
export function sessionSummaryPopup(minutes: number, subject: string, weekMinutes: number): PopupMessage {
  return {
    id: `session-${Date.now()}`,
    context: 'session',
    eyebrow: 'SESSION LOGGED',
    text: `${minutes} min in ${subject}. That is ${Math.round((weekMinutes / 60) * 10) / 10}h focused this week.`,
    cta: 'Open sessions',
    target: 'sessions',
    secondary: 'Done',
  };
}
