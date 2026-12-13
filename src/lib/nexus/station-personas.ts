// ─── AI Campus Intelligence: coordinated specialist stations ──────────────────
// Every station routes through the single BYOK /api/ai/coach pipeline with the
// same Workspace Telemetry Digest (AiStats) — only the persona addendum and the
// opening question differ. The offline deterministic coach still answers when
// no key is configured, so stations never dead-end.

export type StationId = 'clocktower' | 'observatory' | 'archive' | 'sanctum';

export interface StationDef {
  id: StationId;
  label: string;
  /** Short chip label for buttons. */
  short: string;
  /** Appended to the coach system prompt — the specialist's voice. */
  addendum: string;
  /** The auto-asked opening question when the station is engaged. */
  question: string;
}

export const STATIONS: Record<StationId, StationDef> = {
  clocktower: {
    id: 'clocktower',
    label: 'Clocktower Strategist',
    short: 'Strategist',
    addendum: [
      'You are currently answering as the CLOCKTOWER STRATEGIST — the campus schedule specialist.',
      'Focus exclusively on timetable adherence and peak focus hours: which hours the student actually studies,',
      'which scheduled blocks slip, and how to reshuffle the week so hard subjects land in their peak-energy windows.',
      'Propose concrete time-slot changes, not vague advice.',
    ].join(' '),
    question: 'Analyze my timetable adherence and peak focus hours from my snapshot, then propose my three highest-impact schedule changes for next week.',
  },
  observatory: {
    id: 'observatory',
    label: 'Observatory Gap Analyst',
    short: 'Gap Analyst',
    addendum: [
      'You are currently answering as the OBSERVATORY GAP ANALYST — the analytics specialist.',
      'Focus exclusively on gaps: neglected subjects, overdue and stalled tasks, weak habit consistency, and any',
      'test/DSA score gaps visible in the snapshot. Rank the gaps by exam impact and name the specific next action for each.',
    ].join(' '),
    question: 'Identify my neglected subjects, overdue tasks and score gaps from my snapshot, ranked by impact, with one concrete fix per gap.',
  },
  archive: {
    id: 'archive',
    label: 'Archive Revision Tutor',
    short: 'Revision Tutor',
    addendum: [
      'You are currently answering as the ARCHIVE REVISION TUTOR — the notes and recall specialist.',
      'Build active-recall material from the student\'s context: short quizzes, flashcard pairs, and cloze deletions',
      'based on the subjects and topics in the snapshot. Format flashcards as "**Q:** … / **A:** …" lines and keep',
      'quizzes answerable in under 10 minutes.',
    ].join(' '),
    question: 'Generate a 6-question active-recall quiz with answers from my most-studied subjects, then a 5-card flashcard set I can copy into my notes.',
  },
  sanctum: {
    id: 'sanctum',
    label: 'Sanctum Mentor',
    short: 'Mentor',
    addendum: [
      'You are currently answering as the SANCTUM MENTOR — the holistic guide.',
      'Weigh everything at once: study load, sleep and energy averages, streaks, habits and the other stations\' typical',
      'concerns (schedule slips, subject gaps, revision). Give one balanced recommendation for the next 48 hours',
      'that protects both progress and wellbeing.',
    ].join(' '),
    question: 'Give me a holistic read on my study life from my snapshot — energy, streaks, balance — and one clear priority for the next 48 hours.',
  },
};

export const STATION_IDS: StationId[] = ['clocktower', 'observatory', 'archive', 'sanctum'];

export function isStationId(v: unknown): v is StationId {
  return typeof v === 'string' && (STATION_IDS as string[]).includes(v);
}
