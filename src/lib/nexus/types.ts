// ─── Study Hall core domain types ────────────────────────────────────────────────
import type { CoachProfileContext, OnboardingPlan } from './onboarding/types';
import type { CursorStyle, Density, GlassLevel, MotionLevel, PressStyle, RadiusScale } from './motion';
import type { AvatarConfig } from './wardrobe-catalog';
import type { WeatherMode, WeatherPreset } from './weather-system';
import type { BuildingId } from './campus-evolution';

export type ID = string;

export type ThemeId =
  | 'dark' | 'light' | 'oled' | 'cyberpunk'
  | 'paper' | 'phosphor' | 'sakura' | 'deepsea' | 'lamp'
  | 'blueprint' | 'riso' | 'newsprint' | 'arcade' | 'clay'
  | 'comic' | 'hud';
export type ModuleId =
  | 'dashboard' | 'tracker' | 'sessions' | 'tasks' | 'habits' | 'analytics'
  | 'roadmap' | 'dsa' | 'calendar' | 'timetable' | 'notes' | 'reports' | 'settings'
  | 'friends' | 'grades';

/**
 * Which surface the workspace opens in. `app` is the classic module shell and the
 * default so startup stays instant; `game` is the voxel StudyCraft campus. Both
 * modes read and write the exact same stores, so a running pomodoro, tasks,
 * habits and streaks survive every switch in either direction.
 */
export type WorkspaceMode = 'app' | 'game';

export type DayType = 'college' | 'weekend';
export type SubjectCategory = 'college' | 'coding' | 'language' | 'music' | 'fitness' | 'dsa';

export interface UserProfile {
  name: string;
  university: string;
  degree: string;
  semester: number;
  dailyTargetHours: number;
  weeklyCodingTargetHours: number;
}

export interface Subject {
  id: ID;
  name: string;
  category: SubjectCategory;
  color: string;
}

/** One record per calendar day. */
export interface DailyLog {
  date: string; // yyyy-MM-dd
  dayType: DayType;
  sleepHours: number; // 0-14, 0.5 steps
  energy: number; // 1-5
  notes: string;
  minutes: Record<ID, number>; // subjectId -> focused minutes that day
  updatedAt: string;
}

export interface StudySession {
  id: ID;
  date: string; // yyyy-MM-dd
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  subjectId: ID;
  category: SubjectCategory;
  durationMin: number;
  concentration: number; // 1-5
  energy: number; // 1-5
  tags: string[];
  notes: string;
  createdAt: string;
}

export type TaskStatus = 'inbox' | 'next' | 'doing' | 'waiting' | 'blocked' | 'done';
export type TaskPriority = 'critical' | 'important' | 'normal' | 'low';
export type TaskArea = 'college' | 'coding' | 'habits' | 'personal' | 'admin';
export type Recurrence = 'none' | 'daily' | 'weekly' | 'monthly';

export interface Subtask { id: ID; title: string; done: boolean; }

export interface Task {
  id: ID;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  area: TaskArea;
  dueDate: string | null;   // yyyy-MM-dd
  startDate: string | null; // yyyy-MM-dd
  estimatedHours: number | null;
  actualHours: number | null;
  subtasks: Subtask[];
  recurrence: Recurrence;
  tags: string[];
  createdAt: string;
  completedAt: string | null;
}

export interface Habit {
  id: ID;
  name: string;
  icon: string; // lucide icon key, see HABIT_ICON_MAP in module
  color: string;
  targetPerWeek: number;
  archived: boolean;
  createdAt: string;
}
export type HabitRecords = Record<ID, Record<string, boolean>>; // habitId -> dateKey -> done

export interface Skill {
  id: ID;
  name: string;
  color: string;
  status: 'active' | 'paused' | 'completed';
  currentLevel: number; // 0-100
  targetLevel: number;  // 0-100
  weeklyHoursGoal: number;
  nextMilestone: string;
  resources: string; // newline separated urls
  notes: string;
  targetDate: string | null;
}

export interface Project {
  id: ID;
  name: string;
  description: string;
  repoUrl: string;
  liveUrl: string;
  techStack: string[];
  status: 'idea' | 'planning' | 'in-progress' | 'shipped';
  hoursLogged: number;
  dueDate: string | null;
  createdAt: string;
}

export interface DsaTopic {
  id: ID;
  name: string;
  difficulty: 'easy' | 'medium' | 'hard';
  problemsSolved: number;
  problemsTotal: number;
  mastery: number; // 0-100
}

export interface ExamEvent {
  id: ID;
  title: string;
  date: string; // yyyy-MM-dd
  type: 'exam' | 'assignment' | 'project' | 'personal' | 'dsa';
  notes: string;
}

// ─── Grades & CGPA ────────────────────────────────────────────────────────────
/** Letter grade on the 10-point scale; `pending` = not graded yet. */
export type GradeLetter = 'O' | 'A+' | 'A' | 'B+' | 'B' | 'C' | 'P' | 'F' | 'pending';

export interface GradeCourse {
  id: ID;
  name: string;
  credits: number;
  grade: GradeLetter;
}

export interface Note {
  id: ID;
  title: string;
  content: string; // markdown
  tags: string[];
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Resource {
  id: ID;
  title: string;
  url: string;
  category: string;
  notes: string;
  createdAt: string;
}

// ─── Timetable ────────────────────────────────────────────────────────────────
export type TimetableStatus = 'scheduled' | 'completed' | 'cancelled' | 'moved';

/** A column in the weekly grid. Users can add, rename, reorder-free remove. */
export interface TimetableDay {
  id: ID;
  label: string; // full name, e.g. "Monday"
  short: string; // column header, e.g. "Mon"
}

/** Colour-coded grouping for classes, backed by the monochrome ink ramp. */
export interface TimetableCategory {
  id: ID;
  name: string;
  color: string; // CSS custom property, e.g. var(--ink-3)
}

/** One recurring weekly class slot. */
export interface TimetableEvent {
  id: ID;
  title: string;
  dayId: ID;
  start: string; // HH:mm
  end: string; // HH:mm
  categoryId: ID;
  location: string;
  description: string;
  status: TimetableStatus;
  createdAt: string;
}

/** Structural grid settings — editable by the user. */
export interface TimetableSettings {
  dayStart: string; // HH:mm
  dayEnd: string; // HH:mm
  slotMinutes: number; // grid row height in minutes
}

export interface TimetableData {
  days: TimetableDay[];
  categories: TimetableCategory[];
  events: TimetableEvent[];
  settings: TimetableSettings;
}

export interface ChatMessage {
  id: ID;
  role: 'user' | 'assistant';
  content: string;
  ts: number;
  provider?: string;
}

// ─── Pop-ups, mood & friends ──────────────────────────────────────────────────
/** Voice of the in-app pop-ups. Copy banks live in `popups.ts`. */
export type PopupMood = 'friendly' | 'motivational' | 'playful' | 'calm' | 'coach';
/** How often auto pop-ups fire. Applied on top of `popupCooldownMin`. */
export type PopupIntensity = 'chill' | 'normal' | 'coach';
/** Focus timer dial variant. */
export type ClockStyle = 'bezel' | 'minimal';

export type FriendStatus = 'focusing' | 'on-break' | 'offline';

/** A study buddy. Local-first: the user maintains these by hand. */
export interface Friend {
  id: ID;
  name: string;
  handle: string;
  status: FriendStatus;
  minutesToday: number;
  streakDays: number;
  /** Last 7 days of focused minutes, oldest first — drives the presence rail. */
  weekMinutes: number[];
  note: string;
  addedAt: string;
  /** Optional showcase look captured from a study room or friend card. */
  avatarConfig?: Partial<AvatarConfig>;
  skinId?: string | null;
}

export interface Settings {
  theme: ThemeId;
  confettiEnabled: boolean;
  reduce3d: boolean;
  /** Which workspace surface boots: classic app shell or the voxel campus. */
  workspaceMode: WorkspaceMode;
  aiProvider: 'nexus' | 'gemini' | 'openai';
  geminiKey: string;
  geminiModel: string;
  /** OpenAI-compatible provider key (Groq / OpenRouter / OpenAI). Device only. */
  openaiKey: string;
  openaiModel: string;
  /** '' means the default host, https://api.openai.com/v1. */
  openaiBaseUrl: string;
  dashboardWidgets: string[]; // ordered widget ids, controls visibility+order on dashboard
  guideDismissed: boolean; // the "Start here" card was dismissed or completed
  popupMood: PopupMood;
  popupsEnabled: boolean;
  /** Base minutes between automatic pop-ups (jitter is added at runtime). */
  popupCooldownMin: number;
  popupIntensity: PopupIntensity;
  quietHoursEnabled: boolean;
  quietStart: string; // HH:mm
  quietEnd: string; // HH:mm
  clockStyle: ClockStyle;
  /** UPI id shown on the optional Friends contribution card. Empty = not set. */
  gpayNumber: string;
  /** Version of the one-time "what this app does" notice the user has seen. */
  featureTourSeen: string;
  /** Spacing scale — scales every rem-based size, text stays put. */
  density: Density;
  /** Corner radius scale. */
  radius: RadiusScale;
  /** Frosted-glass depth; `off` is the low-end-phone mode. */
  glass: GlassLevel;
  /** Decorative motion level: full / calm / off. */
  motion: MotionLevel;
  /** Pointer shape: system, crosshair, cell, dot or ring. */
  cursor: CursorStyle;
  /** Press effect for every button; `auto` gives each label its own. */
  press: PressStyle;
  /** Synthesized click ticks on press. */
  pressSounds: boolean;
  /** Vibration on press, where the device supports it. */
  haptics: boolean;
  /** Sanctuary weather: Auto follows clock/Pomodoro, Custom pins a preset. */
  weatherMode: WeatherMode;
  customWeather: WeatherPreset;
}

// ─── Hidden feature discoveries (easter eggs) ────────────────────────────────
/** Visual frame a completed explorer can wear on the streak pill. */
export type EggFlair = 'none' | 'gold' | 'holo' | 'neon';

// ─── Study-time wardrobe economy ─────────────────────────────────────────────
/**
 * Focus Coins + everything owned/equipped in the Study Boutique. Coins are
 * minted ONLY from real focused minutes and Pomodoro completions via claim
 * keys (see wardrobe-catalog.ts), so the balance can never be duplicated or
 * lost across reloads, second tabs, imports or cloud restores. Syncs as part
 * of the snapshot — it contains no secrets and no personal data.
 */
export interface WardrobeState {
  /** Spendable balance. */
  coins: number;
  /** Lifetime minted total (display only; never decreases). */
  lifetimeEarned: number;
  /** Catalog item ids the user has unlocked (free items are implicit). */
  owned: string[];
  equipped: AvatarConfig;
  /** Every claim key ever honored — the idempotent ledger. */
  claimed: string[];
  /** True once the persona-adaptive starter outfit has been applied. */
  personaStyled: boolean;
  /**
   * Equipped Bedrock skin: a bundled catalog id or a `custom:<id>` device-local
   * import. Null means no skin was saved yet and resolves to the default
   * bundled skin. The id is a tiny opaque string — textures never ride the
   * snapshot.
   */
  skinId: string | null;
  /** Bundled skin ids unlocked with Focus Coins (free skins are implicit). */
  ownedSkins: string[];
}

export interface EasterEggProgress {
  /** Feature ids already discovered, e.g. ['habits', 'focus']. */
  discoveredIds: string[];
  /** +50 per discovery, +250 for finding every one. */
  xp: number;
  grandRewardUnlocked: boolean;
  equippedFlair: EggFlair;
  lastDiscoveredAt?: string;
}

/** The full persisted data shape. */
export interface NexusData {
  profile: UserProfile;
  settings: Settings;
  subjects: Subject[];
  skills: Skill[];
  dailyLogs: Record<string, DailyLog>;
  sessions: StudySession[];
  tasks: Task[];
  habits: Habit[];
  habitRecords: HabitRecords;
  projects: Project[];
  notes: Note[];
  resources: Resource[];
  exams: ExamEvent[];
  /** Courses with credits and grades — drives the CGPA planner. */
  grades: GradeCourse[];
  timetable: TimetableData;
  dsaActive: boolean;
  dsaTopics: DsaTopic[];
  chat: ChatMessage[];
  celebrated: number[]; // streak milestones already celebrated
  /**
   * Local date key whose daily streak tick was already played. Claimed once per
   * achievement day and synced, so a reload, a second tab or another device
   * cannot replay the flame.
   */
  streakTickedOn?: string | null;
  friends: Friend[];
  /**
   * The adaptive-onboarding plan, mirrored from `profiles.onboarding` so the
   * dashboard and the coach can work offline. The database copy is the source of
   * truth; this is a cache of the last confirmed save.
   */
  onboarding?: OnboardingPlan;
  /** Hidden-feature discoveries, XP and the founder flair. */
  easterEggs: EasterEggProgress;
  /** Focus-Coin balance, unlocks and equipped campus look. */
  wardrobe: WardrobeState;
  /** Campus evolution milestones already celebrated (building stages, expansions). */
  campusCelebrated: string[];
  /** Synced Lv.1–5 upgrade levels for every campus building. */
  buildingLevels: Record<BuildingId, number>;
}

/** Compact stats snapshot sent to the AI coach. */
export interface AiStats {
  todayMinutes: number;
  weekMinutes: number;
  avgDayMinutes: number;
  streak: { current: number; best: number };
  topSubjects: { name: string; minutes: number }[];
  neglectedSubjects: string[];
  codingHoursThisWeek: number;
  codingTarget: number;
  tasks: { overdue: number; dueToday: number; doing: number; inbox: number; done7d: number };
  habitSummary: { name: string; done7: number; target: number }[];
  dsaActive: boolean;
  dsaSolved: number;
  sleepAvg: number;
  energyAvg: number;
  profile: UserProfile;
  /** Optional so an older client snapshot still satisfies the type. */
  onboarding?: CoachProfileContext;
}
