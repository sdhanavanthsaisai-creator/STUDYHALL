'use client';

// ─── Voice commands (free, on-device) ────────────────────────────────────────
// Speech → text happens in the browser (SpeechRecognition). Understanding the
// text happens here, with plain rules: no API key, no network, nothing billed.
// A model-backed interpreter can be dropped in later behind the same
// `runVoiceCommand` contract without touching the UI.
//
// Grammar first, keywords second. "add a task to finish the DBMS lab" names its
// own object, so the word "lab" belongs to the title. Only when the sentence has
// no object noun ("add a DBMS lecture tomorrow at 10") do we guess the intent
// from keywords and treat the trailing kind word as scaffolding.
//
// Scope is deliberately narrow — add a class, add an exam/deadline, add a task,
// and read a day back. Moves and deletes are refused rather than guessed at.

import type { ModuleId } from './types';
import { useNexus } from './store';
import { addDaysKey, dateKey, fmtDayFull, pad2, todayKey } from './utils';

export interface VoiceResult {
  ok: boolean;
  /** Spoken aloud and shown as the headline. */
  headline: string;
  detail?: string;
  /** Day-plan lines, when the command was a question. */
  items?: string[];
  /** Where the user can go to see what just changed. */
  target?: ModuleId;
}

type Intent = 'list' | 'slot' | 'exam' | 'assignment' | 'task' | 'unknown';

interface DayPhrase {
  key: string; // yyyy-MM-dd
  label: string; // "tomorrow", "tonight", "Monday"
  /** A time-of-day word ("tonight", "this evening") carries an implied clock. */
  impliedTime: Clock | null;
}

interface Clock {
  h: number;
  m: number;
}

const DAY_WORDS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_SHORT = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const DAY_PATTERN = new RegExp(
  `\\b(next\\s+)?(${DAY_WORDS.join('|')})\\b|\\b(${DAY_SHORT.join('|')})\\b`,
  'i',
);

/** Words that stand in for a clock time when the user gives none. */
const TIME_OF_DAY: { re: RegExp; clock: Clock }[] = [
  { re: /\btonight\b|\bthis\s+evening\b|\bevening\b/i, clock: { h: 20, m: 0 } },
  { re: /\bthis\s+morning\b|\bmorning\b/i, clock: { h: 9, m: 0 } },
  { re: /\bthis\s+afternoon\b|\bafternoon\b/i, clock: { h: 14, m: 0 } },
  { re: /\bnoon\b|\bmidday\b/i, clock: { h: 12, m: 0 } },
];

function parseTimeOfDay(text: string): Clock | null {
  for (const entry of TIME_OF_DAY) {
    if (entry.re.test(text)) return entry.clock;
  }
  return null;
}

function parseDayPhrase(text: string): DayPhrase | null {
  const t = text.toLowerCase();
  const impliedTime = parseTimeOfDay(text);
  if (/\btonight\b/.test(t)) return { key: todayKey(), label: 'tonight', impliedTime };
  if (/\btoday\b/.test(t)) return { key: todayKey(), label: 'today', impliedTime };
  if (/\btomorrow\b/.test(t)) return { key: addDaysKey(todayKey(), 1), label: 'tomorrow', impliedTime };

  const match = t.match(DAY_PATTERN);
  if (!match) {
    // "this evening" with no day means today.
    if (impliedTime) return { key: todayKey(), label: 'today', impliedTime };
    return null;
  }
  const word = (match[2] ?? match[3] ?? '').toLowerCase();
  const index = DAY_WORDS.indexOf(word) >= 0 ? DAY_WORDS.indexOf(word) : DAY_SHORT.indexOf(word);
  if (index < 0) return null;

  const date = new Date();
  let delta = (index - date.getDay() + 7) % 7;
  if (/\bnext\b/.test(t) && delta === 0) delta = 7;
  date.setDate(date.getDate() + delta);
  const long = DAY_WORDS[index];
  return { key: dateKey(date), label: long.charAt(0).toUpperCase() + long.slice(1), impliedTime };
}

function parseTime(text: string): Clock | null {
  const t = text.toLowerCase();
  let h: number | null = null;
  let minutes = 0;
  let explicit = false;

  const withSuffix = t.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  const atOnly = t.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\b/);
  const withColon = t.match(/\b(\d{1,2}):(\d{2})\b/);

  if (withSuffix) {
    h = Number(withSuffix[1]);
    minutes = Number(withSuffix[2] ?? 0);
    explicit = true;
    if (withSuffix[3] === 'pm' && h < 12) h += 12;
    if (withSuffix[3] === 'am' && h === 12) h = 0;
  } else if (atOnly) {
    h = Number(atOnly[1]);
    minutes = Number(atOnly[2] ?? 0);
    explicit = true;
    if (h <= 7) h += 12; // "at 2" means 14:00, not 02:00
  } else if (withColon) {
    h = Number(withColon[1]);
    minutes = Number(withColon[2]);
    explicit = true;
  }

  if (h === null || !explicit || h > 23 || minutes > 59) return null;
  return { h, m: minutes };
}

function parseDuration(text: string): number | null {
  const t = text.toLowerCase();
  const hours = t.match(/\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b/);
  if (hours) return Math.max(5, Math.round(Number(hours[1]) * 60));
  const mins = t.match(/\b(\d+)\s*(?:minutes?|mins?)\b/);
  if (mins) return Math.max(5, Number(mins[1]));
  return null;
}

// ─── Command grammar ─────────────────────────────────────────────────────────

/** The verb that starts a scheduling sentence, if there is one. */
const COMMAND_PREFIX =
  /^(?:please\s+)?(?:add|create|schedule|put|set\s*up|new|log|note|remind\s+me\s+to|remind\s+me|i\s+have\s+to|i\s+need\s+to|i\s+have)\s+/i;

/** An object noun directly after the verb names the intent unambiguously. */
const OBJECT_NOUNS: { re: RegExp; intent: Intent }[] = [
  { re: /^(?:a|an|the|my)?\s*(?:tasks?|todos?|to-dos?|reminders?)\b\s*/i, intent: 'task' },
  { re: /^(?:a|an|the|my)?\s*(?:exams?|tests?|quizzes|quiz)\b\s*/i, intent: 'exam' },
  { re: /^(?:a|an|the|my)?\s*(?:assignments?|deadlines?|submissions?)\b\s*/i, intent: 'assignment' },
  { re: /^(?:a|an|the|my)?\s*(?:classes?|lectures?|labs?|tutorials?|practicals?|periods?)\b\s*/i, intent: 'slot' },
];

interface CommandObject {
  intent: Intent;
  /** The sentence with the verb and object noun removed — the title source. */
  rest: string;
}

function explicitObject(text: string): CommandObject | null {
  const afterVerb = text.replace(COMMAND_PREFIX, '');
  if (afterVerb === text) return null; // no command verb: nothing explicit to trust
  for (const { re, intent } of OBJECT_NOUNS) {
    const match = afterVerb.match(re);
    if (match) {
      return { intent, rest: afterVerb.slice(match[0].length) };
    }
  }
  return null;
}

const KIND_WORDS_SOURCE =
  '\\b(?:classes?|lectures?|labs?|tutorials?|practicals?|periods?|exams?|tests?|quizzes|quiz|deadlines?|assignments?|submissions?|tasks?|todos?|to-dos?)\\b';

/** Drop only the last kind word — the one standing in as the command object. */
function stripLastKindWord(text: string): string {
  const re = new RegExp(KIND_WORDS_SOURCE, 'gi');
  let last: RegExpExecArray | null = null;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    last = match;
    if (match.index === re.lastIndex) re.lastIndex += 1;
  }
  if (!last) return text;
  return `${text.slice(0, last.index)} ${text.slice(last.index + last[0].length)}`;
}

const LEADING_FILLER = /^(?:to|called|titled|named|about)\s+/i;
const EDGE_FILLER =
  /^(?:the|a|an|my|to|for|on|about|at|by|called|titled|named)\s+|\s+(?:the|at|on|by|for|from|to|in)$/i;

/**
 * Turn the leftover sentence into a title. Words are only removed when they are
 * scaffolding (command verb, day, clock, or the object noun itself), so a phrase
 * like "finish the DBMS lab" survives intact.
 */
function cleanTitle(text: string, options: { time: Clock | null; stripKind: boolean }): string {
  let out = text;
  out = out.replace(COMMAND_PREFIX, ' ');
  out = out.replace(/\b(today|tomorrow|tonight|morning|afternoon|evening|noon|midday)\b/gi, ' ');
  out = out.replace(/\b(this|next)\b/gi, ' ');
  out = out.replace(DAY_PATTERN, ' ');
  if (options.time) {
    out = out.replace(/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, ' ');
    out = out.replace(/\bat\s+\d{1,2}(?::\d{2})?\b/gi, ' ');
    out = out.replace(/\b\d{1,2}:\d{2}\b/g, ' ');
  }
  out = out.replace(/\bfor\s+\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?|mins?)\b/gi, ' ');
  if (options.stripKind) out = stripLastKindWord(out);
  out = out.replace(LEADING_FILLER, ' ');
  out = out.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 4; i += 1) out = out.replace(EDGE_FILLER, '').trim();
  out = out.replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '').trim();
  if (!out) return '';
  return out.charAt(0).toUpperCase() + out.slice(1);
}

// ─── Execution helpers ───────────────────────────────────────────────────────

const hhmm = (t: Clock) => `${pad2(t.h)}:${pad2(t.m)}`;
const addMinutes = (t: Clock, add: number) => {
  const total = t.h * 60 + t.m + add;
  return { h: Math.floor((total % 1440) / 60), m: total % 60 };
};
const fmtTime12 = (t: Clock) => {
  const suffix = t.h >= 12 ? 'PM' : 'AM';
  const hour = t.h % 12 === 0 ? 12 : t.h % 12;
  return `${hour}:${pad2(t.m)} ${suffix}`;
};

/** Timetable day id for a calendar date, using the workspace's own day list. */
function timetableDayFor(dateKeyValue: string) {
  const { timetable } = useNexus.getState();
  const weekday = new Date(`${dateKeyValue}T12:00:00`).getDay();
  const short = DAY_SHORT[weekday];
  return timetable.days.find((d) => d.id === short) ?? timetable.days.find((d) => d.label === DAY_WORDS[weekday]) ?? null;
}

function categoryFor(text: string) {
  const { timetable } = useNexus.getState();
  const pick = (re: RegExp) => timetable.categories.find((c) => re.test(c.id) || re.test(c.name));
  if (/\blabs?\b|practical/i.test(text)) return pick(/lab|practical/i) ?? timetable.categories[0];
  if (/\btutorials?\b/i.test(text)) return pick(/tutorial/i) ?? timetable.categories[0];
  if (/\bbreak\b/i.test(text)) return pick(/break/i) ?? timetable.categories[0];
  if (/\bself[-\s]?study|revision|study\b/i.test(text)) return pick(/study/i) ?? timetable.categories[0];
  return pick(/lecture/i) ?? timetable.categories[0];
}

function listDay(day: DayPhrase): VoiceResult {
  const state = useNexus.getState();
  const items: string[] = [];
  const dayRow = timetableDayFor(day.key);
  if (dayRow) {
    state.timetable.events
      .filter((e) => e.dayId === dayRow.id)
      .sort((a, b) => a.start.localeCompare(b.start))
      .forEach((e) => items.push(`${e.start}–${e.end} · ${e.title}`));
  }
  state.exams
    .filter((e) => e.date === day.key)
    .forEach((e) => items.push(`${e.type === 'exam' ? 'Exam' : 'Due'} · ${e.title}`));
  state.tasks
    .filter((t) => t.status !== 'done' && t.dueDate === day.key)
    .forEach((t) => items.push(`Task · ${t.title}`));

  if (items.length === 0) {
    return { ok: true, headline: `Nothing scheduled for ${day.label}.`, detail: fmtDayFull(day.key) };
  }
  // "on Monday", but "today" / "tomorrow" / "tonight" read better bare.
  const when = /^(today|tomorrow|tonight)$/i.test(day.label) ? day.label : `on ${day.label}`;
  return {
    ok: true,
    headline: `${items.length} thing${items.length === 1 ? '' : 's'} ${when}.`,
    items,
    target: 'calendar',
  };
}

/**
 * Understand and execute one spoken (or typed) command. Fully local.
 */
export function runVoiceCommand(raw: string): VoiceResult {
  const text = raw.trim();
  if (!text) return { ok: false, headline: 'I did not catch that.' };

  const lower = text.toLowerCase();
  const state = useNexus.getState();
  const day = parseDayPhrase(text);
  const spokenTime = parseTime(text);
  const impliedTime = parseTimeOfDay(text);
  const time = spokenTime ?? impliedTime;

  // Questions first: "what do I have tomorrow?"
  if (/^(what|which|show|list|tell me|do i have|anything|read)/.test(lower) || /\bwhat('s| is) (on|happening)\b/.test(lower)) {
    return listDay(day ?? { key: todayKey(), label: 'today', impliedTime: null });
  }

  // Moves and deletes are refused, not guessed — the parser is honest about it.
  if (/\b(move|reschedule|shift|delete|remove|cancel)\b/.test(lower)) {
    return {
      ok: false,
      headline: 'I can only add things offline.',
      detail: 'Open Timetable to move or delete an entry — or add a Gemini key for smarter commands.',
      target: 'timetable',
    };
  }

  // Intent: an explicit object noun wins over any keyword in the title.
  const explicit = explicitObject(text);
  let intent: Intent = explicit?.intent ?? 'unknown';
  if (!explicit) {
    if (/\b(exams?|tests?|quizzes|quiz)\b/.test(lower)) intent = 'exam';
    else if (/\b(assignments?|deadlines?|submissions?)\b/.test(lower)) intent = 'assignment';
    else if (/\b(tasks?|todos?|to-do)\b|\bremind\b/.test(lower)) intent = 'task';
    else if (/\b(classes?|lectures?|labs?|tutorials?|practicals?|periods?)\b/.test(lower)) intent = 'slot';
    else if (day && time) intent = 'slot';
  }

  const titleSource = explicit ? explicit.rest : text;
  const title = cleanTitle(titleSource, { time: spokenTime, stripKind: !explicit });

  // ── Exam or deadline ──
  if (intent === 'exam' || intent === 'assignment') {
    if (!day) {
      return { ok: false, headline: 'Which day is it on?', detail: 'Try “add a Maths exam on Friday”.' };
    }
    if (!title) {
      return { ok: false, headline: 'What is it for?', detail: 'Try “add a Maths exam on Friday”.' };
    }
    const type = intent === 'exam' ? 'exam' : 'assignment';
    state.addExam({ title, date: day.key, type });
    return {
      ok: true,
      headline: `Added ${title} for ${day.label}.`,
      detail: `${type === 'exam' ? 'Exam' : 'Deadline'} · ${fmtDayFull(day.key)}`,
      target: 'calendar',
    };
  }

  // ── Task ──
  if (intent === 'task') {
    if (!title) {
      return { ok: false, headline: 'What should the task say?', detail: 'Try “add a task to finish the DBMS lab”.' };
    }
    // Tasks have no clock field, so a time-of-day is kept in the description
    // rather than silently dropped.
    const timed = day && time ? `Due ${day.label} at ${fmtTime12(time)}` : '';
    state.addTask({ title, dueDate: day?.key ?? null, area: 'college', description: timed });
    return {
      ok: true,
      headline: `Added the task “${title}”.`,
      detail: day
        ? `Due ${fmtDayFull(day.key)}${time ? ` · ${fmtTime12(time)}` : ''}`
        : 'No due date — it sits in your inbox.',
      target: 'tasks',
    };
  }

  // ── Timetable slot ──
  if (intent === 'slot') {
    if (state.subjects.length === 0) {
      return { ok: false, headline: 'Add a subject first.', detail: 'Timetable needs at least one subject before it can schedule a class.', target: 'settings' };
    }
    if (!day) return { ok: false, headline: 'Which day should it go on?', detail: 'Try “add a DBMS lecture tomorrow at 10”.' };
    if (!time) return { ok: false, headline: 'What time does it start?', detail: 'Try “… tomorrow at 10 am”, or say “tonight”.' };
    const dayRow = timetableDayFor(day.key);
    if (!dayRow) {
      return { ok: false, headline: `${day.label} is not on your timetable.`, detail: 'Your timetable runs Monday to Saturday.', target: 'timetable' };
    }
    const category = categoryFor(text);
    if (!category) {
      return { ok: false, headline: 'Your timetable has no categories.', detail: 'Add one in the Timetable module first.', target: 'timetable' };
    }
    if (!title) {
      return { ok: false, headline: 'What is the session called?', detail: 'Try “add a DBMS lecture tomorrow at 10”.' };
    }

    const duration = parseDuration(text) ?? 60;
    const start = hhmm(time);
    const end = hhmm(addMinutes(time, duration));

    const clash = state.timetable.events.find(
      (e) => e.dayId === dayRow.id && e.start < end && e.end > start,
    );

    state.addTimetableEvent({
      title,
      dayId: dayRow.id,
      start,
      end,
      categoryId: category.id,
      description: 'Added by voice',
    });

    return {
      ok: true,
      headline: `Added ${title} on ${dayRow.label} at ${start}.`,
      detail: `${start}–${end} · ${category.name}${clash ? ` · overlaps ${clash.title}` : ''}`,
      target: 'timetable',
    };
  }

  return {
    ok: false,
    headline: 'I can add classes, exams and tasks.',
    detail: 'Try “add a task to finish the DBMS lab”, “add a Physics exam on Friday”, or “what do I have tomorrow?”.',
  };
}

// ─── Browser speech ──────────────────────────────────────────────────────────

interface SpeechResultEvent {
  resultIndex: number;
  results: {
    [index: number]: { isFinal: boolean; 0: { transcript: string } };
    length: number;
  };
}

interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type RecognizerCtor = new () => Recognizer;

function recognizerCtor(): RecognizerCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognizerCtor; webkitSpeechRecognition?: RecognizerCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechSupported(): boolean {
  return recognizerCtor() !== null;
}

/**
 * True when the page is running inside the Android app (a Trusted Web Activity).
 * A TWA launches Chrome with an `android-app://<package>` referrer, which is the
 * documented way to tell the app apart from a browser tab. Only used to word a
 * failure honestly — the microphone itself belongs to the browser, not the APK.
 */
export function isTrustedWebActivity(): boolean {
  if (typeof document === 'undefined') return false;
  return typeof document.referrer === 'string' && document.referrer.startsWith('android-app://');
}

/**
 * Where the user can actually fix a blocked microphone. A browser tab has an
 * address-bar icon; the Android app has no address bar at all, so it points at
 * the Site settings shortcut Bubblewrap already installs with the app.
 */
export function micPermissionHint(): string {
  return isTrustedWebActivity()
    ? 'Long-press the Study Hall app icon and open Site settings to allow the microphone, then retry.'
    : 'Allow the microphone for this site from the address-bar icon, then retry.';
}

export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

/** Start one dictation. Returns null when the browser has no recogniser. */
export function createRecognizer(handlers: {
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (failure: VoiceFailure) => void;
  onEnd: () => void;
}): { start: () => void; stop: () => void; abort: () => void } | null {
  const Ctor = recognizerCtor();
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = 'en-IN';
  rec.continuous = false;
  rec.interimResults = true;

  let finalText = '';
  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const transcript = result[0]?.transcript ?? '';
      if (result.isFinal) finalText += transcript;
      else interim += transcript;
    }
    if (interim) handlers.onPartial(interim);
  };
  rec.onerror = (event) => {
    const failure = describeVoiceError(event.error);
    // "not-allowed" is ambiguous: the origin can be blocked by policy, or the
    // device denied. Probing the device tells us which one to explain.
    if (failure.code === 'not-allowed') {
      void probeMicrophone().then((probe) => handlers.onError(probe ?? failure));
      return;
    }
    handlers.onError(failure);
  };
  rec.onend = () => {
    if (finalText.trim()) handlers.onFinal(finalText.trim());
    handlers.onEnd();
  };

  return {
    start: () => {
      try {
        rec.start();
      } catch (error) {
        // InvalidStateError means an utterance is already running.
        const name = (error as { name?: string }).name;
        handlers.onError(
          name === 'InvalidStateError'
            ? { code: 'busy', message: 'Already listening — finish that command first.' }
            : { code: 'unknown', message: 'The recogniser could not start. Type the command instead.' },
        );
      }
    },
    stop: () => {
      try {
        rec.stop();
      } catch {
        /* already stopped */
      }
    },
    // Closing mid-sentence must release the microphone, not leave it hot.
    abort: () => {
      try {
        rec.abort();
      } catch {
        /* already stopped */
      }
    },
  };
}

// ─── Capability and permission checks ─────────────────────────────────────────
// SpeechRecognition is not a baseline: Firefox ships without it, Brave's build
// is partial, and a WebView only gets audio if its host grants the permission.
// The UI therefore checks capabilities instead of assuming them, and every
// failure maps to one sentence that says what to do next.

export type VoiceErrorCode =
  | 'unsupported'
  | 'insecure'
  | 'not-allowed'
  | 'no-device'
  | 'no-speech'
  | 'network'
  | 'service-not-allowed'
  | 'aborted'
  | 'busy'
  | 'timeout'
  | 'unknown';

export interface VoiceFailure {
  code: VoiceErrorCode;
  message: string;
}

const VOICE_ERRORS: Record<string, VoiceFailure> = {
  'not-allowed': {
    code: 'not-allowed',
    message: 'Microphone access is blocked. Allow it for this site, then try again — or type the command.',
  },
  'service-not-allowed': {
    code: 'service-not-allowed',
    message: 'Speech recognition is blocked here. Type the command instead.',
  },
  'no-speech': { code: 'no-speech', message: 'I did not hear anything. Tap the mic and speak again.' },
  network: {
    code: 'network',
    message: 'Speech recognition needs an internet connection here. Type the command instead.',
  },
  'audio-capture': { code: 'no-device', message: 'No microphone was found on this device.' },
  'language-not-supported': {
    code: 'unsupported',
    message: 'Speech recognition is not available for English on this device. Type the command instead.',
  },
  'bad-grammar': {
    code: 'unsupported',
    message: 'Speech recognition could not use its grammar here. Type the command instead.',
  },
  aborted: { code: 'aborted', message: 'Listening stopped.' },
};

/** Map a SpeechRecognition `error` code to something a person can act on. */
export function describeVoiceError(raw: string): VoiceFailure {
  // Where to unblock is surface-specific, so it is resolved when the error is
  // reported rather than baked into the table above.
  if (raw === 'not-allowed') {
    return { code: 'not-allowed', message: `Microphone access is blocked. ${micPermissionHint()}` };
  }
  return VOICE_ERRORS[raw] ?? {
    code: 'unknown',
    message: 'Speech recognition failed. Type the command instead.',
  };
}

/** Microphone capture needs a secure context; localhost counts as secure. */
export function micContextSecure(): boolean {
  if (typeof window === 'undefined') return false;
  const { protocol, hostname } = window.location;
  const loopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  return window.isSecureContext !== false && (protocol === 'https:' || loopback);
}

export function micApiAvailable(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
}

/**
 * Ask for the microphone and hand it straight back. This is what actually
 * triggers the permission prompt in browsers that do not prompt from
 * SpeechRecognition alone; it also separates a blocked origin from a denied or
 * missing device. Returns null when audio capture works.
 */
/**
 * getUserMedia never settles when a prompt is shown and ignored (or when a
 * WebView host grants nothing and answers nothing). Without a deadline the mic
 * button looks broken, so the probe gives up and says so.
 */
function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T | 'timeout'> {
  return Promise.race([
    promise,
    new Promise<'timeout'>((resolve) => {
      setTimeout(() => resolve('timeout'), ms);
    }),
  ]);
}

const MIC_PROMPT_DEADLINE_MS = 8000;

export async function probeMicrophone(): Promise<VoiceFailure | null> {
  if (!micContextSecure()) {
    return { code: 'insecure', message: 'The microphone only works over HTTPS or localhost.' };
  }
  if (!micApiAvailable()) {
    return { code: 'unsupported', message: 'This browser has no audio capture. Type the command instead.' };
  }
  try {
    const stream = await withDeadline(navigator.mediaDevices.getUserMedia({ audio: true }), MIC_PROMPT_DEADLINE_MS);
    if (stream === 'timeout') {
      return {
        code: 'timeout',
        message: `The microphone prompt went unanswered. ${micPermissionHint()}`,
      };
    }
    stream.getTracks().forEach((track) => track.stop());
    return null;
  } catch (error) {
    const name = (error as { name?: string }).name ?? '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return {
        code: 'not-allowed',
        message: `Microphone access is blocked. ${micPermissionHint()}`,
      };
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      return { code: 'no-device', message: 'No microphone was found on this device.' };
    }
    if (name === 'NotReadableError' || name === 'AbortError') {
      return { code: 'busy', message: 'Another app is using the microphone. Close it and retry.' };
    }
    return { code: 'unknown', message: 'The microphone could not be opened. Type the command instead.' };
  }
}

// ─── Audio-capture fallback ──────────────────────────────────────────────────
// Where there is no speech engine (Firefox, some WebViews, a blocked service)
// there is often still a working mic. Recording proves the device works and
// shows a live level, so a silent failure becomes a specific explanation. It
// cannot transcribe without an engine — typing is the command path there.

export interface MicCheck {
  /** Stop capture, release the tracks, and resolve with seconds recorded. */
  stop: () => Promise<number>;
}

export function micCheckSupported(): boolean {
  return typeof window !== 'undefined' && 'MediaRecorder' in window && 'AudioContext' in window;
}

export async function startMicCheck(handlers: {
  onLevel: (level: number) => void;
  onError: (failure: VoiceFailure) => void;
}): Promise<MicCheck | null> {
  const blocked = await probeMicrophone();
  if (blocked) {
    handlers.onError(blocked);
    return null;
  }
  if (!micCheckSupported()) {
    handlers.onError({
      code: 'unsupported',
      message: 'This browser cannot record audio either. Type the command instead.',
    });
    return null;
  }

  let stream: MediaStream;
  try {
    const opened = await withDeadline(navigator.mediaDevices.getUserMedia({ audio: true }), MIC_PROMPT_DEADLINE_MS);
    if (opened === 'timeout') {
      handlers.onError({
        code: 'timeout',
        message: `The microphone prompt went unanswered. ${micPermissionHint()}`,
      });
      return null;
    }
    stream = opened;
  } catch (error) {
    const probe = await probeMicrophone();
    handlers.onError(
      probe ?? { code: 'unknown', message: (error as Error)?.message || 'The microphone could not be opened.' },
    );
    return null;
  }

  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);
  const buffer = new Uint8Array(analyser.frequencyBinCount);
  const startedAt = performance.now();

  let frame = 0;
  const tick = () => {
    analyser.getByteFrequencyData(buffer);
    let sum = 0;
    for (const value of buffer) sum += value;
    handlers.onLevel(Math.min(1, sum / buffer.length / 90));
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  return {
    stop: async () => {
      cancelAnimationFrame(frame);
      handlers.onLevel(0);
      stream.getTracks().forEach((track) => track.stop());
      source.disconnect();
      await context.close().catch(() => undefined);
      return Math.round((performance.now() - startedAt) / 1000);
    },
  };
}

export function speak(text: string): void {
  if (!canSpeak()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-IN';
  utterance.rate = 1.02;
  synth.speak(utterance);
}

export function stopSpeaking(): void {
  if (canSpeak()) window.speechSynthesis.cancel();
}
